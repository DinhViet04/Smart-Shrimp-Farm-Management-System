import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  ConnectedSocket,
  MessageBody,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { getAllowedOrigins } from '../../config/environment.js';
import { PrismaService } from '../../prisma/prisma.service.js';

// Tính lúc có request đầu tiên (không phải lúc import file): decorator chạy TRƯỚC khi
// ConfigModule nạp .env, nên tính sớm sẽ ra danh sách rỗng khi chạy bằng file .env.
let allowedOrigins: string[] | null = null;

@WebSocketGateway({
  maxHttpBufferSize: 64 * 1024,
  cors: {
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      allowedOrigins ??= getAllowedOrigins(process.env);
      const isAllowed =
        allowedOrigins.includes(origin) ||
        (process.env.NODE_ENV !== 'production' &&
          /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/.test(
            origin,
          ));
      return callback(null, isAllowed);
    },
    credentials: true,
  },
  namespace: '/notifications',
})
export class NotificationsGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server: Server;

  // Map of userId to their active socket IDs
  private userSockets: Map<string, Set<string>> = new Map();
  private eventBudgets = new Map<string, { count: number; resetAt: number }>();

  private async authorizeEvent(client: Socket) {
    const payload = client.data?.user;
    if (!payload?.sub || !Number.isFinite(payload.exp) || payload.exp * 1000 <= Date.now()) {
      client.disconnect(true);
      return null;
    }
    const now = Date.now();
    const budget = this.eventBudgets.get(payload.sub);
    if (budget && budget.resetAt > now && budget.count >= 60) return null;
    if (!budget || budget.resetAt <= now) {
      this.eventBudgets.set(payload.sub, { count: 1, resetAt: now + 60_000 });
    } else {
      budget.count += 1;
    }
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, role: true, isActive: true, deletedAt: true, deletionScheduledAt: true },
    });
    if (!user?.isActive || user.deletedAt || user.deletionScheduledAt) {
      client.disconnect(true);
      return null;
    }
    return { userId: user.id, role: user.role };
  }
  private chatMessageHandler?: (payload: {
    groupId: string;
    content: string;
    attachmentUrl?: string;
    attachmentName?: string;
    attachmentType?: string;
    attachmentSize?: number;
    replyToId?: string;
    clientMessageId?: string;
    user: { userId: string; role: any };
  }) => Promise<any>;

  private chatReceiptHandler?: (payload: {
    groupId: string;
    type: 'DELIVERED' | 'READ';
    user: { userId: string; role: any };
  }) => Promise<any>;

  registerChatMessageHandler(
    handler: (payload: {
      groupId: string;
      content: string;
      attachmentUrl?: string;
      attachmentName?: string;
      attachmentType?: string;
      attachmentSize?: number;
      replyToId?: string;
      clientMessageId?: string;
      user: { userId: string; role: any };
    }) => Promise<any>,
  ) {
    this.chatMessageHandler = handler;
  }

  registerChatReceiptHandler(
    handler: (payload: {
      groupId: string;
      type: 'DELIVERED' | 'READ';
      user: { userId: string; role: any };
    }) => Promise<any>,
  ) {
    this.chatReceiptHandler = handler;
  }

  @SubscribeMessage('sendChatMessage')
  async handleSendChatMessage(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    payload: {
      groupId?: string;
      content?: string;
      attachmentUrl?: string;
      attachmentName?: string;
      attachmentType?: string;
      attachmentSize?: number;
      replyToId?: string;
      clientMessageId?: string;
    },
  ) {
    if (!this.chatMessageHandler) {
      return { ok: false, error: 'Dịch vụ chat chưa sẵn sàng' };
    }
    try {
      const user = await this.authorizeEvent(client);
      if (!user) return { ok: false, error: 'Phiên hết hạn hoặc vượt giới hạn gửi sự kiện' };
      if (!payload || typeof payload.groupId !== 'string' ||
          (payload.content !== undefined && typeof payload.content !== 'string') ||
          (payload.content?.length ?? 0) > 2000 ||
          (['attachmentUrl', 'attachmentName', 'attachmentType', 'replyToId'] as const).some(
            (key) => payload[key] !== undefined &&
              (typeof payload[key] !== 'string' || payload[key].length > 2000),
          ) ||
          (payload.clientMessageId !== undefined &&
            (typeof payload.clientMessageId !== 'string' || payload.clientMessageId.length > 100)) ||
          (payload.attachmentSize !== undefined &&
            (!Number.isInteger(payload.attachmentSize) || payload.attachmentSize < 0 ||
              payload.attachmentSize > 10 * 1024 * 1024))) {
        return { ok: false, error: 'Dữ liệu tin nhắn không hợp lệ' };
      }
      const message = await this.chatMessageHandler({
        groupId: payload?.groupId || '',
        content: payload?.content || '',
        attachmentUrl: payload?.attachmentUrl,
        attachmentName: payload?.attachmentName,
        attachmentType: payload?.attachmentType,
        attachmentSize: payload?.attachmentSize,
        replyToId: payload?.replyToId,
        clientMessageId: payload?.clientMessageId,
        user,
      });
      return { ok: true, message };
    } catch (err: any) {
      return {
        ok: false,
        error: err?.message || 'Không thể gửi tin nhắn',
      };
    }
  }

  @SubscribeMessage('markChatReceipt')
  async handleMarkChatReceipt(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    payload: {
      groupId?: string;
      type?: 'DELIVERED' | 'READ';
    },
  ) {
    if (!this.chatReceiptHandler || typeof payload?.groupId !== 'string') {
      return { ok: false };
    }
    try {
      const user = await this.authorizeEvent(client);
      if (!user) return { ok: false };
      await this.chatReceiptHandler({
        groupId: payload.groupId,
        type: payload.type === 'READ' ? 'READ' : 'DELIVERED',
        user,
      });
      return { ok: true };
    } catch {
      return { ok: false };
    }
  }

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async handleConnection(client: Socket) {
    try {
      for (const [userId, budget] of this.eventBudgets) {
        if (budget.resetAt <= Date.now()) this.eventBudgets.delete(userId);
      }
      const token =
        client.handshake.auth?.token ||
        client.handshake.headers?.authorization?.split(' ')[1];
      if (!token) {
        client.disconnect();
        return;
      }

      const payload = await this.jwtService.verifyAsync(token, {
        secret: this.configService.get<string>('JWT_SECRET'),
      });

      if (typeof payload.sub !== 'string' || !Number.isFinite(payload.exp) ||
          payload.exp * 1000 <= Date.now() || (payload.type && payload.type !== 'access')) {
        client.disconnect(true);
        return;
      }
      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        select: { id: true, role: true, isActive: true, deletedAt: true, deletionScheduledAt: true },
      });
      const userId = payload.sub;
      if (!client.connected || !user?.isActive || user.deletedAt || user.deletionScheduledAt ||
          (this.userSockets.get(userId)?.size ?? 0) >= 5) {
        client.disconnect(true);
        return;
      }
      client.data.user = { ...payload, role: user.role };
      if (!this.userSockets.has(userId)) this.userSockets.set(userId, new Set());
      this.userSockets.get(userId)!.add(client.id);
      client.data.expirationTimer = setTimeout(
        () => client.disconnect(true),
        Math.min(payload.exp * 1000 - Date.now(), 2_147_483_647),
      );
      client.data.expirationTimer.unref?.();
      client.data.accountTimer = setInterval(() => {
        void this.prisma.user.findUnique({
          where: { id: userId },
          select: { isActive: true, deletedAt: true, deletionScheduledAt: true, role: true },
        }).then((current) => {
          if (!current?.isActive || current.deletedAt || current.deletionScheduledAt || current.role !== user.role) {
            client.disconnect(true);
          }
        }).catch(() => client.disconnect(true));
      }, 30_000);
      client.data.accountTimer.unref?.();

      // Join a room specific to this user to easily emit to all their devices
      await client.join(`user_${userId}`);
      if (user.role === 'ADMIN') await client.join('role_ADMIN');
    } catch {
      this.handleDisconnect(client);
      client.disconnect();
    }
  }

  handleDisconnect(client: Socket) {
    clearTimeout(client.data?.expirationTimer);
    clearInterval(client.data?.accountTimer);
    const userId =
      client.data.user?.sub || client.data.user?.userId || client.data.user?.id;
    if (userId && this.userSockets.has(userId)) {
      this.userSockets.get(userId)!.delete(client.id);
      if (this.userSockets.get(userId)!.size === 0) {
        this.userSockets.delete(userId);
      }
    }
  }

  /** Ngắt mọi kết nối realtime của một người dùng (đăng xuất mọi thiết bị, xoá tài khoản). */
  disconnectUser(userId: string) {
    if (!this.server || !userId) return;
    this.server.in(`user_${userId}`).disconnectSockets(true);
  }

  /**
   * Emit a notification to a specific user
   */
  sendNotificationToUser(userId: string, notification: any) {
    this.server.to(`user_${userId}`).emit('newNotification', notification);
  }

  sendSupportTicketCreated(ticket: unknown) {
    this.server.to('role_ADMIN').emit('supportTicketCreated', ticket);
  }

  sendSupportTicketUpdated(requesterId: string, ticket: unknown) {
    this.server
      .to('role_ADMIN')
      .to(`user_${requesterId}`)
      .emit('supportTicketUpdated', ticket);
  }

  sendChatMessageToUsers(userIds: string[], message: unknown) {
    if (!this.server || !userIds?.length) return;
    const rooms = Array.from(new Set(userIds)).map((id) => `user_${id}`);
    this.server.to(rooms).emit('newChatMessage', message);
  }

  sendChatReceiptToUsers(userIds: string[], receipt: unknown) {
    if (!this.server || !userIds?.length) return;
    const rooms = Array.from(new Set(userIds)).map((id) => `user_${id}`);
    this.server.to(rooms).emit('chatReceiptUpdated', receipt);
  }

  sendChatGroupUpdatedToUsers(userIds: string[], group: unknown) {
    if (!this.server || !userIds?.length) return;
    const rooms = Array.from(new Set(userIds)).map((id) => `user_${id}`);
    this.server.to(rooms).emit('chatGroupUpdated', group);
  }

  /**
   * Phát một sự kiện tới danh sách người dùng (mọi thiết bị của họ),
   * tùy chọn kèm toàn bộ quản trị viên.
   */
  emitToUsers(
    userIds: string[],
    event: string,
    payload: unknown,
    options: { includeAdmins?: boolean } = {},
  ) {
    if (!this.server) return;
    const rooms = Array.from(new Set(userIds.filter(Boolean))).map(
      (id) => `user_${id}`,
    );
    if (options.includeAdmins) rooms.push('role_ADMIN');
    if (!rooms.length) return;
    this.server.to(rooms).emit(event, payload);
  }

  /** Phát sự kiện tới mọi kết nối đã xác thực. */
  emitToAll(event: string, payload: unknown) {
    if (!this.server) return;
    this.server.emit(event, payload);
  }

  getRealtimeStats() {
    let totalConnections = 0;
    this.userSockets.forEach((sockets) => {
      totalConnections += sockets.size;
    });
    return {
      isReady: Boolean(this.server),
      onlineUsers: this.userSockets.size,
      totalConnections,
    };
  }
}
