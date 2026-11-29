import { UnauthorizedException } from '@nestjs/common';
import { Role } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { UsersService } from './users.service';

describe('UsersService account settings', () => {
  it('blocks demoting the last co-manager of a workspace', async () => {
    const transactionClient = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          role: Role.FARM_MANAGER,
          isActive: true,
          _count: { farms: 0 },
        }),
      },
      workspaceMember: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { workspaceId: 'ws-1', workspace: { name: 'Trại Hưng' } },
          ]),
        count: jest.fn().mockResolvedValue(0),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback) => callback(transactionClient)),
    };
    const service = new UsersService(prisma as any, { get: jest.fn() } as any);

    await expect(
      service.updateRole('manager-1', Role.FARMER, 'admin-id'),
    ).rejects.toThrow('đồng quản lý duy nhất');
    expect(transactionClient.workspaceMember.count).toHaveBeenCalledWith({
      where: expect.objectContaining({
        workspaceId: 'ws-1',
        userId: { not: 'manager-1' },
      }),
    });
  });

  it('removes former staff from every workspace when promoted to farm manager', async () => {
    const tx = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          role: Role.FARMER,
          isActive: true,
          _count: { farms: 0 },
        }),
        update: jest
          .fn()
          .mockResolvedValue({ id: 'user-1', role: Role.FARM_MANAGER }),
      },
      farmStaff: { updateMany: jest.fn() },
      workspaceMember: { updateMany: jest.fn() },
      chatGroupMember: { deleteMany: jest.fn() },
      adminAuditLog: { create: jest.fn() },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new UsersService(prisma as any, { get: jest.fn() } as any);

    await service.updateRole('user-1', Role.FARM_MANAGER, 'admin-id');

    // Không được tự động trở thành đồng quản lý của tổ chức cũ
    expect(tx.workspaceMember.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', isActive: true },
      data: { isActive: false },
    });
    expect(tx.chatGroupMember.deleteMany).toHaveBeenCalled();
  });

  it('synchronizes farm assignments when an account becomes a technician', async () => {
    const transactionClient = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          role: Role.FARMER,
          isActive: true,
          _count: { farms: 0 },
        }),
        count: jest.fn().mockResolvedValue(2),
        update: jest
          .fn()
          .mockResolvedValue({ id: 'user-1', role: Role.TECHNICIAN }),
      },
      farmStaff: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      adminAuditLog: { create: jest.fn().mockResolvedValue({ id: 'audit-1' }) },
    };
    const prisma = {
      $transaction: jest.fn((callback) => callback(transactionClient)),
    };
    const mockConfigService = {
      get: jest.fn().mockReturnValue(null),
    };
    const service = new UsersService(prisma as any, mockConfigService as any);

    await service.updateRole('user-1', Role.TECHNICIAN, 'admin-id');

    expect(transactionClient.farmStaff.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      data: { role: Role.TECHNICIAN },
    });
  });

  it('deactivates farm assignments when an account changes to a non-staff role', async () => {
    const transactionClient = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          role: Role.FARMER,
          isActive: true,
          _count: { farms: 0 },
        }),
        count: jest.fn().mockResolvedValue(2),
        update: jest.fn().mockResolvedValue({ id: 'user-1', role: Role.ADMIN }),
      },
      farmStaff: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      workspaceMember: { updateMany: jest.fn() },
      chatGroupMember: { deleteMany: jest.fn() },
      adminAuditLog: { create: jest.fn().mockResolvedValue({ id: 'audit-1' }) },
    };
    const prisma = {
      $transaction: jest.fn((callback) => callback(transactionClient)),
    };
    const mockConfigService = {
      get: jest.fn().mockReturnValue(null),
    };
    const service = new UsersService(prisma as any, mockConfigService as any);

    await service.updateRole('user-1', Role.ADMIN, 'admin-id');

    expect(transactionClient.farmStaff.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      data: { isActive: false },
    });
  });

  it('rejects an incorrect current password during password change', async () => {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'user-1',
          password: await bcrypt.hash('OldPass123!', 10),
        }),
        update: jest.fn(),
      },
    };

    const mockConfigService = {
      get: jest.fn().mockReturnValue(null),
    };
    const service = new UsersService(prisma as any, mockConfigService as any);

    await expect(
      service.changePassword(
        'user-1',
        'WrongPass123!',
        'NewPass123!',
        'NewPass123!',
      ),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('allows creating a password without currentPassword when account has no existing password', async () => {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'user-google-1',
          email: 'googleuser@gmail.com',
          fullName: 'Google User',
          password: null,
          googleId: '123456789',
        }),
        update: jest.fn().mockResolvedValue({ id: 'user-google-1' }),
      },
      refreshSession: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const mockConfigService = {
      get: jest.fn().mockReturnValue(null),
    };

    const service = new UsersService(prisma as any, mockConfigService as any);

    const result = await service.changePassword(
      'user-google-1',
      undefined,
      'NewPass123!@#',
      'NewPass123!@#',
    );

    expect(result.message).toContain('Tạo mật khẩu mới thành công');
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'user-google-1' },
      }),
    );
    expect(prisma.refreshSession.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-google-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('does not allow profile updates to change the account role', async () => {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'user-1',
          role: Role.FARMER,
        }),
        update: jest.fn().mockResolvedValue({
          id: 'user-1',
          role: Role.FARMER,
        }),
      },
    };
    const service = new UsersService(prisma as any, { get: jest.fn() } as any);

    await service.updateProfile('user-1', {
      fullName: 'Farmer User',
      role: Role.FARM_MANAGER,
    } as any);

    expect(prisma.user.update.mock.calls[0][0].data).not.toHaveProperty('role');
  });

  it('returns hasPassword=false and isGoogleAccount=true in findById for Google users', async () => {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'user-google-1',
          email: 'googleuser@gmail.com',
          fullName: 'Google User',
          password: null,
          googleId: '123456789',
          role: Role.FARMER,
          isActive: true,
        }),
      },
    };
    const mockConfigService = {
      get: jest.fn().mockReturnValue(null),
    };

    const service = new UsersService(prisma as any, mockConfigService as any);
    const profile = await service.findById('user-google-1');

    expect(profile?.hasPassword).toBe(false);
    expect(profile?.isGoogleAccount).toBe(true);
  });
});
