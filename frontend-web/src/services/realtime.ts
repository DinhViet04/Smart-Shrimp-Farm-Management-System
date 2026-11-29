import {
  io,
  type ManagerOptions,
  type Socket,
  type SocketOptions,
} from 'socket.io-client';

const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3000';

/** Tên các nhóm dữ liệu backend phát qua sự kiện `dataChanged`. */
export type RealtimeResource =
  | 'farms'
  | 'ponds'
  | 'crops'
  | 'environment'
  | 'water-quality'
  | 'incidents'
  | 'inventory'
  | 'suppliers'
  | 'farm-staffs'
  | 'feeding-logs'
  | 'shrimp-health'
  | 'shrimp-size'
  | 'survival-rate'
  | 'notifications'
  | 'users'
  | 'workspaces'
  | 'market-prices'
  | 'knowledge';

export interface DataChangedEvent {
  resource: RealtimeResource;
  resources: RealtimeResource[];
  action: 'created' | 'updated' | 'deleted';
  farmId?: string | null;
  entityId?: string | null;
  actorId?: string | null;
  at: string;
}

type Listener = (event: DataChangedEvent) => void;

// ── Thao tác ghi dữ liệu do chính tab này thực hiện ─────────────────────────
// Dùng để bỏ qua lần tải lại thừa: trang vừa lưu đã tự tải lại, sau đó server
// còn gửi sự kiện realtime của chính người dùng này về.
const OWN_CHANGE_WINDOW_MS = 5000;
const recentLocalMutations = new Map<string, number>();

/** Ghi nhận request ghi (POST/PUT/PATCH/DELETE) của tab này, theo nhóm route `/api/<root>`. */
export function markLocalMutation(url: string, method?: string) {
  const m = (method || 'GET').toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return;
  const match = url.match(/\/api\/([^/?#]+)/);
  if (match) recentLocalMutations.set(match[1], Date.now());
}

/** Sự kiện do chính người dùng này gây ra từ tab này, qua đúng route của resource đó. */
export function isOwnRecentChange(event: DataChangedEvent): boolean {
  if (!event.actorId) return false;
  const at = recentLocalMutations.get(event.resource);
  if (!at || Date.now() - at > OWN_CHANGE_WINDOW_MS) return false;
  try {
    const user = JSON.parse(localStorage.getItem('user') || '{}');
    return (user?.id ?? user?.userId) === event.actorId;
  } catch {
    return false;
  }
}

// Hook chạy với MỌI sự kiện (vd: xóa cache) — không giữ kết nối socket mở.
const globalHooks = new Set<Listener>();
export function registerDataChangedHook(hook: Listener) {
  globalHooks.add(hook);
}
type ReconnectListener = () => void;

const getToken = () =>
  localStorage.getItem('accessToken') || localStorage.getItem('token');

// ── Socket dùng chung ───────────────────────────────────────────────────────
// socket.io KHÔNG gộp kết nối khi cùng một namespace bị mở nhiều lần, nên trước đây
// mỗi màn hình tạo một kết nối riêng (tới 6 kết nối mỗi tab). Giờ mỗi tab chỉ giữ
// MỘT kết nối; các màn hình nhận một "handle" và chỉ gỡ listener của chính mình.

type AnyFn = (...args: unknown[]) => void;

let sharedSocket: Socket | null = null;
let sharedToken: string | null = null;
let sharedRefCount = 0;

/**
 * - Token đọc lại MỖI lần (re)connect → không bị kẹt token cũ sau khi HTTP đã refresh.
 * - Server ngắt kết nối (thường do access token hết hạn khi reconnect) thì socket.io
 *   KHÔNG tự kết nối lại → refresh token rồi tự connect lại.
 * - `tryAllTransports`: nếu proxy không hỗ trợ WebSocket thì lùi về HTTP long-polling.
 */
function openSharedSocket(): Socket {
  const s = io(`${apiUrl}/notifications`, {
    transports: ['websocket', 'polling'],
    tryAllTransports: true,
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
    auth: (cb) => cb({ token: getToken() }),
  });

  let authRetries = 0;
  let stableTimer: ReturnType<typeof setTimeout> | undefined;
  s.on('connect', () => {
    clearTimeout(stableTimer);
    // Chỉ reset bộ đếm khi kết nối giữ được một lúc (server ngắt ngay sau connect nếu token sai)
    stableTimer = setTimeout(() => {
      authRetries = 0;
    }, 10_000);
  });
  s.on('disconnect', async (reason) => {
    clearTimeout(stableTimer);
    if (reason !== 'io server disconnect' || authRetries >= 3) return;
    authRetries += 1;
    try {
      const { refreshAccessToken } = await import('../utils/api');
      const fresh = await refreshAccessToken();
      if ((fresh || getToken()) && s === sharedSocket) {
        setTimeout(() => {
          if (s === sharedSocket) s.connect();
        }, 1000 * authRetries);
      }
    } catch (err) {
      console.error('[realtime] reconnect error', err);
    }
  });

  return s;
}

function closeSharedSocket() {
  sharedSocket?.disconnect();
  sharedSocket = null;
  sharedToken = null;
  sharedRefCount = 0;
}

/**
 * Lấy kết nối tới namespace `/notifications` (dùng chung trong tab).
 *
 * Trả về một handle có giao diện như `Socket`: `on/off/emit/timeout/connected`… dùng như
 * bình thường; `disconnect()` chỉ gỡ các listener đã đăng ký qua handle này, kết nối thật
 * chỉ đóng khi không còn màn hình nào dùng. Nếu socket đã kết nối sẵn, listener `connect`
 * đăng ký sau vẫn được gọi một lần (giống như vừa tạo kết nối mới).
 */
export function createNotificationSocket(
  // Giữ tham số để tương thích chỗ gọi cũ; cấu hình kết nối nay do socket dùng chung quyết định.
  _options: Partial<ManagerOptions & SocketOptions> = {},
): Socket {
  const token = getToken();
  // Người dùng khác đăng nhập trong cùng tab → mở kết nối mới cho token mới.
  if (sharedSocket && token && sharedToken && token !== sharedToken && !sharedSocket.connected) {
    closeSharedSocket();
  }
  if (!sharedSocket) {
    sharedSocket = openSharedSocket();
    sharedToken = token;
  }
  sharedRefCount += 1;

  const target = sharedSocket;
  const own: Array<[string, AnyFn]> = [];
  let released = false;

  const handle: Socket = new Proxy(target, {
    get(t, prop) {
      if (prop === 'on') {
        return (event: string, fn: AnyFn) => {
          if (released) return handle;
          own.push([event, fn]);
          t.on(event, fn);
          if (event === 'connect' && t.connected) {
            queueMicrotask(() => {
              if (!released) fn();
            });
          }
          return handle;
        };
      }
      if (prop === 'off') {
        return (event?: string, fn?: AnyFn) => {
          for (let i = own.length - 1; i >= 0; i -= 1) {
            const [ev, f] = own[i];
            if ((event === undefined || ev === event) && (fn === undefined || f === fn)) {
              t.off(ev, f);
              own.splice(i, 1);
            }
          }
          return handle;
        };
      }
      if (prop === 'disconnect' || prop === 'close') {
        return () => {
          if (released) return handle;
          released = true;
          own.forEach(([ev, f]) => t.off(ev, f));
          own.length = 0;
          // Chỉ giảm đếm nếu đây vẫn là socket đang dùng (không phải socket cũ trước khi đăng xuất)
          if (t === sharedSocket) {
            sharedRefCount = Math.max(0, sharedRefCount - 1);
            if (sharedRefCount === 0) closeSharedSocket();
          }
          return handle;
        };
      }
      if (prop === 'connected') return !released && t.connected;
      const value = Reflect.get(t, prop, t);
      return typeof value === 'function' ? value.bind(t) : value;
    },
  });

  return handle;
}

// ── Sự kiện `dataChanged` ──────────────────────────────────────────────────
let dataSocket: Socket | null = null;
let hasConnectedOnce = false;
const listeners = new Set<Listener>();
const reconnectListeners = new Set<ReconnectListener>();

function ensureDataSocket() {
  if (dataSocket || !getToken()) return;
  hasConnectedOnce = false;
  dataSocket = createNotificationSocket();

  dataSocket.on('connect', () => {
    // Sau khi mất kết nối, dữ liệu có thể đã đổi → yêu cầu các màn hình tải lại.
    if (hasConnectedOnce) reconnectListeners.forEach((fn) => fn());
    hasConnectedOnce = true;
  });
  dataSocket.on('dataChanged', (event: DataChangedEvent) => {
    // Hook toàn cục (xóa cache) phải chạy TRƯỚC khi các màn hình tải lại
    globalHooks.forEach((fn) => {
      try {
        fn(event);
      } catch (err) {
        console.error('[realtime] hook error', err);
      }
    });
    listeners.forEach((fn) => {
      try {
        fn(event);
      } catch (err) {
        console.error('[realtime] listener error', err);
      }
    });
  });
}

/** Đăng ký nhận sự kiện thay đổi dữ liệu. Trả về hàm hủy đăng ký. */
export function subscribeDataChanged(
  listener: Listener,
  onReconnect?: ReconnectListener,
): () => void {
  ensureDataSocket();
  listeners.add(listener);
  if (onReconnect) reconnectListeners.add(onReconnect);
  return () => {
    listeners.delete(listener);
    if (onReconnect) reconnectListeners.delete(onReconnect);
    if (listeners.size === 0 && dataSocket) {
      dataSocket.disconnect();
      dataSocket = null;
    }
  };
}

/** Gọi khi đăng xuất để đóng kết nối realtime của phiên hiện tại. */
export function disconnectRealtime() {
  dataSocket = null;
  closeSharedSocket();
}
