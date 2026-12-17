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
export const MANAGER_REMINDER_TITLE = 'Chưa nhập dữ liệu môi trường nước hôm nay';

export type ReminderWindow = 'TECHNICIAN' | 'MANAGER' | null;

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

/**
 * Nhắc nhập dữ liệu môi trường nước (mỗi ao đang nuôi cần đo 1 lần/ngày):
 *  - 17:00: nhắc KỸ THUẬT VIÊN của trại còn ao chưa đo.
 *  - 21:00: nếu vẫn chưa đo, báo QUẢN LÝ TRANG TRẠI (kèm tên KTV phụ trách).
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
  ) {}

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
        await this.remindTechnicians(clock.dateKey);
      } else if (window === 'MANAGER') {
        await this.remindManagers(clock.dateKey);
      }
    } catch (err: any) {
      this.logger.warn(`Nhắc nhập môi trường nước thất bại: ${err?.message ?? err}`);
    } finally {
      this.running = false;
    }
  }

  async remindTechnicians(dateKey: string) {
    const missing = await this.findMissingByFarm(dateKey);
    let sent = 0;
    for (const farm of missing) {
      const technicians = await this.findTechnicians(farm.farmId);
      const message =
        `Bạn chưa đo môi trường nước hôm nay cho: ${pondList(farm)} (trại ${farm.farmName}). ` +
        `Vui lòng đo và nhập số liệu trước 21:00.`;
      sent += await this.notifyOnce(
        farm,
        technicians.map((t) => t.userId),
        dateKey,
        TECHNICIAN_REMINDER_TITLE,
        message,
      );
    }
    return sent;
  }

  async remindManagers(dateKey: string) {
    const missing = await this.findMissingByFarm(dateKey);
    let sent = 0;
    for (const farm of missing) {
      const [managerIds, technicians] = await Promise.all([
        this.findManagerIds(farm.farmId),
        this.findTechnicians(farm.farmId),
      ]);
      const techPart =
        technicians.length > 0
          ? `KTV phụ trách: ${technicians.map((t) => t.fullName).join(', ')} (đã được nhắc lúc 17:00).`
          : 'Trại chưa có kỹ thuật viên phụ trách.';
      const message =
        `Trại ${farm.farmName} chưa đo môi trường nước hôm nay cho: ${pondList(farm)}. ${techPart}`;
      sent += await this.notifyOnce(farm, managerIds, dateKey, MANAGER_REMINDER_TITLE, message);
    }
    return sent;
  }

  /**
   * Các trại có ao đang nuôi (vụ ACTIVE) chưa có bản ghi môi trường nước nào trong ngày.
   * Bỏ qua ao có vụ được tạo sau 17:00 hôm đó (đã qua giờ nhắc kỹ thuật viên).
   */
  async findMissingByFarm(dateKey: string): Promise<MissingFarm[]> {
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
    if (ponds.length === 0) return [];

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
    for (const pond of ponds) {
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

  /** Gửi một thông báo cho mỗi người nhận trong trại, bỏ qua người đã nhận trong ngày. */
  private async notifyOnce(
    farm: MissingFarm,
    userIds: string[],
    dateKey: string,
    title: string,
    message: string,
  ) {
    const unique = Array.from(new Set(userIds.filter(Boolean)));
    if (unique.length === 0) return 0;

    const { start } = dayRangeOf(dateKey);
    const already = await this.prisma.notification.findMany({
      where: { farmId: farm.farmId, title, userId: { in: unique }, createdAt: { gte: start } },
      select: { userId: true },
    });
    const alreadySet = new Set(already.map((n) => n.userId));
    const recipients = unique.filter((id) => !alreadySet.has(id));
    if (recipients.length === 0) return 0;

    await this.notifications.createWaterRecordReminders({
      farmId: farm.farmId,
      // Chỉ còn 1 ao chưa đo -> gắn ao để bấm thông báo mở thẳng ao đó
      pondId: farm.ponds.length === 1 ? farm.ponds[0].id : undefined,
      recipientUserIds: recipients,
      level: NotificationLevel.WARNING,
      title,
      message,
    });
    return recipients.length;
  }
}

function pondList(farm: MissingFarm) {
  return farm.ponds.map((p) => p.name).join(', ');
}
