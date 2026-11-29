import { BadRequestException } from '@nestjs/common';
import { Role } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import {
  ACCOUNT_DELETION_GRACE_DAYS,
  AccountDeletionService,
} from './account-deletion.service.js';

describe('AccountDeletionService', () => {
  let service: AccountDeletionService;
  let prisma: any;
  let gateway: { disconnectUser: jest.Mock };
  let email: {
    sendAccountDeletionScheduled: jest.Mock;
    sendAccountDeleted: jest.Mock;
  };

  const baseUser = {
    id: 'u1',
    email: 'staff@example.com',
    fullName: 'Staff',
    role: Role.TECHNICIAN,
    password: null as string | null,
    isActive: true,
    deletionScheduledAt: null as Date | null,
    deletedAt: null as Date | null,
  };

  /** Không có điều kiện chặn nào. */
  const noBlockers = () => {
    prisma.farm.findMany.mockResolvedValue([]);
    prisma.workspaceMember.findMany.mockResolvedValue([]);
  };

  beforeEach(() => {
    prisma = {
      user: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        count: jest.fn().mockResolvedValue(1),
      },
      farm: { findMany: jest.fn(), updateMany: jest.fn() },
      workspaceMember: { findMany: jest.fn(), updateMany: jest.fn() },
      refreshSession: { updateMany: jest.fn() },
      devicePushToken: { deleteMany: jest.fn() },
      notification: { deleteMany: jest.fn() },
      chatGroupMember: { deleteMany: jest.fn() },
      farmStaff: { updateMany: jest.fn() },
      incident: {
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn(),
      },
      $transaction: jest.fn((cb: (tx: any) => unknown) =>
        Promise.resolve(cb(prisma)),
      ),
    };
    gateway = { disconnectUser: jest.fn() };
    email = {
      sendAccountDeletionScheduled: jest.fn().mockResolvedValue(undefined),
      sendAccountDeleted: jest.fn().mockResolvedValue(undefined),
    };
    service = new AccountDeletionService(prisma, gateway as any, email as any);
  });

  const membership = (farms: number, members: number) => ({
    workspace: {
      id: 'ws-1',
      name: 'Trại A',
      _count: { farms, members },
    },
  });

  it('chặn khi là đồng quản lý duy nhất của tổ chức còn trang trại', async () => {
    prisma.workspaceMember.findMany
      .mockResolvedValueOnce([membership(2, 3)]) // tổ chức đang tham gia
      .mockResolvedValueOnce([]); // không còn đồng quản lý nào khác

    const blockers = await service.getBlockers('hung', Role.FARM_MANAGER);

    expect(blockers.soleManagerWorkspaces).toEqual([
      { id: 'ws-1', name: 'Trại A', farmCount: 2, memberCount: 3 },
    ]);
    // Đồng quản lý khác phải là Quản lý đang hoạt động, không chờ xoá
    expect(
      prisma.workspaceMember.findMany.mock.calls[1][0].where.user,
    ).toMatchObject({
      role: Role.FARM_MANAGER,
      deletionScheduledAt: null,
      deletedAt: null,
    });
  });

  it('người tạo tổ chức phải nhượng quyền cho một đồng quản lý', async () => {
    prisma.workspaceMember.findMany
      .mockResolvedValueOnce([{ role: 'OWNER', ...membership(2, 3) }])
      .mockResolvedValueOnce([
        {
          workspaceId: 'ws-1',
          user: { id: 'lan', fullName: 'Lan', email: 'lan@x.com' },
        },
      ]);
    const blockers = await service.getBlockers('hung', Role.FARM_MANAGER);
    expect(blockers.founderWorkspaces).toEqual([
      {
        id: 'ws-1',
        name: 'Trại A',
        candidates: [{ id: 'lan', fullName: 'Lan', email: 'lan@x.com' }],
      },
    ]);
    expect(blockers.soleManagerWorkspaces).toEqual([]);
  });

  it('không chặn khi tổ chức còn đồng quản lý khác', async () => {
    prisma.workspaceMember.findMany
      .mockResolvedValueOnce([{ role: 'MEMBER', ...membership(2, 3) }])
      .mockResolvedValueOnce([
        {
          workspaceId: 'ws-1',
          user: { id: 'lan', fullName: 'Lan', email: 'lan@x.com' },
        },
      ]);
    const blockers = await service.getBlockers('hung', Role.FARM_MANAGER);
    // Đồng quản lý được bổ nhiệm: không phải nhượng gì
    expect(blockers.soleManagerWorkspaces).toEqual([]);
    expect(blockers.founderWorkspaces).toEqual([]);
  });

  it('bỏ qua tổ chức trống chỉ còn mỗi mình', async () => {
    prisma.workspaceMember.findMany
      .mockResolvedValueOnce([membership(0, 1)])
      .mockResolvedValueOnce([]);
    const blockers = await service.getBlockers('u1', Role.FARM_MANAGER);
    expect(blockers.soleManagerWorkspaces).toEqual([]);
  });

  it('chặn Quản trị viên cuối cùng', async () => {
    noBlockers();
    prisma.user.count.mockResolvedValue(0);
    const blockers = await service.getBlockers('admin', Role.ADMIN);
    expect(blockers.lastAdmin).toBe(true);
  });

  it('từ chối khi mật khẩu xác nhận sai', async () => {
    prisma.user.findUnique.mockResolvedValue({
      ...baseUser,
      password: await bcrypt.hash('Correct123!', 4),
    });
    await expect(
      service.requestDeletion('u1', { password: 'Wrong123!' }),
    ).rejects.toThrow('Mật khẩu xác nhận không đúng');
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('tài khoản Google xác nhận bằng cách gõ lại email', async () => {
    prisma.user.findUnique.mockResolvedValue(baseUser);
    await expect(
      service.requestDeletion('u1', { confirmEmail: 'other@example.com' }),
    ).rejects.toThrow('Email xác nhận không khớp');
  });

  it('từ chối gửi yêu cầu khi còn điều kiện chặn', async () => {
    prisma.user.findUnique.mockResolvedValue({
      ...baseUser,
      role: Role.FARM_MANAGER,
    });
    prisma.workspaceMember.findMany
      .mockResolvedValueOnce([membership(1, 1)])
      .mockResolvedValueOnce([]);

    await expect(
      service.requestDeletion('u1', { confirmEmail: 'staff@example.com' }),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('gửi yêu cầu: hẹn ngày xoá, đăng xuất mọi nơi, trả sự cố về chưa phân công', async () => {
    prisma.user.findUnique.mockResolvedValue(baseUser);
    noBlockers();
    prisma.incident.findMany.mockResolvedValue([
      { id: 'inc-1', title: 'Tảo tàn', crop: { pond: { farmId: 'farm-1' } } },
    ]);

    const before = Date.now();
    const result = await service.requestDeletion('u1', {
      confirmEmail: 'STAFF@example.com',
    });

    const data = prisma.user.update.mock.calls[0][0].data;
    const expected = before + ACCOUNT_DELETION_GRACE_DAYS * 24 * 60 * 60 * 1000;
    expect(data.deletionScheduledAt.getTime()).toBeGreaterThanOrEqual(expected);
    expect(result.scheduledAt).toEqual(data.deletionScheduledAt);
    expect(prisma.refreshSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'u1', revokedAt: null } }),
    );
    expect(prisma.devicePushToken.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'u1' },
    });
    expect(prisma.incident.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['inc-1'] } },
      data: { assignedToId: null },
    });
    expect(gateway.disconnectUser).toHaveBeenCalledWith('u1');
    expect(email.sendAccountDeletionScheduled).toHaveBeenCalled();
  });

  it('không cho gửi yêu cầu lần hai khi đang chờ', async () => {
    prisma.user.findUnique.mockResolvedValue({
      ...baseUser,
      deletionScheduledAt: new Date(),
    });
    await expect(
      service.requestDeletion('u1', { confirmEmail: 'staff@example.com' }),
    ).rejects.toThrow('đang chờ xử lý');
  });

  it('hết hạn: gỡ thông tin cá nhân, giải phóng email, giữ tên trên lịch sử', async () => {
    prisma.user.findMany.mockResolvedValue([
      {
        id: 'u1',
        email: 'staff@example.com',
        fullName: 'Staff',
        role: Role.TECHNICIAN,
      },
    ]);
    noBlockers();

    const purged = await service.purgeDueAccounts(new Date());

    expect(purged).toBe(1);
    const data = prisma.user.update.mock.calls[0][0].data;
    expect(data).toMatchObject({
      email: 'deleted+u1@deleted.ssfm.local',
      phone: null,
      password: null,
      googleId: null,
      isActive: false,
    });
    expect(data.deletedAt).toBeInstanceOf(Date);
    // Giữ họ tên để nhật ký cũ vẫn hiển thị đúng người đã làm
    expect(data).not.toHaveProperty('fullName');
    expect(prisma.farmStaff.updateMany).toHaveBeenCalled();
    expect(prisma.chatGroupMember.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'u1' },
    });
    // Email báo đã xoá được gửi tới địa chỉ thật (trước khi ẩn danh)
    expect(email.sendAccountDeleted).toHaveBeenCalledWith(
      expect.objectContaining({ toEmail: 'staff@example.com' }),
    );
  });

  it('hết hạn nhưng đã thành đồng quản lý duy nhất → bỏ qua, không xoá', async () => {
    prisma.user.findMany.mockResolvedValue([
      {
        id: 'u1',
        email: 'm@example.com',
        fullName: 'M',
        role: Role.FARM_MANAGER,
      },
    ]);
    prisma.workspaceMember.findMany
      .mockResolvedValueOnce([membership(1, 1)])
      .mockResolvedValueOnce([]);

    await expect(service.purgeDueAccounts(new Date())).resolves.toBe(0);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });
});

describe('AccountDeletionService – bàn giao trang trại', () => {
  it('chuyển trang trại do người dùng tạo cho đồng quản lý khác khi gửi yêu cầu', async () => {
    const prisma: any = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'hung',
          email: 'h@x.com',
          fullName: 'Hưng',
          role: Role.FARM_MANAGER,
          password: null,
          isActive: true,
          deletionScheduledAt: null,
          deletedAt: null,
        }),
        update: jest.fn(),
      },
      farm: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: 'farm-1', workspaceId: 'ws-1' }]),
        updateMany: jest.fn(),
      },
      workspaceMember: {
        findMany: jest
          .fn()
          // getBlockers: tổ chức đang tham gia → còn đồng quản lý khác → bàn giao
          .mockResolvedValueOnce([
            {
              workspace: {
                id: 'ws-1',
                name: 'A',
                _count: { farms: 1, members: 2 },
              },
            },
          ])
          .mockResolvedValue([
            {
              workspaceId: 'ws-1',
              user: { id: 'lan', fullName: 'Lan', email: 'lan@x.com' },
            },
          ]),
      },
      refreshSession: { updateMany: jest.fn() },
      devicePushToken: { deleteMany: jest.fn() },
      incident: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn((cb: (tx: any) => unknown) =>
        Promise.resolve(cb(prisma)),
      ),
    };
    const service = new AccountDeletionService(
      prisma,
      { disconnectUser: jest.fn() } as any,
      { sendAccountDeletionScheduled: jest.fn() } as any,
    );

    await service.requestDeletion('hung', { confirmEmail: 'h@x.com' });

    expect(prisma.farm.updateMany).toHaveBeenCalledWith({
      where: { ownerId: 'hung', workspaceId: 'ws-1', deletedAt: null },
      data: { ownerId: 'lan' },
    });
  });
});
