import { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Clock, Loader2, RotateCcw } from 'lucide-react';
import type { LoginResult, PendingDeletionInfo } from '../utils/accountDeletion';

interface Props {
  pending: PendingDeletionInfo | null;
  /** Nhận kết quả đăng nhập (accessToken, user…) sau khi khôi phục thành công. */
  onRestored: (data: LoginResult) => void;
  onCancel: () => void;
}

/** Hỏi người dùng có muốn khôi phục tài khoản đang trong thời gian chờ xoá không. */
export default function RestoreAccountModal({ pending, onRestored, onCancel }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const restore = async () => {
    if (!pending) return;
    setLoading(true);
    setError('');
    try {
      const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3000';
      const res = await fetch(`${apiUrl}/api/auth/restore-account`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Auth-Transport': 'cookie' },
        body: JSON.stringify({ restoreToken: pending.restoreToken }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(Array.isArray(data.message) ? data.message[0] : data.message || 'Không thể khôi phục tài khoản');
        return;
      }
      onRestored(data);
    } catch {
      setError('Không thể kết nối đến máy chủ.');
    } finally {
      setLoading(false);
    }
  };

  const deadline = pending ? new Date(pending.scheduledAt).toLocaleDateString('vi-VN') : '';

  return (
    <AnimatePresence>
      {pending && (
        <motion.div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="restore-account-title"
        >
          <motion.div
            className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl"
            initial={{ opacity: 0, y: 24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
          >
            <div className="px-6 pb-4 pt-6 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-600">
                <Clock className="h-6 w-6" />
              </div>
              <h2 id="restore-account-title" className="mt-4 text-xl font-bold text-slate-900">
                Tài khoản đang chờ xoá
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                Bạn đã yêu cầu xoá tài khoản này. Tài khoản sẽ bị xoá vĩnh viễn vào ngày{' '}
                <strong>{deadline}</strong>.
              </p>
              <p className="mt-2 text-sm text-slate-600">
                Khôi phục để huỷ yêu cầu xoá và tiếp tục sử dụng như bình thường.
              </p>
              {error && (
                <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
                  {error}
                </div>
              )}
            </div>
            <div className="flex gap-3 px-6 pb-6">
              <button
                type="button"
                onClick={() => {
                  setError('');
                  onCancel();
                }}
                disabled={loading}
                className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Không, giữ yêu cầu xoá
              </button>
              <button
                type="button"
                onClick={() => void restore()}
                disabled={loading}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-600 to-cyan-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:from-sky-700 hover:to-cyan-700 disabled:opacity-50"
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
                Khôi phục tài khoản
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
