import { BadRequestException } from '@nestjs/common';
import { Role, WorkspaceRole, WorkspaceStatus } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import type { ChatGroupsService } from '../chat-groups/chat-groups.service.js';

export const STAFF_CANNOT_CO_MANAGE =
  'Nông dân và Kỹ thuật viên không thể trở thành đồng quản lý. Chỉ tài khoản Quản lý trang trại mới được thêm.';

export interface CoManagerDeps {
  prisma: PrismaService;
  notifications?: NotificationsService;
  chatGroups?: ChatGroupsService;
}

/**
 * Đồng quản lý = thành viên đang hoạt động của workspace có vai trò hệ thống FARM_MANAGER.
 * Mọi đồng quản lý ngang quyền nhau (không còn chủ sở hữu / quản trị tổ chức).
 */
export function coManagerWhere(workspaceId: string, excludeUserId?: string) {
  return {
    workspaceId,
    isActive: true,
    ...(excludeUserId ? { userId: { not: excludeUserId } } : {}),
    user: {
      role: Role.FARM_MANAGER,
      isActive: true,
      deletionScheduledAt: null,
      deletedAt: null,
    },
  };
}

const STAFF_LABEL: Partial<Record<Role, string>> = {
  [Role.FARMER]: 'Nông dân',
  [Role.TECHNICIAN]: 'Kỹ thuật viên',
};

/**
 * Đưa Nông dân / Kỹ thuật viên vào workspace làm nhân sự (thành viên thường). Muốn vào
 * trang trại cụ thể thì đồng quản lý phân công thêm ở mục Quản lý Trang Trại.
 */
export async function joinWorkspaceAsStaff(
  deps: CoManagerDeps,
  workspaceId: string,
  user: { id: string; email: string; fullName: string | null; role: Role },
) {
  if (user.role !== Role.FARMER && user.role !== Role.TECHNICIAN)
    throw new BadRequestException(
      'Chỉ tài khoản Nông dân hoặc Kỹ thuật viên mới được thêm làm nhân sự',
    );

  const { prisma } = deps;
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { id: true, name: true, status: true },
  });
  if (!workspace || workspace.status !== WorkspaceStatus.ACTIVE)
    throw new BadRequestException(
      'Tổ chức không tồn tại hoặc đã ngừng hoạt động',
    );

  const existing = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: user.id } },
    select: { id: true, isActive: true },
  });
  if (existing?.isActive) return { workspace, joined: false as const };

  const member = existing
    ? await prisma.workspaceMember.update({
        where: { id: existing.id },
        data: { isActive: true },
      })
    : await prisma.workspaceMember.create({
        data: {
          workspaceId,
          userId: user.id,
          role: WorkspaceRole.MEMBER,
          isActive: true,
        },
      });

  try {
    if (deps.notifications) {
      const notifications = deps.notifications;
      const managers = await prisma.workspaceMember.findMany({
        where: coManagerWhere(workspaceId),
        select: { userId: true },
      });
      const label = STAFF_LABEL[user.role] ?? user.role;
      await Promise.all([
        notifications.createSupportNotification(
          user.id,
          `Gia nhập tổ chức ${workspace.name}`,
          `Bạn đã được thêm vào "${workspace.name}" với vai trò ${label}. Quản lý sẽ phân công bạn vào trang trại.`,
        ),
        ...managers.map((m) =>
          notifications.createSupportNotification(
            m.userId,
            'Nhân sự mới trong tổ chức',
            `${user.fullName || user.email} (${label}) đã vào "${workspace.name}". Hãy phân công vào trang trại.`,
          ),
        ),
      ]);
    }
  } catch {
    // thông báo là phụ
  }

  return { workspace, member, joined: true as const };
}

/**
 * Đưa một tài khoản Quản lý trang trại vào workspace làm đồng quản lý (dùng chung cho
 * thêm trực tiếp, chấp nhận lời mời qua email và kích hoạt lại).
 * Trả về `joined: false` nếu người này đã là đồng quản lý đang hoạt động.
 */
export async function joinWorkspaceAsCoManager(
  deps: CoManagerDeps,
  workspaceId: string,
  user: { id: string; email: string; fullName: string | null; role: Role },
) {
  if (user.role !== Role.FARM_MANAGER)
    throw new BadRequestException(STAFF_CANNOT_CO_MANAGE);

  const { prisma } = deps;
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { id: true, name: true, status: true },
  });
  if (!workspace || workspace.status !== WorkspaceStatus.ACTIVE)
    throw new BadRequestException(
      'Tổ chức không tồn tại hoặc đã ngừng hoạt động',
    );

  const existing = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: user.id } },
    select: { id: true, isActive: true },
  });
  if (existing?.isActive) return { workspace, joined: false as const };

  const member = existing
    ? await prisma.workspaceMember.update({
        where: { id: existing.id },
        // Giữ nguyên vai trò cũ: người tạo (OWNER) kích hoạt lại vẫn là người tạo
        data: { isActive: true },
      })
    : await prisma.workspaceMember.create({
        data: {
          workspaceId,
          userId: user.id,
          role: WorkspaceRole.MEMBER,
          isActive: true,
        },
      });

  const displayName = user.fullName || user.email;

  // Nhóm chat và thông báo là phụ: lỗi ở đây không được làm hỏng việc tham gia
  try {
    if (deps.chatGroups) {
      const farms = await prisma.farm.findMany({
        where: { workspaceId, deletedAt: null },
        select: { id: true },
      });
      for (const farm of farms) {
        await deps.chatGroups
          .addMemberToFarmChatGroup(
            farm.id,
            user.id,
            Role.FARM_MANAGER,
            displayName,
          )
          .catch(() => undefined);
      }
    }

    if (deps.notifications) {
      const notifications = deps.notifications;
      const others = await prisma.workspaceMember.findMany({
        where: coManagerWhere(workspaceId, user.id),
        select: { userId: true },
      });
      await Promise.all([
        notifications.createSupportNotification(
          user.id,
          `Gia nhập tổ chức ${workspace.name}`,
          `Bạn đã trở thành đồng quản lý của "${workspace.name}" và có thể quản lý mọi trang trại trong tổ chức.`,
        ),
        ...others.map((o) =>
          notifications.createSupportNotification(
            o.userId,
            'Đồng quản lý mới',
            `${displayName} đã trở thành đồng quản lý của "${workspace.name}".`,
          ),
        ),
      ]);
    }
  } catch {
    // bỏ qua
  }

  return { workspace, member, joined: true as const };
}
