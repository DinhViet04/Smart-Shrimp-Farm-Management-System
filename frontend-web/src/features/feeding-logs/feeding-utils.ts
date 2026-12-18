import { DEFAULT_FEEDING_SESSIONS, type FeedingSession } from '../../services/feeding-log.service';

/** Ngày hôm nay theo giờ máy (YYYY-MM-DD). Không dùng toISOString vì đó là giờ UTC. */
export function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const WEEKDAYS = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];

/** "2026-11-23" → "Thứ hai, 23/11/2026" (đọc theo ngày, không lệch múi giờ) */
export function formatDayVN(isoDate: string): string {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const date = new Date(y, m - 1, d);
  return `${WEEKDAYS[date.getDay()]}, ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
}

export function isToday(isoDate: string): boolean {
  return isoDate.slice(0, 10) === localToday();
}

/** "Cử 1 (Sáng sớm)" → { name: "Cử 1", period: "Sáng sớm" } */
export function sessionInfo(session: FeedingSession) {
  const def = DEFAULT_FEEDING_SESSIONS.find((s) => s.session === session);
  const match = def?.label.match(/^(.*?)\s*\((.*)\)$/);
  return {
    name: match?.[1] ?? def?.label ?? session,
    period: match?.[2] ?? '',
    defaultTime: def?.defaultTime ?? '',
  };
}

export const roundKg = (n: number) => Math.round(n * 100) / 100;

/** Cho phép ghi nhận sớm tối đa 30 phút trước giờ dự kiến của cử ăn */
export const EARLY_FEEDING_GRACE_MINUTES = 30;

export function parseHHmmMinutes(hhmm: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec((hhmm || '').trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function formatMinutesHHmm(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, totalMinutes));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export interface SessionTimeStatus {
  /** Ngày chọn nằm ở tương lai so với hôm nay */
  isFutureDate: boolean;
  /** Cử nằm ở tương lai (chưa đến giờ mở ghi nhận: trước giờ cử quá 30 phút). Cử đã qua giờ luôn là false. */
  isFutureSession: boolean;
  /** Thời điểm (HH:mm) bắt đầu mở bấm "Đã cho ăn" */
  unlocksAt: string;
}

/**
 * Kiểm tra trạng thái thời gian thực của 1 cử cho ăn:
 * - Ngày quá khứ: luôn cho phép hoàn thành.
 * - Ngày hôm nay: cử đã qua giờ (vd 15:00 bấm lúc 16:00, 21:00) LUÔN cho phép hoàn thành;
 *   chỉ chặn cử tương lai chưa đến giờ mở (giờ cử − 30 phút).
 * - Ngày tương lai: chặn.
 */
export function getSessionTimeStatus(
  isoDate: string,
  timeHHmm: string,
  now: Date = new Date(),
): SessionTimeStatus {
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const targetDate = (isoDate || '').slice(0, 10);
  const sessionMinutes = parseHHmmMinutes(timeHHmm);
  const unlockMinutes = sessionMinutes !== null ? Math.max(0, sessionMinutes - EARLY_FEEDING_GRACE_MINUTES) : 0;
  const unlocksAt = sessionMinutes !== null ? formatMinutesHHmm(unlockMinutes) : '';

  if (targetDate > todayStr) {
    return { isFutureDate: true, isFutureSession: true, unlocksAt };
  }
  if (targetDate < todayStr || sessionMinutes === null) {
    return { isFutureDate: false, isFutureSession: false, unlocksAt };
  }

  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  return {
    isFutureDate: false,
    isFutureSession: nowMinutes < unlockMinutes,
    unlocksAt,
  };
}
