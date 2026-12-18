import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { NotificationLevel } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';

/** Múi giờ nghiệp vụ: mọi mốc "trong ngày" và giờ nhắc đều tính theo giờ Việt Nam. */
export const WATER_REMINDER_TZ = 'Asia/Ho_Chi_Minh';
/** Kỹ thuật viên được nhắc từ 17:00 (và chỉ trong khoảng 17:00–20:59). */
export const TECHNICIAN_REMINDER_HOUR = 17;
/** Quản lý trang trại được nhắc từ 21:00 (9h tối). */
export const MANAGER_REMINDER_HOUR = 21;
const TICK_MS = 60_000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const TECHNICIAN_REMINDER_TITLE = 'Chưa nhập dữ liệu môi trường nước';
export const TECHNICIAN_LATE_REMINDER_TITLE =
  'Nhắc lại (21:00): Chưa nhập dữ liệu môi trường nước hôm nay';
export const MANAGER_REMINDER_TITLE = 'Chưa nhập dữ liệu môi trường nước hôm nay';

export type ReminderWindow = 'TECHNICIAN' | 'MANAGER' | null;
export type TechnicianReminderSlot = 'FIRST' | 'LATE';

/** Ngày (YYYY-MM-DD) và giờ phút hiện tại theo múi giờ Việt Nam. */
export function getVietnamClock(now: Date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: WATER_REMINDER_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return {
    dateKey: `${get('year')}-${get('month')}-${get('day')}`,
    hour: Number(get('hour')),
    minute: Number(get('minute')),
  };
}

/** Khoảng thời gian [start, end) của một ngày theo giờ Việt Nam (UTC+7, không có DST). */
export function dayRangeOf(dateKey: string) {
  const start = new Date(`${dateKey}T00:00:00+07:00`);
  return { start, end: new Date(start.getTime() + DAY_MS) };
}

/** Xác định đợt nhắc đang mở theo giờ Việt Nam. */
export function reminderWindowOf(hour: number): ReminderWindow {
  if (hour >= MANAGER_REMINDER_HOUR) return 'MANAGER';
  if (hour >= TECHNICIAN_REMINDER_HOUR) return 'TECHNICIAN';
  return null;
}

interface MissingFarm {
  farmId: string;
  farmName: string;
  ponds: { id: string; name: string }[];
}

interface ConsolidatedReminderEntry {
  userId: string;
  farmId?: string | null;
  pondId?: string;
  message: string;
}

/**
 * Nhắc nhập dữ liệu môi trường nước (mỗi ao đang nuôi cần đo 1 lần/ngày):
 *  - 17:00: gửi 1 thông báo tổng duy nhất cho mỗi KỸ THUẬT VIÊN (gộp toàn bộ trại & ao còn thiếu).
 *  - 21:00: nếu vẫn còn ao chưa đo -> gửi 1 thông báo tổng cho mỗi QUẢN LÝ TRANG TRẠI
 *    VÀ 1 thông báo tổng nhắc lại cho mỗi KỸ THUẬT VIÊN (gộp toàn bộ trại & ao còn thiếu).
 * Nông dân (FARMER) không thuộc phạm vi nhắc nhở này.
 */
@Injectable()
export class WaterQualityReminderService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WaterQualityReminderService.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) { }

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Mỗi phút kiểm tra xem đợt nhắc nào đang mở. Chống trùng bằng kiểm tra DB nên an toàn khi restart. */
  async tick(now = new Date()) {
    if (this.running) return;
    this.running = true;
    try {
      const clock = getVietnamClock(now);
      const window = reminderWindowOf(clock.hour);
      if (window === 'TECHNICIAN') {
        await this.remindTechnicians(clock.dateKey, 'FIRST');
      } else if (window === 'MANAGER') {
        // 21:00: gộp thành 1 thông báo tổng cho từng Quản lý và 1 thông báo tổng nhắc lại cho từng KTV
        await Promise.all([
          this.remindManagers(clock.dateKey),
          this.remindTechnicians(clock.dateKey, 'LATE'),
        ]);
      }
    } catch (err: any) {
      this.logger.warn(`Nhắc nhập môi trường nước thất bại: ${err?.message ?? err}`);
    } finally {
      this.running = false;
    }
  }

  /**
   * Gửi 1 thông báo tổng duy nhất cho mỗi Kỹ thuật viên (gộp toàn bộ trại & ao còn thiếu).
   * - slot = 'FIRST' (17:00): nhắc lần 1 trước 21:00.
   * - slot = 'LATE'  (21:00): nhắc lại lần 2 khi đã 21:00 mà vẫn còn ao chưa đo.
   */
  async remindTechnicians(
    dateKey: string,
    slot: TechnicianReminderSlot = 'FIRST',
  ) {
      const missing = await this.findMissingByFarm(dateKey);
      if (missing.length === 0) return 0;

      const farmsByTech = new Map<string, MissingFarm[]>();
      for (const farm of missing) {
        const technicians = await this.findTechnicians(farm.farmId);
        for (const tech of technicians) {
          const list = farmsByTech.get(tech.userId) ?? [];
          list.push(farm);
          farmsByTech.set(tech.userId, list);
        }
      }
      if (farmsByTech.size === 0) return 0;

      const title =
        slot === 'LATE'
          ? TECHNICIAN_LATE_REMINDER_TITLE
          : TECHNICIAN_REMINDER_TITLE;

      const entries: ConsolidatedReminderEntry[] = [];
      for (const [userId, userFarms] of farmsByTech.entries()) {
        const totalPonds = userFarms.reduce((sum, f) => sum + f.ponds.length, 0);
        const singleFarm = userFarms.length === 1 ? userFarms[0] : null;
        const farmId = singleFarm ? singleFarm.farmId : null;
        // Chỉ gắn pondId khi tổng cộng chỉ còn đúng 1 ao ở 1 trại -> bấm vào mở thẳng ao đó
        const pondId =
          singleFarm && singleFarm.ponds.length === 1
            ? singleFarm.ponds[0].id
            : undefined;

        const scopeText = singleFarm
          ? `${totalPonds} ao: ${pondList(singleFarm)} (trại ${singleFarm.farmName})`
          : `${totalPonds} ao tại ${userFarms.length} trang trại: ${userFarms
            .map((f) => `${f.farmName} (${pondList(f)})`)
            .join('; ')}`;

        const message =
        slot === 'LATE'
          ? `Đã 21:00, bạn vẫn chưa đo môi trường nước hôm nay cho ${scopeText}. Hệ thống đã báo cáo quản lý trang trại, vui lòng đo và bổ sung ngay.`
          : `Bạn chưa đo môi trường nước hôm nay cho ${scopeText}. Vui lòng đo và nhập số liệu trước 21:00.`;

        entries.push({ userId, farmId, pondId, message });
      }

      return this.notifyConsolidatedOnce(entries, dateKey, title);
    }

  /**
   * 21:00: gửi 1 thông báo tổng duy nhất cho mỗi Quản lý trang trại
   * (gộp toàn bộ các trại & các ao chưa nhập dữ liệu môi trường nước hôm nay).
   */
  async remindManagers(dateKey: string) {
      const missing = await this.findMissingByFarm(dateKey);
      if (missing.length === 0) return 0;

      const itemsByManager = new Map<
        string,
        Array<{
          farm: MissingFarm;
          technicians: Array<{ userId: string; fullName: string }>;
        }>
      >();

      for (const farm of missing) {
        const [managerIds, technicians] = await Promise.all([
          this.findManagerIds(farm.farmId),
          this.findTechnicians(farm.farmId),
        ]);
        for (const managerId of managerIds) {
          const list = itemsByManager.get(managerId) ?? [];
          list.push({ farm, technicians });
          itemsByManager.set(managerId, list);
        }
      }
      if (itemsByManager.size === 0) return 0;

      const entries: ConsolidatedReminderEntry[] = [];
      for (const [userId, items] of itemsByManager.entries()) {
        const totalPonds = items.reduce((sum, x) => sum + x.farm.ponds.length, 0);
        const single = items.length === 1 ? items[0] : null;
        const farmId = single ? single.farm.farmId : null;
        const pondId =
          single && single.farm.ponds.length === 1
            ? single.farm.ponds[0].id
            : undefined;

        let message: string;
        if (single) {
          const techPart =
            single.technicians.length > 0
              ? `KTV phụ trách: ${single.technicians.map((t) => t.fullName).join(', ')} (đã được nhắc lúc 17:00 và 21:00).`
              : 'Trại chưa có kỹ thuật viên phụ trách.';
          message = `Trại ${single.farm.farmName} chưa đo môi trường nước hôm nay cho ${totalPonds} ao: ${pondList(single.farm)}. ${techPart}`;
        } else {
          const detail = items
            .map(({ farm, technicians }) => {
              const techText =
                technicians.length > 0
                  ? `KTV: ${technicians.map((t) => t.fullName).join(', ')}`
                  : 'chưa có kỹ thuật viên phụ trách';
              return `${farm.farmName}: ${pondList(farm)} (${techText})`;
            })
            .join('; ');
          message = `Tổng hợp 21:00: Còn ${totalPonds} ao tại ${items.length} trang trại chưa đo môi trường nước hôm nay — ${detail}.`;
        }

        entries.push({ userId, farmId, pondId, message });
      }

      return this.notifyConsolidatedOnce(entries, dateKey, MANAGER_REMINDER_TITLE);
    }

  /**
   * Các trại có ao đang nuôi (vụ ACTIVE) chưa có bản ghi môi trường nước nào trong ngày.
   * Bỏ qua ao có vụ được tạo sau 17:00 hôm đó (đã qua giờ nhắc kỹ thuật viên).
   */
  async findMissingByFarm(dateKey: string): Promise < MissingFarm[] > {
      const { start, end } = dayRangeOf(dateKey);
      const cutoff = new Date(start.getTime() + TECHNICIAN_REMINDER_HOUR * 60 * 60 * 1000);
      const ponds = await this.prisma.pond.findMany({
        where: {
          farm: { deletedAt: null, workspace: { status: 'ACTIVE' } },
          crops: { some: { status: 'ACTIVE', createdAt: { lt: cutoff } } },
        },
        select: {
          id: true,
          name: true,
          farmId: true,
          farm: { select: { name: true } },
        },
        orderBy: { name: 'asc' },
      });
      if(ponds.length === 0) return [];

      const recorded = await this.prisma.waterQualityRecord.findMany({
        where: {
          pondId: { in: ponds.map((p) => p.id) },
          recordTime: { gte: start, lt: end },
        },
        select: { pondId: true },
        distinct: ['pondId'],
      });
      const recordedIds = new Set(recorded.map((r) => r.pondId));

      const byFarm = new Map<string, MissingFarm>();
      for(const pond of ponds) {
        if (recordedIds.has(pond.id)) continue;
        const entry = byFarm.get(pond.farmId) ?? {
          farmId: pond.farmId,
          farmName: pond.farm.name,
          ponds: [],
        };
        entry.ponds.push({ id: pond.id, name: pond.name });
        byFarm.set(pond.farmId, entry);
      }
    return Array.from(byFarm.values());
    }

  /** Kỹ thuật viên đang làm việc tại trại (tài khoản còn hoạt động, đúng role TECHNICIAN). */
  private async findTechnicians(farmId: string) {
    const staff = await this.prisma.farmStaff.findMany({
      where: {
        farmId,
        role: 'TECHNICIAN',
        isActive: true,
        user: { isActive: true, role: 'TECHNICIAN' },
      },
      select: { userId: true, user: { select: { fullName: true } } },
    });
    return staff.map((s) => ({ userId: s.userId, fullName: s.user.fullName }));
  }

  /** Chỉ tài khoản FARM_MANAGER: chủ trại (nếu là quản lý) và quản lý trong workspace. Không gồm nông dân. */
  private async findManagerIds(farmId: string): Promise<string[]> {
    const farm = await this.prisma.farm.findUnique({
      where: { id: farmId },
      select: {
        workspaceId: true,
        owner: { select: { id: true, role: true, isActive: true } },
      },
    });
    if (!farm) return [];
    const ids = new Set<string>();
    if (farm.owner?.role === 'FARM_MANAGER' && farm.owner.isActive) ids.add(farm.owner.id);
    if (farm.workspaceId) {
      const members = await this.prisma.workspaceMember.findMany({
        where: {
          workspaceId: farm.workspaceId,
          isActive: true,
          user: { role: 'FARM_MANAGER', isActive: true },
        },
        select: { userId: true },
      });
      members.forEach((m) => ids.add(m.userId));
    }
    return Array.from(ids);
  }

    /**
     * Gửi ĐÚNG 1 thông báo tổng cho mỗi người nhận trong đợt, bỏ qua người đã nhận đợt này trong ngày.
     * Gom các người nhận có cùng nội dung/phạm vi để tạo theo lô trong 1 lần gọi DB.
     */
    private async notifyConsolidatedOnce(
      entries: ConsolidatedReminderEntry[],
      dateKey: string,
      title: string,
    ) {
      const uniqueUserIds = Array.from(
        new Set(entries.map((e) => e.userId).filter(Boolean)),
      );
      if (uniqueUserIds.length === 0) return 0;

      const { start } = dayRangeOf(dateKey);
      const already = await this.prisma.notification.findMany({
        where: {
          title,
          userId: { in: uniqueUserIds },
          createdAt: { gte: start },
        },
        select: { userId: true },
      });
      const alreadySet = new Set(already.map((n) => n.userId));
      const pending = entries.filter(
        (e) => e.userId && !alreadySet.has(e.userId),
      );
      if (pending.length === 0) return 0;

      const batches = new Map<
        string,
        { farmId?: string | null; pondId?: string; message: string; userIds: string[] }
      >();
      for (const entry of pending) {
        const key = `${entry.farmId ?? ''}::${entry.pondId ?? ''}::${entry.message}`;
        const existing = batches.get(key) ?? {
          farmId: entry.farmId ?? null,
          pondId: entry.pondId,
          message: entry.message,
          userIds: [],
        };
        existing.userIds.push(entry.userId);
        batches.set(key, existing);
      }

      for (const batch of batches.values()) {
        await this.notifications.createWaterRecordReminders({
          farmId: batch.farmId,
          pondId: batch.pondId,
          recipientUserIds: batch.userIds,
          level: NotificationLevel.WARNING,
          title,
          message: batch.message,
        });
      }

      return pending.length;
    }
}

function pondList(farm: MissingFarm) {
  return farm.ponds.map((p) => p.name).join(', ');
}
