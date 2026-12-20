import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CreateWaterQualityDto } from './dto/create-water-quality.dto.js';
import { WaterQualityResponseDto } from './dto/water-quality-response.dto.js';
import {
  AuthUser,
  FarmAccessService,
} from '../farm-access/farm-access.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationLevel } from '@prisma/client';
import { GetManagerWaterTrendsDto } from './dto/get-manager-water-trends.dto.js';
import { SaveWaterTreatmentDto } from './dto/save-water-treatment.dto.js';
import {
  calculateOverallWaterStatus,
  WaterMetricsInput,
} from './water-quality-status.js';

@Injectable()
export class WaterQualityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly farmAccess: FarmAccessService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async create(
    user: AuthUser,
    dto: CreateWaterQualityDto,
  ): Promise<WaterQualityResponseDto> {
    // Tối ưu DB: Query thông tin Ao nuôi và Kỹ thuật viên đồng thời bằng Promise.all
    const [pond, technician] = await Promise.all([
      this.prisma.pond.findUnique({
        where: { id: dto.pondId },
        include: {
          farm: {
            select: {
              id: true,
              name: true,
              ownerId: true,
            },
          },
        },
      }),
      this.prisma.user.findUnique({
        where: { id: user.userId },
        select: { fullName: true },
      }),
    ]);

    if (!pond) {
      throw new NotFoundException('Khong tim thay ao nuoi');
    }

    await this.farmAccess.assertCanAccessFarm(user, pond.farmId);

    const parsedRecordTime = new Date(dto.recordTime);
    if (Number.isNaN(parsedRecordTime.getTime())) {
      throw new BadRequestException('Thời gian đo không hợp lệ');
    }
    if (parsedRecordTime.getTime() > Date.now() + 10 * 60 * 1000) {
      throw new BadRequestException('Thời gian đo không được ở tương lai');
    }

    const record = await this.prisma.waterQualityRecord.create({
      data: {
        pondId: dto.pondId,
        recordTime: parsedRecordTime,
        temperature: dto.temperature,
        ph: dto.ph,
        dissolvedOxygen: dto.dissolvedOxygen,
        salinity: dto.salinity,
        alkalinity: dto.alkalinity,
        nh3: dto.nh3,
        no2: dto.no2 ?? dto.h2s ?? 0,
        h2s: dto.h2s ?? dto.no2 ?? 0,
        transparency: dto.transparency,
        waterColor: dto.waterColor ?? null,
        note: dto.note ?? null,
        weatherData: dto.weatherData ?? null,
        createdBy: user.userId,
      },
    });

    // TỐI ƯU HIỆU NĂNG: Gửi thông báo realtime bất đồng bộ (fire-and-forget)
    // Giúp API response trả về tức thì cho KTV mà không bị nghẽn
    this.dispatchWaterQualityNotification(
      pond,
      technician?.fullName,
      dto,
      user.userId,
    ).catch((err) => {
      console.error(
        '[WaterQualityService] Lỗi gửi thông báo môi trường nước:',
        err,
      );
    });

    return {
      id: record.id,
      message: 'Ghi nhan thong so moi truong nuoc thanh cong.',
    };
  }

  /**
   * Thuật toán phân định đối tượng nhận thông báo & gửi thông báo môi trường nước:
   * - Đối tượng nhận: Chủ trang trại (FARM_MANAGER) + Tất cả Nông dân (FARMER) đang hoạt động thuộc ao/trại này.
   * - Loại trừ: Kỹ thuật viên vừa nhập liệu (tránh spam chính mình).
   */
  private async dispatchWaterQualityNotification(
    pond: {
      id: string;
      name: string;
      farmId: string;
      farm?: { id: string; name: string; ownerId: string } | null;
    },
    technicianName: string | undefined,
    dto: CreateWaterQualityDto,
    authorUserId: string,
  ) {
    // 1. Tìm tất cả nhân viên thuộc trang trại có role là FARMER hoặc FARM_MANAGER
    const staffMembers = await this.prisma.farmStaff.findMany({
      where: {
        farmId: pond.farmId,
        isActive: true,
        role: { in: ['FARMER', 'FARM_MANAGER'] },
        userId: { not: authorUserId },
      },
      select: { userId: true },
    });

    const recipientSet = new Set<string>();
    // Chủ sở hữu trang trại (FARM_MANAGER)
    if (pond.farm?.ownerId && pond.farm.ownerId !== authorUserId) {
      recipientSet.add(pond.farm.ownerId);
    }
    // Mọi Manager cùng workspace (cùng quản lý trang trại)
    const workspaceManagerIds =
      (await this.farmAccess?.getFarmManagerIds?.(pond.farmId)?.catch(() => [])) ?? [];
    for (const id of workspaceManagerIds) {
      if (id !== authorUserId) recipientSet.add(id);
    }
    // Các nhân viên Nông dân / Quản lý
    staffMembers.forEach((s) => recipientSet.add(s.userId));

    const recipientUserIds = Array.from(recipientSet);
    if (recipientUserIds.length === 0) return;

    // 2. Tính toán trạng thái tổng quan theo thuật toán chuẩn của hệ thống
    const overallStatus = this.calculateOverallStatus({
      temperature: dto.temperature,
      ph: dto.ph,
      dissolvedOxygen: dto.dissolvedOxygen,
      salinity: dto.salinity,
      alkalinity: dto.alkalinity,
      nh3: dto.nh3,
      h2s: dto.h2s ?? dto.no2 ?? 0,
      transparency: dto.transparency,
      waterColor: dto.waterColor,
    });

    let level: NotificationLevel = NotificationLevel.INFO;
    let statusText = 'chỉ số ổn định';
    let title = `Cập nhật môi trường nước: ${pond.name}`;

    if (overallStatus === 'Danger') {
      level = NotificationLevel.DANGER;
      statusText = 'NGUY HIỂM';
      title = `⚠️ [NGUY HIỂM] Môi trường nước ${pond.name}`;
    } else if (overallStatus === 'Warning') {
      level = NotificationLevel.WARNING;
      statusText = 'CẦN CHÚ Ý';
      title = `⚡ [CHÚ Ý] Môi trường nước ${pond.name}`;
    }

    // 3. Phân tích các chỉ số vượt ngưỡng để đưa vào tóm tắt thông báo
    const alertPoints: string[] = [];
    if (Number(dto.dissolvedOxygen) <= 3.0) {
      alertPoints.push(`DO tụt thấp (${dto.dissolvedOxygen} mg/L)`);
    } else if (Number(dto.dissolvedOxygen) <= 4.0) {
      alertPoints.push(`DO hơi thấp (${dto.dissolvedOxygen} mg/L)`);
    }
    if (Number(dto.ph) < 7.5 || Number(dto.ph) > 8.5) {
      alertPoints.push(`pH biến động (${dto.ph})`);
    }
    if (Number(dto.nh3) > 0.3) {
      alertPoints.push(`Khí độc NH3 cao (${dto.nh3} mg/L)`);
    }

    const alertSummary =
      alertPoints.length > 0 ? ` [Cảnh báo: ${alertPoints.join(', ')}]` : '';
    const techDisplayName = technicianName || 'Kỹ thuật viên';
    const message = `KTV ${techDisplayName} vừa đo thông số ao "${pond.name}": DO ${dto.dissolvedOxygen} mg/L, pH ${dto.ph}, Temp ${dto.temperature}°C, Mặn ${dto.salinity}‰ (${statusText})${alertSummary}. Nhấn để xem chi tiết ao.`;

    await this.notificationsService.notifyWaterQualityUpdate({
      farmId: pond.farmId,
      pondId: pond.id,
      pondName: pond.name,
      farmName: pond.farm?.name || 'Trang trại',
      technicianName: techDisplayName,
      recipientUserIds,
      level,
      title,
      message,
    });
  }

  async findAllByPond(pondId: string, user: AuthUser) {
    const pond = await this.prisma.pond.findUnique({
      where: { id: pondId },
      include: { farm: true },
    });

    if (!pond) {
      throw new NotFoundException('Khong tim thay ao nuoi');
    }

    await this.farmAccess.assertCanAccessFarm(user, pond.farmId);

    return this.prisma.waterQualityRecord.findMany({
      where: { pondId },
      orderBy: { recordTime: 'desc' },
    });
  }

  async findHistory(
    user: AuthUser,
    query: {
      farmId?: string;
      pondId?: string;
      cropId?: string;
      year?: number;
      fromDate?: string;
      toDate?: string;
      page?: number;
      size?: number;
      sort?: string;
    },
  ) {
    const page = query.page ?? 0;
    const size = query.size ?? 10;
    const sort = query.sort ?? 'desc';
    const { farmId, pondId, cropId, year, fromDate, toDate } = query;
    const accessibleFarmIds = await this.farmAccess.getAccessibleFarmIds(user);

    const where: any = {};

    let cropStartDate: Date | null = null;
    let cropEndDate: Date | null = null;

    if (cropId) {
      const crop = await this.prisma.crop.findUnique({
        where: { id: cropId },
        include: {
          pond: true,
          childCrops: { include: { pond: true } },
          parentCrop: {
            include: { pond: true, childCrops: { include: { pond: true } } },
          },
        },
      });
      if (!crop) {
        throw new NotFoundException('Không tìm thấy vụ nuôi');
      }
      await this.farmAccess.assertCanAccessFarm(user, crop.pond.farmId);

      const root = crop.parentCrop || crop;
      const allSeasonCrops = [root, ...(root.childCrops || [])];
      const allPondIds = Array.from(
        new Set(allSeasonCrops.map((c) => c.pondId)),
      );

      const isSinglePond = Boolean(pondId && pondId !== 'ALL' && pondId !== 'all');
      if (isSinglePond) {
        where.pondId = pondId;
      } else {
        where.pondId = { in: allPondIds };
      }

      cropStartDate = new Date(root.startDate);
      const isAnyActive = allSeasonCrops.some((c) => c.status === 'ACTIVE');
      if (!isAnyActive) {
        const harvestTimes = allSeasonCrops
          .filter((c) => c.actualHarvestDate)
          .map((c) => new Date(c.actualHarvestDate!).getTime());
        if (harvestTimes.length > 0) {
          cropEndDate = new Date(Math.max(...harvestTimes));
          cropEndDate.setHours(23, 59, 59, 999);
        }
      }
    } else if (pondId && pondId !== 'ALL' && pondId !== 'all') {
      const pond = await this.prisma.pond.findUnique({
        where: { id: pondId },
        include: { farm: true },
      });
      if (!pond) {
        throw new NotFoundException('Khong tim thay ao nuoi');
      }
      await this.farmAccess.assertCanAccessFarm(user, pond.farmId);
      where.pondId = pondId;
    } else if (farmId) {
      const farm = await this.prisma.farm.findUnique({
        where: { id: farmId },
      });
      if (!farm) {
        throw new NotFoundException('Khong tim thay trang trai');
      }
      await this.farmAccess.assertCanAccessFarm(user, farmId);
      where.pond = { farmId };
    } else if (accessibleFarmIds) {
      where.pond = {
        farmId: { in: accessibleFarmIds },
      };
    }

    let filterStartDate: Date | null = cropStartDate;
    let filterEndDate: Date | null = cropEndDate;

    if (year) {
      const yearStart = new Date(Date.UTC(Number(year), 0, 1, 0, 0, 0, 0));
      const yearEnd = new Date(Date.UTC(Number(year), 11, 31, 23, 59, 59, 999));
      if (!filterStartDate || yearStart > filterStartDate) {
        filterStartDate = yearStart;
      }
      if (!filterEndDate || yearEnd < filterEndDate) {
        filterEndDate = yearEnd;
      }
    }

    if (fromDate) {
      const fromD = new Date(fromDate);
      if (!filterStartDate || fromD > filterStartDate) {
        filterStartDate = fromD;
      }
    }

    if (toDate) {
      const endD = new Date(toDate);
      endD.setHours(23, 59, 59, 999);
      if (!filterEndDate || endD < filterEndDate) {
        filterEndDate = endD;
      }
    }

    if (filterStartDate || filterEndDate) {
      where.recordTime = {};
      if (filterStartDate) where.recordTime.gte = filterStartDate;
      if (filterEndDate) where.recordTime.lte = filterEndDate;
    }

    const skip = page * size;
    const take = size;

    const [records, totalElements] = await Promise.all([
      this.prisma.waterQualityRecord.findMany({
        where,
        include: {
          pond: {
            include: {
              farm: true,
            },
          },
        },
        orderBy: {
          recordTime: sort === 'asc' ? 'asc' : 'desc',
        },
        skip,
        take,
      }),
      this.prisma.waterQualityRecord.count({ where }),
    ]);

    // Gắn trạng thái "đã xử lý" (lưu trên server, dùng chung cho mọi tài khoản)
    const treatmentByRecord = await this.loadTreatments(records.map((r) => r.id));

    const content = records.map((record) => {
      const treatment = treatmentByRecord.get(record.id);
      const h2sVal =
        record.h2s !== undefined && record.h2s !== null
          ? Number(record.h2s)
          : record.no2 !== undefined && record.no2 !== null
            ? Number(record.no2)
            : 0;

      const overallStatus = this.calculateOverallStatus({
        temperature: record.temperature,
        ph: record.ph,
        dissolvedOxygen: record.dissolvedOxygen,
        salinity: record.salinity,
        alkalinity: record.alkalinity,
        nh3: record.nh3,
        h2s: h2sVal,
        transparency: record.transparency,
        waterColor: record.waterColor,
      });

      return {
        id: record.id,
        recordTime: record.recordTime.toISOString(),
        pondId: record.pondId,
        farmId: record.pond?.farmId,
        farmName: record.pond?.farm?.name ?? 'Trang trại',
        pondName: record.pond?.name ?? 'Ao nuôi',
        temperature: Number(record.temperature),
        ph: Number(record.ph),
        dissolvedOxygen: Number(record.dissolvedOxygen),
        salinity: Number(record.salinity),
        alkalinity: Number(record.alkalinity),
        nh3: Number(record.nh3),
        h2s: h2sVal,
        no2:
          record.no2 !== undefined && record.no2 !== null
            ? Number(record.no2)
            : 0,
        transparency: Number(record.transparency),
        waterColor: record.waterColor ?? undefined,
        overallStatus,
        note: record.note,
        weatherData: record.weatherData,
        createdAt: record.createdAt.toISOString(),
        treatment: treatment
          ? {
              note: treatment.note,
              chemicals: treatment.chemicals,
              treatedByName: treatment.treatedBy?.fullName ?? null,
              treatedAt: treatment.createdAt.toISOString(),
            }
          : null,
      };
    });

    return {
      content,
      page,
      size,
      totalElements,
    };
  }

  /** Việc xử lý của các lần đo; bảng chưa được tạo (chưa `prisma db push`) -> coi như chưa xử lý */
  private async loadTreatments(recordIds: string[]) {
    if (recordIds.length === 0) return new Map();
    try {
      const rows = await this.prisma.waterTreatment.findMany({
        where: { waterQualityRecordId: { in: recordIds } },
        include: { treatedBy: { select: { fullName: true } } },
      });
      return new Map(rows.map((t) => [t.waterQualityRecordId, t]));
    } catch (err: any) {
      if (err?.code === 'P2021') return new Map();
      throw err;
    }
  }

  /**
   * Ghi nhận ĐÃ XỬ LÝ 1 cảnh báo môi trường nước (can thiệp 1 lần là xong).
   * Lưu trên server để Quản lý / tài khoản khác / thiết bị khác đều thấy cảnh báo đã vào lịch sử.
   * (Việc trừ kho hóa chất vẫn ghi qua /inventory/:id/usage như trước.)
   */
  async saveTreatment(user: AuthUser, recordId: string, dto: SaveWaterTreatmentDto) {
    const record = await this.prisma.waterQualityRecord.findUnique({
      where: { id: recordId },
      include: { pond: { select: { id: true, farmId: true } } },
    });
    if (!record) throw new NotFoundException('Không tìm thấy lần đo nước này');
    await this.farmAccess.assertCanAccessFarm(user, record.pond.farmId);

    try {
      const existing = await this.prisma.waterTreatment.findUnique({
        where: { waterQualityRecordId: recordId },
      });
      if (existing) {
        throw new BadRequestException('Cảnh báo này đã được xử lý trước đó');
      }
      return await this.prisma.waterTreatment.create({
        data: {
          waterQualityRecordId: recordId,
          pondId: record.pondId,
          treatedById: user.userId,
          note: dto.note?.trim() || null,
          chemicals: (dto.chemicals ?? []) as any,
        },
      });
    } catch (err: any) {
      if (err?.code === 'P2021') {
        throw new ServiceUnavailableException(
          'Database chưa có bảng water_treatments — chạy `npx prisma db push` ở thư mục backend.',
        );
      }
      if (err?.code === 'P2002') {
        throw new BadRequestException('Cảnh báo này đã được xử lý trước đó');
      }
      throw err;
    }
  }

  async findTrends(
    pondId?: string,
    fromDate?: string,
    toDate?: string,
    user?: AuthUser,
    cropId?: string,
    year?: number,
    farmId?: string,
  ) {
    const isSinglePond = Boolean(pondId && pondId !== 'ALL');
    const where: any = {};

    if (isSinglePond) {
      const pond = await this.prisma.pond.findUnique({
        where: { id: pondId },
        include: { farm: true },
      });
      if (!pond) {
        throw new NotFoundException('Không tìm thấy ao nuôi');
      }
      if (user) {
        await this.farmAccess.assertCanAccessFarm(user, pond.farmId);
      }
      where.pondId = pondId;
    } else {
      if (cropId && cropId !== 'ALL') {
        const crop = await this.prisma.crop.findUnique({
          where: { id: cropId },
          include: {
            pond: true,
            childCrops: { include: { pond: true } },
            parentCrop: {
              include: { pond: true, childCrops: { include: { pond: true } } },
            },
          },
        });
        if (crop) {
          if (user) {
            await this.farmAccess.assertCanAccessFarm(user, crop.pond.farmId);
          }
          const root = crop.parentCrop || crop;
          const allSeasonCrops = [root, ...(root.childCrops || [])];
          const allPondIds = Array.from(
            new Set(allSeasonCrops.map((c) => c.pondId)),
          );
          where.pondId = { in: allPondIds };
        }
      } else if (farmId) {
        if (user) {
          await this.farmAccess.assertCanAccessFarm(user, farmId);
        }
        where.pond = { farmId };
      } else if (user) {
        const accessibleFarmIds =
          await this.farmAccess.getAccessibleFarmIds(user);
        if (accessibleFarmIds) {
          where.pond = { farmId: { in: accessibleFarmIds } };
        }
      }
    }

    let filterStartDate: Date | null = null;
    let filterEndDate: Date | null = null;

    if (cropId && cropId !== 'ALL') {
      const crop = await this.prisma.crop.findUnique({
        where: { id: cropId },
        include: {
          childCrops: true,
          parentCrop: { include: { childCrops: true } },
        },
      });
      if (crop) {
        const root = crop.parentCrop || crop;
        const allSeasonCrops = [root, ...(root.childCrops || [])];
        filterStartDate = new Date(root.startDate);
        const isAnyActive = allSeasonCrops.some((c) => c.status === 'ACTIVE');
        if (!isAnyActive) {
          const harvestTimes = allSeasonCrops
            .filter((c) => c.actualHarvestDate)
            .map((c) => new Date(c.actualHarvestDate!).getTime());
          if (harvestTimes.length > 0) {
            const cEnd = new Date(Math.max(...harvestTimes));
            cEnd.setHours(23, 59, 59, 999);
            filterEndDate = cEnd;
          }
        }
      }
    }

    if (year) {
      const yearStart = new Date(Date.UTC(Number(year), 0, 1, 0, 0, 0, 0));
      const yearEnd = new Date(Date.UTC(Number(year), 11, 31, 23, 59, 59, 999));
      if (!filterStartDate || yearStart > filterStartDate) {
        filterStartDate = yearStart;
      }
      if (!filterEndDate || yearEnd < filterEndDate) {
        filterEndDate = yearEnd;
      }
    }

    if (fromDate) {
      const fromD = new Date(fromDate);
      if (!filterStartDate || fromD > filterStartDate) {
        filterStartDate = fromD;
      }
    }

    if (toDate) {
      const toD = new Date(toDate);
      if (!filterEndDate || toD < filterEndDate) {
        filterEndDate = toD;
      }
    }

    if (filterStartDate || filterEndDate) {
      where.recordTime = {};
      if (filterStartDate) where.recordTime.gte = filterStartDate;
      if (filterEndDate) where.recordTime.lte = filterEndDate;
    }

    const records = await this.prisma.waterQualityRecord.findMany({
      where,
      include: {
        pond: {
          select: { id: true, name: true },
        },
      },
      orderBy: { recordTime: 'asc' },
    });

    if (isSinglePond) {
      return records.map((record) => {
        const h2sVal =
          record.h2s !== undefined && record.h2s !== null
            ? Number(record.h2s)
            : record.no2 !== undefined && record.no2 !== null
              ? Number(record.no2)
              : 0;

        const overallStatus = this.calculateOverallStatus({
          temperature: record.temperature,
          ph: record.ph,
          dissolvedOxygen: record.dissolvedOxygen,
          salinity: record.salinity,
          alkalinity: record.alkalinity,
          nh3: record.nh3,
          h2s: h2sVal,
          transparency: record.transparency,
          waterColor: record.waterColor,
        });

        return {
          id: record.id,
          recordTime: record.recordTime.toISOString(),
          pondId: record.pondId,
          pondName: record.pond?.name || '',
          temperature: Number(record.temperature),
          ph: Number(record.ph),
          dissolvedOxygen: Number(record.dissolvedOxygen),
          salinity: Number(record.salinity),
          alkalinity: Number(record.alkalinity),
          nh3: Number(record.nh3),
          h2s: h2sVal,
          no2:
            record.no2 !== undefined && record.no2 !== null
              ? Number(record.no2)
              : 0,
          transparency: Number(record.transparency),
          waterColor: record.waterColor ?? undefined,
          overallStatus,
        };
      });
    }

    // Multiple ponds aggregation:
    // Group records by 2-hour window or exact measurement slot
    const bucketsMap = new Map<string, any[]>();
    for (const record of records) {
      const timeMs = record.recordTime.getTime();
      const intervalMs = 2 * 60 * 60 * 1000;
      const bucketTime = new Date(
        Math.floor(timeMs / intervalMs) * intervalMs,
      ).toISOString();
      if (!bucketsMap.has(bucketTime)) {
        bucketsMap.set(bucketTime, []);
      }
      bucketsMap.get(bucketTime)!.push(record);
    }

    return Array.from(bucketsMap.entries()).map(([timeStr, recs]) => {
      const count = recs.length;
      const avg = (field: string) =>
        recs.reduce((sum, r) => sum + (Number(r[field]) || 0), 0) / count;

      const avgTemp = Number(avg('temperature').toFixed(2));
      const avgPh = Number(avg('ph').toFixed(2));
      const avgDo = Number(avg('dissolvedOxygen').toFixed(2));
      const avgSalinity = Number(avg('salinity').toFixed(2));
      const avgAlkalinity = Number(avg('alkalinity').toFixed(2));
      const avgNh3 = Number(avg('nh3').toFixed(2));
      const avgH2s = Number(
        (
          recs.reduce((sum, r) => sum + (Number(r.h2s ?? r.no2) || 0), 0) / count
        ).toFixed(3),
      );
      const avgTransparency = Number(avg('transparency').toFixed(1));

      const overallStatus = this.calculateOverallStatus({
        temperature: avgTemp,
        ph: avgPh,
        dissolvedOxygen: avgDo,
        salinity: avgSalinity,
        alkalinity: avgAlkalinity,
        nh3: avgNh3,
        h2s: avgH2s,
        transparency: avgTransparency,
      });

      const uniquePonds = Array.from(
        new Set(recs.map((r) => r.pond?.name || r.pondId)),
      );

      return {
        id: `agg-${timeStr}`,
        recordTime: timeStr,
        pondId: 'ALL',
        pondName: `Tổng hợp (${uniquePonds.length} ao: ${uniquePonds.join(', ')})`,
        temperature: avgTemp,
        ph: avgPh,
        dissolvedOxygen: avgDo,
        salinity: avgSalinity,
        alkalinity: avgAlkalinity,
        nh3: avgNh3,
        h2s: avgH2s,
        no2: 0,
        transparency: avgTransparency,
        waterColor: undefined,
        overallStatus,
        pondCount: uniquePonds.length,
      };
    });
  }

  async getManagerTrends(user: AuthUser, query: GetManagerWaterTrendsDto) {
    const days = query.days ?? 7;
    if (query.farmId) {
      await this.farmAccess.assertCanAccessFarm(user, query.farmId);
    }

    const accessibleFarmIds = await this.farmAccess.getAccessibleFarmIds(user);
    const farmIds = query.farmId ? [query.farmId] : accessibleFarmIds;
    const pondFilter =
      farmIds === undefined ? undefined : { farmId: { in: farmIds } };

    const rangeEnd = new Date();
    rangeEnd.setUTCHours(23, 59, 59, 999);
    const rangeStart = new Date(rangeEnd);
    rangeStart.setUTCDate(rangeStart.getUTCDate() - days + 1);
    rangeStart.setUTCHours(0, 0, 0, 0);

    const [trendRecords, latestGroups] = await Promise.all([
      this.prisma.waterQualityRecord.findMany({
        where: {
          recordTime: { gte: rangeStart, lte: rangeEnd },
          ...(pondFilter ? { pond: pondFilter } : {}),
        },
        select: {
          recordTime: true,
          dissolvedOxygen: true,
          ph: true,
        },
        orderBy: { recordTime: 'asc' },
      }),
      this.prisma.waterQualityRecord.groupBy({
        by: ['pondId'],
        where: pondFilter ? { pond: pondFilter } : {},
        _max: { recordTime: true },
      }),
    ]);

    const latestRecords = latestGroups.length
      ? await this.prisma.waterQualityRecord.findMany({
          where: {
            ...(pondFilter ? { pond: pondFilter } : {}),
            OR: latestGroups.flatMap((group) =>
              group._max.recordTime
                ? [{ pondId: group.pondId, recordTime: group._max.recordTime }]
                : [],
            ),
          },
          select: {
            pondId: true,
            recordTime: true,
            temperature: true,
            ph: true,
            dissolvedOxygen: true,
            salinity: true,
            alkalinity: true,
            nh3: true,
            h2s: true,
            no2: true,
            transparency: true,
            waterColor: true,
          },
        })
      : [];

    const buckets = new Map<
      string,
      { doSum: number; phSum: number; count: number }
    >();
    for (let offset = 0; offset < days; offset += 1) {
      const date = new Date(rangeStart);
      date.setUTCDate(rangeStart.getUTCDate() + offset);
      buckets.set(date.toISOString().slice(0, 10), {
        doSum: 0,
        phSum: 0,
        count: 0,
      });
    }

    trendRecords.forEach((record) => {
      const key = record.recordTime.toISOString().slice(0, 10);
      const bucket = buckets.get(key);
      if (!bucket) return;
      bucket.doSum += Number(record.dissolvedOxygen);
      bucket.phSum += Number(record.ph);
      bucket.count += 1;
    });

    return {
      days,
      fromDate: rangeStart.toISOString(),
      toDate: rangeEnd.toISOString(),
      series: [...buckets.entries()].map(([date, bucket]) => ({
        date,
        averageDo: bucket.count
          ? Number((bucket.doSum / bucket.count).toFixed(2))
          : null,
        averagePh: bucket.count
          ? Number((bucket.phSum / bucket.count).toFixed(2))
          : null,
        sampleCount: bucket.count,
      })),
      latestByPond: latestRecords.map((record) => {
        const h2s = record.h2s ?? record.no2 ?? 0;
        return {
          pondId: record.pondId,
          recordTime: record.recordTime.toISOString(),
          dissolvedOxygen: Number(record.dissolvedOxygen),
          ph: Number(record.ph),
          overallStatus: this.calculateOverallStatus({
            temperature: record.temperature,
            ph: record.ph,
            dissolvedOxygen: record.dissolvedOxygen,
            salinity: record.salinity,
            alkalinity: record.alkalinity,
            nh3: record.nh3,
            h2s,
            transparency: record.transparency,
            waterColor: record.waterColor,
          }),
        };
      }),
    };
  }

  private calculateOverallStatus(
    metrics: WaterMetricsInput,
  ): 'Optimal' | 'Warning' | 'Danger' {
    return calculateOverallWaterStatus(metrics);
  }
}
