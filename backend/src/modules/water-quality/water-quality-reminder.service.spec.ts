import {
  dayRangeOf,
  getVietnamClock,
  MANAGER_REMINDER_TITLE,
  reminderWindowOf,
  TECHNICIAN_LATE_REMINDER_TITLE,
  TECHNICIAN_REMINDER_TITLE,
  WaterQualityReminderService,
} from './water-quality-reminder.service.js';

describe('water quality reminder rules', () => {
  it('reads the clock in Vietnam time (UTC+7), not server time', () => {
    // 2026-12-08 10:30 UTC = 17:30 giờ Việt Nam cùng ngày
    const clock = getVietnamClock(new Date('2026-12-08T10:30:00Z'));
    expect(clock).toEqual({ dateKey: '2026-12-08', hour: 17, minute: 30 });
  });

  it('rolls the Vietnam date forward across the UTC midnight boundary', () => {
    // 2026-12-08 17:30 UTC = 00:30 giờ Việt Nam ngày 09/12
    const clock = getVietnamClock(new Date('2026-12-08T17:30:00Z'));
    expect(clock.dateKey).toBe('2026-12-09');
    expect(clock.hour).toBe(0);
  });

  it('opens the technician window at 17:00 and the manager window at 21:00', () => {
    expect(reminderWindowOf(16)).toBeNull();
    expect(reminderWindowOf(17)).toBe('TECHNICIAN');
    expect(reminderWindowOf(20)).toBe('TECHNICIAN');
    expect(reminderWindowOf(21)).toBe('MANAGER');
    expect(reminderWindowOf(23)).toBe('MANAGER');
  });

  it('builds the day range from Vietnam midnight to the next Vietnam midnight', () => {
    const { start, end } = dayRangeOf('2026-12-08');
    expect(start.toISOString()).toBe('2026-12-07T17:00:00.000Z');
    expect(end.toISOString()).toBe('2026-12-08T17:00:00.000Z');
  });

  it('does not run any reminder on the tick when the window is closed', async () => {
    const prisma = { pond: { findMany: jest.fn() } } as any;
    const notifications = { createWaterRecordReminders: jest.fn() } as any;
    const service = new WaterQualityReminderService(prisma, notifications);

    // 12:00 giờ Việt Nam: ngoài cả hai đợt nhắc
    await service.tick(new Date('2026-12-08T05:00:00Z'));

    expect(prisma.pond.findMany).not.toHaveBeenCalled();
    expect(notifications.createWaterRecordReminders).not.toHaveBeenCalled();
  });
});

describe('WaterQualityReminderService – ai nhận nhắc nhở', () => {
  const DATE = '2026-12-08';

  function setup(opts: {
    ponds?: { id: string; name: string; farmId: string; farmName?: string }[];
    recordedPondIds?: string[];
    technicians?: { userId: string; fullName: string }[];
    techniciansByFarm?: Record<string, { userId: string; fullName: string }[]>;
    owner?: { id: string; role: string; isActive: boolean };
    workspaceManagerIds?: string[];
    alreadyNotifiedUserIds?: string[];
    alreadyNotifiedByTitle?: Record<string, string[]>;
  }) {
    const ponds = (opts.ponds ?? [{ id: 'p1', name: 'Ao 1', farmId: 'f1' }]).map((p) => ({
      id: p.id,
      name: p.name,
      farmId: p.farmId,
      farm: { name: p.farmName ?? 'Trại A' },
    }));
    const prisma = {
      pond: { findMany: jest.fn().mockResolvedValue(ponds) },
      waterQualityRecord: {
        findMany: jest
          .fn()
          .mockResolvedValue((opts.recordedPondIds ?? []).map((pondId) => ({ pondId }))),
      },
      farmStaff: {
        findMany: jest.fn().mockImplementation((args: any) => {
          const farmId = args?.where?.farmId;
          const list =
            opts.techniciansByFarm?.[farmId] ??
            opts.technicians ?? [{ userId: 'tech-1', fullName: 'Nguyễn Văn B' }];
          return Promise.resolve(
            list.map((t) => ({
              userId: t.userId,
              user: { fullName: t.fullName },
            })),
          );
        }),
      },
      farm: {
        findUnique: jest.fn().mockResolvedValue({
          workspaceId: 'ws-1',
          owner: opts.owner ?? { id: 'farmer-1', role: 'FARMER', isActive: true },
        }),
      },
      workspaceMember: {
        findMany: jest
          .fn()
          .mockResolvedValue((opts.workspaceManagerIds ?? ['mgr-1']).map((userId) => ({ userId }))),
      },
      notification: {
        findMany: jest.fn().mockImplementation((args: any) => {
          const title = args?.where?.title;
          const list = opts.alreadyNotifiedByTitle?.[title] ?? opts.alreadyNotifiedUserIds ?? [];
          return Promise.resolve(list.map((userId) => ({ userId })));
        }),
      },
    };
    const notifications = { createWaterRecordReminders: jest.fn().mockResolvedValue(undefined) };
    const service = new WaterQualityReminderService(prisma as any, notifications as any);
    return { service, prisma, notifications };
  }

  it('nhắc kỹ thuật viên của trại có ao chưa đo, gắn ao khi chỉ còn 1 ao', async () => {
    const { service, notifications, prisma } = setup({});
    const sent = await service.remindTechnicians(DATE);

    expect(sent).toBe(1);
    expect(prisma.farmStaff.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          role: 'TECHNICIAN',
          user: { isActive: true, role: 'TECHNICIAN' },
        }),
      }),
    );
    const call = notifications.createWaterRecordReminders.mock.calls[0][0];
    expect(call.recipientUserIds).toEqual(['tech-1']);
    expect(call.pondId).toBe('p1');
    expect(call.message).toContain('Ao 1');
  });

  it('không nhắc khi mọi ao đã đo trong ngày', async () => {
    const { service, notifications } = setup({ recordedPondIds: ['p1'] });
    expect(await service.remindTechnicians(DATE)).toBe(0);
    expect(await service.remindManagers(DATE)).toBe(0);
    expect(notifications.createWaterRecordReminders).not.toHaveBeenCalled();
  });

  it('chỉ nhắc các ao còn thiếu, không gắn ao khi thiếu nhiều ao', async () => {
    const { service, notifications } = setup({
      ponds: [
        { id: 'p1', name: 'Ao 1', farmId: 'f1' },
        { id: 'p2', name: 'Ao 2', farmId: 'f1' },
        { id: 'p3', name: 'Ao 3', farmId: 'f1' },
      ],
      recordedPondIds: ['p2'],
    });
    await service.remindTechnicians(DATE);
    const call = notifications.createWaterRecordReminders.mock.calls[0][0];
    expect(call.message).toContain('Ao 1, Ao 3');
    expect(call.message).not.toContain('Ao 2');
    expect(call.pondId).toBeUndefined();
  });

  it('chỉ xét ao có vụ đang nuôi được tạo trước 17:00 giờ Việt Nam', async () => {
    const { service, prisma } = setup({});
    await service.findMissingByFarm(DATE);
    const where = prisma.pond.findMany.mock.calls[0][0].where;
    expect(where.crops.some.status).toBe('ACTIVE');
    // 17:00 ngày 08/12 giờ VN = 10:00 UTC
    expect(where.crops.some.createdAt.lt.toISOString()).toBe('2026-12-08T10:00:00.000Z');
  });

  it('21h: báo quản lý kèm tên KTV, KHÔNG gửi cho nông dân chủ trại', async () => {
    const { service, notifications } = setup({
      owner: { id: 'farmer-1', role: 'FARMER', isActive: true },
      workspaceManagerIds: ['mgr-1'],
    });
    await service.remindManagers(DATE);
    const call = notifications.createWaterRecordReminders.mock.calls[0][0];
    expect(call.recipientUserIds).toEqual(['mgr-1']);
    expect(call.message).toContain('Nguyễn Văn B');
  });

  it('21h: chủ trại là quản lý thì cũng nhận', async () => {
    const { service, notifications } = setup({
      owner: { id: 'mgr-owner', role: 'FARM_MANAGER', isActive: true },
      workspaceManagerIds: ['mgr-1'],
    });
    await service.remindManagers(DATE);
    expect(notifications.createWaterRecordReminders.mock.calls[0][0].recipientUserIds).toEqual([
      'mgr-owner',
      'mgr-1',
    ]);
  });

  it('21h: trại chưa có KTV thì ghi rõ trong thông báo', async () => {
    const { service, notifications } = setup({ technicians: [] });
    await service.remindManagers(DATE);
    expect(notifications.createWaterRecordReminders.mock.calls[0][0].message).toContain(
      'chưa có kỹ thuật viên phụ trách',
    );
  });

  it('không gửi trùng cho người đã nhận trong ngày', async () => {
    const { service, notifications } = setup({ alreadyNotifiedUserIds: ['tech-1'] });
    expect(await service.remindTechnicians(DATE)).toBe(0);
    expect(notifications.createWaterRecordReminders).not.toHaveBeenCalled();
  });

    it('tick 17:30 chạy đợt KTV (17h), tick 21:30 chạy cả Quản lý VÀ KTV nhắc lại (21h)', async () => {
      const { service } = setup({});
      const tech = jest.spyOn(service, 'remindTechnicians');
      const mgr = jest.spyOn(service, 'remindManagers');

      await service.tick(new Date('2026-12-08T10:30:00Z'));
      expect(tech).toHaveBeenCalledWith(DATE, 'FIRST');
      expect(mgr).not.toHaveBeenCalled();

      await service.tick(new Date('2026-12-08T14:30:00Z'));
      expect(mgr).toHaveBeenCalledWith(DATE);
      expect(tech).toHaveBeenCalledWith(DATE, 'LATE');
    });

    it('21h Manager: gộp nhiều trại và nhiều ao chưa đo thành ĐÚNG 1 thông báo tổng duy nhất', async () => {
      const { service, notifications } = setup({
        ponds: [
          { id: 'p1', name: 'Ao A1', farmId: 'f1', farmName: 'Trại A' },
          { id: 'p2', name: 'Ao A2', farmId: 'f1', farmName: 'Trại A' },
          { id: 'p3', name: 'Ao B1', farmId: 'f2', farmName: 'Trại B' },
        ],
        techniciansByFarm: {
          f1: [{ userId: 'tech-1', fullName: 'Nguyễn Văn B' }],
          f2: [],
        },
        workspaceManagerIds: ['mgr-1'],
      });

      const sent = await service.remindManagers(DATE);

      expect(sent).toBe(1);
      expect(notifications.createWaterRecordReminders).toHaveBeenCalledTimes(1);
      const call = notifications.createWaterRecordReminders.mock.calls[0][0];
      expect(call.recipientUserIds).toEqual(['mgr-1']);
      expect(call.title).toBe(MANAGER_REMINDER_TITLE);
      expect(call.farmId).toBeNull();
      expect(call.pondId).toBeUndefined();
      expect(call.message).toContain('3 ao tại 2 trang trại');
      expect(call.message).toContain('Trại A: Ao A1, Ao A2 (KTV: Nguyễn Văn B)');
      expect(call.message).toContain('Trại B: Ao B1 (chưa có kỹ thuật viên phụ trách)');
    });

    it('17h & 21h Technician: gộp nhiều trại và nhiều ao thành ĐÚNG 1 thông báo tổng cho từng mốc giờ', async () => {
      const { service, notifications } = setup({
        ponds: [
          { id: 'p1', name: 'Ao A1', farmId: 'f1', farmName: 'Trại A' },
          { id: 'p2', name: 'Ao A2', farmId: 'f1', farmName: 'Trại A' },
          { id: 'p3', name: 'Ao B1', farmId: 'f2', farmName: 'Trại B' },
        ],
        techniciansByFarm: {
          f1: [{ userId: 'tech-1', fullName: 'Nguyễn Văn B' }],
          f2: [{ userId: 'tech-1', fullName: 'Nguyễn Văn B' }],
        },
        // Giả lập KTV đã nhận mốc 17h -> mốc 21h vẫn phải nhận 1 thông báo tổng nhắc lại
        alreadyNotifiedByTitle: {
          [TECHNICIAN_REMINDER_TITLE]: ['tech-1'],
          [TECHNICIAN_LATE_REMINDER_TITLE]: [],
        },
      });

      expect(await service.remindTechnicians(DATE, 'FIRST')).toBe(0);

      const sentLate = await service.remindTechnicians(DATE, 'LATE');
      expect(sentLate).toBe(1);
      expect(notifications.createWaterRecordReminders).toHaveBeenCalledTimes(1);
      const call = notifications.createWaterRecordReminders.mock.calls[0][0];
      expect(call.recipientUserIds).toEqual(['tech-1']);
      expect(call.title).toBe(TECHNICIAN_LATE_REMINDER_TITLE);
      expect(call.farmId).toBeNull();
      expect(call.pondId).toBeUndefined();
      expect(call.message).toContain('Đã 21:00');
      expect(call.message).toContain('3 ao tại 2 trang trại');
      expect(call.message).toContain('Trại A (Ao A1, Ao A2); Trại B (Ao B1)');
    });
  });
