import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  Crown,
  Loader2,
  ShieldAlert,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiFetch, logoutSession } from '../utils/api';

type SoleWorkspace = { id: string; name: string; farmCount: number; memberCount: number };

interface DeletionStatus {
  canDelete: boolean;
  blockers: {
    founderWorkspaces: FounderWorkspace[];
    soleManagerWorkspaces: SoleWorkspace[];
    lastAdmin: boolean;
  };
  graceDays: number;
  confirmMethod: 'PASSWORD' | 'EMAIL';
  email: string;
}

const readError = async (res: Response, fallback: string) => {
  try {
    const data = await res.json();
    return Array.isArray(data.message) ? data.message[0] : data.message || fallback;
  } catch {
    return fallback;
  }
};

type Candidate = { id: string; fullName: string; email: string };
type FounderWorkspace = { id: string; name: string; candidates: Candidate[] };

/** Tổ chức bạn là người tạo — chọn một đồng quản lý để nhượng quyền người tạo. */
function FounderTransferRow({
  item,
  onTransferred,
}: {
  item: FounderWorkspace;
  onTransferred: (message: string) => void;
}) {
  const [target, setTarget] = useState(item.candidates[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const transfer = async () => {
    if (!target) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch(`/api/workspaces/${item.id}/founder`, {
        method: 'PATCH',
        body: JSON.stringify({ newFounderId: target }),
      });
      if (!res.ok) {
        setError(await readError(res, 'Không thể nhượng quyền người tạo'));
        return;
      }
      const data = await res.json().catch(() => ({}));
      onTransferred(data.message || `Đã nhượng quyền người tạo "${item.name}".`);
    } catch {
      setError('Không thể kết nối đến máy chủ.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-amber-200 bg-white p-4">
      <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        <Crown className="h-4 w-4 text-amber-600" />
        {item.name}
      </div>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <select
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          disabled={busy}
          className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          aria-label={`Người nhận quyền người tạo ${item.name}`}
        >
          {item.candidates.map((c) => (
            <option key={c.id} value={c.id}>
              {c.fullName} ({c.email})
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => void transfer()}
          disabled={busy || !target}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-600 disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRightLeft className="h-4 w-4" />}
          Nhượng quyền
        </button>
      </div>
      {error && <p className="mt-2 text-xs text-rose-600">{error}</p>}
    </div>
  );
}

/** Tổ chức mà bạn là đồng quản lý duy nhất — thêm một đồng quản lý khác ngay tại đây. */
function SoleWorkspaceRow({
  item,
  onAdded,
}: {
  item: SoleWorkspace;
  onAdded: (message: string) => void;
}) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const add = async () => {
    if (!email.trim()) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch(`/api/workspaces/${item.id}/members`, {
        method: 'POST',
        body: JSON.stringify({ email: email.trim() }),
      });
      if (!res.ok) {
        setError(await readError(res, 'Không thể thêm đồng quản lý'));
        return;
      }
      const data = await res.json().catch(() => ({}));
      setEmail('');
      onAdded(data.message || `Đã thêm đồng quản lý cho "${item.name}".`);
    } catch {
      setError('Không thể kết nối đến máy chủ.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-amber-200 bg-white p-4">
      <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        <Users className="h-4 w-4 text-amber-600" />
        {item.name}
        <span className="text-xs font-normal text-slate-500">
          · {item.farmCount} trang trại · {item.memberCount} thành viên
        </span>
      </div>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={busy}
          placeholder="Gmail của đồng quản lý mới"
          className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          aria-label={`Thêm đồng quản lý cho ${item.name}`}
        />
        <button
          type="button"
          onClick={() => void add()}
          disabled={busy || !email.trim()}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-600 disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
          Thêm đồng quản lý
        </button>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        Email chưa có tài khoản sẽ nhận lời mời qua Gmail. Bạn xoá được tài khoản khi người
        đó đã trở thành đồng quản lý.
      </p>
      {error && <p className="mt-2 text-xs text-rose-600">{error}</p>}
    </div>
  );
}

/**
 * Mục "Xoá tài khoản" trong Cài đặt tài khoản.
 * Gửi yêu cầu → đăng xuất mọi thiết bị → xoá vĩnh viễn sau thời gian chờ
 * (đăng nhập lại trong thời gian đó để khôi phục).
 */
export default function DeleteAccountPanel() {
  const [status, setStatus] = useState<DeletionStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmValue, setConfirmValue] = useState('');
  const [acknowledged, setAcknowledged] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [scheduledAt, setScheduledAt] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const res = await apiFetch('/api/account/deletion');
      if (!res.ok) {
        setLoadError(await readError(res, 'Không tải được thông tin xoá tài khoản'));
        return;
      }
      setStatus(await res.json());
    } catch {
      setLoadError('Không thể kết nối đến máy chủ.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAdded = (message: string) => {
    setNotice(message);
    void load();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!status) return;
    setSubmitError('');
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/account/deletion', {
        method: 'POST',
        body: JSON.stringify(
          status.confirmMethod === 'PASSWORD'
            ? { password: confirmValue }
            : { confirmEmail: confirmValue },
        ),
      });
      if (!res.ok) {
        setSubmitError(await readError(res, 'Không thể gửi yêu cầu xoá tài khoản'));
        void load();
        return;
      }
      const data = await res.json();
      setScheduledAt(data.scheduledAt);
      // Phiên đăng nhập đã bị thu hồi phía server → dọn phiên cục bộ rồi về trang chủ
      setTimeout(async () => {
        await logoutSession();
        window.location.href = '/';
      }, 4000);
    } catch {
      setSubmitError('Không thể kết nối đến máy chủ.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[200px] items-center justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
      </div>
    );
  }

  if (loadError || !status) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
        {loadError || 'Không tải được thông tin xoá tài khoản'}
      </div>
    );
  }

  if (scheduledAt) {
    const deadline = new Date(scheduledAt).toLocaleDateString('vi-VN');
    return (
      <div className="rounded-3xl border border-slate-200 bg-slate-50 p-6 text-center">
        <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500" />
        <h3 className="mt-3 text-lg font-bold text-slate-900">Đã nhận yêu cầu xoá tài khoản</h3>
        <p className="mt-2 text-sm text-slate-600">
          Tài khoản sẽ bị xoá vĩnh viễn vào ngày <strong>{deadline}</strong>. Đăng nhập lại
          trước ngày này để khôi phục. Bạn sẽ được đăng xuất sau vài giây…
        </p>
      </div>
    );
  }

  const { blockers, graceDays } = status;
  const isPassword = status.confirmMethod === 'PASSWORD';
  const confirmOk = isPassword
    ? confirmValue.length > 0
    : confirmValue.trim().toLowerCase() === status.email.toLowerCase();

  return (
    <div className="space-y-6">
      <div>
        <h2 className="flex items-center gap-2 text-xl font-bold text-slate-900">
          <Trash2 className="h-5 w-5 text-rose-600" />
          Xoá tài khoản
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          Gửi yêu cầu xoá vĩnh viễn tài khoản và thông tin cá nhân của bạn.
        </p>
      </div>

      <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4 text-sm text-rose-900">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
          <ul className="list-disc space-y-1 pl-4">
            <li>Bạn sẽ bị đăng xuất khỏi mọi thiết bị ngay khi gửi yêu cầu.</li>
            <li>
              Sau <strong>{graceDays} ngày</strong>, tài khoản bị xoá vĩnh viễn: email, mật
              khẩu, số điện thoại, ảnh đại diện và thông báo sẽ bị gỡ bỏ; bạn không còn tham gia
              trang trại, tổ chức và nhóm chat nào.
            </li>
            <li>
              Dữ liệu bạn từng ghi nhận (cho ăn, đo nước, sức khoẻ tôm, sự cố…) được giữ nguyên
              và <strong>vẫn đứng tên bạn</strong> trong nhật ký của trang trại.
            </li>
            <li>Sự cố đang được giao cho bạn sẽ chuyển về trạng thái chưa phân công.</li>
            <li>
              Trang trại do bạn tạo vẫn được các đồng quản lý khác trong tổ chức tiếp tục quản
              lý.
            </li>
          </ul>
        </div>
      </div>

      <div className="flex items-start gap-3 rounded-2xl border border-blue-200 bg-blue-50/70 p-4 text-sm text-blue-900">
        <Clock className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" />
        <p>
          <strong>Đổi ý?</strong> Chỉ cần đăng nhập lại trong vòng {graceDays} ngày và chọn{' '}
          <em>Khôi phục tài khoản</em>.
        </p>
      </div>

      {notice && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {notice}
        </div>
      )}

      {!status.canDelete ? (
        <div className="space-y-4 rounded-3xl border border-amber-200 bg-amber-50/60 p-5">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <h3 className="text-sm font-bold text-amber-950">Cần xử lý trước khi xoá</h3>
              <p className="mt-1 text-xs text-amber-800">
                Tổ chức cần có người tiếp quản để trang trại và nhân sự không bị bỏ trống.
              </p>
            </div>
          </div>

          {blockers.founderWorkspaces.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wide text-amber-900">
                Tổ chức bạn là người tạo — nhượng quyền cho một đồng quản lý
              </p>
              {blockers.founderWorkspaces.map((ws) => (
                <FounderTransferRow key={ws.id} item={ws} onTransferred={handleAdded} />
              ))}
            </div>
          )}

          {blockers.soleManagerWorkspaces.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wide text-amber-900">
                Tổ chức chỉ còn mình bạn quản lý
              </p>
              {blockers.soleManagerWorkspaces.map((ws) => (
                <SoleWorkspaceRow key={ws.id} item={ws} onAdded={handleAdded} />
              ))}
            </div>
          )}

          {blockers.lastAdmin && (
            <p className="rounded-2xl border border-amber-200 bg-white p-4 text-sm text-amber-900">
              Bạn là Quản trị viên cuối cùng của hệ thống. Hãy cấp quyền Quản trị viên cho người
              khác trước khi xoá tài khoản.
            </p>
          )}
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4 rounded-3xl border border-slate-200 p-5">
          <div>
            <label htmlFor="delete-confirm" className="text-sm font-semibold text-slate-800">
              {isPassword ? 'Nhập mật khẩu để xác nhận' : 'Nhập lại email của bạn để xác nhận'}
            </label>
            {!isPassword && (
              <p className="mt-0.5 text-xs text-slate-500">
                Gõ chính xác: <strong>{status.email}</strong>
              </p>
            )}
            <input
              id="delete-confirm"
              type={isPassword ? 'password' : 'email'}
              autoComplete={isPassword ? 'current-password' : 'off'}
              value={confirmValue}
              onChange={(e) => setConfirmValue(e.target.value)}
              disabled={submitting}
              className="mt-2 w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
            />
          </div>

          <label className="flex items-start gap-2.5 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(e) => setAcknowledged(e.target.checked)}
              disabled={submitting}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
            />
            Tôi hiểu tài khoản sẽ bị xoá vĩnh viễn sau {graceDays} ngày nếu tôi không đăng nhập
            lại để khôi phục.
          </label>

          {submitError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
              {submitError}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={!confirmOk || !acknowledged || submitting}
              className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              Gửi yêu cầu xoá tài khoản
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
