import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { NotificationLevel, Role, WorkspaceRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { NotificationsGateway } from '../notifications/notifications.gateway.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { EmailService } from '../email/email.service.js';
import { findFarmManagerIds } from '../farm-access/farm-access.service.js';

/** Số ngày chờ trước khi tài khoản bị ẩn danh hoá vĩnh viễn. */
export const ACCOUNT_DELETION_GRACE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const PURGE_INTERVAL_MS = 6 * 60 * 60 * 1000;
const PURGE_FIRST_RUN_DELAY_MS = 2 * 60 * 1000;

type Candidate = { id: string; fullName: string; email: string };

export interface DeletionBlockers {
  /**
   * Tổ chức mà bạn là NGƯỜI TẠO và còn đồng quản lý khác — phải nhượng quyền người tạo
   * cho một trong các đồng quản lý trước. (Đồng quản lý được bổ nhiệm, Nông dân, Kỹ thuật
   * viên không phải nhượng gì.)
   */
  founderWorkspaces: Array<{
    id: string;
    name: string;
    candidates: Candidate[];
  }>;
  /**
   * Tổ chức mà bạn là đồng quản lý DUY NHẤT và vẫn còn trang trại hoặc thành viên khác —
   * phải thêm một đồng quản lý khác trước (hoặc xoá trang trại / thành viên).
   */
  soleManagerWorkspaces: Array<{
    id: string;
    name: string;
    farmCount: number;
    memberCount: number;
  }>;
  /** Là Quản trị viên hệ thống cuối cùng. */
  lastAdmin: boolean;
}

/** Điều kiện "người dùng còn dùng được" — chưa yêu cầu xoá, chưa bị xoá. */
const NOT_PENDING_DELETION = { deletionScheduledAt: null, deletedAt: null };

@Injectable()
export class AccountDeletionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AccountDeletionService.name);
  private timers: ReturnType<typeof setTimeout>[] = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: NotificationsGateway,
    private readonly emailService: EmailService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    const run = () => {
      void this.purgeDueAccounts().catch((err) =>
        this.logger.warn(
          `Xoá tài khoản đến hạn thất bại: ${err?.message ?? err}`,
        ),
      );
    };
    const first = setTimeout(run, PURGE_FIRST_RUN_DELAY_MS);
    const repeat = setInterval(run, PURGE_INTERVAL_MS);
    first.unref?.();
    repeat.unref?.();
    this.timers = [first, repeat];
  }

  onModuleDestroy() {
    this.timers.forEach((t) => clearTimeout(t));
    this.timers = [];
  }

  // ─── Kiểm tra điều kiện ────────────────────────────────────────────────────

  async getBlockers(userId: string, role: Role): Promise<DeletionBlockers> {
    const [membershipRows, otherAdmins] = await Promise.all([
      role === Role.FARM_MANAGER
        ? this.prisma.workspaceMember.findMany({
            where: { userId, isActive: true },
            select: {
              role: true,
              workspace: {
                select: {
                  id: true,
                  name: true,
                  _count: {
                    select: {
                      farms: { where: { deletedAt: null } },
                      members: { where: { isActive: true } },
                    },
                  },
                },
              },
            },
          })
        : Promise.resolve(null),
      role === Role.ADMIN
        ? this.prisma.user.count({
            where: {
              id: { not: userId },
              role: Role.ADMIN,
              isActive: true,
              ...NOT_PENDING_DELETION,
            },
          })
        : Promise.resolve(1),
    ]);

    const memberships = membershipRows ?? [];
    const workspaces = memberships.map((m) => m.workspace);
    const others = await this.findOtherCoManagers(
      workspaces.map((w) => w.id),
      userId,
    );

    return {
      founderWorkspaces: memberships
        .filter(
          (m) => m.role === WorkspaceRole.OWNER && others.has(m.workspace.id),
        )
        .map((m) => ({
          id: m.workspace.id,
          name: m.workspace.name,
          candidates: others.get(m.workspace.id) ?? [],
        })),
      soleManagerWorkspaces: workspaces
        .filter(
          (w) =>
            !others.has(w.id) &&
            // Tổ chức trống (không trang trại, chỉ còn mình) thì không cần bàn giao
            (w._count.farms > 0 || w._count.members > 1),
        )
        .map((w) => ({
          id: w.id,
          name: w.name,
          farmCount: w._count.farms,
          memberCount: w._count.members,
        })),
      lastAdmin: otherAdmins === 0,
    };
  }

  /** workspaceId → các đồng quản lý khác còn hoạt động (theo thứ tự tham gia). */
  private async findOtherCoManagers(
    workspaceIds: string[],
    excludeUserId: string,
  ) {
    const map = new Map<string, Candidate[]>();
    if (workspaceIds.length === 0) return map;
    const members = await this.prisma.workspaceMember.findMany({
      where: {
        workspaceId: { in: workspaceIds },
        isActive: true,
        userId: { not: excludeUserId },
        user: {
          role: Role.FARM_MANAGER,
          isActive: true,
          ...NOT_PENDING_DELETION,
        },
      },
      select: {
        workspaceId: true,
        user: { select: { id: true, fullName: true, email: true } },
      },
      orderBy: { joinedAt: 'asc' },
    });
    for (const m of members) {
      const list = map.get(m.workspaceId) ?? [];
      list.push(m.user);
      map.set(m.workspaceId, list);
    }
    return map;
  }

  /**
   * Trang trại do người này tạo (ownerId) được chuyển cho một đồng quản lý khác cùng tổ
   * chức, để thông báo và nhóm chat không trỏ vào tài khoản sắp bị xoá.
   */
  private async reassignCreatedFarms(
    tx: Pick<PrismaService, 'farm'>,
    userId: string,
  ) {
    const farms = await tx.farm.findMany({
      where: { ownerId: userId, deletedAt: null },
      select: { id: true, workspaceId: true },
    });
    if (!farms.length) return;
    const others = await this.findOtherCoManagers(
      Array.from(new Set(farms.map((f) => f.workspaceId))),
      userId,
    );
    for (const [workspaceId, ids] of others) {
      await tx.farm.updateMany({
        where: { ownerId: userId, workspaceId, deletedAt: null },
        data: { ownerId: ids[0].id },
      });
    }
  }

  private hasBlockers(b: DeletionBlockers) {
    return (
      b.founderWorkspaces.length > 0 ||
      b.soleManagerWorkspaces.length > 0 ||
      b.lastAdmin
    );
  }

  async getDeletionStatus(userId: string) {
    const user = await this.getActiveUser(userId);
    const blockers = await this.getBlockers(user.id, user.role);
    return {
      canDelete: !this.hasBlockers(blockers),
      blockers,
      graceDays: ACCOUNT_DELETION_GRACE_DAYS,
      // Tài khoản Google chưa đặt mật khẩu → xác nhận bằng cách gõ lại email
      confirmMethod: user.password ? ('PASSWORD' as const) : ('EMAIL' as const),
      email: user.email,
    };
  }

  private async getActiveUser(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        password: true,
        isActive: true,
        deletionScheduledAt: true,
        deletedAt: true,
      },
    });
    if (!user || user.deletedAt)
      throw new NotFoundException('Người dùng không tồn tại');
    if (!user.isActive)
      throw new UnauthorizedException('Tài khoản của bạn đã bị khóa');
    return user;
  }

  // ─── Gửi yêu cầu xoá ───────────────────────────────────────────────────────

  async requestDeletion(
    userId: string,
    confirm: { password?: string; confirmEmail?: string },
  ) {
    const user = await this.getActiveUser(userId);
    if (user.deletionScheduledAt) {
      throw new BadRequestException(
        'Tài khoản đã có yêu cầu xoá đang chờ xử lý',
      );
    }

    if (user.password) {
      const ok =
        !!confirm.password &&
        (await bcrypt.compare(confirm.password, user.password));
      if (!ok) throw new BadRequestException('Mật khẩu xác nhận không đúng');
    } else if (
      (confirm.confirmEmail ?? '').trim().toLowerCase() !==
      user.email.toLowerCase()
    ) {
      throw new BadRequestException('Email xác nhận không khớp với tài khoản');
    }

    const blockers = await this.getBlockers(user.id, user.role);
    if (this.hasBlockers(blockers)) {
      throw new BadRequestException({
        message: this.describeBlockers(blockers),
        code: 'ACCOUNT_DELETION_BLOCKED',
        blockers,
      });
    }

    const now = new Date();
    const scheduledAt = new Date(
      now.getTime() + ACCOUNT_DELETION_GRACE_DAYS * DAY_MS,
    );

    const releasedIncidents = await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { deletionRequestedAt: now, deletionScheduledAt: scheduledAt },
      });
      // Đăng xuất khỏi mọi thiết bị + ngừng nhận push trong thời gian chờ
      await tx.refreshSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.devicePushToken.deleteMany({ where: { userId: user.id } });
      await this.reassignCreatedFarms(tx, user.id);

      // Sự cố đang được giao không thể chờ 30 ngày → trả về chưa phân công
      const incidents = await tx.incident.findMany({
        where: { assignedToId: user.id, status: { not: 'RESOLVED' } },
        select: {
          id: true,
          title: true,
          crop: { select: { pond: { select: { farmId: true } } } },
        },
      });
      if (incidents.length > 0) {
        await tx.incident.updateMany({
          where: { id: { in: incidents.map((i) => i.id) } },
          data: { assignedToId: null },
        });
      }
      return incidents;
    });

    this.gateway.disconnectUser(user.id);
    void this.notifyManagersAboutReleasedIncidents(
      user.fullName,
      releasedIncidents,
    );
    void this.emailService.sendAccountDeletionScheduled({
      toEmail: user.email,
      toName: user.fullName,
      scheduledAt,
      graceDays: ACCOUNT_DELETION_GRACE_DAYS,
    });

    return {
      message: `Tài khoản sẽ bị xoá vĩnh viễn sau ${ACCOUNT_DELETION_GRACE_DAYS} ngày. Đăng nhập lại trước thời hạn để khôi phục.`,
      scheduledAt,
    };
  }

  private describeBlockers(b: DeletionBlockers) {
    const parts: string[] = [];
    if (b.founderWorkspaces.length) {
      parts.push(
        `Bạn là người tạo ${b.founderWorkspaces.map((w) => `"${w.name}"`).join(', ')}. Hãy nhượng quyền người tạo cho một đồng quản lý trước khi xoá tài khoản.`,
      );
    }
    if (b.soleManagerWorkspaces.length) {
      parts.push(
        `Bạn là đồng quản lý duy nhất của ${b.soleManagerWorkspaces.map((w) => `"${w.name}"`).join(', ')}. Hãy thêm một đồng quản lý khác trước khi xoá tài khoản.`,
      );
    }
    if (b.lastAdmin) {
      parts.push('Bạn là Quản trị viên cuối cùng của hệ thống.');
    }
    return parts.join(' ');
  }

  private async notifyManagersAboutReleasedIncidents(
    staffName: string,
    incidents: Array<{
      id: string;
      title: string;
      crop: { pond: { farmId: string } };
    }>,
  ) {
    if (!this.notifications || incidents.length === 0) return;
    try {
      for (const incident of incidents) {
        const managerIds = await findFarmManagerIds(
          this.prisma,
          incident.crop.pond.farmId,
        );
        for (const managerId of managerIds) {
          await this.notifications.createSupportNotification(
            managerId,
            'Sự cố cần phân công lại',
            `${staffName} đã yêu cầu xoá tài khoản. Sự cố "${incident.title}" đã được trả về trạng thái chưa phân công, vui lòng phân công người khác.`,
            NotificationLevel.WARNING,
          );
        }
      }
    } catch (err) {
      this.logger.warn(`Không gửi được thông báo phân công lại sự cố: ${err}`);
    }
  }

  // ─── Huỷ yêu cầu xoá (khôi phục) ───────────────────────────────────────────

  async cancelDeletion(userId: string) {
    const result = await this.prisma.user.updateMany({
      where: {
        id: userId,
        deletedAt: null,
        deletionScheduledAt: { not: null },
      },
      data: { deletionRequestedAt: null, deletionScheduledAt: null },
    });
    if (result.count === 0) {
      throw new BadRequestException(
        'Tài khoản không có yêu cầu xoá nào đang chờ',
      );
    }
  }

  // ─── Xoá vĩnh viễn khi hết hạn ─────────────────────────────────────────────

  async purgeDueAccounts(now = new Date()) {
    const due = await this.prisma.user.findMany({
      where: { deletedAt: null, deletionScheduledAt: { lte: now } },
      select: { id: true, email: true, fullName: true, role: true },
      take: 100,
    });

    let purged = 0;
    for (const user of due) {
      try {
        // Kiểm tra lại: trong thời gian chờ các đồng quản lý khác có thể đã rời tổ chức
        const blockers = await this.getBlockers(user.id, user.role);
        if (this.hasBlockers(blockers)) {
          this.logger.warn(
            `Bỏ qua xoá tài khoản ${user.id}: ${this.describeBlockers(blockers)}`,
          );
          continue;
        }
        await this.anonymize(user.id, now);
        purged += 1;
        void this.emailService.sendAccountDeleted({
          toEmail: user.email,
          toName: user.fullName,
        });
      } catch (err) {
        this.logger.warn(`Xoá tài khoản ${user.id} thất bại: ${err}`);
      }
    }
    if (purged > 0)
      this.logger.log(`Đã xoá vĩnh viễn ${purged} tài khoản đến hạn`);
    return purged;
  }

  /**
   * Xoá vĩnh viễn: giữ dòng user + họ tên để lịch sử trang trại (cho ăn, đo nước, sức
   * khoẻ tôm, sự cố…) vẫn đứng tên người đã làm; gỡ thông tin liên hệ, đăng nhập và mọi
   * quyền nghiệp vụ (trang trại, tổ chức, nhóm chat), giải phóng email để đăng ký lại.
   */
  private async anonymize(userId: string, now: Date) {
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: {
          // Giải phóng email để đăng ký lại; GIỮ họ tên để nhật ký cũ (cho ăn, đo
          // nước, sự cố…) vẫn hiển thị đúng người đã làm.
          email: `deleted+${userId}@deleted.ssfm.local`,
          phone: null,
          address: null,
          avatarUrl: null,
          password: null,
          googleId: null,
          isActive: false,
          deletedAt: now,
        },
      });
      await tx.refreshSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.devicePushToken.deleteMany({ where: { userId } });
      await this.reassignCreatedFarms(tx, userId);
      await tx.notification.deleteMany({ where: { userId } });
      await tx.chatGroupMember.deleteMany({ where: { userId } });
      await tx.farmStaff.updateMany({
        where: { userId, isActive: true },
        data: { isActive: false },
      });
      await tx.workspaceMember.updateMany({
        where: { userId, isActive: true },
        data: { isActive: false },
      });
    });
    this.gateway.disconnectUser(userId);
  }
}
