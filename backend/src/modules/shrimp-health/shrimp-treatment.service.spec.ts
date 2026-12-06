import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ShrimpTreatmentService } from './shrimp-treatment.service.js';

describe('ShrimpTreatmentService', () => {
  const technician = { userId: 'tech-1', role: 'TECHNICIAN' } as any;

  const record = {
    id: 'rec-1',
    farmId: 'farm-1',
    pondId: 'pond-1',
    cropId: 'crop-1',
    healthStatus: 'EDGE_GATHERING',
    severity: 'SEVERE',
    affectedPercentage: 30,
    note: 'Tôm tấp mé',
  };

  const activeCase = {
    id: 'case-1',
    farmId: 'farm-1',
    pondId: 'pond-1',
    cropId: 'crop-1',
    status: 'OPEN',
    startedAt: null,
    healthRecord: { pond: { name: 'Ao 1' }, farm: { name: 'Trại A' } },
  };

  let tx: any;
  let prisma: any;
  let farmAccess: any;
  let notifications: any;
  let service: ShrimpTreatmentService;

  beforeEach(() => {
    tx = {
      shrimpTreatmentCase: {
        findFirst: jest.fn(),
        create: jest.fn().mockResolvedValue({ id: 'case-new' }),
        update: jest.fn().mockImplementation(({ data }) => ({ id: 'case-1', ...data })),
      },
      shrimpTreatmentStep: {
        create: jest.fn().mockImplementation(({ data }) => data),
        count: jest.fn().mockResolvedValue(0),
      },
      inventory: {
        findFirst: jest.fn(),
        updateMany: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      inventoryUsageLog: { create: jest.fn() },
    };
    prisma = {
      ...tx,
      shrimpTreatmentCase: {
        ...tx.shrimpTreatmentCase,
        findUnique: jest.fn().mockResolvedValue(activeCase),
      },
      $transaction: jest.fn((fn: any) => fn(tx)),
    };
    farmAccess = {
      assertCanAccessFarm: jest.fn().mockResolvedValue(undefined),
      assertCanRecordUsage: jest.fn().mockResolvedValue(undefined),
      getAccessibleFarmIds: jest.fn(),
      getFarmManagerIds: jest.fn().mockResolvedValue(['manager-1']),
    };
    notifications = { notifyShrimpHealthUpdate: jest.fn().mockResolvedValue([]) };
    service = new ShrimpTreatmentService(prisma, farmAccess, notifications);
  });

  describe('attachHealthRecord', () => {
    it('mở ca mới khi bất thường và ao chưa có ca đang mở', async () => {
      tx.shrimpTreatmentCase.findFirst.mockResolvedValue(null);

      const id = await service.attachHealthRecord(tx, record, 'tech-1');

      expect(id).toBe('case-new');
      const data = tx.shrimpTreatmentCase.create.mock.calls[0][0].data;
      expect(data).toMatchObject({ healthRecordId: 'rec-1', openedById: 'tech-1' });
      expect(data.steps.create.eventType).toBe('OPENED');
    });

    it('gộp vào ca đang mở dưới dạng "kiểm tra lại"', async () => {
      tx.shrimpTreatmentCase.findFirst.mockResolvedValue({ id: 'case-1' });

      const id = await service.attachHealthRecord(tx, record, 'tech-1');

      expect(id).toBe('case-1');
      expect(tx.shrimpTreatmentCase.create).not.toHaveBeenCalled();
      expect(tx.shrimpTreatmentStep.create.mock.calls[0][0].data).toMatchObject({
        caseId: 'case-1',
        eventType: 'RECHECK',
        healthRecordId: 'rec-1',
      });
    });

    it('không mở ca khi tôm bình thường và không có ca đang mở', async () => {
      tx.shrimpTreatmentCase.findFirst.mockResolvedValue(null);

      const id = await service.attachHealthRecord(
        tx,
        { ...record, healthStatus: 'NORMAL', severity: 'NORMAL', affectedPercentage: 0 },
        'tech-1',
      );

      expect(id).toBeNull();
      expect(tx.shrimpTreatmentCase.create).not.toHaveBeenCalled();
    });
  });

  describe('addStep', () => {
    it('ghi Đợt N, trừ kho và chuyển ca sang TREATING', async () => {
      tx.shrimpTreatmentStep.count.mockResolvedValue(1);
      tx.inventory.findFirst.mockResolvedValue({
        id: 'inv-1',
        itemName: 'Men tiêu hóa',
        quantity: 10,
        unit: 'kg',
        packageQty: null,
        weightPerPkg: null,
      });
      tx.inventory.updateMany.mockResolvedValue({ count: 1 });

      const step = await service.addStep(technician, 'case-1', {
        treatment: 'Trộn men tiêu hóa',
        medicines: [{ inventoryId: 'inv-1', quantity: 2 }],
      });

      expect(step).toMatchObject({ stepNo: 2, eventType: 'TREATMENT' });
      expect(step.medicines).toEqual([
        { inventoryId: 'inv-1', name: 'Men tiêu hóa', quantity: 2, unit: 'kg' },
      ]);
      expect(tx.inventory.updateMany).toHaveBeenCalledWith({
        where: { id: 'inv-1', quantity: { gte: 2 } },
        data: { quantity: { decrement: 2 } },
      });
      expect(tx.inventoryUsageLog.create.mock.calls[0][0].data).toMatchObject({
        pondId: 'pond-1',
        cropId: 'crop-1',
        quantityUsed: 2,
      });
      expect(tx.shrimpTreatmentCase.update.mock.calls[0][0].data.status).toBe('TREATING');
    });

    it('báo lỗi khi tồn kho không đủ', async () => {
      tx.inventory.findFirst.mockResolvedValue({
        id: 'inv-1',
        itemName: 'Thuốc A',
        quantity: 1,
        unit: 'kg',
        packageQty: null,
      });
      tx.inventory.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.addStep(technician, 'case-1', {
          treatment: 'Tạt thuốc',
          medicines: [{ inventoryId: 'inv-1', quantity: 5 }],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(tx.shrimpTreatmentStep.create).not.toHaveBeenCalled();
    });

    it('không cho lưu đợt điều trị khi chưa chọn thuốc', async () => {
      await expect(
        service.addStep(technician, 'case-1', { treatment: 'x', medicines: [] }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('không cho cập nhật ca đã hoàn tất', async () => {
      prisma.shrimpTreatmentCase.findUnique.mockResolvedValue({
        ...activeCase,
        status: 'RECOVERED',
      });

      await expect(
        service.addStep(technician, 'case-1', { treatment: 'x', medicines: [{ inventoryId: 'inv-1', quantity: 1 }] }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('chặn người không có quyền vào trang trại', async () => {
      farmAccess.assertCanAccessFarm.mockRejectedValue(new ForbiddenException());

      await expect(
        service.addStep(technician, 'case-1', { treatment: 'x', medicines: [{ inventoryId: 'inv-1', quantity: 1 }] }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('complete', () => {
    it('đóng ca RECOVERED và báo cho Quản lý', async () => {
      const result = await service.complete(technician, 'case-1', {
        resultNote: 'Tôm bắt mồi lại, gan tụy bình thường',
      });

      expect(result.status).toBe('RECOVERED');
      expect(tx.shrimpTreatmentStep.create.mock.calls[0][0].data.eventType).toBe('RECOVERED');
      await new Promise((r) => setImmediate(r));
      expect(notifications.notifyShrimpHealthUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ recipientUserIds: ['manager-1'] }),
      );
    });
  });

  describe('reopen', () => {
    it('không mở lại khi ao đang có ca khác chưa hoàn tất', async () => {
      prisma.shrimpTreatmentCase.findUnique.mockResolvedValue({
        ...activeCase,
        status: 'RECOVERED',
      });
      prisma.shrimpTreatmentCase.findFirst.mockResolvedValue({ id: 'case-2' });

      await expect(
        service.reopen(technician, 'case-1', { reason: 'Tái phát' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
