import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Role, WorkspaceRole, WorkspaceStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { EmailService } from '../email/email.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { ChatGroupsService } from '../chat-groups/chat-groups.service.js';
import {
  WORKSPACE_INVITE_EXPIRES_IN,
  type WorkspaceInviteRole as InviteRole,
  type WorkspaceInvitePayload,
} from '../auth/invite.types.js';
import { AddWorkspaceMemberDto } from './dto/add-workspace-member.dto.js';
import { CreateWorkspaceDto } from './dto/create-workspace.dto.js';
import { UpdateWorkspaceMemberDto } from './dto/update-workspace-member.dto.js';
import {
  STAFF_CANNOT_CO_MANAGE,
  coManagerWhere,
  joinWorkspaceAsCoManager,
  joinWorkspaceAsStaff,
} from './co-manager.js';

const ROLE_LABEL: Partial<Record<Role, string>> = {
  [Role.FARM_MANAGER]: 'Quản lý trang trại',
  [Role.FARMER]: 'Nông dân',
  [Role.TECHNICIAN]: 'Kỹ thuật viên',
};

/**
 * Workspace (tổ chức) chỉ có một cấp quản lý: ĐỒNG QUẢN LÝ — mọi tài khoản Quản lý trang
 * trại đang hoạt động trong workspace, ngang quyền nhau. Nông dân / Kỹ thuật viên là
 * nhân sự, vào workspace qua lời mời trang trại.
 */
@Injectable()
export class WorkspacesService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly jwtService?: JwtService,
    @Optional() private readonly configService?: ConfigService,
    @Optional() private readonly emailService?: EmailService,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly chatGroups?: ChatGroupsService,
  ) {}

  findAll(userId: string, role: string) {
    return this.prisma.workspace.findMany({
      where:
        role === Role.ADMIN
          ? undefined
          : { members: { some: { userId, isActive: true } } },
      include: {
        _count: {
          select: {
            members: { where: { isActive: true } },
            farms: { where: { deletedAt: null } },
            tickets: true,
          },
        },
        // Danh sách đồng quản lý (người tạo đứng đầu)
        members: {
          where: {
            isActive: true,
            user: { role: Role.FARM_MANAGER, isActive: true },
          },
          orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
          select: {
            role: true,
            user: { select: { id: true, fullName: true, email: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async create(dto: CreateWorkspaceDto, adminId: string) {
    const manager = await this.prisma.user.findUnique({
      where: { id: dto.ownerId },
      select: { id: true, role: true, isActive: true },
    });
    if (!manager || manager.role !== Role.FARM_MANAGER || !manager.isActive) {
      throw new BadRequestException(
        'Đồng quản lý đầu tiên phải là Quản lý trang trại đang hoạt động',
      );
    }
    const slug = this.createSlug(dto.name, manager.id);
    return this.prisma.$transaction(async (tx) => {
      const workspace = await tx.workspace.create({
        data: {
          name: dto.name.trim(),
          slug,
          createdById: adminId,
          // Đồng quản lý đầu tiên là NGƯỜI TẠO tổ chức (đánh dấu bằng vai trò OWNER)
          members: {
            create: { userId: manager.id, role: WorkspaceRole.OWNER },
          },
        },
        include: { _count: { select: { members: true, farms: true } } },
      });
      await tx.adminAuditLog.create({
        data: {
          actorId: adminId,
          action: 'WORKSPACE_CREATED',
          targetType: 'WORKSPACE',
          targetId: workspace.id,
          details: { name: workspace.name, firstManagerId: manager.id },
        },
      });
      return workspace;
    });
  }

  async getMembers(workspaceId: string, userId: string, role: string) {
    await this.assertCanManage(workspaceId, userId, role);
    return this.prisma.workspaceMember.findMany({
      where: { workspaceId },
      select: {
        id: true,
        role: true,
        isActive: true,
        joinedAt: true,
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            role: true,
            isActive: true,
          },
        },
      },
      orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
    });
  }

  /**
   * Thêm người vào tổ chức theo vai trò:
   * - Đồng quản lý (FARM_MANAGER): CHỈ người tạo tổ chức (hoặc Admin hệ thống) được thêm.
   * - Kỹ thuật viên / Nông dân: mọi đồng quản lý đều thêm được.
   * Email đã có tài khoản đúng vai trò → vào tổ chức ngay. Email chưa có tài khoản → gửi
   * lời mời qua Gmail; đăng nhập Google bằng email đó sẽ tạo tài khoản đúng vai trò và vào
   * tổ chức luôn. Vai trò của tài khoản có sẵn không bị đổi.
   */
  async addMember(
    workspaceId: string,
    dto: AddWorkspaceMemberDto,
    actorId: string,
    actorRole: string,
  ) {
    const { isFounder } = await this.assertCanManage(
      workspaceId,
      actorId,
      actorRole,
    );
    const role: InviteRole = dto.role ?? Role.FARM_MANAGER;
    if (role === Role.FARM_MANAGER && !isFounder)
      throw new ForbiddenException(
        'Chỉ người tạo tổ chức mới được thêm đồng quản lý. Bạn vẫn có thể thêm Kỹ thuật viên và Nông dân.',
      );
    const email = dto.email?.trim().toLowerCase();
    if (!dto.userId && !email)
      throw new BadRequestException('Vui lòng nhập email người cần thêm');

    const user = await this.prisma.user.findFirst({
      where: dto.userId
        ? { id: dto.userId }
        : { email: { equals: email, mode: 'insensitive' } },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        isActive: true,
        deletionScheduledAt: true,
        deletedAt: true,
      },
    });

    if (!user) {
      if (!email) throw new NotFoundException('Không tìm thấy người dùng');
      return this.inviteByEmail(workspaceId, email, role, actorId);
    }

    if (!user.isActive || user.deletionScheduledAt || user.deletedAt)
      throw new BadRequestException(
        'Tài khoản này đã bị khoá hoặc đang chờ xoá',
      );
    if (user.id === actorId)
      throw new BadRequestException('Bạn đã là thành viên của tổ chức này');
    if (user.role === Role.ADMIN)
      throw new BadRequestException(
        'Quản trị viên hệ thống không cần tham gia tổ chức',
      );
    if (role === Role.FARM_MANAGER && user.role !== Role.FARM_MANAGER)
      throw new BadRequestException(
        `Tài khoản ${user.email} là ${ROLE_LABEL[user.role] ?? user.role}. ${STAFF_CANNOT_CO_MANAGE}`,
      );
    if (role !== Role.FARM_MANAGER && user.role !== role)
      throw new BadRequestException(
        `Tài khoản ${user.email} là ${ROLE_LABEL[user.role] ?? user.role}, không phải ${ROLE_LABEL[role]}. Hãy chọn đúng vai trò.`,
      );

    const deps = {
      prisma: this.prisma,
      notifications: this.notifications,
      chatGroups: this.chatGroups,
    };
    const result =
      role === Role.FARM_MANAGER
        ? await joinWorkspaceAsCoManager(deps, workspaceId, user)
        : await joinWorkspaceAsStaff(deps, workspaceId, user);
    if (!result.joined)
      throw new BadRequestException(
        `${user.fullName || user.email} đã là thành viên của tổ chức này`,
      );

    await this.prisma.adminAuditLog.create({
      data: {
        actorId,
        action:
          role === Role.FARM_MANAGER
            ? 'WORKSPACE_CO_MANAGER_ADDED'
            : 'WORKSPACE_STAFF_ADDED',
        targetType: 'WORKSPACE_MEMBER',
        targetId: result.member.id,
        details: { workspaceId, userId: user.id, role },
      },
    });
    return {
      status: 'added' as const,
      email: user.email,
      message:
        role === Role.FARM_MANAGER
          ? `Đã thêm ${user.fullName || user.email} làm đồng quản lý.`
          : `Đã thêm ${user.fullName || user.email} (${ROLE_LABEL[role]}) vào tổ chức. Hãy phân công họ vào trang trại trong mục Quản lý Trang Trại.`,
    };
  }

  private async inviteByEmail(
    workspaceId: string,
    email: string,
    role: InviteRole,
    actorId: string,
  ) {
    if (!this.jwtService || !this.emailService)
      throw new BadRequestException('Chức năng gửi lời mời chưa được cấu hình');

    const [workspace, inviter] = await Promise.all([
      this.prisma.workspace.findUnique({
        where: { id: workspaceId },
        select: { id: true, name: true },
      }),
      this.prisma.user.findUnique({
        where: { id: actorId },
        select: { fullName: true, email: true },
      }),
    ]);
    if (!workspace) throw new NotFoundException('Không tìm thấy tổ chức');

    const inviteToken = await this.jwtService.signAsync(
      {
        type: 'workspace_invite',
        email,
        workspaceId,
        role,
        invitedById: actorId,
      } satisfies WorkspaceInvitePayload,
      {
        secret: this.configService?.get<string>('JWT_SECRET'),
        expiresIn: WORKSPACE_INVITE_EXPIRES_IN,
      },
    );
    const frontendUrl =
      this.configService?.get<string>('FRONTEND_URL') ??
      'http://localhost:5173';
    const sent = await this.emailService.sendWorkspaceInvitation({
      toEmail: email,
      workspaceName: workspace.name,
      inviterName: inviter?.fullName || inviter?.email || 'Quản lý trang trại',
      role,
      inviteLink: `${frontendUrl}/login?inviteToken=${encodeURIComponent(inviteToken)}`,
    });
    if (!sent)
      throw new BadRequestException(
        'Không gửi được email mời. Vui lòng kiểm tra cấu hình SMTP và thử lại.',
      );

    await this.prisma.adminAuditLog.create({
      data: {
        actorId,
        action: 'WORKSPACE_MEMBER_INVITED',
        targetType: 'WORKSPACE',
        targetId: workspaceId,
        details: { email, role },
      },
    });
    const label =
      role === Role.FARM_MANAGER ? 'đồng quản lý' : ROLE_LABEL[role];
    return {
      status: 'invited' as const,
      email,
      message: `Email ${email} chưa có tài khoản. Đã gửi lời mời qua Gmail; khi đăng nhập Google bằng email này, họ sẽ vào tổ chức ngay với vai trò ${label}.`,
    };
  }

  async updateMember(
    workspaceId: string,
    memberId: string,
    dto: UpdateWorkspaceMemberDto,
    actorId: string,
    actorRole: string,
  ) {
    const { isFounder } = await this.assertCanManage(
      workspaceId,
      actorId,
      actorRole,
    );
    const member = await this.prisma.workspaceMember.findFirst({
      where: { id: memberId, workspaceId },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
            role: true,
            isActive: true,
            deletionScheduledAt: true,
            deletedAt: true,
          },
        },
      },
    });
    if (!member) throw new NotFoundException('Không tìm thấy thành viên');
    if (member.userId === actorId)
      throw new BadRequestException(
        'Bạn không thể tự vô hiệu hoá chính mình. Hãy nhờ một đồng quản lý khác.',
      );
    if (member.isActive === dto.isActive) return member;
    const isCoManager = member.user.role === Role.FARM_MANAGER;

    // Người tạo tổ chức: không đồng quản lý nào vô hiệu hoá được (chỉ Admin hệ thống).
    if (
      member.role === WorkspaceRole.OWNER &&
      !dto.isActive &&
      actorRole !== Role.ADMIN
    )
      throw new ForbiddenException('Không thể vô hiệu hoá người tạo tổ chức.');
    // Đồng quản lý khác: chỉ người tạo (hoặc Admin hệ thống) mới vô hiệu hoá được.
    if (isCoManager && !dto.isActive && !isFounder)
      throw new ForbiddenException(
        'Chỉ người tạo tổ chức mới có quyền vô hiệu hoá đồng quản lý.',
      );

    if (dto.isActive && isCoManager && !isFounder)
      throw new ForbiddenException(
        'Chỉ người tạo tổ chức mới được kích hoạt lại đồng quản lý.',
      );

    if (dto.isActive) {
      // Kích hoạt lại
      if (
        !member.user.isActive ||
        member.user.deletionScheduledAt ||
        member.user.deletedAt
      )
        throw new BadRequestException(
          'Tài khoản này đã bị khoá hoặc đang chờ xoá',
        );
      if (isCoManager) {
        await joinWorkspaceAsCoManager(
          {
            prisma: this.prisma,
            notifications: this.notifications,
            chatGroups: this.chatGroups,
          },
          workspaceId,
          member.user,
        );
      } else {
        await this.prisma.workspaceMember.update({
          where: { id: member.id },
          data: { isActive: true },
        });
      }
      await this.audit(actorId, member, true);
      return { ...member, isActive: true };
    }

    // Vô hiệu hoá
    let farmReceiverId: string | null = null;
    if (isCoManager) {
      const others = await this.prisma.workspaceMember.findMany({
        where: coManagerWhere(workspaceId, member.userId),
        select: { userId: true },
        orderBy: { joinedAt: 'asc' },
      });
      if (!others.length)
        throw new BadRequestException(
          'Tổ chức phải còn ít nhất một đồng quản lý đang hoạt động',
        );
      // Trang trại do người này tạo được chuyển sang người thao tác (nếu là đồng quản lý)
      farmReceiverId =
        others.find((o) => o.userId === actorId)?.userId ?? others[0].userId;
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.workspaceMember.update({
        where: { id: member.id },
        data: { isActive: false },
      });
      if (farmReceiverId) {
        await tx.farm.updateMany({
          where: { workspaceId, ownerId: member.userId, deletedAt: null },
          data: { ownerId: farmReceiverId },
        });
      }
      // Rời tổ chức = rời mọi trang trại và nhóm chat của tổ chức
      await tx.farmStaff.updateMany({
        where: { userId: member.userId, farm: { workspaceId } },
        data: { isActive: false },
      });
      await tx.chatGroupMember.deleteMany({
        where: { userId: member.userId, group: { farm: { workspaceId } } },
      });
    });
    await this.audit(actorId, member, false);
    return { ...member, isActive: false };
  }

  private audit(
    actorId: string,
    member: { id: string; workspaceId: string; userId: string },
    toActive: boolean,
  ) {
    return this.prisma.adminAuditLog.create({
      data: {
        actorId,
        action: 'WORKSPACE_MEMBER_UPDATED',
        targetType: 'WORKSPACE_MEMBER',
        targetId: member.id,
        details: {
          workspaceId: member.workspaceId,
          userId: member.userId,
          toActive,
        },
      },
    });
  }

  /**
   * Nhượng quyền NGƯỜI TẠO tổ chức cho một đồng quản lý khác (vd. trước khi xoá tài
   * khoản). Chỉ người tạo hiện tại hoặc Admin hệ thống được làm.
   */
  async transferFounder(
    workspaceId: string,
    newFounderId: string,
    actorId: string,
    actorRole: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const founder = await tx.workspaceMember.findFirst({
        where: { workspaceId, role: WorkspaceRole.OWNER, isActive: true },
        select: { id: true, userId: true },
      });
      if (actorRole !== Role.ADMIN && founder?.userId !== actorId)
        throw new ForbiddenException(
          'Chỉ người tạo tổ chức mới được nhượng quyền người tạo',
        );
      if (founder?.userId === newFounderId)
        throw new BadRequestException('Người này đã là người tạo tổ chức');

      const target = await tx.workspaceMember.findFirst({
        where: { ...coManagerWhere(workspaceId), userId: newFounderId },
        select: { id: true, user: { select: { fullName: true } } },
      });
      if (!target)
        throw new BadRequestException(
          'Người nhận phải là đồng quản lý đang hoạt động của tổ chức',
        );

      // Hạ người tạo cũ trước (chỉ được có 1 OWNER đang hoạt động)
      if (founder)
        await tx.workspaceMember.update({
          where: { id: founder.id },
          data: { role: WorkspaceRole.MEMBER },
        });
      await tx.workspaceMember.update({
        where: { id: target.id },
        data: { role: WorkspaceRole.OWNER },
      });
      await tx.adminAuditLog.create({
        data: {
          actorId,
          action: 'WORKSPACE_FOUNDER_TRANSFERRED',
          targetType: 'WORKSPACE',
          targetId: workspaceId,
          details: {
            fromUserId: founder?.userId ?? null,
            toUserId: newFounderId,
          },
        },
      });
      return {
        message: `Đã nhượng quyền người tạo cho ${target.user.fullName}.`,
      };
    });
  }

  async updateStatus(
    workspaceId: string,
    status: WorkspaceStatus,
    adminId: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const workspace = await tx.workspace.findUnique({
        where: { id: workspaceId },
      });
      if (!workspace) throw new NotFoundException('Không tìm thấy workspace');
      const updated = await tx.workspace.update({
        where: { id: workspaceId },
        data: { status },
      });
      await tx.adminAuditLog.create({
        data: {
          actorId: adminId,
          action: 'WORKSPACE_STATUS_CHANGED',
          targetType: 'WORKSPACE',
          targetId: workspaceId,
          details: { from: workspace.status, to: status },
        },
      });
      return updated;
    });
  }

  /**
   * Quản trị viên hệ thống, hoặc đồng quản lý đang hoạt động của workspace đang hoạt động.
   * Trả về `isFounder`: người gọi có phải người tạo tổ chức (hoặc Admin hệ thống) không.
   */
  private async assertCanManage(
    workspaceId: string,
    userId: string,
    role: string,
  ): Promise<{ isFounder: boolean }> {
    if (role === Role.ADMIN) return { isFounder: true };
    const membership =
      role === Role.FARM_MANAGER
        ? await this.prisma.workspaceMember.findFirst({
            where: {
              workspaceId,
              userId,
              isActive: true,
              workspace: { status: WorkspaceStatus.ACTIVE },
            },
            select: { role: true },
          })
        : null;
    if (!membership)
      throw new ForbiddenException('Bạn không có quyền quản lý tổ chức này');
    return { isFounder: membership.role === WorkspaceRole.OWNER };
  }

  private createSlug(name: string, ownerId: string) {
    const base = name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60);
    return `${base || 'workspace'}-${ownerId.slice(0, 8)}-${Date.now()}`;
  }
}
