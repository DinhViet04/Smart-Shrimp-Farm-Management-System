import { FarmAccessService } from './farm-access.service.js';
import { workspaceContext } from '../../common/workspace-context.js';

describe('FarmAccessService', () => {
  it('uses the active assignment even when its cached role is stale', async () => {
    const prisma = {
      farm: { findMany: jest.fn() },
      farmStaff: {
        findMany: jest.fn().mockResolvedValue([{ farmId: 'farm-id' }]),
      },
    };
    const service = new FarmAccessService(prisma as any);

    await expect(
      service.getAccessibleFarmIds({
        userId: 'technician-id',
        role: 'TECHNICIAN',
      }),
    ).resolves.toEqual(['farm-id']);

    expect(prisma.farmStaff.findMany).toHaveBeenCalledWith({
      where: {
        userId: 'technician-id',
        isActive: true,
        farm: {
          deletedAt: null,
          workspace: {
            status: 'ACTIVE',
            members: {
              some: { userId: 'technician-id', isActive: true },
            },
          },
        },
      },
      select: { farmId: true },
    });
  });

  it('allows a technician with an active assignment to record usage', async () => {
    const prisma = {
      farmStaff: {
        findFirst: jest.fn().mockResolvedValue({ id: 'assignment-id' }),
      },
    };
    const service = new FarmAccessService(prisma as any);

    await expect(
      service.assertCanRecordUsage(
        { userId: 'technician-id', role: 'TECHNICIAN' },
        'farm-id',
      ),
    ).resolves.toBeUndefined();
  });

  it('allows the farm owner to record usage', async () => {
    const prisma = {
      farm: {
        findFirst: jest.fn().mockResolvedValue({ id: 'farm-id' }),
      },
    };
    const service = new FarmAccessService(prisma as any);

    await expect(
      service.assertCanRecordUsage(
        { userId: 'manager-id', role: 'FARM_MANAGER' },
        'farm-id',
      ),
    ).resolves.toBeUndefined();
  });

  it('lets a manager manage any farm in their workspace, not only farms they own', async () => {
    const prisma = {
      farm: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: 'farm-a' }, { id: 'farm-b' }]),
        findFirst: jest.fn().mockResolvedValue({ id: 'farm-b' }),
      },
    };
    const service = new FarmAccessService(prisma as any);
    const managerB = { userId: 'manager-b', role: 'FARM_MANAGER' };

    await expect(service.getAccessibleFarmIds(managerB)).resolves.toEqual([
      'farm-a',
      'farm-b',
    ]);
    await expect(
      service.assertCanManageFarm(managerB, 'farm-a'),
    ).resolves.toBeUndefined();

    for (const call of [
      ...prisma.farm.findMany.mock.calls,
      ...prisma.farm.findFirst.mock.calls,
    ]) {
      expect(call[0].where.ownerId).toBeUndefined();
      expect(call[0].where.workspace).toEqual({
        status: 'ACTIVE',
        members: { some: { userId: 'manager-b', isActive: true } },
      });
    }
  });

  it('scopes getAccessibleFarmIds to X-Workspace-Id when valid and falls back when stale', async () => {
    const prisma = {
      workspaceMember: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce({ workspaceId: 'ws-active' })
          .mockResolvedValueOnce(null),
      },
      farm: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([{ id: 'farm-ws-1' }])
          .mockResolvedValueOnce([{ id: 'farm-ws-1' }, { id: 'farm-ws-2' }]),
      },
    };
    const service = new FarmAccessService(prisma as any);
    const manager = { userId: 'manager-1', role: 'FARM_MANAGER' };

    const scoped = await workspaceContext.run('ws-active', () =>
      service.getAccessibleFarmIds(manager),
    );
    expect(scoped).toEqual(['farm-ws-1']);
    expect(prisma.farm.findMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: expect.objectContaining({ workspaceId: 'ws-active' }),
      }),
    );

    const fallback = await workspaceContext.run('ws-stale-other-user', () =>
      service.getAccessibleFarmIds(manager),
    );
    expect(fallback).toEqual(['farm-ws-1', 'farm-ws-2']);
    expect(prisma.farm.findMany.mock.calls[1][0].where.workspaceId).toBeUndefined();
  });

  it('lets any co-manager of the workspace delete a farm', async () => {
    const prisma = {
      farm: { findFirst: jest.fn().mockResolvedValue({ id: 'farm-a' }) },
    };
    const service = new FarmAccessService(prisma as any);
    await expect(
      service.assertCanDeleteFarm(
        { userId: 'manager-b', role: 'FARM_MANAGER' },
        'farm-a',
      ),
    ).resolves.toBeUndefined();
  });

  it('does not let staff or outside managers delete a farm', async () => {
    const prisma = {
      farm: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const service = new FarmAccessService(prisma as any);
    await expect(
      service.assertCanDeleteFarm(
        { userId: 'manager-x', role: 'FARM_MANAGER' },
        'farm-a',
      ),
    ).rejects.toThrow('Bạn không có quyền quản lý trang trại này');
    await expect(
      service.assertCanDeleteFarm({ userId: 'f', role: 'FARMER' }, 'farm-a'),
    ).rejects.toThrow('Chỉ quản lý trang trại');
  });

  it('notifies the farm owner and every active manager in the farm workspace', async () => {
    const prisma = {
      farm: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ ownerId: 'manager-a', workspaceId: 'ws-1' }),
      },
      workspaceMember: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { userId: 'manager-a' },
            { userId: 'manager-b' },
          ]),
      },
    };
    const service = new FarmAccessService(prisma as any);

    await expect(service.getFarmManagerIds('farm-a')).resolves.toEqual([
      'manager-a',
      'manager-b',
    ]);
    expect(prisma.workspaceMember.findMany).toHaveBeenCalledWith({
      where: {
        workspaceId: 'ws-1',
        isActive: true,
        workspace: { status: 'ACTIVE' },
        user: { role: 'FARM_MANAGER', isActive: true },
      },
      select: { userId: true },
    });
  });

  it('rejects staff without an active farm assignment', async () => {
    const prisma = {
      farmStaff: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const service = new FarmAccessService(prisma as any);

    await expect(
      service.assertCanRecordUsage(
        { userId: 'farmer-id', role: 'FARMER' },
        'farm-id',
      ),
    ).rejects.toThrow('Bạn chưa được phân công vào trang trại này');
  });
});
