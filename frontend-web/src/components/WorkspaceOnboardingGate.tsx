import { useEffect, useState, useCallback, type FormEvent } from 'react';
import {
  Send,
  CheckCircle2,
  Clock,
  LogOut,
  UserCog,
  RefreshCw,
  Mail,
  Phone,
  AlertCircle,
  ArrowLeft,
  Waves,
  Droplets,
  Bot,
  TrendingUp,
  Plus,
  Activity,
  Copy,
  Check,
} from 'lucide-react';
import { io, type Socket } from 'socket.io-client';
import { apiFetch } from '../utils/api';
import { useRealtimeRefresh } from '../hooks/useRealtimeRefresh';
import NotificationDropdown from './NotificationDropdown';
import AccountSettings from './AccountSettings';

const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3000';

interface SupportTicketItem {
  id: string;
  subject: string;
  description: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
  resolution?: string | null;
  createdAt: string;
  updatedAt: string;
}

interface WorkspaceOnboardingGateProps {
  currentUser: {
    id?: string;
    fullName?: string;
    name?: string;
    email?: string;
    phone?: string;
  } | null;
  suspendedCount?: number;
  onRefreshWorkspaces: () => Promise<boolean>;
  onLogout: () => void;
}

const BUBBLES = [
  { size: 14, left: '9%', bottom: '10%', duration: 10, delay: 0 },
  { size: 9, left: '21%', bottom: '6%', duration: 13, delay: 1.5 },
  { size: 18, left: '34%', bottom: '8%', duration: 11, delay: 0.6 },
  { size: 8, left: '52%', bottom: '12%', duration: 14, delay: 2.2 },
  { size: 13, left: '69%', bottom: '7%', duration: 12, delay: 3 },
  { size: 16, left: '84%', bottom: '9%', duration: 9, delay: 1.1 },
  { size: 10, left: '92%', bottom: '5%', duration: 15, delay: 2.6 },
];

const STATUS_META: Record<
  SupportTicketItem['status'],
  { label: string; badge: string; dot: string }
> = {
  OPEN: {
    label: 'Chờ Admin tiếp nhận',
    badge: 'bg-sky-50 text-sky-800 border-sky-200',
    dot: 'bg-sky-500 animate-pulse',
  },
  IN_PROGRESS: {
    label: 'Admin đang khởi tạo',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
    dot: 'bg-amber-500 animate-pulse',
  },
  RESOLVED: {
    label: 'Đã phản hồi',
    badge: 'bg-teal-50 text-teal-800 border-teal-200',
    dot: 'bg-teal-500',
  },
  CLOSED: {
    label: 'Đã đóng',
    badge: 'bg-slate-100 text-slate-600 border-slate-200',
    dot: 'bg-slate-400',
  },
};

const AQUA_FEATURES = [
  {
    icon: Waves,
    color: 'text-cyan-300',
    bg: 'bg-cyan-500/12 border-cyan-400/20',
    title: 'Chu kỳ Ương vèo – Tách ao – Thu hoạch',
    desc: 'Tự động tính ADG, sinh khối ước tính, tỷ lệ sống & hệ số FCR từng ao.',
  },
  {
    icon: Droplets,
    color: 'text-teal-300',
    bg: 'bg-teal-500/12 border-teal-400/20',
    title: 'Giám sát Nước & Cảnh báo Dịch bệnh tức thì',
    desc: 'Theo dõi pH, DO, kiềm, NH₃/NO₂ và điều phối xử lý sự cố đồng bộ Web & App.',
  },
  {
    icon: Bot,
    color: 'text-sky-300',
    bg: 'bg-sky-500/12 border-sky-400/20',
    title: 'Trợ lý AI Chuyên gia Thuỷ sản 24/7',
    desc: 'Đọc số liệu thực tế của chính ao nuôi để tư vấn phác đồ xử lý nước & khẩu phần ăn.',
  },
  {
    icon: TrendingUp,
    color: 'text-emerald-300',
    bg: 'bg-emerald-500/12 border-emerald-400/20',
    title: 'Kiểm soát Vật tư Kho, Lợi nhuận & Xuất Báo cáo',
    desc: 'Tổng hợp chi phí thức ăn, biên lợi nhuận quý/năm, xuất Excel, Word, PDF 1 chạm.',
  },
];

export default function WorkspaceOnboardingGate({
  currentUser,
  suspendedCount = 0,
  onRefreshWorkspaces,
  onLogout,
}: WorkspaceOnboardingGateProps) {
  const [showProfile, setShowProfile] = useState(false);
  const [showFormOverride, setShowFormOverride] = useState(false);
  const [workspaceName, setWorkspaceName] = useState('');
  const [contactPhone, setContactPhone] = useState(currentUser?.phone || '');
  const [notes, setNotes] = useState('');
  const [priority, setPriority] = useState<'MEDIUM' | 'HIGH'>('HIGH');
  const [submitting, setSubmitting] = useState(false);
  const [checkingWs, setCheckingWs] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [tickets, setTickets] = useState<SupportTicketItem[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(true);
  const [copiedPhone, setCopiedPhone] = useState(false);

  const handleCopyPhone = () => {
    void navigator.clipboard?.writeText('0934880683');
    setCopiedPhone(true);
    setTimeout(() => setCopiedPhone(false), 2000);
  };

  const displayName =
    currentUser?.fullName || currentUser?.name || currentUser?.email || 'Quản lý';

  const loadTickets = useCallback(async () => {
    try {
      const res = await apiFetch('/api/support-tickets?scope=SYSTEM&pageSize=10');
      if (!res.ok) return;
      const data = (await res.json()) as { items?: SupportTicketItem[] };
      setTickets(data.items || []);
    } catch {
      // ignore
    } finally {
      setLoadingTickets(false);
    }
  }, []);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  useRealtimeRefresh(['workspaces'], () => {
    void onRefreshWorkspaces();
  });

  useEffect(() => {
    const token = localStorage.getItem('accessToken') || localStorage.getItem('token');
    if (!token) return;

    const socket: Socket = io(`${apiUrl}/notifications`, {
      auth: (cb) =>
        cb({
          token: localStorage.getItem('accessToken') || localStorage.getItem('token'),
        }),
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 10,
    });

    socket.on(
      'supportTicketUpdated',
      (updated: Partial<SupportTicketItem> & { id: string }) => {
        setTickets((prev) =>
          prev.map((item) =>
            item.id === updated.id ? { ...item, ...updated } : item,
          ),
        );
        void onRefreshWorkspaces();
      },
    );

    return () => {
      socket.disconnect();
    };
  }, [onRefreshWorkspaces]);

  const handleManualCheck = async () => {
    setCheckingWs(true);
    setFeedback(null);
    try {
      const unlocked = await onRefreshWorkspaces();
      await loadTickets();
      if (!unlocked) {
        setFeedback({
          type: 'error',
          text: 'Tổ chức chưa được kích hoạt. Hệ thống sẽ tự động mở khoá ngay khi Admin khởi tạo xong.',
        });
      }
    } finally {
      setCheckingWs(false);
    }
  };

  const handleSubmitRequest = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const trimmedName = workspaceName.trim();
    if (trimmedName.length < 2) {
      setFeedback({
        type: 'error',
        text: 'Vui lòng nhập tên Tổ chức dự kiến (ít nhất 2 ký tự).',
      });
      return;
    }

    const detailLines = [
      `Người yêu cầu: ${displayName} (${currentUser?.email || 'Chưa rõ email'})`,
      `Tên Tổ chức đề xuất: ${trimmedName}`,
      contactPhone.trim() ? `SĐT liên hệ: ${contactPhone.trim()}` : null,
      notes.trim() ? `Quy mô / ghi chú: ${notes.trim()}` : null,
    ]
      .filter(Boolean)
      .join('\n');

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/support-tickets', {
        method: 'POST',
        body: JSON.stringify({
          scope: 'SYSTEM',
          subject: `[Cấp Tổ chức] Đề nghị kích hoạt Workspace: ${trimmedName}`,
          description: detailLines,
          priority,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          Array.isArray(body.message)
            ? body.message.join('. ')
            : body.message || 'Không thể gửi yêu cầu kích hoạt Tổ chức',
        );
      }

      setWorkspaceName('');
      setNotes('');
      setShowFormOverride(false);
      setFeedback({
        type: 'success',
        text: 'Đã gửi yêu cầu tới Admin! Màn hình sẽ tự động chuyển thẳng vào Dashboard ngay khi được cấp.',
      });
      await loadTickets();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Không thể gửi yêu cầu',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const hasSubmittedTicket = tickets.length > 0;
  const shouldShowForm = !loadingTickets && (!hasSubmittedTicket || showFormOverride);

  return (
    <div className="min-h-screen relative flex items-center justify-center p-3 sm:p-5 lg:p-6 font-sans selection:bg-cyan-200 overflow-y-auto bg-slate-950">
      <style>{`
        @keyframes ssfmRiseBubble {
          0%   { transform: translateY(0) scale(0.8); opacity: 0; }
          12%  { opacity: 0.9; }
          80%  { opacity: 0.65; }
          100% { transform: translateY(-95vh) translateX(18px) scale(1.1); opacity: 0; }
        }
        @keyframes ssfmLightRay {
          0%, 100% { opacity: 0.32; transform: scaleX(1); }
          50%      { opacity: 0.52; transform: scaleX(1.08); }
        }
        .ssfm-bubble { animation: ssfmRiseBubble var(--dur, 11s) var(--delay, 0s) ease-in infinite; }
        .ssfm-ray    { animation: ssfmLightRay 5s ease-in-out infinite; }
        .ssfm-input:focus {
          outline: none;
          border-color: #06b6d4;
          box-shadow: 0 0 0 3px rgba(34, 211, 238, 0.22);
        }
        .ssfm-cta {
          background: linear-gradient(90deg, #0891b2 0%, #0284c7 55%, #0369a1 100%);
        }
        .ssfm-cta:hover { filter: brightness(1.07); }
      `}</style>

      {/* ── Nền thuỷ sinh đặc trưng của hệ thống (/anhnen.png + tia nước + bọt khí) ── */}
      <div className="fixed inset-0 z-0 overflow-hidden pointer-events-none">
        <img
          src="/anhnen.png"
          alt=""
          aria-hidden="true"
          className="w-full h-full object-cover saturate-[1.25] contrast-110"
        />
        <div className="absolute inset-0 bg-gradient-to-br from-slate-950/85 via-cyan-950/55 to-slate-950/90" />
        <div className="absolute inset-0 bg-cyan-400/5 mix-blend-color-dodge" />

        <div
          className="absolute top-0 left-1/4 w-1.5 h-3/4 origin-top ssfm-ray"
          style={{
            background:
              'linear-gradient(180deg, rgba(103,232,249,0.28) 0%, transparent 100%)',
            transform: 'rotate(-8deg)',
            filter: 'blur(9px)',
          }}
        />
        <div
          className="absolute top-0 right-1/4 w-1.5 h-2/3 origin-top ssfm-ray"
          style={{
            background:
              'linear-gradient(180deg, rgba(165,243,252,0.22) 0%, transparent 100%)',
            transform: 'rotate(10deg)',
            filter: 'blur(9px)',
            animationDelay: '2s',
          }}
        />

        {BUBBLES.map((b, i) => (
          <div
            key={i}
            className="absolute rounded-full border border-cyan-300/35 ssfm-bubble"
            style={
              {
                width: b.size,
                height: b.size,
                left: b.left,
                bottom: b.bottom,
                '--dur': `${b.duration}s`,
                '--delay': `${b.delay}s`,
                background:
                  'radial-gradient(circle at 35% 35%, rgba(255,255,255,0.5) 0%, rgba(103,232,249,0.15) 60%, rgba(6,182,212,0.3) 100%)',
              } as React.CSSProperties
            }
          />
        ))}
      </div>

      {/* ── Khung chính đồng bộ ngôn ngữ thiết kế với LoginPage & RegisterPage ── */}
      {showProfile ? (
        <div className="relative z-10 w-full max-w-5xl space-y-3">
          <div className="flex items-center justify-between bg-slate-900/75 backdrop-blur-xl border border-white/15 rounded-2xl px-4 py-2.5 text-white">
            <div className="flex items-center gap-2.5">
              <img
                src="/logonen.jpg"
                alt="SSFM"
                className="w-7 h-7 rounded-lg object-cover border border-white/20"
              />
              <span className="text-sm font-bold">Cài đặt tài khoản • {displayName}</span>
            </div>
            <button
              type="button"
              onClick={() => setShowProfile(false)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/30 text-cyan-200 text-xs font-bold transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Quay lại kích hoạt Tổ chức</span>
            </button>
          </div>
          <div className="bg-white/95 backdrop-blur-xl rounded-3xl p-4 sm:p-6 shadow-2xl">
            <AccountSettings initialTab="profile" />
          </div>
        </div>
      ) : (
        <div
          className="relative z-10 w-full max-w-5xl lg:max-w-[66rem] my-auto flex flex-col lg:flex-row overflow-hidden rounded-3xl"
          style={{
            boxShadow:
              '0 28px 70px -15px rgba(0, 12, 32, 0.78), 0 0 0 1px rgba(255,255,255,0.1), inset 0 1px 0 rgba(255,255,255,0.14)',
          }}
        >
          {/* ── CỘT TRÁI: Ocean Glass Showcase chuẩn bản sắc SSFM ── */}
          <div
            className="lg:w-[44%] p-6 sm:p-7 flex flex-col justify-between gap-5 relative overflow-hidden"
            style={{
              background:
                'linear-gradient(145deg, rgba(6,30,60,0.93) 0%, rgba(7,55,80,0.90) 58%, rgba(4,40,70,0.96) 100%)',
              borderRight: '1px solid rgba(255,255,255,0.08)',
            }}
          >
            <div className="absolute -top-20 -right-20 w-60 h-60 rounded-full bg-cyan-400/12 blur-[65px] pointer-events-none" />
            <div className="absolute -bottom-20 -left-16 w-56 h-56 rounded-full bg-teal-400/10 blur-[60px] pointer-events-none" />

            <div className="relative z-10 space-y-4">
              {/* Brand Header */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl overflow-hidden border border-white/25 shadow-md shadow-black/30">
                    <img
                      src="/logonen.jpg"
                      alt="SSFM Logo"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div>
                    <span className="text-lg font-extrabold tracking-tight text-white block leading-none">
                      SSFM
                    </span>
                    <span className="text-[10px] text-cyan-300/90 font-semibold tracking-wider uppercase">
                      Smart Shrimp Farm
                    </span>
                  </div>
                </div>

                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-teal-400/15 border border-teal-300/25 text-[10px] font-bold text-teal-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-teal-300 animate-pulse" />
                  Multi-Workspace
                </span>
              </div>

              {/* Headline */}
              <div>
                <h2 className="text-white text-xl sm:text-[1.4rem] font-extrabold leading-snug tracking-tight">
                  Quản trị vùng nuôi tôm{' '}
                  <span className="text-cyan-300">chính xác theo thời gian thực</span>
                </h2>
                <p className="text-slate-300/80 text-xs leading-relaxed mt-1.5">
                  Không gian <strong className="text-cyan-200">Workspace</strong> riêng biệt giúp doanh nghiệp & hộ nuôi kiểm soát toàn diện từ môi trường nước đến hiệu quả kinh tế.
                </p>
              </div>

              {/* Live Pond Telemetry Preview (lấy cảm hứng trực tiếp từ HomePage Ao A1) */}
              <div className="p-3 rounded-2xl bg-slate-950/40 border border-cyan-300/15 backdrop-blur-sm space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-white flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5 text-cyan-300" />
                    Mô phỏng Giám sát Ao A1 • DOC 45
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 text-[10px] font-bold">
                    Tối ưu
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5 text-center">
                  {[
                    { k: 'pH', v: '7.8', c: 'text-cyan-200' },
                    { k: 'DO', v: '6.8 mg/L', c: 'text-sky-200' },
                    { k: 'Tỷ lệ sống', v: '92%', c: 'text-teal-200' },
                    { k: 'FCR', v: '1.15', c: 'text-emerald-200' },
                  ].map((m) => (
                    <div
                      key={m.k}
                      className="py-1.5 px-1 rounded-xl bg-white/[0.05] border border-white/[0.06]"
                    >
                      <p className={`text-xs font-black ${m.c}`}>{m.v}</p>
                      <p className="text-[9.5px] text-slate-400">{m.k}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* 4 Core Capabilities */}
              <div className="space-y-2">
                {AQUA_FEATURES.map(({ icon: Icon, color, bg, title, desc }) => (
                  <div
                    key={title}
                    className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.07] border border-white/[0.07] transition-colors"
                  >
                    <div
                      className={`w-7 h-7 rounded-lg ${bg} border flex items-center justify-center flex-shrink-0 mt-0.5`}
                    >
                      <Icon className={`w-3.5 h-3.5 ${color}`} strokeWidth={1.8} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white leading-snug">
                        {title}
                      </p>
                      <p className="text-[11px] text-slate-300/75 leading-relaxed">
                        {desc}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Bottom Support Contact (đồng bộ RegisterPage) */}
            <div className="relative z-10 pt-3 border-t border-white/10 space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-2.5 rounded-xl bg-white/[0.05] border border-white/10">
                <button
                  type="button"
                  onClick={handleCopyPhone}
                  title="Bấm để sao chép số điện thoại"
                  className="flex items-center gap-2 group text-left cursor-pointer"
                >
                  <div className="w-6 h-6 rounded-lg bg-cyan-500/15 border border-cyan-400/25 flex items-center justify-center text-cyan-300 flex-shrink-0">
                    {copiedPhone ? (
                      <Check className="w-3 h-3 text-emerald-300" />
                    ) : (
                      <Phone className="w-3 h-3" />
                    )}
                  </div>
                  <div className="min-w-0 leading-tight flex-1">
                    <span className="text-[9.5px] text-slate-400 flex items-center gap-1">
                      Hotline 24/7
                      <Copy className="w-2.5 h-2.5 opacity-60 group-hover:opacity-100" />
                    </span>
                    <span className="text-[11px] font-bold text-cyan-300 group-hover:text-cyan-200">
                      {copiedPhone ? 'Đã sao chép SĐT!' : '0934 880 683'}
                    </span>
                  </div>
                </button>

                <a
                  href="mailto:systemssfm@gmail.com"
                  className="flex items-center gap-2 group min-w-0"
                >
                  <div className="w-6 h-6 rounded-lg bg-sky-500/15 border border-sky-400/25 flex items-center justify-center text-sky-300 flex-shrink-0">
                    <Mail className="w-3 h-3" />
                  </div>
                  <div className="min-w-0 leading-tight">
                    <span className="text-[9.5px] text-slate-400 block">
                      Email hỗ trợ
                    </span>
                    <span className="text-[11px] font-bold text-sky-300 group-hover:text-sky-200 truncate block">
                      systemssfm@gmail.com
                    </span>
                  </div>
                </a>
              </div>
            </div>
          </div>

          {/* ── CỘT PHẢI: Frosted Sky-Water Panel đồng bộ RegisterPage ── */}
          <div
            className="lg:w-[56%] p-6 sm:p-8 flex flex-col justify-between gap-5"
            style={{
              background:
                'linear-gradient(160deg, rgba(240,249,255,0.97) 0%, rgba(224,242,254,0.98) 100%)',
              backdropFilter: 'blur(24px)',
            }}
          >
            <div className="space-y-4">
              {/* Top Utility Row: Greeting + Profile/Logout */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-sky-200/70">
                <div className="flex items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 font-bold text-teal-700 bg-teal-50 border border-teal-200/80 px-2.5 py-1 rounded-full">
                    <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" />
                    {displayName}
                  </span>
                  <span className="text-slate-400">→</span>
                  <span className="inline-flex items-center gap-1 font-bold text-cyan-800 bg-cyan-100/80 border border-cyan-300/70 px-2.5 py-1 rounded-full">
                    <Clock className="w-3.5 h-3.5 text-cyan-700" />
                    Chờ cấp Tổ chức
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <NotificationDropdown themeColor="blue" />
                  <button
                    type="button"
                    onClick={() => setShowProfile(true)}
                    className="px-2.5 py-1.5 rounded-full bg-white/80 hover:bg-white border border-sky-200/90 text-slate-700 hover:text-cyan-800 text-xs font-semibold flex items-center gap-1 shadow-2xs transition-colors cursor-pointer"
                    title="Hồ sơ cá nhân"
                  >
                    <UserCog className="w-3.5 h-3.5 text-cyan-700" />
                    <span className="hidden sm:inline">Tài khoản</span>
                  </button>
                  <button
                    type="button"
                    onClick={onLogout}
                    className="px-2.5 py-1.5 rounded-full bg-white/80 hover:bg-rose-50 border border-sky-200/90 hover:border-rose-200 text-slate-600 hover:text-rose-600 text-xs font-semibold flex items-center gap-1 shadow-2xs transition-colors cursor-pointer"
                    title="Đăng xuất"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Thoát</span>
                  </button>
                </div>
              </div>

              {/* Heading + Manual Refresh */}
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                    {suspendedCount > 0
                      ? 'Tổ chức đang tạm ngưng hoạt động'
                      : shouldShowForm
                        ? 'Khởi tạo Tổ chức (Workspace)'
                        : 'Đang chờ Admin kích hoạt Tổ chức'}
                  </h1>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    {suspendedCount > 0
                      ? 'Gửi yêu cầu bên dưới để Admin kiểm tra và mở lại không gian làm việc của bạn.'
                      : shouldShowForm
                        ? 'Gửi thông tin đơn vị nuôi bên dưới để Admin khởi tạo không gian làm việc riêng cho bạn.'
                        : 'Phiếu yêu cầu đã chuyển tới Admin. Giao diện sẽ tự mở khoá tức thì ngay khi Tổ chức được tạo.'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void handleManualCheck()}
                  disabled={checkingWs}
                  className="px-3 py-1.5 rounded-xl bg-white/90 hover:bg-white border border-cyan-200 text-cyan-800 text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-all cursor-pointer disabled:opacity-60 flex-shrink-0"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 text-cyan-600 ${checkingWs ? 'animate-spin' : ''}`}
                  />
                  <span>{checkingWs ? 'Đang kiểm tra' : 'Làm mới'}</span>
                </button>
              </div>

              {feedback && (
                <div
                  className={`p-3 rounded-xl border text-xs font-semibold flex items-start gap-2 ${
                    feedback.type === 'success'
                      ? 'bg-teal-50/95 border-teal-200 text-teal-900'
                      : 'bg-rose-50/95 border-rose-200 text-rose-700'
                  }`}
                >
                  {feedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-teal-600 flex-shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0 mt-0.5" />
                  )}
                  <span>{feedback.text}</span>
                </div>
              )}

              {/* Adaptive Content */}
              {loadingTickets ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  Đang đồng bộ dữ liệu yêu cầu...
                </div>
              ) : shouldShowForm ? (
                <form onSubmit={handleSubmitRequest} className="space-y-3.5">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700">
                      Tên Tổ chức / Chuỗi trang trại dự kiến{' '}
                      <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={workspaceName}
                      onChange={(e) => setWorkspaceName(e.target.value)}
                      placeholder="VD: Trang Trại Tôm Công Nghệ Cao Bạc Liêu"
                      className="ssfm-input w-full px-3.5 py-2.5 text-sm rounded-xl border border-sky-200/90 bg-white/90 focus:bg-white text-slate-800 placeholder:text-slate-400 transition-all shadow-2xs"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-700">
                        Số điện thoại liên hệ
                      </label>
                      <input
                        type="tel"
                        value={contactPhone}
                        onChange={(e) => setContactPhone(e.target.value)}
                        placeholder="VD: 0901234567"
                        className="ssfm-input w-full px-3.5 py-2.5 text-sm rounded-xl border border-sky-200/90 bg-white/90 focus:bg-white text-slate-800 placeholder:text-slate-400 transition-all shadow-2xs"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-700">
                        Mức độ ưu tiên
                      </label>
                      <select
                        value={priority}
                        onChange={(e) =>
                          setPriority(e.target.value as 'MEDIUM' | 'HIGH')
                        }
                        className="ssfm-input w-full px-3.5 py-2.5 text-sm rounded-xl border border-sky-200/90 bg-white/90 focus:bg-white text-slate-800 transition-all shadow-2xs"
                      >
                        <option value="HIGH">Cao — Cần kích hoạt sớm</option>
                        <option value="MEDIUM">Bình thường</option>
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700">
                      Địa phương & Quy mô dự kiến
                    </label>
                    <textarea
                      rows={3}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="VD: Khu nuôi tại Đầm Dơi - Cà Mau, dự kiến quản lý 2 trang trại (10 ao bạt)..."
                      className="ssfm-input w-full px-3.5 py-2.5 text-sm rounded-xl border border-sky-200/90 bg-white/90 focus:bg-white text-slate-800 placeholder:text-slate-400 transition-all resize-none shadow-2xs"
                    />
                  </div>

                  <div className="flex items-center gap-2.5 pt-1">
                    {hasSubmittedTicket && (
                      <button
                        type="button"
                        onClick={() => setShowFormOverride(false)}
                        className="px-4 py-2.5 rounded-xl border border-sky-200 bg-white/80 hover:bg-white text-slate-700 text-xs font-bold transition-colors cursor-pointer"
                      >
                        Đã gửi ({tickets.length})
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={submitting}
                      className="ssfm-cta flex-1 py-2.5 px-5 rounded-xl text-white text-sm font-bold flex items-center justify-center gap-2 shadow-md shadow-cyan-900/20 transition-all cursor-pointer disabled:opacity-60"
                    >
                      {submitting ? (
                        <div className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                      ) : (
                        <Send className="w-4 h-4" />
                      )}
                      <span>
                        {submitting
                          ? 'Đang gửi yêu cầu...'
                          : 'Gửi Yêu Cầu Kích Hoạt Tổ Chức'}
                      </span>
                    </button>
                  </div>
                </form>
              ) : (
                <div className="space-y-3">
                  <div className="max-h-64 overflow-y-auto space-y-2.5 pr-1 custom-scrollbar">
                    {tickets.map((ticket) => {
                      const meta = STATUS_META[ticket.status] || STATUS_META.OPEN;
                      return (
                        <div
                          key={ticket.id}
                          className="p-4 rounded-2xl border border-sky-200/90 bg-white/85 shadow-2xs space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-bold text-slate-800 leading-snug">
                              {ticket.subject.replace(/^\[Cấp Tổ chức\]\s*/, '')}
                            </p>
                            <span
                              className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-full border whitespace-nowrap ${meta.badge}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                              {meta.label}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 whitespace-pre-line line-clamp-3">
                            {ticket.description}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            Đã gửi lúc {new Date(ticket.createdAt).toLocaleString('vi-VN')}
                          </p>
                          {ticket.resolution && (
                            <div className="p-2.5 rounded-xl bg-teal-50 border border-teal-200 text-xs text-teal-900">
                              <strong>Phản hồi từ Admin:</strong> {ticket.resolution}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowFormOverride(true)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-cyan-700 hover:text-cyan-800 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Gửi bổ sung yêu cầu khác
                  </button>
                </div>
              )}
            </div>

            {/* Co-manager invite note */}
            <div className="pt-3 border-t border-sky-200/70 flex items-start gap-2 text-[11px] text-slate-600">
              <Mail className="w-3.5 h-3.5 text-cyan-700 flex-shrink-0 mt-0.5" />
              <span>
                Nếu bạn được mời làm <strong className="text-slate-800">Đồng quản lý</strong> của một tổ chức đã hoạt động, hãy mở liên kết mời trong Gmail{' '}
                <strong className="text-cyan-800">{currentUser?.email}</strong> để vào thẳng Dashboard.
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
