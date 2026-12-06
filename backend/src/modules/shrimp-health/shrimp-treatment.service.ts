import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { NotificationLevel, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  AuthUser,
  FarmAccessService,
} from '../farm-access/farm-access.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  CompleteTreatmentDto,
  CreateTreatmentStepDto,
  GetTreatmentCasesDto,
  ReopenTreatmentDto,
  TreatmentMedicineDto,
} from './dto/shrimp-treatment.dto.js';

type Tx = Prisma.TransactionClient;

/** Bản ghi kiểm tra sức khỏe vừa tạo — dùng để mở / cập nhật ca điều trị */
export interface HealthRecordForTreatment {
  id: string;
  farmId: string;
  pondId: string;
  cropId: string;
  healthStatus: string;
  severity: string;
  affectedPercentage: number;
  note: string | null;
}

const ACTIVE_STATUSES = ['OPEN', 'TREATING'] as const;

/** DB chưa áp dụng schema ca điều trị (P2021: bảng không tồn tại) -> báo rõ thay vì lỗi 500 */
export function rethrowIfTreatmentTablesMissing(err: unknown): never {
  if ((err as { code?: string })?.code === 'P2021') {
    throw new ServiceUnavailableException(
      'Database chưa có bảng ca điều trị (shrimp_treatment_cases) — chạy `npx prisma db push` ở thư mục backend.',
    );
  }
  throw err;
}

const CASE_INCLUDE = {
  healthRecord: {
    include: {
      farm: { select: { id: true, name: true } },
      pond: { select: { id: true, name: true, areaSize: true, depth: true } },
      crop: {
        select: {
          id: true,
          startDate: true,
          initialShrimpCount: true,
          stage: true,
        },
      },
      recorder: { select: { id: true, fullName: true } },
    },
  },
  openedBy: { select: { id: true, fullName: true, role: true } },
} satisfies Prisma.ShrimpTreatmentCaseInclude;

/**
 * Ca điều trị sức khỏe tôm nhiều đợt.
 * Tách biệt hoàn toàn với IncidentsService (sự cố trang trại: thiết bị, điện, vật tư...).
 */
@Injectable()
export class ShrimpTreatmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly farmAccess: FarmAccessService,
    private readonly notificationsService: NotificationsService,
  ) {}

  static isAbnormal(record: { healthStatus: string; severity: string }) {
    return record.healthStatus !== 'NORMAL' || record.severity !== 'NORMAL';
  }

  /**
   * Gọi trong transaction tạo bản ghi sức khỏe:
   * - Ao + vụ đang có ca mở  -> thêm bước "Kiểm tra lại" vào ca đó (mọi kết quả, kể cả bình thường).
   * - Chưa có ca & bất thường -> mở ca mới.
   * Trả về id ca liên quan (hoặc null).
   */
  async attachHealthRecord(
    tx: Tx,
    record: HealthRecordForTreatment,
    userId: string,
  ): Promise<string | null> {
    const openCase = await tx.shrimpTreatmentCase.findFirst({
      where: {
        pondId: record.pondId,
        cropId: record.cropId,
        status: { in: [...ACTIVE_STATUSES] },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });

    if (openCase) {
      await tx.shrimpTreatmentStep.create({
        data: {
          caseId: openCase.id,
          eventType: 'RECHECK',
          authorId: userId,
          observation: record.note,
          healthStatus: record.healthStatus as any,
          affectedPercentage: record.affectedPercentage,
          healthRecordId: record.id,
        },
      });
      await tx.shrimpTreatmentCase.update({
        where: { id: openCase.id },
        data: { updatedAt: new Date() },
      });
      return openCase.id;
    }

    if (!ShrimpTreatmentService.isAbnormal(record)) return null;

    const created = await tx.shrimpTreatmentCase.create({
      data: {
        farmId: record.farmId,
        pondId: record.pondId,
        cropId: record.cropId,
        healthRecordId: record.id,
        openedById: userId,
        steps: {
          create: {
            eventType: 'OPENED',
            authorId: userId,
            observation: record.note,
            healthStatus: record.healthStatus as any,
            affectedPercentage: record.affectedPercentage,
            healthRecordId: record.id,
          },
        },
      },
      select: { id: true },
    });
    return created.id;
  }

  // ─── Queries ────────────────────────────────────────────────────────────────

  async findAll(user: AuthUser, query: GetTreatmentCasesDto) {
    const page = query.page ?? 0;
    const size = query.size ?? 50;
    const where: Prisma.ShrimpTreatmentCaseWhereInput = {};

    if (query.pondId) {
      const pond = await this.prisma.pond.findUnique({
        where: { id: query.pondId },
        select: { farmId: true },
      });
      if (!pond) throw new NotFoundException('Không tìm thấy ao nuôi');
      await this.farmAccess.assertCanAccessFarm(user, pond.farmId);
      where.pondId = query.pondId;
    } else if (query.farmId) {
      await this.farmAccess.assertCanAccessFarm(user, query.farmId);
      where.farmId = query.farmId;
    } else {
      const farmIds = await this.farmAccess.getAccessibleFarmIds(user);
      if (farmIds) where.farmId = { in: farmIds };
    }

    if (query.status === 'ACTIVE') {
      where.status = { in: [...ACTIVE_STATUSES] };
    } else if (query.status) {
      where.status = query.status as any;
    }

    const [cases, totalElements] = await Promise.all([
      this.prisma.shrimpTreatmentCase.findMany({
        where,
        include: {
          ...CASE_INCLUDE,
          steps: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            include: { author: { select: { id: true, fullName: true } } },
          },
          _count: { select: { steps: { where: { eventType: 'TREATMENT' } } } },
        },
        orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
        skip: page * size,
        take: size,
      }),
      this.prisma.shrimpTreatmentCase.count({ where }),
    ]).catch(rethrowIfTreatmentTablesMissing);

    const content = cases.map(({ steps, _count, ...c }) => ({
      ...c,
      treatmentCount: _count.steps,
      lastStep: steps[0] ?? null,
    }));
    return { content, page, size, totalElements };
  }

  async findOne(user: AuthUser, id: string) {
    const found = await this.prisma.shrimpTreatmentCase.findUnique({
      where: { id },
      include: {
        ...CASE_INCLUDE,
        steps: {
          orderBy: { createdAt: 'asc' },
          include: { author: { select: { id: true, fullName: true, role: true } } },
        },
      },
    });
    if (!found) throw new NotFoundException('Không tìm thấy ca điều trị');
    await this.farmAccess.assertCanAccessFarm(user, found.farmId);
    return found;
  }

  // ─── Mutations ──────────────────────────────────────────────────────────────

  async addStep(user: AuthUser, id: string, dto: CreateTreatmentStepDto) {
    if (!dto.medicines?.length) {
      throw new BadRequestException(
        'Đợt điều trị phải có ít nhất 1 thuốc/hóa chất từ kho',
      );
    }
    const current = await this.getActiveCase(user, id);
    await this.farmAccess.assertCanRecordUsage(user, current.farmId);

    return this.prisma.$transaction(async (tx) => {
      const step = await this.recordTreatmentStep(tx, current, user.userId, dto);
      await tx.shrimpTreatmentCase.update({
        where: { id },
        data: {
          status: 'TREATING',
          ...(!current.startedAt ? { startedAt: new Date() } : {}),
        },
      });
      return step;
    });
  }

  async complete(user: AuthUser, id: string, dto: CompleteTreatmentDto) {
    const current = await this.getActiveCase(user, id);
    if (dto.medicines?.length) {
      await this.farmAccess.assertCanRecordUsage(user, current.farmId);
    }
    const hasFinalStep = Boolean(dto.treatment?.trim() || dto.medicines?.length);
    const resultNote = dto.resultNote.trim();

    const result = await this.prisma.$transaction(async (tx) => {
      if (hasFinalStep) {
        await this.recordTreatmentStep(tx, current, user.userId, {
          treatment: dto.treatment?.trim() || 'Đợt điều trị cuối',
          medicines: dto.medicines,
        });
      }
      await tx.shrimpTreatmentStep.create({
        data: {
          caseId: id,
          eventType: 'RECOVERED',
          authorId: user.userId,
          result: resultNote,
          healthStatus: 'NORMAL',
          affectedPercentage: 0,
        },
      });
      const now = new Date();
      return tx.shrimpTreatmentCase.update({
        where: { id },
        data: {
          status: 'RECOVERED',
          resolvedAt: now,
          resultNote,
          ...(!current.startedAt ? { startedAt: now } : {}),
        },
      });
    });

    void this.notifyRecovered(user, current, resultNote).catch((err) =>
      console.warn('[ShrimpTreatmentService] Lỗi gửi thông báo hoàn tất:', err),
    );
    return result;
  }

  async reopen(user: AuthUser, id: string, dto: ReopenTreatmentDto) {
    const current = await this.prisma.shrimpTreatmentCase.findUnique({
      where: { id },
    });
    if (!current) throw new NotFoundException('Không tìm thấy ca điều trị');
    await this.farmAccess.assertCanAccessFarm(user, current.farmId);
    if (current.status !== 'RECOVERED') {
      throw new BadRequestException('Chỉ có thể mở lại ca đã hoàn tất');
    }
    const activeCase = await this.prisma.shrimpTreatmentCase.findFirst({
      where: {
        pondId: current.pondId,
        cropId: current.cropId,
        status: { in: [...ACTIVE_STATUSES] },
      },
      select: { id: true },
    });
    if (activeCase) {
      throw new BadRequestException(
        'Ao này đang có ca điều trị khác chưa hoàn tất',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.shrimpTreatmentStep.create({
        data: {
          caseId: id,
          eventType: 'REOPENED',
          authorId: user.userId,
          observation: dto.reason.trim(),
        },
      });
      return tx.shrimpTreatmentCase.update({
        where: { id },
        data: {
          status: current.startedAt ? 'TREATING' : 'OPEN',
          resolvedAt: null,
        },
      });
    });
  }

  // ─── Helpers ────────────────────────────────────────────────────────────────

  private async getActiveCase(user: AuthUser, id: string) {
    const current = await this.prisma.shrimpTreatmentCase.findUnique({
      where: { id },
      include: {
        healthRecord: {
          select: {
            pond: { select: { name: true } },
            farm: { select: { name: true } },
          },
        },
      },
    });
    if (!current) throw new NotFoundException('Không tìm thấy ca điều trị');
    await this.farmAccess.assertCanAccessFarm(user, current.farmId);
    if (current.status === 'RECOVERED') {
      throw new BadRequestException(
        'Ca điều trị đã hoàn tất, hãy mở lại trước khi cập nhật',
      );
    }
    return current;
  }

  /** Ghi 1 đợt điều trị + xuất kho thuốc/hóa chất trong cùng transaction */
  private async recordTreatmentStep(
    tx: Tx,
    current: {
      id: string;
      farmId: string;
      pondId: string;
      cropId: string;
      healthRecord: { pond: { name: string } };
    },
    userId: string,
    dto: Pick<
      CreateTreatmentStepDto,
      'treatment' | 'observation' | 'result' | 'healthStatus' | 'affectedPercentage'
    > & { medicines?: TreatmentMedicineDto[] },
  ) {
    const treatment = dto.treatment.trim();
    const medicines = await this.deductMedicines(
      tx,
      current,
      userId,
      dto.medicines ?? [],
      treatment,
    );
    const treatmentCount = await tx.shrimpTreatmentStep.count({
      where: { caseId: current.id, eventType: 'TREATMENT' },
    });

    return tx.shrimpTreatmentStep.create({
      data: {
        caseId: current.id,
        stepNo: treatmentCount + 1,
        eventType: 'TREATMENT',
        authorId: userId,
        treatment,
        observation: dto.observation?.trim() || null,
        result: dto.result?.trim() || null,
        medicines: medicines.length ? medicines : undefined,
        healthStatus: (dto.healthStatus as any) ?? null,
        affectedPercentage: dto.affectedPercentage ?? null,
      },
      include: { author: { select: { id: true, fullName: true, role: true } } },
    });
  }

  private async deductMedicines(
    tx: Tx,
    current: { farmId: string; pondId: string; cropId: string; healthRecord: { pond: { name: string } } },
    userId: string,
    medicines: TreatmentMedicineDto[],
    treatment: string,
  ) {
    const ids = medicines.map((m) => m.inventoryId);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('Mỗi loại thuốc chỉ được chọn một lần');
    }

    const used: { inventoryId: string; name: string; quantity: number; unit: string }[] = [];
    for (const m of medicines) {
      const item = await tx.inventory.findFirst({
        where: { id: m.inventoryId, farmId: current.farmId, deletedAt: null },
      });
      if (!item) {
        throw new BadRequestException(
          'Vật tư không tồn tại trong kho của trang trại này',
        );
      }
      // Trừ có điều kiện để tránh âm kho khi 2 người xuất cùng lúc
      const { count } = await tx.inventory.updateMany({
        where: { id: item.id, quantity: { gte: m.quantity } },
        data: { quantity: { decrement: m.quantity } },
      });
      if (count === 0) {
        throw new BadRequestException(
          `"${item.itemName}" không đủ tồn kho (hiện có ${item.quantity} ${item.unit})`,
        );
      }
      if (item.packageQty !== null && item.weightPerPkg && item.weightPerPkg > 0) {
        const after = await tx.inventory.findUnique({
          where: { id: item.id },
          select: { quantity: true },
        });
        await tx.inventory.update({
          where: { id: item.id },
          data: {
            packageQty: Number(((after?.quantity ?? 0) / item.weightPerPkg).toFixed(2)),
          },
        });
      }
      await tx.inventoryUsageLog.create({
        data: {
          inventoryId: item.id,
          quantityUsed: m.quantity,
          notes: `[Điều trị sức khỏe tôm - ${current.healthRecord.pond.name}] ${treatment}`.slice(0, 1000),
          pondId: current.pondId,
          cropId: current.cropId,
          createdBy: userId,
        },
      });
      used.push({
        inventoryId: item.id,
        name: item.itemName,
        quantity: m.quantity,
        unit: item.unit,
      });
    }
    return used;
  }

  private async notifyRecovered(
    user: AuthUser,
    current: { farmId: string; pondId: string; healthRecord: { pond: { name: string }; farm: { name: string } } },
    resultNote: string,
  ) {
    const recipients = new Set(
      (await this.farmAccess.getFarmManagerIds(current.farmId).catch(() => [])) ?? [],
    );
    recipients.delete(user.userId);
    if (recipients.size === 0) return;

    const pondName = current.healthRecord.pond.name;
    await this.notificationsService.notifyShrimpHealthUpdate({
      farmId: current.farmId,
      pondId: current.pondId,
      pondName,
      farmName: current.healthRecord.farm.name,
      technicianName: '',
      recipientUserIds: Array.from(recipients),
      level: NotificationLevel.INFO,
      title: `✅ Tôm ao ${pondName} đã hoàn tất điều trị`,
      message: `Ca điều trị sức khỏe tôm ao "${pondName}" đã được xác nhận hết bệnh. Đánh giá: ${resultNote}`.slice(0, 500),
    });
  }
}
