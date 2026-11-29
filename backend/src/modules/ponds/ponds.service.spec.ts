import { PondsService } from './ponds.service.js';

describe('PondsService overview', () => {
  it('loads only the latest crop per pond and returns the three overview lists', async () => {
    const farm = {
      id: 'farm-id',
      name: 'Farm A',
      location: null,
      address: 'Address',
      area: 1000,
      description: null,
      status: 'ACTIVE',
      ownerId: 'manager-id',
      farmingModel: 'HIGH_TECH',
      createdAt: new Date('2026-01-01'),
      updatedAt: new Date('2026-01-01'),
      ponds: [
        {
          id: 'pond-id',
          name: 'Pond A',
          areaSize: 500,
          depth: 1.5,
          farmId: 'farm-id',
          createdAt: new Date('2026-01-01'),
          updatedAt: new Date('2026-01-01'),
          crops: [
            {
              id: 'crop-id',
              pondId: 'pond-id',
              startDate: new Date('2026-02-01'),
              initialShrimpCount: 10000,
              status: 'ACTIVE',
            },
          ],
        },
      ],
    };
    const prisma = {
      farm: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            (({ ponds: _ponds, ...farmData }) => farmData)(farm),
          ]),
      },
      pond: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            (({ crops: _crops, ...pondData }) => pondData)(farm.ponds[0]),
          ]),
      },
      crop: {
        findMany: jest.fn().mockResolvedValue([farm.ponds[0].crops[0]]),
      },
    };
    const farmAccess = {
      getAccessibleFarmIds: jest.fn().mockResolvedValue(['farm-id']),
    };
    const service = new PondsService(
      prisma as any,
      farmAccess as any,
      {} as any,
    );

    const result = await service.findOverview({
      userId: 'manager-id',
      role: 'FARM_MANAGER',
    });

    const farmQuery = prisma.farm.findMany.mock.calls[0][0];
    const cropQuery = prisma.crop.findMany.mock.calls[0][0];
    const pondQuery = prisma.pond.findMany.mock.calls[0][0];
    expect(farmAccess.getAccessibleFarmIds).toHaveBeenCalledWith({
      userId: 'manager-id',
      role: 'FARM_MANAGER',
    });
    expect(farmQuery.where).toEqual({
      deletedAt: null,
      id: { in: ['farm-id'] },
    });
    expect(cropQuery.distinct).toEqual(['pondId']);
    expect(cropQuery.orderBy).toEqual([
      { pondId: 'asc' },
      { status: 'asc' },
      { startDate: 'desc' },
    ]);
    expect(pondQuery.select.sizeSamples.take).toBe(1);
    expect(pondQuery.select.sizeSamples.orderBy).toEqual({
      samplingDate: 'desc',
    });
    expect(result.farms).toHaveLength(1);
    expect(result.farms[0]).not.toHaveProperty('ponds');
    expect(result.ponds[0]).toMatchObject({
      id: 'pond-id',
      farm: { id: 'farm-id', name: 'Farm A' },
    });
    expect(result.ponds[0]).not.toHaveProperty('crops');
    expect(result.crops[0]).toMatchObject({
      id: 'crop-id',
      pond: {
        id: 'pond-id',
        farmId: 'farm-id',
        farm: { id: 'farm-id', name: 'Farm A' },
      },
    });
  });

  it('excludes ponds belonging to soft-deleted farms in findAll', async () => {
    const prisma = {
      pond: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const farmAccess = {
      getAccessibleFarmIds: jest.fn().mockResolvedValue(null),
    };
    const service = new PondsService(
      prisma as any,
      farmAccess as any,
      {} as any,
    );

    await service.findAll({ userId: 'admin-id', role: 'ADMIN' });

    expect(prisma.pond.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          farm: { deletedAt: null },
        },
      }),
    );
  });
});

describe('PondsService createBulk', () => {
  it('creates multiple ponds in a transaction when total area fits farm area', async () => {
    const createdPonds = [
      { id: 'pond-1', name: 'Ao 1', areaSize: 1000, depth: 1.5, farmId: 'farm-1' },
      { id: 'pond-2', name: 'Ao 2', areaSize: 1500, depth: 1.5, farmId: 'farm-1' },
    ];
    const prisma = {
      farm: {
        findUnique: jest.fn().mockResolvedValue({ id: 'farm-1', name: 'Farm A', area: 5000 }),
      },
      pond: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { areaSize: 1000 } }),
        create: jest
          .fn()
          .mockResolvedValueOnce(createdPonds[0])
          .mockResolvedValueOnce(createdPonds[1]),
      },
      $transaction: jest.fn((ops: Promise<any>[]) => Promise.all(ops)),
    };
    const farmAccess = {
      assertCanManageFarm: jest.fn().mockResolvedValue(undefined),
    };
    const notificationsService = {
      createPondCreatedNotification: jest.fn().mockResolvedValue(undefined),
    };
    const service = new PondsService(
      prisma as any,
      farmAccess as any,
      notificationsService as any,
    );

    const result = await service.createBulk(
      { userId: 'manager-1', role: 'FARM_MANAGER' },
      {
        farmId: 'farm-1',
        ponds: [
          { name: 'Ao 1', areaSize: 1000, depth: 1.5 },
          { name: 'Ao 2', areaSize: 1500, depth: 1.5 },
        ],
      },
    );

    expect(result).toEqual(createdPonds);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(notificationsService.createPondCreatedNotification).toHaveBeenCalledTimes(2);
  });

  it('rejects bulk creation when combined pond area exceeds farm area', async () => {
    const prisma = {
      farm: {
        findUnique: jest.fn().mockResolvedValue({ id: 'farm-1', name: 'Farm A', area: 3000 }),
      },
      pond: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { areaSize: 1000 } }),
      },
      $transaction: jest.fn(),
    };
    const farmAccess = {
      assertCanManageFarm: jest.fn().mockResolvedValue(undefined),
    };
    const service = new PondsService(
      prisma as any,
      farmAccess as any,
      {} as any,
    );

    await expect(
      service.createBulk(
        { userId: 'manager-1', role: 'FARM_MANAGER' },
        {
          farmId: 'farm-1',
          ponds: [
            { name: 'Ao 1', areaSize: 1500, depth: 1.5 },
            { name: 'Ao 2', areaSize: 1000, depth: 1.5 },
          ],
        },
      ),
    ).rejects.toThrow('Tong dien tich cac ao (3500) khong duoc vuot qua dien tich trang trai (3000)');

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
