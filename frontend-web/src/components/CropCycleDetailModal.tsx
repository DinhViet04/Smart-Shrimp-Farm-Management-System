import { useState, useEffect, lazy, Suspense, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Calendar,
  GitFork,
  CheckCircle2,
  Building2,
  Waves,
  FileText,
  Sparkles,
  Award,
  Info,
  ShieldCheck,
  Table as TableIcon,
  Layers,
  FileDown,
  Lock,
  ArrowLeft,
  TrendingUp,
  Edit2,
  Trash2,
  Scale,
  Utensils,
  HeartPulse,
  DollarSign,
} from 'lucide-react';
import toast from 'react-hot-toast';
// Tải sau: chunk xuất báo cáo (xlsx/jszip) rất nặng, chỉ tải khi người dùng mở
const CropReportExportModal = lazy(() => import('./CropReportExportModal'));
import { type CropCycle } from '../utils/cropCycleGrouping';
import CycleTargetComparisonPanel from './CycleTargetComparisonPanel';
import { cropService, type Crop, type CropDetailedReportResponse } from '../services/crop.service';
import { scrollToTop } from '../utils/scrollHelper';

interface CropCycleDetailModalProps {
  isOpen: boolean;
  cycle: CropCycle;
  onClose: () => void;
  onOpenCropReport: (crop: Crop) => void;
  onSplitCrop?: (crop: Crop) => void;
  onHarvestCrop?: (crop: Crop) => void;
  onCloseCycle?: (cycle: CropCycle) => void;
  onNavigateToGrowth?: (config: { farmId: string; pondId: string; cropId?: string }) => void;
  onEditCrop?: (crop: Crop) => void;
  onDeleteCrop?: (crop: Crop) => void;
  canManageCrop?: boolean;
  canCloseCycle?: boolean;
  asPage?: boolean;
}

const formatVND = (num: number | null | undefined): string => {
  if (num === null || num === undefined || isNaN(num)) return '0 đ';
  return `${new Intl.NumberFormat('vi-VN').format(Math.round(num))} đ`;
};

const formatDate = (dateStr?: string | null): string => {
  if (!dateStr) return '--';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '--';
    return d.toLocaleDateString('vi-VN');
  } catch {
    return '--';
  }
};

const calcLiveDOC = (startDate?: string | null): number => {
  if (!startDate) return 1;
  const diff = Math.floor((Date.now() - new Date(startDate).getTime()) / (1000 * 60 * 60 * 24));
  return diff >= 0 ? Math.max(1, diff) : 1;
};

export default function CropCycleDetailModal({
  isOpen,
  cycle,
  onClose,
  onOpenCropReport,
  onSplitCrop,
  onHarvestCrop,
  onCloseCycle,
  onNavigateToGrowth,
  onEditCrop,
  onDeleteCrop,
  canManageCrop = false,
  canCloseCycle = false,
  asPage = false,
}: CropCycleDetailModalProps) {
  const [activeTab, setActiveTab] = useState<'lineage' | 'ponds' | 'comparison'>('lineage');
  const [showExportModal, setShowExportModal] = useState<boolean>(false);
  const [liveReports, setLiveReports] = useState<Record<string, CropDetailedReportResponse>>({});
  const [loadingLive, setLoadingLive] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen && asPage) {
      scrollToTop();
    }
  }, [isOpen, asPage]);

  // Tải tình hình trực tiếp (Size, số tôm, tỷ lệ sống, thức ăn) cho các ao đang nuôi trong vụ
  const activeCropIdsKey = useMemo(
    () =>
      cycle.allCrops
        .filter((c) => c.status === 'ACTIVE')
        .map((c) => c.id)
        .sort()
        .join(','),
    [cycle.allCrops],
  );

  useEffect(() => {
    if (!isOpen || !activeCropIdsKey) return;
    let isMounted = true;
    const ids = activeCropIdsKey.split(',').filter(Boolean);
    setLoadingLive(true);

    Promise.all(
      ids.map((id) =>
        cropService
          .getDetailedReport(id)
          .then((rep) => [id, rep] as const)
          .catch(() => null),
      ),
    )
      .then((results) => {
        if (!isMounted) return;
        const map: Record<string, CropDetailedReportResponse> = {};
        for (const r of results) {
          if (r) map[r[0]] = r[1];
        }
        setLiveReports(map);
      })
      .finally(() => {
        if (isMounted) setLoadingLive(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, activeCropIdsKey]);

  if (!isOpen) return null;

  const isProfitPositive = cycle.totals.totalProfit >= 0;
  const isNurseryActive = cycle.isHighTech && cycle.rootCrop.status === 'ACTIVE' && cycle.rootCrop.stage === 'NURSERY';
  const nurseryLiveReport = liveReports[cycle.rootCrop.id];
  const nurseryLatestSample = nurseryLiveReport?.growth?.latestSample;
  const nurseryDeadShrimp = nurseryLiveReport?.health?.totalDeadShrimp || 0;
  const nurseryEstimatedCount = nurseryLatestSample?.estimatedTotalShrimp
    ? Number(nurseryLatestSample.estimatedTotalShrimp)
    : Math.max(0, (cycle.rootCrop.initialShrimpCount || 0) - nurseryDeadShrimp);
  const nurseryLiveSurvival =
    nurseryLiveReport?.financial?.survivalRate ??
    (cycle.rootCrop.initialShrimpCount > 0 && nurseryEstimatedCount > 0
      ? Math.min(100, Number(((nurseryEstimatedCount / cycle.rootCrop.initialShrimpCount) * 100).toFixed(1)))
      : 100);
  const nurseryLiveSize = nurseryLatestSample?.sizePerKg ? Math.round(Number(nurseryLatestSample.sizePerKg)) : null;
  const nurseryLiveFeedKg = nurseryLiveReport?.feeding?.totalFeedKg ?? 0;

  const isLegacyMultiPond =
    cycle.commercialPonds.some((cp) => (cp.crop.harvestSeedCost ?? 0) > 0) &&
    cycle.rootCrop.stage !== 'NURSERY';

  const modalContent = (
    <div className={`bg-white w-full rounded-3xl border border-slate-200/90 flex flex-col overflow-hidden ${asPage ? 'shadow-sm' : 'max-w-6xl max-h-[92vh] shadow-2xl'}`}>
      {/* Modal Header */}
      <div className="bg-gradient-to-r from-blue-700 via-indigo-700 to-cyan-700 text-white p-5 sm:p-6 relative overflow-hidden shrink-0">
        <div className="absolute -right-10 -bottom-10 w-44 h-44 bg-white/10 rounded-full blur-2xl pointer-events-none" />
        <div className="absolute left-1/3 -top-10 w-40 h-40 bg-cyan-400/20 rounded-full blur-2xl pointer-events-none" />

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-white/15 backdrop-blur-md border border-white/20 flex items-center justify-center shadow-inner shrink-0">
              <Layers className="w-6 h-6 text-cyan-200" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-xl sm:text-2xl font-black tracking-tight text-white">
                  {cycle.name}
                </h3>
                <span className="px-2.5 py-0.5 rounded-md bg-white/20 text-white text-xs font-black backdrop-blur-xs">
                  {cycle.code}
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                    cycle.status === 'COMPLETED'
                      ? 'bg-emerald-400 text-slate-950 font-black'
                      : cycle.status === 'READY_TO_CLOSE'
                      ? 'bg-purple-300 text-slate-950 font-black'
                      : cycle.status === 'IN_PROGRESS'
                      ? 'bg-amber-300 text-slate-950 font-black'
                      : 'bg-rose-400 text-white font-bold'
                  }`}
                >
                  {cycle.status === 'COMPLETED' ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" /> Đã đóng vụ
                    </>
                  ) : cycle.status === 'READY_TO_CLOSE' ? (
                    <>
                      <Lock className="w-3.5 h-3.5" /> Chờ đóng vụ
                    </>
                  ) : cycle.status === 'IN_PROGRESS' ? (
                    <>
                      <span className="w-2 h-2 rounded-full bg-slate-950 animate-pulse" /> Đang nuôi
                    </>
                  ) : (
                    'Đóng vụ sớm'
                  )}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs text-blue-100 mt-1.5 font-medium">
                <span className="flex items-center gap-1 text-cyan-200 font-bold">
                  <Building2 className="w-3.5 h-3.5" /> {cycle.farmName}
                </span>
                <span>•</span>
                <span>
                  Mô hình: <strong>{cycle.isHighTech ? 'Công nghệ cao 2 giai đoạn (Ương ➔ Nuôi)' : 'Truyền thống (1 giai đoạn)'}</strong>
                </span>
                <span>•</span>
                <span className="flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" /> {formatDate(cycle.startDate)} ➔{' '}
                  {cycle.status === 'IN_PROGRESS' ? 'nay' : formatDate(cycle.endDate)} ({cycle.durationDays} ngày{cycle.status === 'IN_PROGRESS' ? ' tuổi' : ''})
                </span>
              </div>
            </div>
          </div>

          {/* Top Right Financial Pill & Action */}
          <div className="flex items-center gap-2.5 self-end md:self-center shrink-0 flex-wrap justify-end">
            <div className="bg-white/15 backdrop-blur-md rounded-2xl px-4 py-2 border border-white/20 text-right whitespace-nowrap">
              <span className="text-[10px] uppercase font-bold text-cyan-200 block">
                {cycle.status === 'COMPLETED' ? 'Lợi nhuận toàn vụ' : cycle.status === 'READY_TO_CLOSE' ? 'Doanh thu các ao' : 'Lợi nhuận vụ'}
              </span>
              {cycle.status === 'IN_PROGRESS' ? (
                <span className="text-sm font-bold text-white/80">Đang nuôi</span>
              ) : cycle.status === 'READY_TO_CLOSE' ? (
                <span className="text-sm font-black text-amber-200">{formatVND(cycle.totals.totalRevenue)} (Chờ đóng vụ)</span>
              ) : (
                <span className="text-base sm:text-lg font-black text-white">
                  {isProfitPositive ? '+' : ''}
                  {formatVND(cycle.totals.totalProfit)}
                </span>
              )}
            </div>

            {cycle.status === 'READY_TO_CLOSE' && canCloseCycle && onCloseCycle && (
              <button
                type="button"
                onClick={() => onCloseCycle(cycle)}
                className="h-10 px-4 rounded-2xl bg-gradient-to-r from-emerald-400 to-teal-400 hover:from-emerald-300 hover:to-teal-300 text-slate-950 font-black text-xs flex items-center gap-1.5 whitespace-nowrap shadow-lg transition-all cursor-pointer hover:scale-105"
              >
                <Lock className="w-4 h-4" />
                <span>Đóng vụ ngay</span>
              </button>
            )}

            {cycle.status === 'COMPLETED' ? (
              <button
                onClick={() => setShowExportModal(true)}
                className="h-10 px-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white font-black text-xs flex items-center gap-1.5 whitespace-nowrap shadow-lg shadow-emerald-600/25 transition-all cursor-pointer border border-emerald-400/40 hover:scale-105"
                title="Tải báo cáo toàn vụ (Gói ZIP / Từng ao)"
              >
                <FileDown className="w-4 h-4" />
                <span>Tải báo cáo</span>
              </button>
            ) : cycle.status !== 'READY_TO_CLOSE' ? (
              <button
                type="button"
                onClick={() => {
                  toast.error('Vụ nuôi chưa hoàn tất thu hoạch và đóng vụ nên chưa thể tải file báo cáo toàn vụ!', { id: 'status-check-toast' });
                }}
                className="h-10 px-3.5 rounded-2xl bg-white/10 hover:bg-white/15 text-white/60 font-bold text-xs flex items-center gap-1.5 whitespace-nowrap transition-all border border-white/15 cursor-not-allowed"
                title="Chỉ tải báo cáo toàn vụ sau khi thu hoạch hết ao và đóng vụ"
              >
                <Lock className="w-3.5 h-3.5 text-cyan-200/60" />
                <span>Báo cáo (sau đóng vụ)</span>
              </button>
            ) : null}

            {asPage ? (
              <button
                type="button"
                onClick={onClose}
                className="h-10 px-4 rounded-2xl bg-white/15 hover:bg-white/25 text-white font-bold text-xs flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer border border-white/20 shadow-2xs hover:scale-105"
              >
                <ArrowLeft className="w-4 h-4 text-cyan-200" />
                <span>Quay lại</span>
              </button>
            ) : (
              <button
                onClick={onClose}
                className="w-10 h-10 rounded-2xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-all cursor-pointer border border-white/20"
                title="Đóng modal"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 mt-6 pt-2 border-t border-white/15 text-xs font-bold overflow-x-auto whitespace-nowrap">
          <button
            onClick={() => setActiveTab('lineage')}
            className={`px-4 py-2 rounded-xl flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'lineage'
                ? 'bg-white text-blue-800 shadow-md'
                : 'text-white/80 hover:text-white hover:bg-white/10'
            }`}
          >
            <GitFork className="w-4 h-4" />
            <span>{cycle.isHighTech ? 'Không gian Vụ nuôi (Giai đoạn 1 & 2)' : 'Không gian Vụ nuôi'}</span>
          </button>

          <button
            onClick={() => setActiveTab('ponds')}
            className={`px-4 py-2 rounded-xl flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'ponds'
                ? 'bg-white text-blue-800 shadow-md'
                : 'text-white/80 hover:text-white hover:bg-white/10'
            }`}
          >
            <Waves className="w-4 h-4" />
            <span>Tất cả ao thuộc vụ ({cycle.allCrops.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('comparison')}
            className={`px-4 py-2 rounded-xl flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'comparison'
                ? 'bg-white text-blue-800 shadow-md'
                : 'text-white/80 hover:text-white hover:bg-white/10'
            }`}
          >
            <TableIcon className="w-4 h-4" />
            <span>Bảng so sánh & Tổng kết</span>
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className={`p-5 sm:p-6 space-y-6 ${asPage ? '' : 'overflow-y-auto flex-1'}`}>
        {/* ── TAB 1: WORKSPACE GIAI ĐOẠN 1 & GIAI ĐOẠN 2 ─────────────────── */}
        {activeTab === 'lineage' && (
          <div className="space-y-6">
            {/* Callout Đóng vụ nếu đã thu hoạch hết ao */}
            {cycle.status === 'READY_TO_CLOSE' && (
              <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-indigo-600 via-blue-600 to-emerald-600 text-white shadow-lg flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
                    <Lock className="w-5 h-5 text-emerald-200" />
                  </div>
                  <div>
                    <h4 className="text-base font-black">
                      Tất cả {cycle.commercialPonds.length} ao nuôi đã thu hoạch xong — Sẵn sàng Đóng vụ!
                    </h4>
                    <p className="text-xs text-blue-100 mt-0.5">
                      Thực hiện đóng vụ để tổng kết đầy đủ chi phí ao ương, ao nuôi, con giống ban đầu ({formatVND(cycle.totals.seedCost)}) và các chi phí phát sinh toàn vụ.
                    </p>
                  </div>
                </div>
                {canCloseCycle && onCloseCycle && (
                  <button
                    type="button"
                    onClick={() => onCloseCycle(cycle)}
                    className="px-5 py-2.5 rounded-2xl bg-white hover:bg-emerald-50 text-indigo-800 font-black text-xs flex items-center gap-2 shadow-md cursor-pointer shrink-0 transition-all hover:scale-105"
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>Đóng vụ & Tổng kết chi phí</span>
                  </button>
                )}
              </div>
            )}

            {/* Highlight Summary Banner */}
            <div className="p-4 bg-gradient-to-r from-blue-50 via-indigo-50/60 to-cyan-50/60 rounded-2xl border border-blue-200/80 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-black text-slate-800">
                    {cycle.isHighTech
                      ? 'Quy trình nuôi Công nghệ cao 2 giai đoạn'
                      : 'Quy trình nuôi Thương phẩm (1 giai đoạn)'}
                  </h4>
                  <p className="text-xs text-slate-500">
                    {cycle.isHighTech
                      ? 'Giai đoạn 1: Theo dõi & Tách ao ương ➔ Giai đoạn 2: Tăng trưởng & Thu hoạch các ao ➔ Đóng vụ.'
                      : 'Theo dõi tăng trưởng, thu hoạch ao và đóng vụ tổng kết chi phí.'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 text-xs shrink-0 flex-wrap">
                <div className="bg-white px-3 py-1.5 rounded-xl border border-blue-200 shadow-2xs">
                  <span className="text-slate-400 block text-[10px] font-bold uppercase">Tổng sản lượng</span>
                  <strong className="text-blue-700 font-black text-sm whitespace-nowrap">
                    {cycle.totals.totalHarvestKg > 0
                      ? `${cycle.totals.totalHarvestKg.toLocaleString()} kg (${cycle.totals.totalHarvestTons} tấn)`
                      : 'Chưa thu hoạch'}
                  </strong>
                </div>
                <div className="bg-white px-3 py-1.5 rounded-xl border border-emerald-200 shadow-2xs">
                  <span className="text-slate-400 block text-[10px] font-bold uppercase">Sống toàn vụ</span>
                  <strong className="text-emerald-700 font-black text-sm whitespace-nowrap">
                    {cycle.totals.overallSurvivalRate ? `${cycle.totals.overallSurvivalRate}%` : 'Chưa có'}
                  </strong>
                </div>
              </div>
            </div>

            <div className="space-y-6">
              {/* ── CHỈ TIÊU & DỰ BÁO KỸ THUẬT TOÀN VỤ ── */}
              <CycleTargetComparisonPanel cycle={cycle} />

              {/* ── GIAI ĐOẠN 1: AO ƯƠNG DƯỠNG (NURSERY) ── */}
              {cycle.isHighTech && (
                <div className="bg-white rounded-3xl border-2 border-purple-200 shadow-sm overflow-hidden">
                  <div className="bg-gradient-to-r from-purple-600 to-indigo-600 text-white px-5 py-3 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-base">🌱</span>
                      <h4 className="text-sm font-black uppercase tracking-wider">
                        Giai đoạn 1: Ao Ương Dưỡng Tôm Giống
                      </h4>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-xs font-bold px-2.5 py-0.5 rounded-md ${
                          isNurseryActive
                            ? 'bg-amber-300 text-slate-950'
                            : 'bg-emerald-300 text-slate-950'
                        }`}
                      >
                        {isNurseryActive ? 'Đang ương dưỡng' : 'Đã nghiệm thu & tách ao'}
                      </span>
                      <span className="text-xs font-bold bg-white/20 px-2.5 py-0.5 rounded-md backdrop-blur-xs">
                        {isNurseryActive
                          ? `Ngày ${calcLiveDOC(cycle.rootCrop.startDate)} (DOC)`
                          : cycle.nurseryInfo
                            ? `${cycle.nurseryInfo.durationDays} ngày ương`
                            : 'Ương dưỡng'}
                      </span>
                    </div>
                  </div>

                  <div className="p-5 grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
                    {/* Cột 1: Thông tin ao ương & Thả giống */}
                    <div className="space-y-2.5 flex flex-col justify-between">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <div className="w-10 h-10 rounded-2xl bg-purple-50 text-purple-700 flex items-center justify-center font-black text-base border border-purple-200">
                            {cycle.nurseryInfo?.pondName.slice(0, 2) || 'A1'}
                          </div>
                          <div>
                            <h5 className="text-base font-black text-slate-800">
                              {cycle.nurseryInfo?.pondName || cycle.rootCrop.pond?.name || 'Ao Ương'}
                            </h5>
                            <p className="text-xs text-slate-400">
                              Diện tích:{' '}
                              <strong className="text-slate-700">
                                {cycle.nurseryInfo?.areaSize ? `${cycle.nurseryInfo.areaSize.toLocaleString()} m²` : 'Không xác định'}
                              </strong>
                            </p>
                          </div>
                        </div>

                        {isNurseryActive && canManageCrop && (
                          <div className="flex items-center gap-1">
                            {onEditCrop && (
                              <button
                                type="button"
                                onClick={() => onEditCrop(cycle.rootCrop)}
                                className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition-colors cursor-pointer"
                                title="Chỉnh sửa kế hoạch ao ương"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                            )}
                            {onDeleteCrop && (
                              <button
                                type="button"
                                onClick={() => onDeleteCrop(cycle.rootCrop)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
                                title="Xóa vụ nuôi"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="bg-purple-50/70 p-3 rounded-2xl border border-purple-100 text-xs space-y-1.5">
                        <div className="flex justify-between">
                          <span className="text-slate-500">Ngày thả giống:</span>
                          <span className="font-bold text-slate-800">{formatDate(cycle.nurseryInfo?.startDate)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Số giống ban đầu:</span>
                          <span className="font-black text-purple-900">
                            {cycle.totals.totalStockedShrimp.toLocaleString()} con
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Giống tôm:</span>
                          <span className="font-medium text-slate-700">{cycle.nurseryInfo?.seedType || 'Tôm thẻ Post 10'}</span>
                        </div>
                        {(cycle.nurseryInfo?.seedCost || cycle.rootCrop.seedUnitPrice) && (
                          <div className="flex justify-between pt-1 border-t border-purple-200/60">
                            <span className="text-slate-500">Chi phí con giống:</span>
                            <span className="font-bold text-slate-800">
                              {formatVND(
                                cycle.nurseryInfo?.seedCost ??
                                  cycle.totals.totalStockedShrimp * (cycle.rootCrop.seedUnitPrice || 70),
                              )}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Cột 2: Tình hình hiện tại (khi đang ương) HOẶC Nghiệm thu sau ương (sau tách ao) */}
                    {isNurseryActive ? (
                      <div className="space-y-2 flex flex-col justify-between">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-purple-700">
                            Tình hình ao ương hiện tại
                          </span>
                          {loadingLive && (
                            <span className="text-[10px] text-purple-600 font-semibold animate-pulse">Đang đồng bộ...</span>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-2.5 flex-1">
                          <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
                            <span className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1">
                              <Scale className="w-3 h-3 text-indigo-500" /> Size hiện tại
                            </span>
                            <p className="text-sm font-black text-slate-800 mt-1">
                              {nurseryLiveSize ? `${nurseryLiveSize.toLocaleString()} con/kg` : 'Chưa đo mẫu'}
                            </p>
                            {nurseryLatestSample?.abwGram && (
                              <span className="text-[10px] text-slate-500">
                                ~{Number(nurseryLatestSample.abwGram).toFixed(2)} g/con
                              </span>
                            )}
                          </div>

                          <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
                            <span className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1">
                              <Waves className="w-3 h-3 text-blue-500" /> Tôm trong ao
                            </span>
                            <p className="text-sm font-black text-blue-800 mt-1">
                              {nurseryEstimatedCount.toLocaleString()} con
                            </p>
                            <span className="text-[10px] text-slate-500">
                              {nurseryLatestSample?.estimatedTotalShrimp ? 'Theo mẫu sinh khối' : 'Ước tính hiện có'}
                            </span>
                          </div>

                          <div className="p-3 rounded-2xl bg-emerald-50/70 border border-emerald-100">
                            <span className="text-[10px] font-bold text-emerald-700 uppercase flex items-center gap-1">
                              <HeartPulse className="w-3 h-3 text-emerald-600" /> Tỷ lệ sống
                            </span>
                            <p className="text-sm font-black text-emerald-800 mt-1">
                              {nurseryLiveSurvival !== null ? `${nurseryLiveSurvival}%` : '--'}
                            </p>
                            {nurseryDeadShrimp > 0 && (
                              <span className="text-[10px] text-rose-600">Hao: {nurseryDeadShrimp.toLocaleString()} con</span>
                            )}
                          </div>

                          <div className="p-3 rounded-2xl bg-amber-50/70 border border-amber-100">
                            <span className="text-[10px] font-bold text-amber-700 uppercase flex items-center gap-1">
                              <Utensils className="w-3 h-3 text-amber-600" /> Thức ăn đã cho ăn
                            </span>
                            <p className="text-sm font-black text-amber-900 mt-1">
                              {nurseryLiveFeedKg.toLocaleString()} kg
                            </p>
                            <span className="text-[10px] text-amber-700">
                              {nurseryLiveReport?.feeding?.completedSessions || 0} cữ ăn
                            </span>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2 flex flex-col justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-purple-700 block">
                          Nghiệm thu sau ương dưỡng
                        </span>
                        <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200/80 text-xs space-y-2 flex-1 flex flex-col justify-center">
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500">Ngày tách ao:</span>
                            <span className="font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-md border border-purple-100">
                              {formatDate(cycle.nurseryInfo?.transferDate)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500">Số tôm xuất ương:</span>
                            <span className="font-black text-slate-800 text-sm">
                              {cycle.nurseryInfo?.actualNurseryHarvest
                                ? `${cycle.nurseryInfo.actualNurseryHarvest.toLocaleString()} con`
                                : '--'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500">Tỷ lệ sống giai đoạn ương:</span>
                            <span className="font-black text-emerald-700 text-sm">
                              {cycle.nurseryInfo?.nurserySurvivalRate ? `${cycle.nurseryInfo.nurserySurvivalRate}%` : '--'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500">Kích cỡ tôm khi tách:</span>
                            <span className="font-bold text-slate-700">
                              {cycle.nurseryInfo?.transferSize ? `${cycle.nurseryInfo.transferSize} con/kg` : '--'}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Cột 3: Nút Tách ao (khi đang ương) HOẶC Báo cáo chi tiết ao ương (sau khi tách) */}
                    <div className="space-y-2 flex flex-col justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
                        {isNurseryActive ? 'Thao tác ao ương' : 'Tùy chọn tách ao & Báo cáo'}
                      </span>
                      <div className="bg-indigo-50/60 p-3.5 rounded-2xl border border-indigo-100 text-xs space-y-3 flex-1 flex flex-col justify-between">
                        {isNurseryActive ? (
                          <>
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between">
                                <span className="text-slate-500">Dự kiến tách ao:</span>
                                <span className="font-bold text-purple-800 bg-white px-2 py-0.5 rounded-md border border-purple-100">
                                  {formatDate(cycle.rootCrop.expectedTransferDate)}
                                </span>
                              </div>
                              <p className="text-[11.5px] text-slate-600 leading-relaxed">
                                Theo dõi tăng trưởng trong quá trình ương và thực hiện tách ao khi tôm đạt kích cỡ sang ao thương phẩm.
                              </p>
                            </div>

                            <div className="flex flex-col sm:flex-row gap-2">
                              {onNavigateToGrowth && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onNavigateToGrowth({
                                      farmId: cycle.farmId,
                                      pondId: cycle.rootCrop.pondId,
                                      cropId: cycle.rootCrop.id,
                                    })
                                  }
                                  className="flex-1 py-2 px-3 bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                                >
                                  <TrendingUp className="w-3.5 h-3.5" /> Tăng trưởng
                                </button>
                              )}
                              {canManageCrop && onSplitCrop && (
                                <button
                                  type="button"
                                  onClick={() => onSplitCrop(cycle.rootCrop)}
                                  className="flex-1 py-2 px-3 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-md"
                                >
                                  <GitFork className="w-3.5 h-3.5" /> Tách ao
                                </button>
                              )}
                            </div>
                          </>
                        ) : (
                          <>
                            <div>
                              <div className="flex items-center gap-1.5 font-bold text-indigo-900 mb-1">
                                {cycle.nurseryInfo?.isContinuedInSamePond ? (
                                  <span className="inline-flex items-center gap-1 text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200 font-bold">
                                    <CheckCircle2 className="w-3.5 h-3.5" /> Giữ ao ương để nuôi tiếp
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-purple-700 bg-purple-50 px-2 py-0.5 rounded-md border border-purple-200 font-bold">
                                    ➔ Tách toàn bộ sang ao khác
                                  </span>
                                )}
                              </div>
                              <p className="text-[11.5px] text-slate-600 italic line-clamp-3">
                                "{cycle.nurseryInfo?.splitNote || 'Không có ghi chú tách ao.'}"
                              </p>
                            </div>

                            <button
                              type="button"
                              onClick={() => onOpenCropReport(cycle.rootCrop)}
                              className="w-full mt-2 py-2 px-3 bg-white hover:bg-purple-50 text-purple-700 border border-purple-200 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                            >
                              <FileText className="w-3.5 h-3.5" /> Báo cáo chi tiết ao ương
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* ── SỰ KIỆN TÁCH AO (NẾU ĐÃ TÁCH) ── */}
              {cycle.isHighTech && cycle.isSplit && (
                <div className="relative py-2">
                  <div className="flex items-center justify-center">
                    <div className="bg-gradient-to-r from-purple-600 via-indigo-600 to-blue-600 text-white px-5 py-2 rounded-2xl shadow-md border border-indigo-200 flex items-center gap-2 text-xs font-black tracking-wide">
                      <GitFork className="w-4 h-4" />
                      <span>SỰ KIỆN TÁCH AO — PHÂN BỔ SANG {cycle.splitAllocations.length || cycle.commercialPonds.length} AO</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 mt-4">
                    {cycle.splitAllocations.map((alloc, idx) => (
                      <div
                        key={idx}
                        className="bg-white p-3.5 rounded-2xl border border-indigo-100 shadow-2xs flex items-center justify-between hover:border-indigo-300 transition-all"
                      >
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center font-bold text-xs border border-indigo-200">
                            #{idx + 1}
                          </div>
                          <div>
                            <span className="font-bold text-slate-800 text-xs block">
                              {alloc.destinationPondName}
                            </span>
                            <span className="text-[10px] font-medium text-slate-400">
                              {alloc.isCurrentPond ? 'Ao gốc giữ lại nuôi tiếp' : 'Ao thương phẩm mới'}
                            </span>
                          </div>
                        </div>

                        <div className="text-right">
                          <span className="font-black text-indigo-700 text-xs block">
                            {alloc.shrimpCount.toLocaleString()} con
                          </span>
                          <span className="text-[10px] font-bold text-indigo-500 bg-indigo-50 px-1.5 py-0.5 rounded-md">
                            {alloc.ratioPercent}% mẻ tôm
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ── GIAI ĐOẠN 2: CÁC AO NUÔI THƯƠNG PHẨM ── */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-base">🦐</span>
                    <h4 className="text-sm font-black uppercase tracking-wider text-slate-800">
                      {cycle.isHighTech
                        ? 'Giai đoạn 2: Nuôi thương phẩm'
                        : 'Nuôi thương phẩm'}
                    </h4>
                  </div>
                  <span className="text-xs font-bold text-slate-500 bg-slate-100 px-3 py-1 rounded-xl">
                    {cycle.commercialPonds.length} ao nuôi
                  </span>
                </div>

                {cycle.isHighTech && !cycle.isSplit ? (
                  <div className="bg-slate-50/80 border-2 border-dashed border-slate-200 rounded-3xl p-8 text-center space-y-3">
                    <div className="w-12 h-12 rounded-2xl bg-purple-50 text-purple-600 flex items-center justify-center mx-auto border border-purple-100">
                      <GitFork className="w-6 h-6" />
                    </div>
                    <div>
                      <h5 className="text-sm font-bold text-slate-800">Chưa tách sang giai đoạn nuôi thương phẩm</h5>
                      <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                        Ao ương đang trong quá trình nuôi dưỡng. Sau khi nghiệm thu và bấm <strong>“Tách ao”</strong> ở Giai đoạn 1, danh sách các ao thương phẩm cùng nút <strong>Tăng trưởng</strong> và <strong>Thu hoạch</strong> sẽ hiển thị tại đây.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {cycle.commercialPonds.map((cp) => {
                      const pondProfitPos = cp.profit >= 0;
                      const isPondActive = cp.status === 'ACTIVE';
                      const live = liveReports[cp.crop.id];
                      const liveSample = live?.growth?.latestSample;
                      const liveFeedKg = live?.feeding?.totalFeedKg ?? 0;
                      const liveSurvival = live?.financial?.survivalRate;
                      const liveSize = liveSample?.sizePerKg ? Math.round(Number(liveSample.sizePerKg)) : null;
                      const density = cp.areaSize > 0 ? (cp.initialShrimpCount / cp.areaSize).toFixed(1) : null;

                      return (
                        <div
                          key={cp.crop.id}
                          className="bg-white rounded-3xl border border-slate-200/90 shadow-xs hover:shadow-lg transition-all duration-300 flex flex-col justify-between overflow-hidden"
                        >
                          {/* Card Head */}
                          <div className="p-4 bg-slate-50/80 border-b border-slate-100 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                              <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-700 flex items-center justify-center font-black text-sm border border-blue-200">
                                {cp.pondName.slice(0, 2)}
                              </div>
                              <div>
                                <h5 className="text-sm font-black text-slate-900">{cp.pondName}</h5>
                                <p className="text-[11px] text-slate-400">
                                  {cp.areaSize > 0 ? `${cp.areaSize.toLocaleString()} m²` : 'Ao thương phẩm'}
                                  {cp.isOriginNurseryPond && ' • Ao gốc nuôi tiếp'}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold ${
                                  cp.status === 'HARVESTED'
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : cp.status === 'ACTIVE'
                                    ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                    : 'bg-rose-50 text-rose-700 border border-rose-200'
                                }`}
                              >
                                {cp.status === 'HARVESTED' ? 'Đã thu hoạch' : cp.status === 'ACTIVE' ? 'Đang nuôi' : 'Thất thu'}
                              </span>
                            </div>
                          </div>

                          {/* Card Body */}
                          <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                            {/* Dates & DOC */}
                            <div className="grid grid-cols-2 gap-2 text-[11px] bg-slate-50/70 p-2.5 rounded-xl border border-slate-100">
                              <div>
                                <span className="text-slate-400 block text-[10px]">
                                  {cycle.isHighTech ? 'Ngày nhận tôm:' : 'Ngày thả giống:'}
                                </span>
                                <span className="font-bold text-slate-800">{formatDate(cp.startDate)}</span>
                              </div>
                              <div>
                                <span className="text-slate-400 block text-[10px]">
                                  {isPondActive ? 'Dự kiến thu:' : 'Ngày thu hoạch:'}
                                </span>
                                <span className="font-bold text-slate-800">
                                  {isPondActive ? formatDate(cp.crop.expectedHarvestDate) : formatDate(cp.harvestDate)}
                                </span>
                              </div>
                              <div className="pt-1.5 border-t border-slate-200/50">
                                <span className="text-slate-400 block text-[10px]">Thời gian nuôi:</span>
                                <span className="font-black text-blue-600">
                                  {isPondActive ? calcLiveDOC(cp.startDate) : cp.durationDays} ngày DOC
                                </span>
                              </div>
                              <div className="pt-1.5 border-t border-slate-200/50">
                                <span className="text-slate-400 block text-[10px]">Số tôm nuôi:</span>
                                <span className="font-black text-slate-800">{cp.initialShrimpCount.toLocaleString()} con</span>
                              </div>
                            </div>

                            {isPondActive ? (
                              /* LIVE STATUS FOR ACTIVE POND IN STAGE 2 */
                              <div className="grid grid-cols-2 gap-2 text-xs">
                                <div className="p-2.5 bg-blue-50/60 rounded-xl border border-blue-100">
                                  <span className="text-[10px] text-blue-600 font-bold block uppercase">
                                    Size hiện tại
                                  </span>
                                  <span className="font-black text-blue-900 text-sm">
                                    {liveSize ? `${liveSize} con/kg` : '--'}
                                  </span>
                                  <span className="text-[10px] text-blue-600 block">
                                    {density ? `Mật độ: ${density} con/m²` : 'Đang theo dõi'}
                                  </span>
                                </div>

                                <div className="p-2.5 bg-emerald-50/60 rounded-xl border border-emerald-100">
                                  <span className="text-[10px] text-emerald-700 font-bold block uppercase">
                                    Tỷ lệ sống
                                  </span>
                                  <span className="font-black text-emerald-800 text-sm">
                                    {liveSurvival !== null && liveSurvival !== undefined ? `${liveSurvival}%` : '100%'}
                                  </span>
                                  <span className="text-[10px] text-emerald-700 block">
                                    {liveSample?.estimatedTotalShrimp
                                      ? `${Number(liveSample.estimatedTotalShrimp).toLocaleString()} con`
                                      : 'Theo số nhận'}
                                  </span>
                                </div>

                                <div className="p-2.5 bg-amber-50/60 rounded-xl border border-amber-100 col-span-2 flex items-center justify-between">
                                  <div>
                                    <span className="text-[10px] text-amber-700 font-bold block uppercase">
                                      Thức ăn đã cho ăn
                                    </span>
                                    <span className="font-black text-amber-900 text-sm">
                                      {liveFeedKg.toLocaleString()} kg
                                    </span>
                                  </div>
                                  <div className="text-right">
                                    <span className="text-[10px] text-slate-400 block">Target thu</span>
                                    <span className="font-bold text-slate-700">
                                      {cp.crop.targetHarvestSize ? `${cp.crop.targetHarvestSize} con/kg` : '--'}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            ) : (
                              /* HARVESTED METRICS & POND FINANCIALS */
                              <>
                                <div className="grid grid-cols-2 gap-2 text-xs">
                                  <div className="p-2.5 bg-blue-50/60 rounded-xl border border-blue-100">
                                    <span className="text-[10px] text-blue-600 font-bold block uppercase">
                                      ⚖️ Sản lượng thu
                                    </span>
                                    <span className="font-black text-blue-900 text-sm">
                                      {cp.harvestKg.toLocaleString()} kg
                                    </span>
                                    <span className="text-[10px] text-blue-600 block">
                                      (~{(cp.harvestKg / 1000).toFixed(2)} tấn)
                                    </span>
                                  </div>

                                  <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-100">
                                    <span className="text-[10px] text-slate-400 font-bold block uppercase">
                                      🎯 Size tôm thu
                                    </span>
                                    <span className="font-black text-slate-800 text-sm">
                                      {cp.harvestSize ? `${cp.harvestSize}` : '--'}
                                    </span>
                                    <span className="text-[10px] text-slate-400 block">con/kg</span>
                                  </div>

                                  <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-100">
                                    <span className="text-[10px] text-slate-400 font-bold block uppercase">
                                      📊 FCR thực tế
                                    </span>
                                    <span className="font-black text-slate-800 text-sm">
                                      {cp.fcr !== null ? cp.fcr : '--'}
                                    </span>
                                  </div>

                                  <div className="p-2.5 bg-emerald-50/60 rounded-xl border border-emerald-100">
                                    <span className="text-[10px] text-emerald-700 font-bold block uppercase">
                                      🛡️ Tỷ lệ sống
                                    </span>
                                    <span className="font-black text-emerald-800 text-sm">
                                      {cp.survivalRate !== null ? `${cp.survivalRate}%` : '--'}
                                    </span>
                                  </div>
                                </div>

                                <div className="p-3 bg-gradient-to-r from-slate-50 to-indigo-50/30 rounded-xl border border-slate-200/80 text-xs space-y-1">
                                  <div className="flex justify-between">
                                    <span className="text-slate-500">Doanh thu ao:</span>
                                    <span className="font-bold text-slate-800">{formatVND(cp.revenue)}</span>
                                  </div>
                                  <div className="flex justify-between">
                                    <span className="text-slate-500">Chi phí ao (Vật tư + NC):</span>
                                    <span className="font-medium text-slate-600">{formatVND(cp.cost)}</span>
                                  </div>
                                  <div className="flex justify-between pt-1 border-t border-slate-200/60">
                                    <span className="font-bold text-slate-700">Lợi nhuận ao:</span>
                                    <span
                                      className={`font-black text-sm ${
                                        pondProfitPos ? 'text-emerald-700' : 'text-rose-700'
                                      }`}
                                    >
                                      {pondProfitPos ? '+' : ''}
                                      {formatVND(cp.profit)}
                                    </span>
                                  </div>
                                </div>
                              </>
                            )}
                          </div>

                          {/* Card Footer Actions */}
                          <div className="p-3 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2">
                            {isPondActive ? (
                              <>
                                <div className="flex items-center gap-2 flex-1">
                                  {onNavigateToGrowth && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onNavigateToGrowth({
                                          farmId: cycle.farmId,
                                          pondId: cp.pondId,
                                          cropId: cp.crop.id,
                                        })
                                      }
                                      className="flex-1 py-1.5 px-2.5 bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1 cursor-pointer shadow-2xs"
                                    >
                                      <TrendingUp className="w-3.5 h-3.5" /> Tăng trưởng
                                    </button>
                                  )}
                                  {canManageCrop && onHarvestCrop && (
                                    <button
                                      type="button"
                                      onClick={() => onHarvestCrop(cp.crop)}
                                      className="flex-1 py-1.5 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1 cursor-pointer shadow-sm"
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5" /> Thu hoạch
                                    </button>
                                  )}
                                </div>
                                {canManageCrop && !cycle.isHighTech && !cycle.isSplit && !cp.crop.parentCropId && (
                                  <div className="flex items-center gap-1 shrink-0">
                                    {onEditCrop && (
                                      <button
                                        type="button"
                                        onClick={() => onEditCrop(cp.crop)}
                                        className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition-colors cursor-pointer"
                                        title="Chỉnh sửa mục tiêu"
                                      >
                                        <Edit2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                    {onDeleteCrop && (
                                      <button
                                        type="button"
                                        onClick={() => onDeleteCrop(cp.crop)}
                                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
                                        title="Xóa vụ nuôi"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                )}
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onOpenCropReport(cp.crop)}
                                className="flex-1 py-1.5 px-3 bg-gradient-to-r from-blue-50 to-indigo-50 hover:from-blue-100 hover:to-indigo-100 text-blue-700 border border-blue-200 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                                title="Xem báo cáo chi tiết vận hành, tăng trưởng và thức ăn của ao này"
                              >
                                <FileText className="w-3.5 h-3.5" /> Báo cáo chi tiết ao
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* ── TỔNG KẾT TÀI CHÍNH TOÀN VỤ (SAU KHI ĐÓNG VỤ) ── */}
              {cycle.status === 'COMPLETED' && !isLegacyMultiPond && (
                <div className="bg-white rounded-3xl border-2 border-emerald-200 shadow-sm overflow-hidden">
                  <div className="px-5 py-3.5 bg-gradient-to-r from-emerald-600 to-teal-600 text-white flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <DollarSign className="w-4 h-4" />
                      <h4 className="text-sm font-black uppercase tracking-wider">
                        Tổng Kết Tài Chính Toàn Vụ (Đã Đóng Vụ)
                      </h4>
                    </div>
                    {canCloseCycle && onCloseCycle && (
                      <button
                        type="button"
                        onClick={() => onCloseCycle(cycle)}
                        className="px-3 py-1 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center gap-1 cursor-pointer border border-white/20"
                      >
                        <Edit2 className="w-3 h-3" /> Sửa đóng vụ
                      </button>
                    )}
                  </div>
                  <div className="p-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                    <div className="p-3 rounded-2xl bg-blue-50 border border-blue-100">
                      <span className="text-[10px] font-bold text-blue-700 uppercase block">Doanh thu toàn vụ</span>
                      <strong className="text-sm font-black text-blue-900 mt-1 block">
                        {formatVND(cycle.totals.totalRevenue)}
                      </strong>
                    </div>
                    <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                      <span className="text-[10px] font-bold text-slate-500 uppercase block">Con giống ban đầu</span>
                      <strong className="text-sm font-black text-slate-800 mt-1 block">
                        {formatVND(cycle.totals.seedCost)}
                      </strong>
                    </div>
                    {cycle.isHighTech && (
                      <div className="p-3 rounded-2xl bg-purple-50 border border-purple-100">
                        <span className="text-[10px] font-bold text-purple-700 uppercase block">Chi phí ao ương</span>
                        <strong className="text-sm font-black text-purple-900 mt-1 block">
                          {formatVND(cycle.totals.nurseryCost)}
                        </strong>
                      </div>
                    )}
                    <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                      <span className="text-[10px] font-bold text-slate-500 uppercase block">Chi phí các ao nuôi</span>
                      <strong className="text-sm font-black text-slate-800 mt-1 block">
                        {formatVND(cycle.totals.commercialCost)}
                      </strong>
                    </div>
                    <div className="p-3 rounded-2xl bg-amber-50 border border-amber-100">
                      <span className="text-[10px] font-bold text-amber-700 uppercase block">Điện nước & Phát sinh</span>
                      <strong className="text-sm font-black text-amber-900 mt-1 block">
                        {formatVND(cycle.totals.electricityCost + cycle.totals.otherCost)}
                      </strong>
                    </div>
                    <div
                      className={`p-3 rounded-2xl border ${
                        isProfitPositive
                          ? 'bg-emerald-50 border-emerald-200'
                          : 'bg-rose-50 border-rose-200'
                      }`}
                    >
                      <span
                        className={`text-[10px] font-bold uppercase block ${
                          isProfitPositive ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        Lợi nhuận ròng vụ
                      </span>
                      <strong
                        className={`text-sm font-black mt-1 block ${
                          isProfitPositive ? 'text-emerald-800' : 'text-rose-800'
                        }`}
                      >
                        {isProfitPositive ? '+' : ''}
                        {formatVND(cycle.totals.totalProfit)}
                      </strong>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── TAB 2: TẤT CẢ CÁC AO THUỘC VỤ ─────────────────────────────── */}
        {activeTab === 'ponds' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-base font-black text-slate-800">
                  Danh sách tất cả các ao tham gia vụ nuôi ({cycle.allCrops.length} bản ghi ao)
                </h4>
                <p className="text-xs text-slate-500">
                  Bao gồm ao ương dưỡng ban đầu và toàn bộ các ao thương phẩm sau khi tách ao.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {cycle.allCrops.map((crop) => {
                const isNursery = crop.stage === 'NURSERY';
                const isActive = crop.status === 'ACTIVE';
                return (
                  <div
                    key={crop.id}
                    className="bg-white rounded-3xl border border-slate-200/90 shadow-xs hover:shadow-md transition-all p-5 flex flex-col justify-between space-y-4"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div>
                          <h5 className="text-base font-black text-slate-800">
                            {crop.pond?.name || 'Ao nuôi'}
                          </h5>
                          <span className="text-xs text-slate-400">
                            Diện tích: {crop.pond?.areaSize ? `${crop.pond.areaSize.toLocaleString()} m²` : '--'}
                          </span>
                        </div>

                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                            isNursery
                              ? 'bg-purple-50 text-purple-700 border border-purple-200'
                              : 'bg-blue-50 text-blue-700 border border-blue-200'
                          }`}
                        >
                          {isNursery ? '🌱 Ao Ương' : '🦐 Nuôi Thương phẩm'}
                        </span>
                      </div>

                      <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100 text-xs space-y-1.5">
                        <div className="flex justify-between">
                          <span className="text-slate-500">Ngày bắt đầu:</span>
                          <span className="font-bold text-slate-800">{formatDate(crop.startDate)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Số lượng giống:</span>
                          <span className="font-black text-slate-800">
                            {crop.initialShrimpCount.toLocaleString()} con
                          </span>
                        </div>
                        {crop.actualHarvestDate && !isNursery && (
                          <div className="flex justify-between">
                            <span className="text-slate-500">Ngày thu hoạch:</span>
                            <span className="font-bold text-slate-800">{formatDate(crop.actualHarvestDate)}</span>
                          </div>
                        )}
                        {crop.actualHarvestKg && (
                          <div className="flex justify-between">
                            <span className="text-slate-500">Sản lượng:</span>
                            <span className="font-black text-blue-700">
                              {crop.actualHarvestKg.toLocaleString()} kg (~{(crop.actualHarvestKg / 1000).toFixed(2)} tấn)
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {isActive ? (
                      <div className="flex items-center gap-2">
                        {onNavigateToGrowth && (
                          <button
                            type="button"
                            onClick={() =>
                              onNavigateToGrowth({
                                farmId: cycle.farmId,
                                pondId: crop.pondId,
                                cropId: crop.id,
                              })
                            }
                            className="flex-1 py-2 px-3 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <TrendingUp className="w-3.5 h-3.5" /> Tăng trưởng
                          </button>
                        )}
                        {isNursery && canManageCrop && onSplitCrop ? (
                          <button
                            type="button"
                            onClick={() => onSplitCrop(crop)}
                            className="flex-1 py-2 px-3 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <GitFork className="w-3.5 h-3.5" /> Tách ao
                          </button>
                        ) : (
                          canManageCrop &&
                          onHarvestCrop && (
                            <button
                              type="button"
                              onClick={() => onHarvestCrop(crop)}
                              className="flex-1 py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> Thu hoạch
                            </button>
                          )
                        )}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onOpenCropReport(crop)}
                        className="w-full py-2 px-3 bg-gradient-to-r from-blue-50 to-indigo-50 hover:from-blue-100 hover:to-indigo-100 text-blue-700 border border-blue-200 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                      >
                        <FileText className="w-3.5 h-3.5" /> {isNursery ? 'Báo cáo chi tiết ao ương' : 'Báo cáo chi tiết ao'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ── TAB 3: BẢNG SO SÁNH & TỔNG KẾT VỤ ──────────────────────────── */}
        {activeTab === 'comparison' && (
          <div className="space-y-6">
            <CycleTargetComparisonPanel cycle={cycle} />

            <div className="bg-white rounded-3xl border border-slate-200/90 shadow-sm overflow-hidden">
              <div className="p-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <TableIcon className="w-4 h-4 text-blue-600" />
                  <h4 className="text-sm font-black text-slate-800">
                    Bảng so sánh hiệu quả kỹ thuật và tài chính giữa các ao
                  </h4>
                </div>
                <span className="text-xs text-slate-500">
                  Đơn vị tiền: VNĐ • Sản lượng: kg
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100/80 text-slate-600 font-bold border-b border-slate-200">
                    <tr>
                      <th className="p-3 pl-4">Ao nuôi</th>
                      <th className="p-3">Vai trò</th>
                      <th className="p-3 text-right">Diện tích (m²)</th>
                      <th className="p-3 text-right">Giống thả/nhận</th>
                      <th className="p-3 text-right">DOC</th>
                      <th className="p-3 text-right">Sản lượng (kg)</th>
                      <th className="p-3 text-right">Size (con/kg)</th>
                      <th className="p-3 text-right">FCR</th>
                      <th className="p-3 text-right">Tỷ lệ sống</th>
                      <th className="p-3 text-right">Doanh thu</th>
                      <th className="p-3 text-right">Chi phí ao</th>
                      <th className="p-3 text-right pr-4">Lợi nhuận ao</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {cycle.commercialPonds.map((cp) => {
                      const profPos = cp.profit >= 0;
                      return (
                        <tr key={cp.crop.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="p-3 pl-4 font-bold text-slate-800">{cp.pondName}</td>
                          <td className="p-3">
                            <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 text-[10.5px] font-bold">
                              {cp.isOriginNurseryPond ? 'Ao gốc nuôi tiếp' : 'Thương phẩm'}
                            </span>
                          </td>
                          <td className="p-3 text-right text-slate-600">
                            {cp.areaSize > 0 ? cp.areaSize.toLocaleString() : '--'}
                          </td>
                          <td className="p-3 text-right font-medium text-slate-800">
                            {cp.initialShrimpCount.toLocaleString()}
                          </td>
                          <td className="p-3 text-right text-slate-600">{cp.durationDays} ngày</td>
                          <td className="p-3 text-right font-black text-blue-900">
                            {cp.harvestKg.toLocaleString()}
                          </td>
                          <td className="p-3 text-right text-slate-700 font-medium">
                            {cp.harvestSize || '--'}
                          </td>
                          <td className="p-3 text-right font-bold text-purple-700">
                            {cp.fcr !== null ? cp.fcr : '--'}
                          </td>
                          <td className="p-3 text-right font-bold text-emerald-700">
                            {cp.survivalRate !== null ? `${cp.survivalRate}%` : '--'}
                          </td>
                          <td className="p-3 text-right font-medium text-slate-700">
                            {formatVND(cp.revenue)}
                          </td>
                          <td className="p-3 text-right text-slate-500">
                            {formatVND(cp.cost)}
                          </td>
                          <td className={`p-3 text-right pr-4 font-black ${profPos ? 'text-emerald-700' : 'text-rose-700'}`}>
                            {profPos ? '+' : ''}
                            {formatVND(cp.profit)}
                          </td>
                        </tr>
                      );
                    })}

                    {/* Total row (bao gồm giống + ao ương + phát sinh khi đã đóng vụ) */}
                    <tr className="bg-slate-100 font-black text-slate-900 border-t-2 border-slate-300">
                      <td className="p-3 pl-4" colSpan={2}>
                        TỔNG CỘNG TOÀN VỤ {cycle.isClosed ? '(GỒM GIỐNG, ƯƠNG & PHÁT SINH)' : '(CHƯA ĐÓNG VỤ)'}
                      </td>
                      <td className="p-3 text-right">
                        {cycle.commercialPonds.reduce((s, cp) => s + cp.areaSize, 0).toLocaleString()}
                      </td>
                      <td className="p-3 text-right">
                        {cycle.totals.totalStockedShrimp.toLocaleString()}
                      </td>
                      <td className="p-3 text-right">{cycle.durationDays} ngày</td>
                      <td className="p-3 text-right text-blue-900 text-sm">
                        {cycle.totals.totalHarvestKg.toLocaleString()} kg
                      </td>
                      <td className="p-3 text-right text-slate-800">
                        ~{cycle.totals.avgHarvestSize || '--'}
                      </td>
                      <td className="p-3 text-right text-purple-700">
                        {cycle.totals.avgFcr || '--'}
                      </td>
                      <td className="p-3 text-right text-emerald-700">
                        {cycle.totals.overallSurvivalRate || '--'}%
                      </td>
                      <td className="p-3 text-right">{formatVND(cycle.totals.totalRevenue)}</td>
                      <td className="p-3 text-right text-slate-600">{formatVND(cycle.totals.totalCost)}</td>
                      <td className={`p-3 text-right pr-4 text-sm ${isProfitPositive ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {isProfitPositive ? '+' : ''}
                        {formatVND(cycle.totals.totalProfit)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Harvest Review & Lessons Learned */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2">
                <div className="flex items-center gap-2 text-blue-700 font-bold text-xs uppercase tracking-wider">
                  <Award className="w-4 h-4" /> Đánh giá & Phân tích tổng thể
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  {cycle.rootCrop.harvestEvaluation ||
                    'Vụ nuôi đang được theo dõi và tổng hợp số liệu kỹ thuật theo quy trình.'}
                </p>
              </div>

              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2">
                <div className="flex items-center gap-2 text-indigo-700 font-bold text-xs uppercase tracking-wider">
                  <ShieldCheck className="w-4 h-4" /> Bài học & Khuyến nghị vụ sau
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  {cycle.rootCrop.harvestLessonsLearned ||
                    cycle.rootCrop.harvestNextRecommendation ||
                    'Theo dõi chặt chẽ tăng trưởng, môi trường nước và thực hiện đóng vụ sau khi thu hoạch hết các ao.'}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Modal Bottom Footer */}
      <div className="p-4 sm:p-5 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Info className="w-4 h-4 text-blue-500" />
          <span>Mọi số liệu kỹ thuật và tài chính được đồng bộ theo từng giai đoạn của vụ nuôi.</span>
        </div>

        <div className="flex items-center gap-2">
          {cycle.status === 'READY_TO_CLOSE' && canCloseCycle && onCloseCycle && (
            <button
              type="button"
              onClick={() => onCloseCycle(cycle)}
              className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center gap-1.5"
            >
              <Lock className="w-3.5 h-3.5" /> Đóng vụ & Tổng kết
            </button>
          )}
          <button
            onClick={onClose}
            className="px-5 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-bold rounded-xl transition-all cursor-pointer"
          >
            {asPage ? 'Quay lại danh sách vụ nuôi' : 'Đóng'}
          </button>
        </div>
      </div>
    </div>
  );

  if (asPage) {
    if (showExportModal) {
      return (
        <Suspense fallback={null}>
          <CropReportExportModal
            asPage
            isOpen
            cycle={cycle}
            crop={cycle.allCrops[0] || null}
            onClose={() => setShowExportModal(false)}
          />
        </Suspense>
      );
    }
    return (
      <div className="w-full space-y-4 animate-in fade-in duration-200 pb-12">
        {modalContent}
      </div>
    );
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-md animate-in fade-in duration-200">
      {modalContent}
      {showExportModal && (
        <Suspense fallback={null}>
          <CropReportExportModal
            isOpen={showExportModal}
            cycle={cycle}
            crop={cycle.allCrops[0] || null}
            onClose={() => setShowExportModal(false)}
          />
        </Suspense>
      )}
    </div>,
    document.body,
  );
}
