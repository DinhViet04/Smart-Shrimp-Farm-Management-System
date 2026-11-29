import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';

export interface PushNotificationPayload {
  id?: string;
  title?: string;
  message?: string;
  level?: string;
  farmId?: string | null;
  pondId?: string | null;
  incidentId?: string | null;
  category?: string;
}

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const EXPO_BATCH_SIZE = 100;
const EXPO_TOKEN_REGEX = /^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/;

@Injectable()
export class ExpoPushService {
  private readonly logger = new Logger(ExpoPushService.name);

  constructor(private readonly prisma: PrismaService) {}

  isValidExpoPushToken(token: string): boolean {
    return typeof token === 'string' && EXPO_TOKEN_REGEX.test(token.trim());
  }

  async registerToken(userId: string, token: string, platform?: string) {
    const trimmed = token?.trim();
    if (!this.isValidExpoPushToken(trimmed)) {
      return { registered: false, reason: 'INVALID_TOKEN' as const };
    }

    await this.prisma.devicePushToken.upsert({
      where: { token: trimmed },
      update: {
        userId,
        platform: platform || null,
      },
      create: {
        userId,
        token: trimmed,
        platform: platform || null,
      },
    });

    return { registered: true };
  }

  async unregisterToken(userId: string, token: string) {
    const trimmed = token?.trim();
    if (!trimmed) return { removed: false };

    await this.prisma.devicePushToken.deleteMany({
      where: {
        userId,
        token: trimmed,
      },
    });

    return { removed: true };
  }

  async sendToUser(userId: string, notification: PushNotificationPayload) {
    if (!userId) return;
    await this.sendToUsers([{ userId, notification }]);
  }

  /**
   * Gửi push cho nhiều người nhận: lấy token của tất cả bằng 1 truy vấn và gửi theo lô
   * (Expo nhận tối đa 100 message mỗi request).
   */
  async sendToUsers(
    items: Array<{ userId: string; notification: PushNotificationPayload }>,
  ) {
    const valid = (items || []).filter((i) => i?.userId);
    if (valid.length === 0 || !this.prisma?.devicePushToken) return;

    try {
      const userIds = Array.from(new Set(valid.map((i) => i.userId)));
      const devices = await this.prisma.devicePushToken.findMany({
        where: { userId: { in: userIds } },
        select: { token: true, userId: true },
      });

      const tokensByUser = new Map<string, string[]>();
      for (const d of devices) {
        if (!this.isValidExpoPushToken(d.token)) continue;
        const list = tokensByUser.get(d.userId) ?? [];
        list.push(d.token);
        tokensByUser.set(d.userId, list);
      }
      if (tokensByUser.size === 0) return;

      const messages: Array<{ to: string } & Record<string, unknown>> = [];
      for (const { userId, notification } of valid) {
        for (const to of tokensByUser.get(userId) ?? []) {
          messages.push(this.buildMessage(to, notification));
        }
      }

      for (let i = 0; i < messages.length; i += EXPO_BATCH_SIZE) {
        await this.postBatch(messages.slice(i, i + EXPO_BATCH_SIZE));
      }
    } catch (error) {
      this.logger.warn(
        `Failed to send Expo push notifications: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private buildMessage(to: string, notification: PushNotificationPayload) {
    const isDanger = notification.level === 'DANGER';
    return {
      to,
      sound: 'default',
      title: notification.title || 'SSFM Thông báo',
      body: notification.message || '',
      priority: isDanger ? 'high' : 'default',
      channelId: isDanger ? 'alerts-danger' : 'alerts-default',
      data: {
        notificationId: notification.id ?? null,
        level: notification.level ?? 'INFO',
        farmId: notification.farmId ?? null,
        pondId: notification.pondId ?? null,
        incidentId: notification.incidentId ?? null,
        category: notification.category ?? 'ALERT',
      },
    };
  }

  private async postBatch(messages: Array<{ to: string }>) {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Accept-Encoding': 'gzip, deflate',
      'Content-Type': 'application/json',
    };
    if (process.env.EXPO_ACCESS_TOKEN) {
      headers.Authorization = `Bearer ${process.env.EXPO_ACCESS_TOKEN}`;
    }

    const response = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify(messages),
    });

    if (!response.ok) {
      this.logger.warn(`Expo Push API returned HTTP ${response.status}`);
      return;
    }

    const result = (await response.json()) as {
      data?: Array<{
        status?: string;
        details?: { error?: string };
      }>;
    };

    const tickets = Array.isArray(result?.data) ? result.data : [];
    const invalidTokens: string[] = [];
    tickets.forEach((ticket, idx) => {
      if (
        ticket?.status === 'error' &&
        ticket?.details?.error === 'DeviceNotRegistered' &&
        messages[idx]?.to
      ) {
        invalidTokens.push(messages[idx].to);
      }
    });

    if (invalidTokens.length > 0) {
      await this.prisma.devicePushToken.deleteMany({
        where: { token: { in: invalidTokens } },
      });
    }
  }
}
