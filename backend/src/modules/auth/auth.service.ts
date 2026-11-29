import {
  Injectable,
  ConflictException,
  UnauthorizedException,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  Logger,
  Optional,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import * as nodemailer from 'nodemailer';
import { randomInt, randomUUID } from 'crypto';
import { OAuth2Client } from 'google-auth-library';
import { Role, WorkspaceRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { UsersService } from '../users/users.service.js';
import { RegisterDto } from './dto/register.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { ForgotPasswordDto } from './dto/forgot-password.dto.js';
import { ResetPasswordDto } from './dto/reset-password.dto.js';
import { findFarmManagerIds } from '../farm-access/farm-access.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { ChatGroupsService } from '../chat-groups/chat-groups.service.js';
import {
  joinWorkspaceAsCoManager,
  joinWorkspaceAsStaff,
} from '../workspaces/co-manager.js';
import type {
  FarmInvitePayload,
  InvitePayload,
  WorkspaceInvitePayload,
} from './invite.types.js';

/** Bỏ trường mật khẩu (hash) trước khi trả user về client. */
const omitPassword = <T extends { password?: string | null }>(
  user: T,
): Omit<T, 'password'> => {
  const rest = { ...user };
  delete rest.password;
  return rest;
};

type JoinedTarget = { id: string; name: string; kind: 'farm' | 'workspace' };

type GoogleSignupPayload = {
  type: 'google_signup';
  googleId: string;
  email: string;
  name?: string;
};

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly googleClient = new OAuth2Client();

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
    @Optional() private readonly chatGroupsService?: ChatGroupsService,
  ) {}

  async register(dto: RegisterDto) {
    // ── XỬ LÝ INVITE TOKEN (nếu có): email đăng ký phải trùng email trong lời mời ──
    const invitePayload = dto.inviteToken
      ? await this.verifyInvite(dto.inviteToken, dto.email)
      : null;

    // Check if user already exists
    const existingUser = await this.usersService.findByEmail(dto.email);
    if (existingUser) {
      throw new ConflictException('Email đã được sử dụng');
    }

    // Tài khoản nhân viên chỉ được tạo qua lời mời gửi đến đúng email.
    if (
      !invitePayload &&
      (dto.role === Role.FARMER || dto.role === Role.TECHNICIAN)
    ) {
      throw new BadRequestException(
        'Tài khoản nhân viên cần đăng ký qua lời mời của quản lý trang trại',
      );
    }

    // Vai trò: lời mời quyết định; đăng ký tự do luôn là Quản lý trang trại
    const role: Role = invitePayload ? invitePayload.role : Role.FARM_MANAGER;

    // Create new user (password is hashed inside UsersService.create)
    let user = await this.usersService.create({
      email: dto.email,
      password: dto.password,
      fullName: dto.fullName,
      phone: dto.phone,
      role,
    });

    // ── Nếu có invite token: tự động join farm ──
    let joinedFarm: JoinedTarget | null = null;
    if (invitePayload) {
      try {
        ({ user, joinedFarm } = await this.joinByInvite(user, invitePayload));
      } catch {
        // Không dừng đăng ký nếu join farm thất bại
      }
    }

    // Generate tokens
    const tokens = await this.generateTokens({
      sub: user.id,
      email: user.email,
      role: user.role,
    });

    const userWithoutPassword = omitPassword(user);

    // Chỉ gửi welcome notification chung nếu user đăng ký tự do (không tham gia qua link mời trang trại)
    if (!invitePayload) {
      await this.notificationsService.createWelcomeNotification(user.id);
    }

    return {
      user: userWithoutPassword,
      joinedFarm,
      ...tokens,
    };
  }

  async login(dto: LoginDto) {
    // Find user by email (need password for comparison)
    let user = await this.usersService.findByEmail(dto.email);
    if (!user || user.deletedAt) {
      throw new UnauthorizedException('Email hoặc mật khẩu không đúng');
    }
    if (!user.isActive) {
      throw new UnauthorizedException('Tài khoản của bạn đã bị khóa');
    }

    if (!user.password) {
      throw new UnauthorizedException(
        'Tài khoản này được liên kết với Google. Vui lòng đăng nhập bằng tài khoản Google của bạn.',
      );
    }

    // Compare passwords
    const isPasswordValid = await bcrypt.compare(dto.password, user.password);
    if (!isPasswordValid) {
      throw new UnauthorizedException('Email hoặc mật khẩu không đúng');
    }

    // Chỉ báo "đang chờ xoá" SAU khi đã xác thực đúng mật khẩu
    await this.assertNotPendingDeletion(user);

    // ── XỬ LÝ INVITE TOKEN (nếu có) ──
    let joinedFarm: JoinedTarget | null = null;
    if (dto.inviteToken) {
      const invite = await this.verifyInvite(dto.inviteToken, user.email);
      ({ user, joinedFarm } = await this.joinByInvite(user, invite));
    }

    // Generate tokens
    const tokens = await this.generateTokens({
      sub: user.id,
      email: user.email,
      role: user.role,
    });

    // Return user info without password
    const userWithoutPassword = omitPassword(user);

    return {
      user: userWithoutPassword,
      joinedFarm,
      ...tokens,
    };
  }

  // ─── Lời mời tham gia trang trại (dùng chung cho đăng ký / đăng nhập / Google / chấp nhận) ───

  /** Giải mã + kiểm tra invite token. Truyền `email` để bắt buộc lời mời đúng người nhận. */
  private async verifyInvite(
    token: string,
    email?: string,
  ): Promise<InvitePayload> {
    let payload: InvitePayload;
    try {
      payload = await this.jwtService.verifyAsync<InvitePayload>(token, {
        secret: this.configService.get<string>('JWT_SECRET'),
      });
    } catch {
      throw new BadRequestException('Token mời không hợp lệ hoặc đã hết hạn');
    }
    const validFarmInvite =
      payload?.type === 'farm_invite' &&
      !!payload.farmId &&
      (payload.role === Role.FARMER || payload.role === Role.TECHNICIAN);
    const validWorkspaceInvite =
      payload?.type === 'workspace_invite' &&
      !!payload.workspaceId &&
      (payload.role === Role.FARM_MANAGER ||
        payload.role === Role.FARMER ||
        payload.role === Role.TECHNICIAN);
    if (!payload?.email || (!validFarmInvite && !validWorkspaceInvite)) {
      throw new BadRequestException('Thông tin lời mời không hợp lệ');
    }
    if (email && payload.email.toLowerCase() !== email.toLowerCase()) {
      throw new BadRequestException(
        `Lời mời này chỉ dành cho email ${payload.email}. Vui lòng dùng đúng email đó.`,
      );
    }
    return payload;
  }

  /** Thực hiện lời mời: vào trang trại (nhân sự) hoặc vào tổ chức làm đồng quản lý. */
  private async joinByInvite<
    U extends {
      id: string;
      email: string;
      fullName: string | null;
      role: Role;
    },
  >(
    user: U,
    invite: InvitePayload,
    options: { requireFarm?: boolean } = {},
  ): Promise<{ user: U; joinedFarm: JoinedTarget | null }> {
    if (invite.type === 'workspace_invite') {
      return this.joinWorkspaceByInvite(user, invite);
    }
    const result = await this.joinFarmByInvite(user, invite, options);
    return {
      user: result.user,
      joinedFarm: result.joinedFarm
        ? { ...result.joinedFarm, kind: 'farm' }
        : null,
    };
  }

  /**
   * Lời mời vào tổ chức: vai trò tài khoản phải khớp lời mời (Quản lý → đồng quản lý;
   * Nông dân / Kỹ thuật viên → nhân sự). Không tự đổi vai trò của tài khoản có sẵn.
   */
  private async joinWorkspaceByInvite<
    U extends {
      id: string;
      email: string;
      fullName: string | null;
      role: Role;
    },
  >(
    user: U,
    invite: WorkspaceInvitePayload,
  ): Promise<{ user: U; joinedFarm: JoinedTarget | null }> {
    const deps = {
      prisma: this.prisma,
      notifications: this.notificationsService,
      chatGroups: this.chatGroupsService,
    };
    if (invite.role !== Role.FARM_MANAGER && user.role !== invite.role) {
      const label =
        invite.role === Role.TECHNICIAN ? 'Kỹ thuật viên' : 'Nông dân';
      throw new BadRequestException(
        `Lời mời này dành cho tài khoản ${label}. Tài khoản của bạn có vai trò khác.`,
      );
    }
    const { workspace } =
      invite.role === Role.FARM_MANAGER
        ? await joinWorkspaceAsCoManager(deps, invite.workspaceId, user)
        : await joinWorkspaceAsStaff(deps, invite.workspaceId, user);
    return {
      user,
      joinedFarm: { id: workspace.id, name: workspace.name, kind: 'workspace' },
    };
  }

  /**
   * Thêm người dùng vào trang trại theo lời mời.
   *
   * Quy tắc vai trò:
   * - FARM_MANAGER: TỪ CHỐI — trước đây bị ghi đè thành FARMER/TECHNICIAN và mất quyền
   *   quản lý mọi trang trại của mình.
   * - ADMIN: giữ nguyên vai trò.
   * - FARMER ↔ TECHNICIAN: đổi theo vai trò trong lời mời.
   */
  private async joinFarmByInvite<
    U extends {
      id: string;
      email: string;
      fullName: string | null;
      role: Role;
    },
  >(
    user: U,
    invite: FarmInvitePayload,
    options: { requireFarm?: boolean } = {},
  ): Promise<{ user: U; joinedFarm: { id: string; name: string } | null }> {
    if (user.role === Role.FARM_MANAGER) {
      throw new BadRequestException(
        'Tài khoản này đang là Quản lý trang trại nên không thể tham gia với vai trò nhân viên. Vui lòng đề nghị quản lý gửi lời mời tới một email khác.',
      );
    }

    const farm = await this.prisma.farm.findUnique({
      where: { id: invite.farmId },
      select: { id: true, name: true, ownerId: true, workspaceId: true },
    });
    if (!farm) {
      if (options.requireFarm) {
        throw new NotFoundException(
          'Không tìm thấy trang trại tương ứng với lời mời',
        );
      }
      return { user, joinedFarm: null };
    }

    let activeUser = user;
    if (user.role !== invite.role && user.role !== Role.ADMIN) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { role: invite.role },
      });
      activeUser = { ...user, role: invite.role };
    }

    const existingStaff = await this.prisma.farmStaff.findUnique({
      where: { farmId_userId: { farmId: farm.id, userId: activeUser.id } },
    });
    const isNewlyJoined = !existingStaff || !existingStaff.isActive;

    await this.prisma.farmStaff.upsert({
      where: { farmId_userId: { farmId: farm.id, userId: activeUser.id } },
      create: {
        farmId: farm.id,
        userId: activeUser.id,
        role: invite.role,
        isActive: true,
      },
      update: { isActive: true, role: invite.role },
    });
    await this.ensureWorkspaceMembership(farm.workspaceId, activeUser.id);

    if (this.chatGroupsService) {
      await this.chatGroupsService.addMemberToFarmChatGroup(
        farm.id,
        activeUser.id,
        invite.role,
        activeUser.fullName || activeUser.email,
      );
    }

    if (isNewlyJoined) {
      await this.notificationsService.createFarmJoinNotification(
        activeUser.id,
        farm.id,
        farm.name,
        invite.role,
      );
      // Báo cho mọi Manager của trang trại (chủ trại + Manager cùng workspace)
      const managerIds = await findFarmManagerIds(this.prisma, farm.id).catch(
        () => (farm.ownerId ? [farm.ownerId] : []),
      );
      for (const managerId of managerIds) {
        if (managerId === activeUser.id) continue;
        await this.notificationsService.createStaffJoinedNotification(
          managerId,
          farm.id,
          activeUser.fullName || activeUser.email,
          activeUser.email,
          invite.role,
          farm.name,
        );
      }
    }

    return { user: activeUser, joinedFarm: { id: farm.id, name: farm.name } };
  }

  // ─── Đăng nhập Google ────────────────────────────────────────────────────────

  private async verifyGoogleCredential(credential: string) {
    const googleClientId = this.configService.get<string>('GOOGLE_CLIENT_ID');
    if (!googleClientId || googleClientId.includes('your-google-client-id')) {
      throw new UnauthorizedException('Đăng nhập Google chưa được cấu hình');
    }

    let payload;
    try {
      const ticket = await this.googleClient.verifyIdToken({
        idToken: credential,
        audience: googleClientId,
      });
      payload = ticket.getPayload();
      if (!payload) throw new Error('Google token payload is empty');
    } catch {
      throw new UnauthorizedException(
        'Token Google không hợp lệ, đã hết hạn hoặc không thuộc ứng dụng này',
      );
    }

    const { sub: googleId, email, name, email_verified } = payload;
    if (!googleId || !email) {
      throw new UnauthorizedException(
        'Không thể lấy thông tin email từ Google.',
      );
    }
    if (email_verified !== true) {
      throw new UnauthorizedException('Email Google chưa được xác minh');
    }
    return { googleId, email, name: name || email.split('@')[0] };
  }

  /**
   * Bước 1 đăng nhập Google.
   * - Email đã có tài khoản → đăng nhập luôn (kèm xử lý lời mời nếu có).
   * - Email mới → KHÔNG tạo tài khoản ngay; trả về `requiresRoleSelection` + `signupToken`
   *   ngắn hạn để người dùng chọn vai trò rồi gọi `completeGoogleSignup`.
   */
  async loginWithGoogle(credential: string, inviteToken?: string) {
    const profile = await this.verifyGoogleCredential(credential);
    const existingUser = await this.usersService.findByEmail(profile.email);

    if (!existingUser) {
      const invite = inviteToken
        ? await this.verifyInvite(inviteToken, profile.email)
        : null;

      // Lời mời vào tổ chức: tạo tài khoản đúng vai trò được mời và vào tổ chức ngay,
      // không cần bước chọn vai trò.
      if (invite?.type === 'workspace_invite') {
        const created = await this.usersService.create({
          email: profile.email,
          googleId: profile.googleId,
          fullName: profile.name,
          password: '',
          role: invite.role,
        });
        const { user, joinedFarm } = await this.joinByInvite(created, invite);
        const tokens = await this.generateTokens({
          sub: user.id,
          email: user.email,
          role: user.role,
        });
        return { user: omitPassword(user), joinedFarm, ...tokens };
      }

      const farm =
        invite?.type === 'farm_invite'
          ? await this.prisma.farm.findUnique({
              where: { id: invite.farmId },
              select: { id: true, name: true },
            })
          : null;

      const signupToken = await this.jwtService.signAsync(
        {
          type: 'google_signup',
          googleId: profile.googleId,
          email: profile.email,
          name: profile.name,
        } satisfies GoogleSignupPayload,
        {
          secret: this.configService.get<string>('JWT_SECRET'),
          expiresIn: '15m',
        },
      );

      return {
        requiresRoleSelection: true as const,
        signupToken,
        profile: { email: profile.email, fullName: profile.name },
        // Không có lời mời: tự chọn 1 trong 3 vai trò. Có lời mời: theo vai trò được mời.
        allowedRoles: invite
          ? [invite.role]
          : [Role.FARM_MANAGER, Role.TECHNICIAN, Role.FARMER],
        invite:
          invite && farm
            ? { farmId: farm.id, farmName: farm.name, role: invite.role }
            : null,
      };
    }

    let user = existingUser;
    if (!user.googleId) {
      user = await this.usersService.updateGoogleId(user.id, profile.googleId);
    }
    if (!user.isActive) {
      throw new UnauthorizedException('Tài khoản của bạn đã bị khóa');
    }
    await this.assertNotPendingDeletion(user);

    let joinedFarm: JoinedTarget | null = null;
    if (inviteToken) {
      const invite = await this.verifyInvite(inviteToken, user.email);
      ({ user, joinedFarm } = await this.joinByInvite(user, invite));
    }

    const tokens = await this.generateTokens({
      sub: user.id,
      email: user.email,
      role: user.role,
    });
    const userWithoutPassword = omitPassword(user);
    return { user: userWithoutPassword, joinedFarm, ...tokens };
  }

  /** Bước 2 đăng nhập Google (chỉ với email mới): tạo tài khoản theo vai trò đã chọn. */
  async completeGoogleSignup(
    signupToken: string,
    role: Role,
    inviteToken?: string,
  ) {
    let payload: GoogleSignupPayload;
    try {
      payload = await this.jwtService.verifyAsync<GoogleSignupPayload>(
        signupToken,
        { secret: this.configService.get<string>('JWT_SECRET') },
      );
    } catch {
      throw new BadRequestException(
        'Phiên đăng ký Google đã hết hạn. Vui lòng đăng nhập Google lại.',
      );
    }
    if (
      payload?.type !== 'google_signup' ||
      !payload.email ||
      !payload.googleId
    ) {
      throw new BadRequestException('Phiên đăng ký Google không hợp lệ');
    }

    if (await this.usersService.findByEmail(payload.email)) {
      throw new ConflictException(
        'Email này đã có tài khoản. Vui lòng đăng nhập lại bằng Google.',
      );
    }

    const invite = inviteToken
      ? await this.verifyInvite(inviteToken, payload.email)
      : null;
    if (invite && role !== invite.role) {
      const label =
        invite.role === Role.FARM_MANAGER
          ? 'Quản lý trang trại (đồng quản lý)'
          : invite.role === Role.TECHNICIAN
            ? 'Kỹ thuật viên'
            : 'Nông dân';
      throw new BadRequestException(`Lời mời này dành cho vai trò ${label}`);
    }

    let user = await this.usersService.create({
      email: payload.email,
      googleId: payload.googleId,
      fullName: payload.name || payload.email.split('@')[0],
      password: '',
      role,
    });

    let joinedFarm: JoinedTarget | null = null;
    if (invite) {
      try {
        ({ user, joinedFarm } = await this.joinByInvite(user, invite));
      } catch (err) {
        // Không chặn tạo tài khoản nếu join farm thất bại
        this.logger.warn(`Failed to join farm after Google signup: ${err}`);
      }
    } else {
      await this.notificationsService.createWelcomeNotification(user.id);
    }

    const tokens = await this.generateTokens({
      sub: user.id,
      email: user.email,
      role: user.role,
    });
    const userWithoutPassword = omitPassword(user);
    return { user: userWithoutPassword, joinedFarm, ...tokens };
  }

  async forgotPassword(dto: ForgotPasswordDto) {
    const normalizedEmail = dto.email.toLowerCase();
    const user = await this.usersService.findByEmail(normalizedEmail);
    const response = {
      message:
        'Nếu email tồn tại trong hệ thống, mã OTP sẽ được gửi đến hộp thư của bạn.',
    };

    if (!user) {
      return response;
    }

    const existingOtp = await this.prisma.passwordResetOtp.findUnique({
      where: { email: normalizedEmail },
      select: { lastSentAt: true },
    });
    if (existingOtp && Date.now() - existingOtp.lastSentAt.getTime() < 60_000) {
      return response;
    }

    const otp = this.generateOtp();
    const otpHash = await bcrypt.hash(otp, 10);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 5 * 60 * 1000);
    await this.prisma.passwordResetOtp.upsert({
      where: { email: normalizedEmail },
      create: {
        email: normalizedEmail,
        otpHash,
        expiresAt,
        lastSentAt: now,
      },
      update: {
        otpHash,
        expiresAt,
        attempts: 0,
        lastSentAt: now,
        usedAt: null,
      },
    });

    const transporter = nodemailer.createTransport({
      host: this.configService.get<string>('SMTP_HOST'),
      port: Number(this.configService.get<string>('SMTP_PORT') ?? 587),
      secure: this.configService.get<string>('SMTP_SECURE') === 'true',
      auth: {
        user: this.configService.get<string>('SMTP_USER'),
        pass: this.configService.get<string>('SMTP_PASS'),
      },
    });

    try {
      await transporter.sendMail({
        from: this.configService.get<string>('SMTP_FROM'),
        to: normalizedEmail,
        subject: 'Mã OTP đặt lại mật khẩu SSFM',
        html: `<p>Xin chào ${user.fullName || 'bạn'},</p><p>Mã OTP của bạn là <strong>${otp}</strong>. Mã này có hiệu lực trong 5 phút.</p><p>Nếu bạn không yêu cầu, hãy bỏ qua email này.</p>`,
      });
    } catch (error) {
      await this.prisma.passwordResetOtp.delete({
        where: { email: normalizedEmail },
      });
      throw error;
    }

    return response;
  }

  async resetPassword(dto: ResetPasswordDto) {
    const normalizedEmail = dto.email.toLowerCase();
    const resetEntry = await this.prisma.passwordResetOtp.findUnique({
      where: { email: normalizedEmail },
    });

    if (!resetEntry) {
      throw new BadRequestException('Không tìm thấy yêu cầu đặt lại mật khẩu');
    }

    if (resetEntry.usedAt) {
      throw new BadRequestException('OTP đã được sử dụng');
    }

    if (new Date() > resetEntry.expiresAt) {
      throw new BadRequestException('OTP đã hết hạn');
    }

    const isOtpValid = await bcrypt.compare(dto.otp, resetEntry.otpHash);
    if (!isOtpValid) {
      const attempts = resetEntry.attempts + 1;
      await this.prisma.passwordResetOtp.update({
        where: { id: resetEntry.id },
        data: {
          attempts,
          usedAt: attempts >= 5 ? new Date() : null,
        },
      });
      if (attempts >= 5) {
        throw new BadRequestException(
          'Bạn đã nhập sai OTP quá số lần cho phép. Vui lòng yêu cầu mã mới.',
        );
      }
      throw new BadRequestException('OTP không đúng');
    }

    if (dto.password !== dto.confirmPassword) {
      throw new BadRequestException('Xác nhận mật khẩu không khớp');
    }

    const hashedPassword = await bcrypt.hash(dto.password, 10);
    const claimedAt = new Date();
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.passwordResetOtp.updateMany({
        where: {
          id: resetEntry.id,
          usedAt: null,
          expiresAt: { gt: claimedAt },
          attempts: { lt: 5 },
        },
        data: { usedAt: claimedAt },
      });
      if (claimed.count !== 1) {
        throw new BadRequestException('OTP không còn hiệu lực');
      }

      const updatedUser = await tx.user.update({
        where: { email: normalizedEmail },
        data: { password: hashedPassword },
        select: { id: true },
      });
      await tx.refreshSession.updateMany({
        where: { userId: updatedUser.id, revokedAt: null },
        data: { revokedAt: claimedAt },
      });
    });

    return {
      message: 'Đặt lại mật khẩu thành công. Vui lòng đăng nhập lại.',
    };
  }

  async refreshToken(refreshToken: string) {
    try {
      const payload = await this.jwtService.verifyAsync<{
        sub: string;
        email: string;
        role: string;
        jti: string;
        type: string;
      }>(refreshToken, {
        secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
      });

      if (payload.type !== 'refresh' || !payload.jti) {
        throw new UnauthorizedException('Refresh token không hợp lệ');
      }

      const session = await this.prisma.refreshSession.findUnique({
        where: { id: payload.jti },
      });
      if (
        !session ||
        session.userId !== payload.sub ||
        session.revokedAt ||
        session.expiresAt <= new Date()
      ) {
        throw new UnauthorizedException('Phiên đăng nhập không còn hiệu lực');
      }

      const user = await this.usersService.findById(payload.sub);
      if (!user || user.deletedAt) {
        throw new UnauthorizedException('User không tồn tại');
      }
      if (!user.isActive) {
        throw new UnauthorizedException('Tài khoản của bạn đã bị khóa');
      }
      if (user.deletionScheduledAt) {
        throw new UnauthorizedException('Tài khoản đang chờ xoá');
      }

      const tokens = await this.generateTokens(
        {
          sub: user.id,
          email: user.email,
          role: user.role,
        },
        session.id,
      );

      return tokens;
    } catch {
      throw new UnauthorizedException(
        'Refresh token không hợp lệ hoặc đã hết hạn',
      );
    }
  }

  async logout(refreshToken?: string) {
    if (refreshToken) {
      try {
        const payload = await this.jwtService.verifyAsync<{
          sub: string;
          jti: string;
          type: string;
        }>(refreshToken, {
          secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
          ignoreExpiration: true,
        });
        if (payload.type === 'refresh' && payload.jti) {
          await this.prisma.refreshSession.updateMany({
            where: {
              id: payload.jti,
              userId: payload.sub,
              revokedAt: null,
            },
            data: { revokedAt: new Date() },
          });
        }
      } catch {
        // Logout is idempotent and must not reveal token details.
      }
    }
    return { message: 'Đăng xuất thành công' };
  }

  private generateOtp() {
    return randomInt(100000, 1000000).toString();
  }

  /**
   * Xác thực invite token và trả về thông tin lời mời (trang trại hoặc đồng quản lý).
   * Frontend gọi trước khi hiển thị trang đăng nhập / đăng ký.
   * `farmName` là tên nơi được mời vào (trang trại hoặc tổ chức) để giao diện cũ dùng chung.
   */
  async verifyInviteToken(token: string) {
    let payload: InvitePayload;
    try {
      payload = await this.verifyInvite(token);
    } catch {
      return { valid: false, reason: 'Token không hợp lệ hoặc đã hết hạn' };
    }

    if (payload.type === 'workspace_invite') {
      const [workspace, inviter] = await Promise.all([
        this.prisma.workspace.findUnique({
          where: { id: payload.workspaceId },
          select: { id: true, name: true, status: true },
        }),
        payload.invitedById
          ? this.prisma.user.findUnique({
              where: { id: payload.invitedById },
              select: { fullName: true },
            })
          : null,
      ]);
      if (!workspace || workspace.status !== 'ACTIVE') {
        return { valid: false, reason: 'Tổ chức không tồn tại hoặc đã ngừng' };
      }
      return {
        valid: true,
        kind: 'workspace' as const,
        email: payload.email,
        workspaceId: workspace.id,
        farmName: workspace.name,
        managerName: inviter?.fullName ?? 'Quản lý trang trại',
        role: payload.role,
      };
    }

    const farm = await this.prisma.farm.findUnique({
      where: { id: payload.farmId },
      select: { id: true, name: true, owner: { select: { fullName: true } } },
    });
    if (!farm) {
      return { valid: false, reason: 'Trang trại không tồn tại' };
    }
    return {
      valid: true,
      kind: 'farm' as const,
      email: payload.email,
      farmId: payload.farmId,
      farmName: farm.name,
      managerName: farm.owner?.fullName ?? 'Quản lý trang trại',
      role: payload.role,
    };
  }

  /**
   * Chấp nhận lời mời bằng inviteToken khi đã đăng nhập.
   * - Lời mời trang trại: Quản lý bị từ chối; FARMER ↔ TECHNICIAN đổi theo lời mời.
   * - Lời mời đồng quản lý: chỉ tài khoản Quản lý trang trại.
   */
  async acceptInviteToken(token: string, authenticatedUserId: string) {
    const invite = await this.verifyInvite(token);

    const user = await this.usersService.findById(authenticatedUserId);
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Tài khoản không hợp lệ hoặc đã bị khóa');
    }
    if (user.email.toLowerCase() !== invite.email.toLowerCase()) {
      throw new BadRequestException(
        `Lời mời này chỉ dành cho tài khoản ${invite.email}`,
      );
    }

    const { user: activeUser, joinedFarm } = await this.joinByInvite(
      user,
      invite,
      { requireFarm: true },
    );
    const target = joinedFarm!;

    return {
      success: true,
      farm: target,
      role: invite.role,
      user: activeUser,
      message:
        target.kind === 'workspace'
          ? invite.role === Role.FARM_MANAGER
            ? `Bạn đã trở thành đồng quản lý của "${target.name}".`
            : `Bạn đã vào tổ chức "${target.name}".`
          : `Đã gia nhập trang trại "${target.name}" thành công với vai trò ${invite.role === 'TECHNICIAN' ? 'Kỹ thuật viên' : 'Nông dân'}.`,
    };
  }

  // ─── Tài khoản đang chờ xoá ──────────────────────────────────────────────────

  /**
   * Tài khoản đã gửi yêu cầu xoá thì không đăng nhập được; trả 403 kèm `restoreToken`
   * ngắn hạn để frontend hỏi người dùng có muốn khôi phục không.
   */
  private async assertNotPendingDeletion(user: {
    id: string;
    deletionScheduledAt?: Date | null;
  }) {
    if (!user.deletionScheduledAt) return;
    const restoreToken = await this.jwtService.signAsync(
      { sub: user.id, type: 'account_restore' },
      {
        secret: this.configService.get<string>('JWT_SECRET'),
        expiresIn: '15m',
      },
    );
    const deadline = user.deletionScheduledAt.toLocaleDateString('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
    });
    throw new ForbiddenException({
      statusCode: 403,
      code: 'ACCOUNT_PENDING_DELETION',
      message: `Tài khoản này đang chờ xoá vĩnh viễn vào ngày ${deadline}.`,
      scheduledAt: user.deletionScheduledAt,
      restoreToken,
    });
  }

  /** Khôi phục tài khoản đang chờ xoá rồi đăng nhập luôn. */
  async restoreAccount(restoreToken: string) {
    let payload: { sub: string; type: string };
    try {
      payload = await this.jwtService.verifyAsync(restoreToken, {
        secret: this.configService.get<string>('JWT_SECRET'),
      });
    } catch {
      throw new BadRequestException(
        'Phiên khôi phục đã hết hạn. Vui lòng đăng nhập lại.',
      );
    }
    if (payload?.type !== 'account_restore' || !payload.sub) {
      throw new BadRequestException('Phiên khôi phục không hợp lệ');
    }

    const user = await this.usersService.findById(payload.sub);
    if (!user || user.deletedAt) {
      throw new BadRequestException('Tài khoản đã bị xoá vĩnh viễn');
    }
    if (!user.isActive) {
      throw new UnauthorizedException('Tài khoản của bạn đã bị khóa');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { deletionRequestedAt: null, deletionScheduledAt: null },
    });

    const tokens = await this.generateTokens({
      sub: user.id,
      email: user.email,
      role: user.role,
    });
    return {
      user: { ...user, deletionScheduledAt: null },
      joinedFarm: null,
      restored: true,
      ...tokens,
    };
  }

  private async generateTokens(
    payload: {
      sub: string;
      email: string;
      role: string;
    },
    replacedSessionId?: string,
  ) {
    const sessionId = randomUUID();
    const refreshExpiresAt = new Date(
      Date.now() + this.getRefreshExpirationMs(),
    );
    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(payload, {
        secret: this.configService.get<string>('JWT_SECRET'),
        expiresIn: (this.configService.get<string>('JWT_ACCESS_EXPIRATION') ??
          '15m') as any,
      }),
      this.jwtService.signAsync(
        { ...payload, jti: sessionId, type: 'refresh' },
        {
          secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
          expiresIn: (this.configService.get<string>(
            'JWT_REFRESH_EXPIRATION',
          ) ?? '7d') as any,
        },
      ),
    ]);

    if (replacedSessionId) {
      await this.prisma.$transaction(async (tx) => {
        const revoked = await tx.refreshSession.updateMany({
          where: { id: replacedSessionId, revokedAt: null },
          data: { revokedAt: new Date(), replacedBy: sessionId },
        });
        if (revoked.count !== 1) {
          throw new UnauthorizedException('Phiên đăng nhập đã được sử dụng');
        }
        await tx.refreshSession.create({
          data: {
            id: sessionId,
            userId: payload.sub,
            expiresAt: refreshExpiresAt,
          },
        });
      });
    } else {
      await this.prisma.refreshSession.create({
        data: {
          id: sessionId,
          userId: payload.sub,
          expiresAt: refreshExpiresAt,
        },
      });
    }

    return {
      accessToken,
      refreshToken,
    };
  }

  private async ensureWorkspaceMembership(workspaceId: string, userId: string) {
    await this.prisma.workspaceMember.upsert({
      where: { workspaceId_userId: { workspaceId, userId } },
      create: { workspaceId, userId, role: WorkspaceRole.MEMBER },
      update: { isActive: true },
    });
  }

  private getRefreshExpirationMs() {
    const value =
      this.configService.get<string>('JWT_REFRESH_EXPIRATION') ?? '7d';
    const match = /^(\d+)([smhd])$/.exec(value.trim());
    if (!match) return 7 * 24 * 60 * 60 * 1000;

    const amount = Number(match[1]);
    const multipliers = {
      s: 1000,
      m: 60 * 1000,
      h: 60 * 60 * 1000,
      d: 24 * 60 * 60 * 1000,
    };
    return amount * multipliers[match[2] as keyof typeof multipliers];
  }
}
