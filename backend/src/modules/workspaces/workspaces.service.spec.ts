import { WorkspacesService } from './workspaces.service.js';

describe('WorkspacesService', () => {
  it('limits non-admin users to active memberships', async () => {
    const prisma = {
      workspace: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new WorkspacesService(prisma as any);

    await service.findAll('user-id', 'FARM_MANAGER');

    expect(prisma.workspace.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          members: { some: { userId: 'user-id', isActive: true } },
        },
      }),
    );
  });

  it('records workspace suspension in the admin audit log', async () => {
    const tx = {
      workspace: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 'workspace-id', status: 'ACTIVE' }),
        update: jest
          .fn()
          .mockResolvedValue({ id: 'workspace-id', status: 'SUSPENDED' }),
      },
      adminAuditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: jest.fn((callback) => callback(tx)),
    };
    const service = new WorkspacesService(prisma as any);

    await service.updateStatus('workspace-id', 'SUSPENDED', 'admin-id');

    expect(tx.adminAuditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actorId: 'admin-id',
          action: 'WORKSPACE_STATUS_CHANGED',
          details: { from: 'ACTIVE', to: 'SUSPENDED' },
        }),
      }),
    );
  });

  describe('co-managers', () => {
    const activeUser = (over: Record<string, unknown> = {}) => ({
      id: 'user-id',
      email: 'lan@x.com',
      fullName: 'Lan',
      role: 'FARM_MANAGER',
      isActive: true,
      deletionScheduledAt: null,
      deletedAt: null,
      ...over,
    });

    const build = (opts: {
      actorIsMember?: boolean;
      /** Vai trò của người thao tác: OWNER = người tạo tổ chức */
      actorWsRole?: 'OWNER' | 'MEMBER';
      user?: Record<string, unknown> | null;
      existing?: Record<string, unknown> | null;
      member?: Record<string, unknown> | null;
      otherCoManagers?: Array<{ userId: string }>;
    }) => {
      const tx = {
        workspaceMember: { update: jest.fn() },
        farm: { updateMany: jest.fn() },
        farmStaff: { updateMany: jest.fn() },
        chatGroupMember: { deleteMany: jest.fn() },
      };
      const prisma = {
        user: {
          findFirst: jest
            .fn()
            .mockResolvedValue(
              opts.user === undefined ? activeUser() : opts.user,
            ),
          findUnique: jest.fn().mockResolvedValue({ fullName: 'Hưng' }),
        },
        workspace: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'workspace-id',
            name: 'Trại Hưng',
            status: 'ACTIVE',
          }),
        },
        workspaceMember: {
          findFirst: jest
            .fn()
            .mockImplementation(({ where }: { where: { id?: string } }) =>
              Promise.resolve(
                where.id
                  ? (opts.member ?? null)
                  : opts.actorIsMember === false
                    ? null
                    : { id: 'actor-member', role: opts.actorWsRole ?? 'OWNER' },
              ),
            ),
          findUnique: jest.fn().mockResolvedValue(opts.existing ?? null),
          findMany: jest.fn().mockResolvedValue(opts.otherCoManagers ?? []),
          create: jest.fn().mockResolvedValue({ id: 'member-id' }),
          update: jest.fn().mockResolvedValue({ id: 'member-id' }),
        },
        farm: { findMany: jest.fn().mockResolvedValue([]) },
        adminAuditLog: { create: jest.fn().mockResolvedValue({}) },
        $transaction: jest.fn((callback) => callback(tx)),
      };
      const jwt = { signAsync: jest.fn().mockResolvedValue('invite-token') };
      const config = { get: jest.fn().mockReturnValue(undefined) };
      const email = {
        sendWorkspaceInvitation: jest.fn().mockResolvedValue(true),
      };
      const service = new WorkspacesService(
        prisma as any,
        jwt as any,
        config as any,
        email as any,
      );
      return { tx, prisma, jwt, email, service };
    };

    it('adds an existing farm manager as co-manager right away', async () => {
      const { prisma, email, service } = build({});
      const res = await service.addMember(
        'workspace-id',
        { email: 'lan@x.com' },
        'actor-id',
        'FARM_MANAGER',
      );
      expect(res.status).toBe('added');
      expect(prisma.workspaceMember.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          workspaceId: 'workspace-id',
          userId: 'user-id',
          role: 'MEMBER',
          isActive: true,
        }),
      });
      expect(email.sendWorkspaceInvitation).not.toHaveBeenCalled();
    });

    it('emails an invitation when the address has no account yet', async () => {
      const { jwt, email, prisma, service } = build({ user: null });
      const res = await service.addMember(
        'workspace-id',
        { email: 'New@Gmail.com' },
        'actor-id',
        'FARM_MANAGER',
      );
      expect(res.status).toBe('invited');
      expect(jwt.signAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'workspace_invite',
          email: 'new@gmail.com',
          workspaceId: 'workspace-id',
          role: 'FARM_MANAGER',
        }),
        expect.objectContaining({ expiresIn: '7d' }),
      );
      expect(email.sendWorkspaceInvitation).toHaveBeenCalledWith(
        expect.objectContaining({
          toEmail: 'new@gmail.com',
          workspaceName: 'Trại Hưng',
        }),
      );
      expect(prisma.workspaceMember.create).not.toHaveBeenCalled();
    });

    it.each(['FARMER', 'TECHNICIAN'])(
      '%s accounts can never become co-managers',
      async (role) => {
        const { prisma, service } = build({ user: activeUser({ role }) });
        await expect(
          service.addMember(
            'workspace-id',
            { email: 'lan@x.com' },
            'actor-id',
            'FARM_MANAGER',
          ),
        ).rejects.toThrow('không thể trở thành đồng quản lý');
        expect(prisma.workspaceMember.create).not.toHaveBeenCalled();
      },
    );

    it('appointed co-managers cannot add co-managers', async () => {
      const { prisma, service } = build({ actorWsRole: 'MEMBER' });
      await expect(
        service.addMember(
          'workspace-id',
          { email: 'lan@x.com', role: 'FARM_MANAGER' },
          'actor-id',
          'FARM_MANAGER',
        ),
      ).rejects.toThrow('Chỉ người tạo tổ chức mới được thêm đồng quản lý');
      expect(prisma.user.findFirst).not.toHaveBeenCalled();
    });

    it.each(['TECHNICIAN', 'FARMER'] as const)(
      'any co-manager can add an existing %s account',
      async (role) => {
        const { prisma, service } = build({
          actorWsRole: 'MEMBER',
          user: activeUser({ role }),
        });
        const res = await service.addMember(
          'workspace-id',
          { email: 'lan@x.com', role },
          'actor-id',
          'FARM_MANAGER',
        );
        expect(res.status).toBe('added');
        expect(prisma.workspaceMember.create).toHaveBeenCalledWith({
          data: expect.objectContaining({ userId: 'user-id', role: 'MEMBER' }),
        });
      },
    );

    it('rejects when the account role does not match the chosen role', async () => {
      const { service } = build({ user: activeUser({ role: 'FARMER' }) });
      await expect(
        service.addMember(
          'workspace-id',
          { email: 'lan@x.com', role: 'TECHNICIAN' },
          'actor-id',
          'FARM_MANAGER',
        ),
      ).rejects.toThrow('không phải Kỹ thuật viên');
    });

    it('invites a new email as technician with the chosen role', async () => {
      const { jwt, email, service } = build({
        actorWsRole: 'MEMBER',
        user: null,
      });
      const res = await service.addMember(
        'workspace-id',
        { email: 'tech@gmail.com', role: 'TECHNICIAN' },
        'actor-id',
        'FARM_MANAGER',
      );
      expect(res.status).toBe('invited');
      expect(jwt.signAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'workspace_invite',
          role: 'TECHNICIAN',
        }),
        expect.anything(),
      );
      expect(email.sendWorkspaceInvitation).toHaveBeenCalledWith(
        expect.objectContaining({ role: 'TECHNICIAN' }),
      );
    });

    it('appointed co-managers cannot reactivate a co-manager', async () => {
      const { service } = build({
        actorWsRole: 'MEMBER',
        member: {
          id: 'm',
          workspaceId: 'workspace-id',
          userId: 'lan',
          role: 'MEMBER',
          isActive: false,
          user: activeUser({ id: 'lan' }),
        },
      });
      await expect(
        service.updateMember(
          'workspace-id',
          'm',
          { isActive: true },
          'actor-id',
          'FARM_MANAGER',
        ),
      ).rejects.toThrow('Chỉ người tạo tổ chức mới được kích hoạt lại');
    });

    it('rejects someone who is already an active co-manager', async () => {
      const { service } = build({ existing: { id: 'm', isActive: true } });
      await expect(
        service.addMember(
          'workspace-id',
          { email: 'lan@x.com' },
          'actor-id',
          'FARM_MANAGER',
        ),
      ).rejects.toThrow('đã là thành viên');
    });

    it('only co-managers (or system admins) can manage members', async () => {
      const staff = build({});
      await expect(
        staff.service.getMembers('workspace-id', 'actor-id', 'FARMER'),
      ).rejects.toThrow('không có quyền');
      expect(staff.prisma.workspaceMember.findFirst).not.toHaveBeenCalled();

      const outsider = build({ actorIsMember: false });
      await expect(
        outsider.service.getMembers('workspace-id', 'actor-id', 'FARM_MANAGER'),
      ).rejects.toThrow('không có quyền');
    });

    it('nobody can deactivate themselves', async () => {
      const { service } = build({
        member: {
          id: 'm',
          workspaceId: 'workspace-id',
          userId: 'actor-id',
          isActive: true,
          user: activeUser({ id: 'actor-id' }),
        },
      });
      await expect(
        service.updateMember(
          'workspace-id',
          'm',
          { isActive: false },
          'actor-id',
          'FARM_MANAGER',
        ),
      ).rejects.toThrow('tự vô hiệu hoá');
    });

    it('keeps at least one active co-manager', async () => {
      const { tx, service } = build({
        member: {
          id: 'm',
          workspaceId: 'workspace-id',
          userId: 'lan',
          isActive: true,
          user: activeUser({ id: 'lan' }),
        },
        otherCoManagers: [],
      });
      await expect(
        service.updateMember(
          'workspace-id',
          'm',
          { isActive: false },
          'admin-id',
          'ADMIN',
        ),
      ).rejects.toThrow('ít nhất một đồng quản lý');
      expect(tx.workspaceMember.update).not.toHaveBeenCalled();
    });

    it('deactivating a co-manager hands their farms to the acting co-manager', async () => {
      const { tx, service } = build({
        member: {
          id: 'm',
          workspaceId: 'workspace-id',
          userId: 'lan',
          isActive: true,
          user: activeUser({ id: 'lan' }),
        },
        otherCoManagers: [{ userId: 'other' }, { userId: 'actor-id' }],
      });
      await service.updateMember(
        'workspace-id',
        'm',
        { isActive: false },
        'actor-id',
        'FARM_MANAGER',
      );
      expect(tx.farm.updateMany).toHaveBeenCalledWith({
        where: { workspaceId: 'workspace-id', ownerId: 'lan', deletedAt: null },
        data: { ownerId: 'actor-id' },
      });
      expect(tx.chatGroupMember.deleteMany).toHaveBeenCalledWith({
        where: {
          userId: 'lan',
          group: { farm: { workspaceId: 'workspace-id' } },
        },
      });
    });

    const coManagerRow = (over: Record<string, unknown> = {}) => ({
      id: 'm',
      workspaceId: 'workspace-id',
      userId: 'lan',
      role: 'MEMBER',
      isActive: true,
      user: activeUser({ id: 'lan' }),
      ...over,
    });

    it('appointed co-managers cannot deactivate the founder', async () => {
      const { tx, service } = build({
        actorWsRole: 'MEMBER',
        member: coManagerRow({ role: 'OWNER' }),
        otherCoManagers: [{ userId: 'actor-id' }],
      });
      await expect(
        service.updateMember(
          'workspace-id',
          'm',
          { isActive: false },
          'actor-id',
          'FARM_MANAGER',
        ),
      ).rejects.toThrow('Không thể vô hiệu hoá người tạo tổ chức');
      expect(tx.workspaceMember.update).not.toHaveBeenCalled();
    });

    it('appointed co-managers cannot deactivate other co-managers', async () => {
      const { tx, service } = build({
        actorWsRole: 'MEMBER',
        member: coManagerRow(),
        otherCoManagers: [{ userId: 'actor-id' }],
      });
      await expect(
        service.updateMember(
          'workspace-id',
          'm',
          { isActive: false },
          'actor-id',
          'FARM_MANAGER',
        ),
      ).rejects.toThrow('Chỉ người tạo tổ chức');
      expect(tx.workspaceMember.update).not.toHaveBeenCalled();
    });

    it('appointed co-managers can still deactivate staff', async () => {
      const { tx, service } = build({
        actorWsRole: 'MEMBER',
        member: coManagerRow({
          userId: 'staff',
          user: activeUser({ id: 'staff', role: 'FARMER' }),
        }),
      });
      await service.updateMember(
        'workspace-id',
        'm',
        { isActive: false },
        'actor-id',
        'FARM_MANAGER',
      );
      expect(tx.workspaceMember.update).toHaveBeenCalled();
    });

    it('system admins can deactivate the founder', async () => {
      const { tx, service } = build({
        member: coManagerRow({ role: 'OWNER' }),
        otherCoManagers: [{ userId: 'other' }],
      });
      await service.updateMember(
        'workspace-id',
        'm',
        { isActive: false },
        'admin-id',
        'ADMIN',
      );
      expect(tx.workspaceMember.update).toHaveBeenCalled();
    });

    it('deactivating staff removes farm assignments and chat memberships', async () => {
      const { tx, service } = build({
        member: {
          id: 'm',
          workspaceId: 'workspace-id',
          userId: 'staff',
          isActive: true,
          user: activeUser({ id: 'staff', role: 'FARMER' }),
        },
      });
      await service.updateMember(
        'workspace-id',
        'm',
        { isActive: false },
        'actor-id',
        'FARM_MANAGER',
      );
      expect(tx.farm.updateMany).not.toHaveBeenCalled();
      expect(tx.farmStaff.updateMany).toHaveBeenCalledWith({
        where: { userId: 'staff', farm: { workspaceId: 'workspace-id' } },
        data: { isActive: false },
      });
    });
  });
  describe('transferFounder', () => {
    const build = (founderUserId: string | null, target: unknown) => {
      const tx = {
        workspaceMember: {
          findFirst: jest
            .fn()
            .mockResolvedValueOnce(
              founderUserId
                ? { id: 'founder-row', userId: founderUserId }
                : null,
            )
            .mockResolvedValueOnce(target),
          update: jest.fn(),
        },
        adminAuditLog: { create: jest.fn() },
      };
      const prisma = { $transaction: jest.fn((cb) => cb(tx)) };
      return { tx, service: new WorkspacesService(prisma as any) };
    };

    it('lets the founder hand the founder role to a co-manager', async () => {
      const { tx, service } = build('hung', {
        id: 'lan-row',
        user: { fullName: 'Lan' },
      });
      await service.transferFounder('ws-1', 'lan', 'hung', 'FARM_MANAGER');
      // Hạ người tạo cũ TRƯỚC rồi mới nâng người mới (chỉ 1 OWNER hoạt động)
      expect(tx.workspaceMember.update).toHaveBeenNthCalledWith(1, {
        where: { id: 'founder-row' },
        data: { role: 'MEMBER' },
      });
      expect(tx.workspaceMember.update).toHaveBeenNthCalledWith(2, {
        where: { id: 'lan-row' },
        data: { role: 'OWNER' },
      });
    });

    it('appointed co-managers cannot take the founder role', async () => {
      const { tx, service } = build('hung', { id: 'x', user: {} });
      await expect(
        service.transferFounder('ws-1', 'lan', 'lan', 'FARM_MANAGER'),
      ).rejects.toThrow('Chỉ người tạo');
      expect(tx.workspaceMember.update).not.toHaveBeenCalled();
    });

    it('the receiver must be an active co-manager', async () => {
      const { service } = build('hung', null);
      await expect(
        service.transferFounder('ws-1', 'farmer-1', 'hung', 'FARM_MANAGER'),
      ).rejects.toThrow('đồng quản lý đang hoạt động');
    });
  });
});
