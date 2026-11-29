import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CreatePondDto } from './dto/create-pond.dto.js';
import { CreateBulkPondsDto } from './dto/create-bulk-ponds.dto.js';
import {
  AuthUser,
  FarmAccessService,
} from '../farm-access/farm-access.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { sortPondsActiveFirst } from '../../common/pond-order.js';

@Injectable()
export class PondsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly farmAccess: FarmAccessService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async create(user: AuthUser, dto: CreatePondDto) {
    await this.farmAccess.assertCanManageFarm(user, dto.farmId);

    const farm = await this.prisma.farm.findUnique({
      where: { id: dto.farmId },
    });

    if (!farm) {
      throw new NotFoundException('Khong tim thay trang trai');
    }

    const totalPondsArea = await this.prisma.pond.aggregate({
      where: { farmId: dto.farmId },
      _sum: { areaSize: true },
    });
    const currentTotalArea = totalPondsArea._sum.areaSize || 0;

    if (currentTotalArea + dto.areaSize > farm.area) {
      throw new BadRequestException(
        `Tong dien tich cac ao (${currentTotalArea + dto.areaSize}) khong duoc vuot qua dien tich trang trai (${farm.area})`,
      );
    }

    const pond = await this.prisma.pond.create({
      data: {
        name: dto.name,
        areaSize: dto.areaSize,
        depth: dto.depth,
        farmId: dto.farmId,
      },
    });

    // Thông báo realtime nếu người tạo là FARM_MANAGER
    if (user.role === 'FARM_MANAGER') {
      await this.notificationsService.createPondCreatedNotification(
        user.userId,
        pond.id,
        pond.name,
        farm.id,
        farm.name,
      );
    }

    return pond;
  }

  async createBulk(user: AuthUser, dto: CreateBulkPondsDto) {
    await this.farmAccess.assertCanManageFarm(user, dto.farmId);

    const farm = await this.prisma.farm.findUnique({
      where: { id: dto.farmId },
    });

    if (!farm) {
      throw new NotFoundException('Khong tim thay trang trai');
    }

    const totalPondsArea = await this.prisma.pond.aggregate({
      where: { farmId: dto.farmId },
      _sum: { areaSize: true },
    });
    const currentTotalArea = totalPondsArea._sum.areaSize || 0;
    const addedArea = dto.ponds.reduce((sum, item) => sum + item.areaSize, 0);

    if (currentTotalArea + addedArea > farm.area) {
      throw new BadRequestException(
        `Tong dien tich cac ao (${currentTotalArea + addedArea}) khong duoc vuot qua dien tich trang trai (${farm.area})`,
      );
    }

    const createdPonds = await this.prisma.$transaction(
      dto.ponds.map((item) =>
        this.prisma.pond.create({
          data: {
            name: item.name.trim(),
            areaSize: item.areaSize,
            depth: item.depth,
            farmId: dto.farmId,
          },
        }),
      ),
    );

    if (user.role === 'FARM_MANAGER') {
      await Promise.all(
        createdPonds.map((pond) =>
          this.notificationsService.createPondCreatedNotification(
            user.userId,
            pond.id,
            pond.name,
            farm.id,
            farm.name,
          ),
        ),
      );
    }

    return createdPonds;
  }

  async findAll(user: AuthUser) {
    const accessibleFarmIds = await this.farmAccess.getAccessibleFarmIds(user);

    const ponds = await this.prisma.pond.findMany({
      where: {
        farm: { deletedAt: null },
        ...(accessibleFarmIds ? { farmId: { in: accessibleFarmIds } } : {}),
      },
      include: {
        farm: true,
      },
      orderBy: {
        createdAt: 'desc',
      },
    });
    return sortPondsActiveFirst(ponds, await this.activePondIds(ponds.map((p) => p.id)));
  }

  /** Id các ao đang có vụ nuôi ACTIVE (để đưa ao đang nuôi lên đầu danh sách) */
  private async activePondIds(pondIds: string[]): Promise<Set<string>> {
    if (pondIds.length === 0) return new Set();
    const active = await this.prisma.crop.findMany({
      where: { pondId: { in: pondIds }, status: 'ACTIVE' },
      select: { pondId: true },
      distinct: ['pondId'],
    });
    return new Set(active.map((c) => c.pondId));
  }

  async findOverview(user: AuthUser) {
    const accessibleFarmIds = await this.farmAccess.getAccessibleFarmIds(user);
    const farmWhere = {
      deletedAt: null,
      ...(accessibleFarmIds ? { id: { in: accessibleFarmIds } } : {}),
    };
    const [farms, ponds, crops] = await Promise.all([
      this.prisma.farm.findMany({
        where: farmWhere,
        select: {
          id: true,
          name: true,
          location: true,
          address: true,
          area: true,
          description: true,
          status: true,
          ownerId: true,
          farmingModel: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.pond.findMany({
        where: { farm: farmWhere },
        select: {
          id: true,
          name: true,
          areaSize: true,
          depth: true,
          farmId: true,
          createdAt: true,
          updatedAt: true,
          sizeSamples: {
            take: 1,
            orderBy: { samplingDate: 'desc' },
            select: {
              abwGram: true,
              sizePerKg: true,
              adgGramPerDay: true,
              estimatedBiomassKg: true,
              estimatedTotalShrimp: true,
              doc: true,
              samplingDate: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.crop.findMany({
        where: { pond: { farm: farmWhere } },
        distinct: ['pondId'],
        orderBy: [{ pondId: 'asc' }, { status: 'asc' }, { startDate: 'desc' }],
        select: {
          id: true,
          pondId: true,
          startDate: true,
          initialShrimpCount: true,
          status: true,
          targetHarvestSize: true,
          growthMilestones: true,
          targetSurvivalRate: true,
          targetTotalFeedKg: true,
          expectedHarvestDate: true,
          expectedDurationDays: true,
          stage: true,
          expectedTransferDate: true,
          parentCropId: true,
          transferDate: true,
          actualNurseryHarvest: true,
          nurserySurvivalRate: true,
          transferSize: true,
          splitNote: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
    ]);

    const farmById = new Map(farms.map((farm) => [farm.id, farm]));
    const activeCropByPondId = new Map(
      crops.filter((c) => c.status === 'ACTIVE').map((c) => [c.pondId, c]),
    );

    const overviewPonds = ponds.map(({ sizeSamples, ...pond }) => {
      const activeCrop = activeCropByPondId.get(pond.id);
      const sample = sizeSamples?.[0] || null;
      const isSampleFromActiveCrop = Boolean(
        activeCrop &&
        sample &&
        new Date(sample.samplingDate) >= new Date(activeCrop.startDate),
      );

      return {
        ...pond,
        farm: farmById.get(pond.farmId),
        latestSizeSample: isSampleFromActiveCrop ? sample : null,
      };
    });
    const pondById = new Map(overviewPonds.map((pond) => [pond.id, pond]));
    // Ao đang nuôi lên trước, ao trống xuống sau; vụ nuôi theo cùng thứ tự ao
    const sortedPonds = sortPondsActiveFirst(overviewPonds, new Set(activeCropByPondId.keys()));
    const pondRank = new Map(sortedPonds.map((pond, index) => [pond.id, index]));
    const overviewCrops = crops
      .map((crop) => ({
        ...crop,
        pond: pondById.get(crop.pondId),
      }))
      .sort((a, b) => (pondRank.get(a.pondId) ?? 0) - (pondRank.get(b.pondId) ?? 0));

    return { farms, ponds: sortedPonds, crops: overviewCrops };
  }

  async findAllByManager(userId: string) {
    const ponds = await this.prisma.pond.findMany({
      where: {
        // Các Manager cùng workspace quản lý chung trang trại
        farm: {
          deletedAt: null,
          workspace: {
            status: 'ACTIVE',
            members: { some: { userId, isActive: true } },
          },
        },
      },
      include: {
        farm: true,
      },
      orderBy: {
        createdAt: 'desc',
      },
    });
    return sortPondsActiveFirst(ponds, await this.activePondIds(ponds.map((p) => p.id)));
  }

  async findOne(pondId: string, user: AuthUser) {
    const pond = await this.prisma.pond.findUnique({
      where: { id: pondId },
      include: { farm: true },
    });

    if (!pond) {
      throw new NotFoundException('Khong tim thay ao nuoi');
    }

    await this.farmAccess.assertCanAccessFarm(user, pond.farmId);
    return pond;
  }

  async update(pondId: string, user: AuthUser, data: any) {
    const pond = await this.findOne(pondId, user);
    await this.farmAccess.assertCanManageFarm(user, pond.farmId);

    if (data.areaSize) {
      const totalPondsArea = await this.prisma.pond.aggregate({
        where: { farmId: pond.farmId, id: { not: pondId } },
        _sum: { areaSize: true },
      });
      const currentTotalArea = totalPondsArea._sum.areaSize || 0;

      if (currentTotalArea + data.areaSize > pond.farm.area) {
        throw new BadRequestException(
          `Tong dien tich cac ao (${currentTotalArea + data.areaSize}) khong duoc vuot qua dien tich trang trai (${pond.farm.area})`,
        );
      }
    }

    return this.prisma.pond.update({
      where: { id: pondId },
      data,
    });
  }

  async remove(pondId: string, user: AuthUser) {
    const pond = await this.findOne(pondId, user);
    await this.farmAccess.assertCanManageFarm(user, pond.farmId);

    return this.prisma.pond.delete({
      where: { id: pondId },
    });
  }
}
