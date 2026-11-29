import type { StoredUser } from '../types/user';

/** Phản hồi 403 của API đăng nhập khi tài khoản đang chờ xoá. */
export interface PendingDeletionInfo {
  code: 'ACCOUNT_PENDING_DELETION';
  message: string;
  scheduledAt: string;
  restoreToken: string;
}

/** Kết quả đăng nhập (dùng chung cho đăng nhập thường, Google, khôi phục tài khoản). */
export interface LoginResult {
  accessToken: string;
  refreshToken?: string;
  user: StoredUser;
  joinedFarm?: { name: string } | null;
}

export const isPendingDeletion = (data: unknown): data is PendingDeletionInfo =>
  !!data &&
  typeof data === 'object' &&
  (data as { code?: string }).code === 'ACCOUNT_PENDING_DELETION' &&
  typeof (data as { restoreToken?: unknown }).restoreToken === 'string';
