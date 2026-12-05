import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { getActiveWorkspaceId } from '../../common/workspace-context.js';

export interface AuthUser {
  userId: string;
  role: string;
}

/**
 * Mọi Quản lý của một trang trại: chủ trang trại + mọi FARM_MANAGER đang hoạt động trong
 * workspace của trang trại (các Manager cùng workspace quản lý chung). Dùng để gửi thông báo.
 */
export async function findFarmManagerIds(
  prisma: PrismaService,
  farmId: string,
): Promise<string[]> {
  const farm = await prisma.farm.findUnique({
    where: { id: farmId },
    select: { ownerId: true, workspaceId: true },
  });
  if (!farm) return [];
  const ids = new Set<string>();
  if (farm.ownerId) ids.add(farm.ownerId);
  if (farm.workspaceId) {
    const members = await prisma.workspaceMember.findMany({
      where: {
        workspaceId: farm.workspaceId,
        isActive: true,
        workspace: { status: 'ACTIVE' },
        user: { role: 'FARM_MANAGER', isActive: true },
      },
      select: { userId: true },
    });
    members.forEach((m) => ids.add(m.userId));
  }
  return Array.from(ids);
}

@Injectable()
export class FarmAccessService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Xác thực `workspaceId` đang chọn (từ tham số hoặc header `X-Workspace-Id`).
   * Chỉ áp dụng nếu user thực sự là thành viên đang hoạt động của workspace ACTIVE đó;
   * nếu id cũ/không thuộc user thì bỏ qua để tránh trả danh sách rỗng ngoài ý muốn.
   */
  async resolveEffectiveWorkspaceId(
    user: AuthUser,
    explicitWorkspaceId?: string,
  ): Promise<string | undefined> {
    if (user.role === 'ADMIN') {
      return explicitWorkspaceId || undefined;
    }
    const candidateId = explicitWorkspaceId || getActiveWorkspaceId();
    if (!candidateId) return undefined;
    if (!this.prisma.workspaceMember?.findFirst) return candidateId;

    const membership = await this.prisma.workspaceMember.findFirst({
      where: {
        workspaceId: candidateId,
        userId: user.userId,
        isActive: true,
        workspace: { status: 'ACTIVE' },
      },
      select: { workspaceId: true },
    });
    return membership?.workspaceId;
  }

  async getAccessibleFarmIds(
    user: AuthUser,
    options?: { ignoreWorkspaceContext?: boolean },
  ) {
    if (user.role === 'ADMIN') return undefined;

    const effectiveWorkspaceId = options?.ignoreWorkspaceContext
      ? undefined
      : await this.resolveEffectiveWorkspaceId(user);

    // Quản lý trang trại: mọi trang trại thuộc workspace mà họ là thành viên đang hoạt động
    // (các Manager cùng workspace quản lý chung, không chỉ trang trại do mình tạo).
    const ownedFarmIds =
      user.role === 'FARM_MANAGER'
        ? (
            await this.prisma.farm.findMany({
              where: {
                ...this.managerFarmWhere(user.userId),
                ...(effectiveWorkspaceId
                  ? { workspaceId: effectiveWorkspaceId }
                  : {}),
              },
              select: { id: true },
            })
          ).map((farm) => farm.id)
        : [];

    const assignedFarmIds =
      user.role === 'FARMER' || user.role === 'TECHNICIAN'
        ? (
            await this.prisma.farmStaff.findMany({
              where: {
                userId: user.userId,
                isActive: true,
                farm: {
                  deletedAt: null,
                  ...(effectiveWorkspaceId
                    ? { workspaceId: effectiveWorkspaceId }
                    : {}),
                  workspace: {
                    status: 'ACTIVE',
                    members: {
                      some: { userId: user.userId, isActive: true },
                    },
                  },
                },
              },
              select: { farmId: true },
            })
          ).map((staff) => staff.farmId)
        : [];

    return Array.from(new Set([...ownedFarmIds, ...assignedFarmIds]));
  }

  async assertCanAccessFarm(user: AuthUser, farmId: string) {
    if (user.role === 'ADMIN') return;

    const allowedFarmIds = await this.getAccessibleFarmIds(user, {
      ignoreWorkspaceContext: true,
    });
    if (!allowedFarmIds?.includes(farmId)) {
      throw new ForbiddenException(
        'Bạn không có quyền truy cập trang trại này',
      );
    }
  }

  async assertCanManageFarm(user: AuthUser, farmId: string) {
    if (user.role === 'ADMIN') return;

    if (user.role !== 'FARM_MANAGER') {
      throw new ForbiddenException(
        'Chỉ quản lý trang trại được thực hiện thao tác này',
      );
    }

    const farm = await this.prisma.farm.findFirst({
      where: { id: farmId, ...this.managerFarmWhere(user.userId) },
      select: { id: true },
    });

    if (!farm) {
      throw new ForbiddenException('Bạn không có quyền quản lý trang trại này');
    }
  }

  /** Chủ trang trại + mọi Manager cùng workspace (người nhận thông báo cấp quản lý) */
  getFarmManagerIds(farmId: string): Promise<string[]> {
    return findFarmManagerIds(this.prisma, farmId);
  }

  /**
   * Xoá trang trại: mọi đồng quản lý của tổ chức chứa trang trại đều ngang quyền
   * (không còn khái niệm chủ sở hữu / quản trị tổ chức).
   */
  async assertCanDeleteFarm(user: AuthUser, farmId: string) {
    await this.assertCanManageFarm(user, farmId);
  }

  private managerFarmWhere(userId: string) {
    return {
      deletedAt: null,
      workspace: {
        status: 'ACTIVE' as const,
        members: { some: { userId, isActive: true } },
      },
    };
  }

  async assertCanRecordUsage(user: AuthUser, farmId: string) {
    if (user.role === 'ADMIN') return;

    if (user.role === 'FARM_MANAGER') {
      await this.assertCanManageFarm(user, farmId);
      return;
    }

    if (user.role !== 'FARMER' && user.role !== 'TECHNICIAN') {
      throw new ForbiddenException(
        'Bạn không có quyền ghi nhận sử dụng vật tư',
      );
    }

    const staff = await this.prisma.farmStaff.findFirst({
      where: {
        farmId,
        userId: user.userId,
        isActive: true,
        farm: {
          workspace: {
            status: 'ACTIVE',
            members: { some: { userId: user.userId, isActive: true } },
          },
        },
      },
      select: { id: true },
    });

    if (!staff) {
      throw new ForbiddenException(
        'Bạn chưa được phân công vào trang trại này',
      );
    }
  }
}
