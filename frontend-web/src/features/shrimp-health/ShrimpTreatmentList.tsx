/**
 * ShrimpTreatmentList.tsx
 *
 * Danh sách ca điều trị sức khỏe tôm: "1. Cần điều trị" (OPEN/TREATING) và "2. Lịch sử điều trị" (RECOVERED).
 * Bấm vào 1 ca -> mở ShrimpTreatmentWorkspace (AI gợi ý, kê đơn, lưu từng đợt cho tới khi hoàn tất).
 */

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, Clock, History, RefreshCw, Stethoscope, Waves } from 'lucide-react';
import {
  shrimpHealthService,
  type ShrimpTreatmentCase,
} from '../../services/shrimp-health.service';
import { useRealtimeRefresh } from '../../hooks/useRealtimeRefresh';
import ShrimpTreatmentWorkspace from './ShrimpTreatmentWorkspace';

const HEALTH_STATUS_LABELS: Record<string, string> = {
  NORMAL: 'Bình thường',
  LETHARGIC: 'Lờ đờ',
  EDGE_GATHERING: 'Tấp mé bờ',
  LOSS_OF_APPETITE: 'Bỏ ăn',
};

const SEVERITY_STYLES: Record<string, { label: string; className: string }> = {
  NORMAL: { label: 'Bình thường', className: 'bg-slate-100 text-slate-700 border-slate-200' },
  MILD: { label: 'Nhẹ', className: 'bg-amber-50 text-amber-800 border-amber-200' },
  MODERATE: { label: 'Trung bình', className: 'bg-orange-50 text-orange-800 border-orange-200' },
  SEVERE: { label: 'Nặng', className: 'bg-rose-50 text-rose-700 border-rose-200' },
};

interface ShrimpTreatmentListProps {
  role: string;
  initialView?: 'active' | 'history';
  /** Mở thẳng 1 ca (vd: ngay sau khi ghi nhận bất thường) */
  initialCaseId?: string | null;
  onCaseOpened?: () => void;
}

export default function ShrimpTreatmentList({
  role,
  initialView = 'active',
  initialCaseId,
  onCaseOpened,
}: ShrimpTreatmentListProps) {
  const [view, setView] = useState<'active' | 'history'>(initialView);
  const [activeCases, setActiveCases] = useState<ShrimpTreatmentCase[]>([]);
  const [historyCases, setHistoryCases] = useState<ShrimpTreatmentCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<ShrimpTreatmentCase | null>(null);

  const loadCases = useCallback(async (silent?: boolean) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const [active, recovered] = await Promise.all([
        shrimpHealthService.getTreatments({ status: 'ACTIVE', size: 200 }),
        shrimpHealthService.getTreatments({ status: 'RECOVERED', size: 200 }),
      ]);
      setActiveCases(active.content);
      setHistoryCases(recovered.content);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tải danh sách ca điều trị');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCases();
  }, [loadCases]);

  useRealtimeRefresh(['shrimp-health'], () => {
    void loadCases(true);
  });

  useEffect(() => {
    if (!initialCaseId) return;
    shrimpHealthService
      .getTreatment(initialCaseId)
      .then((c) => {
        setSelected(c);
        onCaseOpened?.();
      })
      .catch(() => undefined);
  }, [initialCaseId, onCaseOpened]);

  if (selected) {
    return (
      <ShrimpTreatmentWorkspace
        key={selected.id}
        treatmentCase={selected}
        currentUserRole={role}
        onBack={() => {
          setSelected(null);
          void loadCases(true);
        }}
      />
    );
  }

  const list = view === 'active' ? activeCases : historyCases;

  return (
    <div className="w-full max-w-7xl mx-auto space-y-6 pb-12">
      {/* ── 2 bước: Cần điều trị & Lịch sử ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-2 bg-slate-100/90 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="inline-flex items-center p-1 bg-white/95 rounded-2xl border border-slate-200/60 shadow-xs flex-wrap gap-1">
          <button
            type="button"
            onClick={() => setView('active')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
              view === 'active'
                ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/30'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
            }`}
          >
            <AlertTriangle className="w-4 h-4" />
            <span>1. Cần điều trị</span>
            {activeCases.length > 0 && (
              <span
                className={`ml-0.5 rounded-full px-2 py-0.5 text-[10px] font-black ${
                  view === 'active' ? 'bg-white text-indigo-700' : 'bg-rose-100 text-rose-700'
                }`}
              >
                {activeCases.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setView('history')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
              view === 'history'
                ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-600/30'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
            }`}
          >
            <History className="w-4 h-4" />
            <span>2. Lịch sử điều trị</span>
            {historyCases.length > 0 && (
              <span
                className={`ml-0.5 rounded-full px-2 py-0.5 text-[10px] font-black ${
                  view === 'history' ? 'bg-white text-emerald-700' : 'bg-slate-200 text-slate-700'
                }`}
              >
                {historyCases.length}
              </span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-3 pr-2">
          <span className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500 font-medium">
            {view === 'active' ? (
              <>
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                Tôm có dấu hiệu bất thường · Điều trị nhiều đợt tới khi hết bệnh
              </>
            ) : (
              <>
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                Các ca đã xác nhận tôm hết bệnh
              </>
            )}
          </span>
          <button
            type="button"
            onClick={() => loadCases()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-600 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Làm mới
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs font-bold text-rose-700">{error}</div>
      )}

      {loading ? (
        <div className="py-16 text-center text-xs text-slate-500 font-medium">
          <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-indigo-500" />
          Đang tải danh sách ca điều trị...
        </div>
      ) : list.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-200 bg-white py-16 text-center text-xs text-slate-400 font-medium">
          {view === 'active'
            ? 'Không có ca nào cần điều trị. Ca điều trị được mở tự động khi ghi nhận tôm bất thường.'
            : 'Chưa có ca điều trị nào hoàn tất.'}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {list.map((c) => {
            const hr = c.healthRecord;
            const sev = SEVERITY_STYLES[hr.severity] || SEVERITY_STYLES.NORMAL;
            return (
              <button
                type="button"
                key={c.id}
                onClick={() => setSelected(c)}
                className="text-left rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm hover:shadow-md hover:border-indigo-200 transition-all cursor-pointer space-y-3 group"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-50 text-cyan-700 border border-cyan-100">
                      <Waves className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-sm font-extrabold text-slate-900">{hr.pond.name}</p>
                      <p className="text-[11px] text-slate-400 font-medium">{hr.farm.name}</p>
                    </div>
                  </div>
                  <span
                    className={`text-[10px] font-black px-2 py-1 rounded-lg border ${
                      c.status === 'RECOVERED'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : c.status === 'TREATING'
                          ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                    }`}
                  >
                    {c.status === 'RECOVERED' ? 'Đã hết bệnh' : c.status === 'TREATING' ? 'Đang điều trị' : 'Chờ điều trị'}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                  <span className="px-2 py-0.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200">
                    {HEALTH_STATUS_LABELS[hr.healthStatus] || hr.healthStatus}
                  </span>
                  <span className={`px-2 py-0.5 rounded-lg border ${sev.className}`}>Mức độ: {sev.label}</span>
                  <span className="px-2 py-0.5 rounded-lg bg-slate-50 text-slate-700 border border-slate-200">
                    {hr.affectedPercentage}% ảnh hưởng
                  </span>
                </div>

                {hr.note && <p className="text-xs text-slate-600 line-clamp-2">{hr.note}</p>}

                <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-[11px] text-slate-500 font-medium">
                  <span className="flex items-center gap-1">
                    <Stethoscope className="w-3.5 h-3.5 text-indigo-500" />
                    {c.treatmentCount ?? 0} đợt điều trị
                  </span>
                  <span className="flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {new Date(c.status === 'RECOVERED' && c.resolvedAt ? c.resolvedAt : c.updatedAt).toLocaleDateString('vi-VN')}
                  </span>
                  <span className="flex items-center gap-1 font-bold text-indigo-600 group-hover:translate-x-0.5 transition-transform">
                    {c.status === 'RECOVERED' ? 'Xem' : 'Xử lý'} <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
