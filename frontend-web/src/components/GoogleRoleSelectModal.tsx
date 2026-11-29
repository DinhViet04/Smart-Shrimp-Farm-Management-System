import { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Building2,
  FlaskConical,
  Users,
  CheckCircle2,
  Lock,
  Gift,
  Loader2,
  X,
} from 'lucide-react';

export type SignupRole = 'FARM_MANAGER' | 'TECHNICIAN' | 'FARMER';

export interface GoogleRoleSelection {
  requiresRoleSelection: true;
  signupToken: string;
  profile: { email: string; fullName: string };
  allowedRoles: SignupRole[];
  invite: { farmId: string; farmName: string; role: SignupRole } | null;
}

const ROLE_OPTIONS: Array<{
  role: SignupRole;
  title: string;
  desc: string;
  Icon: typeof Building2;
  tone: { active: string; icon: string; check: string };
}> = [
  {
    role: 'FARM_MANAGER',
    title: 'Quản Lý Trang Trại',
    desc: 'Chủ trại, quản lý ao nuôi, vụ nuôi & nhân sự',
    Icon: Building2,
    tone: {
      active: 'bg-sky-50 border-sky-500 ring-2 ring-sky-400/40 text-sky-950',
      icon: 'bg-sky-500/15 text-sky-600',
      check: 'text-sky-600',
    },
  },
  {
    role: 'TECHNICIAN',
    title: 'Kỹ Thuật Viên',
    desc: 'Đo chất lượng nước, sức khỏe tôm & mẫu kích cỡ',
    Icon: FlaskConical,
    tone: {
      active: 'bg-cyan-50 border-cyan-500 ring-2 ring-cyan-400/40 text-cyan-950',
      icon: 'bg-cyan-500/15 text-cyan-600',
      check: 'text-cyan-600',
    },
  },
  {
    role: 'FARMER',
    title: 'Nông Dân',
    desc: 'Ghi nhận cho ăn & nhật ký ao hằng ngày',
    Icon: Users,
    tone: {
      active: 'bg-teal-50 border-teal-500 ring-2 ring-teal-400/40 text-teal-950',
      icon: 'bg-teal-500/15 text-teal-600',
      check: 'text-teal-600',
    },
  },
];

const ROLE_LABEL: Record<SignupRole, string> = {
  FARM_MANAGER: 'Quản lý trang trại',
  TECHNICIAN: 'Kỹ thuật viên',
  FARMER: 'Nông dân',
};

interface Props {
  selection: GoogleRoleSelection | null;
  loading: boolean;
  error: string;
  onConfirm: (role: SignupRole) => void;
  onCancel: () => void;
}

/**
 * Bước chọn vai trò khi đăng nhập Google lần đầu.
 * Không có lời mời: chọn tự do 1 trong 3 vai trò.
 * Có lời mời: vai trò do lời mời quyết định (các vai trò khác bị khoá).
 */
export default function GoogleRoleSelectModal({
  selection,
  loading,
  error,
  onConfirm,
  onCancel,
}: Props) {
  return (
    <AnimatePresence>
      {selection && (
        <motion.div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="google-role-title"
        >
          <RoleSelectCard
            // Reset lựa chọn mỗi lần mở với phiên Google khác
            key={selection.signupToken}
            selection={selection}
            loading={loading}
            error={error}
            onConfirm={onConfirm}
            onCancel={onCancel}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function RoleSelectCard({
  selection,
  loading,
  error,
  onConfirm,
  onCancel,
}: Props & { selection: GoogleRoleSelection }) {
  const [selected, setSelected] = useState<SignupRole | null>(
    selection.allowedRoles.length === 1 ? selection.allowedRoles[0] : null,
  );
  const initial = (selection.profile.fullName || selection.profile.email)
    .trim()
    .charAt(0)
    .toUpperCase();

  return (
    <motion.div
      className="relative w-full max-w-lg rounded-3xl bg-white shadow-2xl overflow-hidden"
      initial={{ opacity: 0, y: 24, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 16, scale: 0.97 }}
      transition={{ type: 'spring', stiffness: 320, damping: 28 }}
    >
      <button
        type="button"
        onClick={onCancel}
        disabled={loading}
        className="absolute top-4 right-4 p-1.5 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors disabled:opacity-40"
        aria-label="Đóng"
      >
        <X className="w-5 h-5" />
      </button>

      <div className="px-6 pt-6 pb-4 border-b border-slate-100">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-full bg-gradient-to-br from-sky-500 to-cyan-500 text-white flex items-center justify-center text-lg font-bold shadow-sm">
            {initial}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 truncate">
              {selection.profile.fullName}
            </p>
            <p className="text-xs text-slate-500 truncate">{selection.profile.email}</p>
          </div>
        </div>
        <h2 id="google-role-title" className="mt-4 text-xl font-bold text-slate-900">
          Chọn vai trò của bạn
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          Đây là lần đầu bạn đăng nhập bằng Google. Hãy chọn vai trò để hoàn tất tạo tài khoản.
        </p>
      </div>

      <div className="px-6 py-5 space-y-3">
        {selection.invite && (
          <div className="flex items-start gap-2.5 rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-3 text-sm text-amber-900">
            <Gift className="w-4 h-4 mt-0.5 shrink-0 text-amber-600" />
            <span>
              Bạn được mời tham gia trang trại{' '}
              <strong>"{selection.invite.farmName}"</strong> với vai trò{' '}
              <strong>{ROLE_LABEL[selection.invite.role]}</strong>.
            </span>
          </div>
        )}

        {ROLE_OPTIONS.map(({ role, title, desc, Icon, tone }) => {
          const allowed = selection.allowedRoles.includes(role);
          const isSelected = selected === role;
          return (
            <button
              key={role}
              type="button"
              disabled={!allowed || loading}
              onClick={() => setSelected(role)}
              aria-pressed={isSelected}
              className={`w-full flex items-center gap-3.5 rounded-2xl border p-3.5 text-left transition-all relative ${
                isSelected
                  ? tone.active
                  : allowed
                    ? 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-800'
                    : 'bg-slate-50 border-slate-200 text-slate-400 cursor-not-allowed'
              }`}
            >
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  allowed ? tone.icon : 'bg-slate-200/70 text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold">{title}</div>
                <div className={`text-xs mt-0.5 ${allowed ? 'text-slate-500' : 'text-slate-400'}`}>
                  {allowed ? desc : 'Lời mời của bạn dành cho vai trò khác'}
                </div>
              </div>
              {isSelected ? (
                <CheckCircle2 className={`w-5 h-5 shrink-0 ${tone.check}`} />
              ) : (
                !allowed && <Lock className="w-4 h-4 shrink-0 text-slate-300" />
              )}
            </button>
          );
        })}

        {!selection.invite && (
          <p className="text-xs text-slate-500 leading-relaxed">
            Kỹ thuật viên và Nông dân sẽ thấy dữ liệu trang trại sau khi được quản lý thêm vào
            trang trại.
          </p>
        )}

        {error && (
          <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-700">
            {error}
          </div>
        )}
      </div>

      <div className="px-6 pb-6 flex gap-3">
        <button
          type="button"
          onClick={onCancel}
          disabled={loading}
          className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors disabled:opacity-50"
        >
          Huỷ
        </button>
        <button
          type="button"
          onClick={() => selected && onConfirm(selected)}
          disabled={!selected || loading}
          className="flex-[2] inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-600 to-cyan-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:from-sky-700 hover:to-cyan-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {loading && <Loader2 className="w-4 h-4 animate-spin" />}
          {selected
            ? `Tiếp tục với vai trò ${ROLE_LABEL[selected]}`
            : 'Chọn một vai trò để tiếp tục'}
        </button>
      </div>
    </motion.div>
  );
}
