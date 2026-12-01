import { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  CheckCircle2,
  DollarSign,
  Layers,
  Sparkles,
  Waves,
  AlertCircle,
  Loader2,
  Calendar,
  FileText,
  Scale,
  HeartPulse,
  TrendingUp,
  X,
  Lock,
  Plus,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  cropService,
  type CycleClosureSummaryResponse,
} from '../services/crop.service';
import { type CropCycle } from '../utils/cropCycleGrouping';
import CycleTargetComparisonPanel from './CycleTargetComparisonPanel';
import { scrollToTop } from '../utils/scrollHelper';
import { getErrorMessage } from '../utils/errors';

interface CloseCycleModalProps {
  isOpen: boolean;
  cycle: CropCycle;
  onClose: () => void;
  onSuccess: (message: string) => void;
  asPage?: boolean;
}

const formatVND = (num: number | null | undefined): string => {
  if (num === null || num === undefined || isNaN(num)) return '0';
  return new Intl.NumberFormat('vi-VN').format(Math.round(num));
};

export default function CloseCycleModal({
  isOpen,
  cycle,
  onClose,
  onSuccess,
  asPage = false,
}: CloseCycleModalProps) {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [summary, setSummary] = useState<CycleClosureSummaryResponse | null>(null);

  // Inputs
  const [closeDate, setCloseDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [seedCostInput, setSeedCostInput] = useState<string>('0');
  const [nurseryFeedCostInput, setNurseryFeedCostInput] = useState<string>('0');
  const [nurseryMedicineCostInput, setNurseryMedicineCostInput] = useState<string>('0');
  const [nurseryChemicalCostInput, setNurseryChemicalCostInput] = useState<string>('0');
  const [electricityCostInput, setElectricityCostInput] = useState<string>('0');
  const [otherCostInput, setOtherCostInput] = useState<string>('0');
  const [showExtraCosts, setShowExtraCosts] = useState(false);
  const [closeNote, setCloseNote] = useState<string>('');
  const [showConfirm, setShowConfirm] = useState(false);

  useEffect(() => {
    if (isOpen && asPage) {
      scrollToTop();
    }
  }, [isOpen, asPage]);

  useEffect(() => {
    if (!isOpen || !cycle?.rootCrop?.id) return;
    let isMounted = true;
    setLoading(true);
    setErrorMsg('');

    cropService
      .getCycleClosureSummary(cycle.rootCrop.id)
      .then((res) => {
        if (!isMounted) return;
        setSummary(res);
        setSeedCostInput(String(Math.round(res.seedSummary.seedCost || 0)));
        setNurseryFeedCostInput(String(Math.round(res.nurserySummary.feedCost || 0)));
        setNurseryMedicineCostInput(String(Math.round(res.nurserySummary.medicineCost || 0)));
        setNurseryChemicalCostInput(String(Math.round(res.nurserySummary.chemicalCost || 0)));
        const elec = Math.round(res.existingClosure.electricityCost || 0);
        const other = Math.round(res.existingClosure.otherCost || 0);
        setElectricityCostInput(String(elec));
        setOtherCostInput(String(other));
        setShowExtraCosts(elec > 0 || other > 0);
        setCloseNote(res.existingClosure.closeNote || '');
        if (res.existingClosure.closeDate) {
          setCloseDate(new Date(res.existingClosure.closeDate).toISOString().slice(0, 10));
        }
      })
      .catch((err) => {
        if (!isMounted) return;
        const msg = getErrorMessage(err) || 'Không thể tải thông tin tổng kết đóng vụ';
        if (msg.includes('Cannot GET') && msg.includes('cycle-closure-summary')) {
          setErrorMsg(
            `${msg} — Tiến trình backend đang chạy chưa nạp route mới. Vui lòng khởi động lại backend (npm run start:dev) rồi tải lại trang.`,
          );
        } else {
          setErrorMsg(msg);
        }
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, cycle?.rootCrop?.id]);

  const numSeedCost = parseFloat(seedCostInput) || 0;
  const numNurseryFeedCost = parseFloat(nurseryFeedCostInput) || 0;
  const numNurseryMedicineCost = parseFloat(nurseryMedicineCostInput) || 0;
  const numNurseryChemicalCost = parseFloat(nurseryChemicalCostInput) || 0;
  const numElectricityCost = parseFloat(electricityCostInput) || 0;
  const numOtherCost = parseFloat(otherCostInput) || 0;

  const computed = useMemo(() => {
    if (!summary) {
      return {
        totalHarvestKg: cycle.totals.totalHarvestKg || 0,
        totalHarvestCount: cycle.totals.totalHarvestCount || 0,
        overallSurvivalRate: cycle.totals.overallSurvivalRate ?? 0,
        overallFcr: cycle.totals.avgFcr ?? null,
        totalRevenue: cycle.totals.totalRevenue || 0,
        totalCommercialCost: cycle.totals.commercialCost || 0,
        totalNurseryCost: cycle.totals.nurseryCost || 0,
        totalExtraCost: 0,
        totalCycleCost: cycle.totals.totalCost || 0,
        totalCycleProfit: cycle.totals.totalProfit || 0,
      };
    }

    const totalHarvestKg = summary.commercialPonds.reduce((s, p) => s + p.actualHarvestKg, 0);
    const totalHarvestCount = summary.commercialPonds.reduce((s, p) => s + p.actualHarvestCount, 0);
    const totalRevenue = summary.commercialPonds.reduce((s, p) => s + p.revenue, 0);
    const totalCommercialCost = summary.commercialPonds.reduce((s, p) => s + p.pondTotalCost, 0);

    const totalNurseryCost = summary.isHighTech
      ? numNurseryFeedCost + numNurseryMedicineCost + numNurseryChemicalCost
      : 0;
    const totalExtraCost = numElectricityCost + numOtherCost;
    const totalCycleCost = Math.round(
      totalCommercialCost + totalNurseryCost + numSeedCost + totalExtraCost,
    );
    const totalCycleProfit = totalRevenue - totalCycleCost;

    const initialCount = summary.seedSummary.initialShrimpCount || 0;
    const overallSurvivalRate =
      initialCount > 0 ? Number(((totalHarvestCount / initialCount) * 100).toFixed(1)) : 0;

    const totalFeedKg =
      (summary.isHighTech ? summary.nurserySummary.totalFeedKg : 0) +
      summary.commercialPonds.reduce((s, p) => s + p.harvestFeedKg, 0);
    const overallFcr =
      totalHarvestKg > 0 && totalFeedKg > 0
        ? Number((totalFeedKg / totalHarvestKg).toFixed(2))
        : null;

    return {
      totalHarvestKg,
      totalHarvestCount,
      overallSurvivalRate,
      overallFcr,
      totalRevenue,
      totalCommercialCost,
      totalNurseryCost,
      totalExtraCost,
      totalCycleCost,
      totalCycleProfit,
    };
  }, [
    summary,
    numSeedCost,
    numNurseryFeedCost,
    numNurseryMedicineCost,
    numNurseryChemicalCost,
    numElectricityCost,
    numOtherCost,
  ]);

  const handleConfirmClose = async () => {
    if (!summary) return;
    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await cropService.closeCycle(summary.rootCrop.id, {
        closeDate: new Date(closeDate).toISOString(),
        seedCost: numSeedCost,
        nurseryFeedCost: summary.isHighTech ? numNurseryFeedCost : 0,
        nurseryMedicineCost: summary.isHighTech ? numNurseryMedicineCost : 0,
        nurseryChemicalCost: summary.isHighTech ? numNurseryChemicalCost : 0,
        electricityCost: numElectricityCost,
        otherCost: numOtherCost,
        closeNote: closeNote.trim() || undefined,
      });
      setShowConfirm(false);
      onSuccess(res.message || 'Đóng vụ nuôi và tổng kết tài chính thành công!');
      onClose();
    } catch (err) {
      const msg = getErrorMessage(err) || 'Lỗi khi đóng vụ nuôi';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const isProfitPositive = computed.totalCycleProfit >= 0;

  const modalContent = (
    <div className={`bg-white w-full rounded-3xl border border-slate-200/90 overflow-hidden flex flex-col ${asPage ? 'shadow-sm' : 'max-w-5xl max-h-[92vh] shadow-2xl'}`}>
      {/* Top stripe */}
      <div className="h-1.5 bg-gradient-to-r from-indigo-600 via-blue-600 to-emerald-500 shrink-0" />

      {/* Header */}
      <div className="p-5 sm:p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-50/70 shrink-0">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-600 to-blue-600 text-white flex items-center justify-center shadow-lg shadow-indigo-500/20 shrink-0">
            <Lock className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-xl font-black text-slate-800 tracking-tight">
                {summary?.isClosed ? 'Cập nhật đóng vụ' : 'Đóng vụ'}
              </h2>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-100 text-indigo-800 border border-indigo-200">
                {cycle.name} ({cycle.code})
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="px-3.5 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl transition-all text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs self-end sm:self-center"
        >
          <ArrowLeft className="w-4 h-4 text-slate-500" /> Quay lại
        </button>
      </div>

      {/* Body */}
      <div className={`p-5 sm:p-6 space-y-6 ${asPage ? '' : 'overflow-y-auto flex-1'}`}>
        {loading ? (
          <div className="flex flex-col items-center justify-center py-14 text-slate-400">
            <Loader2 className="w-8 h-8 animate-spin text-indigo-600 mb-3" />
            <p className="text-sm font-semibold">Đang tổng hợp dữ liệu ao ương, ao nuôi và con giống...</p>
          </div>
        ) : (
          <>
            {errorMsg && (
              <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {summary && !summary.canClose && (
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>Cần thu hoạch hết tất cả các ao nuôi thuộc vụ này trước khi thực hiện đóng vụ.</span>
              </div>
            )}

            {/* Top 4 KPI Summary */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-4 rounded-2xl bg-blue-50/70 border border-blue-100">
                <span className="text-[11px] font-bold text-blue-700 uppercase flex items-center gap-1.5">
                  <Scale className="w-3.5 h-3.5" /> Tổng sản lượng thu
                </span>
                <p className="text-xl font-black text-blue-950 mt-1.5">
                  {computed.totalHarvestKg.toLocaleString()} kg
                </p>
                <span className="text-[11px] text-blue-700 font-medium">
                  ≈ {(computed.totalHarvestKg / 1000).toFixed(2)} tấn ({summary?.commercialPonds.length || 0} ao)
                </span>
              </div>

              <div className="p-4 rounded-2xl bg-purple-50/70 border border-purple-100">
                <span className="text-[11px] font-bold text-purple-700 uppercase flex items-center gap-1.5">
                  <HeartPulse className="w-3.5 h-3.5" /> Tỷ lệ sống toàn vụ
                </span>
                <p className="text-xl font-black text-purple-950 mt-1.5">
                  {computed.overallSurvivalRate}%
                </p>
                <span className="text-[11px] text-purple-700 font-medium">
                  {computed.totalHarvestCount.toLocaleString()} / {summary?.seedSummary.initialShrimpCount.toLocaleString()} con giống
                </span>
              </div>

              <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-100">
                <span className="text-[11px] font-bold text-amber-800 uppercase flex items-center gap-1.5">
                  <DollarSign className="w-3.5 h-3.5" /> Tổng chi phí toàn vụ
                </span>
                <p className="text-xl font-black text-amber-950 mt-1.5">
                  {formatVND(computed.totalCycleCost)} đ
                </p>
                <span className="text-[11px] text-amber-800 font-medium">
                  FCR toàn vụ: {computed.overallFcr ?? '--'}
                </span>
              </div>

              <div
                className={`p-4 rounded-2xl border ${
                  isProfitPositive
                    ? 'bg-emerald-50/80 border-emerald-200'
                    : 'bg-rose-50/80 border-rose-200'
                }`}
              >
                <span
                  className={`text-[11px] font-bold uppercase flex items-center gap-1.5 ${
                    isProfitPositive ? 'text-emerald-800' : 'text-rose-800'
                  }`}
                >
                  <TrendingUp className="w-3.5 h-3.5" />
                  {isProfitPositive ? 'Lợi nhuận toàn vụ (+)' : 'Lỗ toàn vụ (-)'}
                </span>
                <p
                  className={`text-xl font-black mt-1.5 ${
                    isProfitPositive ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {isProfitPositive ? '+' : ''}
                  {formatVND(computed.totalCycleProfit)} đ
                </p>
                <span className="text-[11px] text-slate-600 font-medium">
                  Doanh thu: {formatVND(computed.totalRevenue)} đ
                </span>
              </div>
            </div>

            {/* Đối chiếu Chỉ tiêu kỹ thuật toàn vụ */}
            <CycleTargetComparisonPanel cycle={cycle} compact />

            {/* 1. CHI PHÍ CON GIỐNG BAN ĐẦU (CỐ ĐỊNH) */}
            <div className="rounded-2xl border border-blue-200/80 bg-blue-50/30 p-4 sm:p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-black text-slate-800 flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-blue-600 text-white text-xs font-black flex items-center justify-center">
                      1
                    </span>
                    Chi Phí Con Giống Ban Đầu
                  </h3>
                </div>
                <span className="px-3 py-1 rounded-xl bg-white border border-blue-200 text-sm font-black text-blue-700 shrink-0">
                  {formatVND(numSeedCost)} đ
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="bg-white p-3 rounded-xl border border-slate-200/80">
                  <span className="text-slate-400 block text-[11px]">Loại giống</span>
                  <strong className="text-slate-800">{summary?.seedSummary.seedType}</strong>
                </div>
                <div className="bg-white p-3 rounded-xl border border-slate-200/80">
                  <span className="text-slate-400 block text-[11px]">Số lượng thả ban đầu</span>
                  <strong className="text-slate-800">
                    {summary?.seedSummary.initialShrimpCount.toLocaleString()} con @ {formatVND(summary?.seedSummary.seedUnitPrice)} đ
                  </strong>
                </div>
                <div className="bg-white p-3 rounded-xl border border-slate-200/80">
                  <label className="text-slate-500 block text-[11px] font-semibold mb-1">
                    Tổng tiền con giống (VNĐ)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    value={seedCostInput}
                    onChange={(e) => setSeedCostInput(e.target.value)}
                    className="w-full px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-black text-blue-700 outline-none focus:bg-white focus:border-blue-500"
                  />
                </div>
              </div>
            </div>

            {/* 2. CHI PHÍ AO ƯƠNG (GIAI ĐOẠN 1 - NẾU CÔNG NGHỆ CAO) */}
            {summary?.isHighTech && (
              <div className="rounded-2xl border border-purple-200/80 bg-purple-50/30 p-4 sm:p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-black text-slate-800 flex items-center gap-2">
                      <span className="w-6 h-6 rounded-lg bg-purple-600 text-white text-xs font-black flex items-center justify-center">
                        2
                      </span>
                      Chi Phí Giai Đoạn 1 — Ao Ương ({summary.rootCrop.pond?.name})
                    </h3>
                  </div>
                  <span className="px-3 py-1 rounded-xl bg-white border border-purple-200 text-sm font-black text-purple-700 shrink-0">
                    {formatVND(computed.totalNurseryCost)} đ
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="bg-white p-3 rounded-xl border border-slate-200/80">
                    <label className="text-slate-500 block text-[11px] font-semibold mb-1">
                      Thức ăn ao ương ({summary.nurserySummary.totalFeedKg.toLocaleString()} kg)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1000"
                      value={nurseryFeedCostInput}
                      onChange={(e) => setNurseryFeedCostInput(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800 outline-none focus:bg-white focus:border-purple-500"
                    />
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-slate-200/80">
                    <label className="text-slate-500 block text-[11px] font-semibold mb-1">
                      Thuốc thú y ao ương (VNĐ)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1000"
                      value={nurseryMedicineCostInput}
                      onChange={(e) => setNurseryMedicineCostInput(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800 outline-none focus:bg-white focus:border-purple-500"
                    />
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-slate-200/80">
                    <label className="text-slate-500 block text-[11px] font-semibold mb-1">
                      Hóa chất & Vi sinh ao ương (VNĐ)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1000"
                      value={nurseryChemicalCostInput}
                      onChange={(e) => setNurseryChemicalCostInput(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800 outline-none focus:bg-white focus:border-purple-500"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* 3. TỔNG HỢP CÁC AO NUÔI THƯƠNG PHẨM */}
            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200/80 flex items-center justify-between gap-2">
                <h3 className="text-sm font-black text-slate-800 flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg bg-emerald-600 text-white text-xs font-black flex items-center justify-center">
                    {summary?.isHighTech ? 3 : 2}
                  </span>
                  Chi Phí & Doanh Thu Các Ao Nuôi ({summary?.commercialPonds.length || 0} ao)
                </h3>
                <span className="text-xs font-bold text-slate-600">
                  Tổng chi phí ao: <strong className="text-slate-900">{formatVND(computed.totalCommercialCost)} đ</strong>
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50/70 text-slate-500 font-bold border-b border-slate-200">
                    <tr>
                      <th className="p-3 pl-4">Ao nuôi</th>
                      <th className="p-3 text-right">Sản lượng (kg)</th>
                      <th className="p-3 text-right">Doanh thu</th>
                      <th className="p-3 text-right">Thức ăn</th>
                      <th className="p-3 text-right">Thuốc & HC</th>
                      <th className="p-3 text-right">Nhân công ao</th>
                      <th className="p-3 text-right pr-4">Tổng chi phí ao</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {summary?.commercialPonds.map((p) => (
                      <tr key={p.cropId} className="hover:bg-slate-50/70">
                        <td className="p-3 pl-4 font-bold text-slate-800 flex items-center gap-1.5">
                          <Waves className="w-3.5 h-3.5 text-blue-600" />
                          {p.pondName}
                        </td>
                        <td className="p-3 text-right font-semibold text-slate-700">
                          {p.actualHarvestKg.toLocaleString()} kg
                        </td>
                        <td className="p-3 text-right font-bold text-blue-700">
                          {formatVND(p.revenue)} đ
                        </td>
                        <td className="p-3 text-right text-slate-600">
                          {formatVND(p.feedCost)} đ
                        </td>
                        <td className="p-3 text-right text-slate-600">
                          {formatVND(p.medicineCost + p.chemicalCost)} đ
                        </td>
                        <td className="p-3 text-right text-slate-700 font-medium">
                          {formatVND(p.laborCost)} đ
                        </td>
                        <td className="p-3 text-right pr-4 font-black text-slate-900">
                          {formatVND(p.pondTotalCost)} đ
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 4. CHI PHÍ PHÁT SINH (TÙY CHỌN) & NGÀY ĐÓNG VỤ */}
            <div className="rounded-2xl border border-amber-200/80 bg-amber-50/30 p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-black text-slate-800 flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg bg-amber-600 text-white text-xs font-black flex items-center justify-center">
                    {summary?.isHighTech ? 4 : 3}
                  </span>
                  Chi Phí Phát Sinh Toàn Vụ & Ngày Đóng Vụ
                </h3>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowExtraCosts((prev) => !prev)}
                    className="px-3 py-1.5 rounded-xl bg-white hover:bg-amber-100/70 border border-amber-200 text-xs font-bold text-amber-800 flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    {showExtraCosts ? <ChevronUp className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                    <span>{showExtraCosts ? 'Ẩn chi phí phát sinh' : 'Thêm chi phí phát sinh (nếu có)'}</span>
                    {!showExtraCosts && <ChevronDown className="w-3.5 h-3.5 opacity-70" />}
                  </button>
                  {computed.totalExtraCost > 0 && (
                    <span className="px-3 py-1 rounded-xl bg-white border border-amber-200 text-sm font-black text-amber-800 shrink-0">
                      +{formatVND(computed.totalExtraCost)} đ
                    </span>
                  )}
                </div>
              </div>

              {showExtraCosts && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-white/80 border border-amber-200/70">
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      Chi phí điện và nước (VNĐ)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1000"
                      value={electricityCostInput}
                      onChange={(e) => setElectricityCostInput(e.target.value)}
                      placeholder="0"
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm font-black text-slate-800 outline-none focus:border-amber-500"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      Chi phí phát sinh khác (VNĐ)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1000"
                      value={otherCostInput}
                      onChange={(e) => setOtherCostInput(e.target.value)}
                      placeholder="0"
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm font-black text-slate-800 outline-none focus:border-amber-500"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                    Ngày đóng vụ
                  </label>
                  <input
                    type="date"
                    value={closeDate}
                    onChange={(e) => setCloseDate(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm font-bold text-slate-800 outline-none focus:border-indigo-500"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-xs font-bold text-slate-700 block mb-1 flex items-center gap-1">
                    <FileText className="w-3.5 h-3.5 text-slate-500" />
                    Ghi chú đóng vụ
                  </label>
                  <input
                    type="text"
                    maxLength={1000}
                    value={closeNote}
                    onChange={(e) => setCloseNote(e.target.value)}
                    placeholder="Ghi chú quyết toán hoặc đánh giá chung khi đóng vụ (tùy chọn)..."
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-800 outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
            </div>

            {/* 5. TỔNG HỢP QUYẾT TOÁN TÀI CHÍNH */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-2.5 text-xs">
              <h4 className="text-xs font-black uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-indigo-600" />
                Bảng Quyết Toán Tài Chính Toàn Vụ
              </h4>
              <div className="flex justify-between py-1.5 border-b border-slate-200/70">
                <span className="text-slate-600 font-medium">Tổng doanh thu các ao nuôi:</span>
                <strong className="text-blue-700 text-sm">{formatVND(computed.totalRevenue)} đ</strong>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-slate-600">− Chi phí con giống ban đầu:</span>
                <span className="font-bold text-slate-800">{formatVND(numSeedCost)} đ</span>
              </div>
              {summary?.isHighTech && (
                <div className="flex justify-between py-1">
                  <span className="text-slate-600">− Chi phí giai đoạn ao ương:</span>
                  <span className="font-bold text-slate-800">{formatVND(computed.totalNurseryCost)} đ</span>
                </div>
              )}
              <div className="flex justify-between py-1">
                <span className="text-slate-600">− Chi phí vận hành & nhân công các ao nuôi:</span>
                <span className="font-bold text-slate-800">{formatVND(computed.totalCommercialCost)} đ</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-200/70 pb-2">
                <span className="text-slate-600">− Chi phí phát sinh (Điện nước, Khác):</span>
                <span className="font-bold text-slate-800">{formatVND(computed.totalExtraCost)} đ</span>
              </div>
              <div className="flex justify-between pt-1 text-sm">
                <span className="font-black text-slate-800">LỢI NHUẬN RÒNG TOÀN VỤ:</span>
                <span className={`font-black text-base ${isProfitPositive ? 'text-emerald-700' : 'text-rose-700'}`}>
                  {isProfitPositive ? '+' : ''}
                  {formatVND(computed.totalCycleProfit)} đ
                </span>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Footer */}
      <div className="p-4 sm:p-5 border-t border-slate-200/80 bg-slate-50/80 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
        <div className="text-xs text-slate-500 flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-indigo-500" />
          <span>Sau khi đóng vụ, báo cáo tổng hợp toàn vụ và xuất gói ZIP sẽ được mở khóa.</span>
        </div>
        <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
          >
            Hủy bỏ
          </button>
          <button
            type="button"
            onClick={() => setShowConfirm(true)}
            disabled={loading || submitting || !summary?.canClose}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 disabled:opacity-50 text-white text-xs font-black flex items-center gap-1.5 shadow-lg shadow-indigo-600/25 cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            {summary?.isClosed ? 'Lưu cập nhật đóng vụ' : 'Xác nhận đóng vụ'}
          </button>
        </div>
      </div>
    </div>
  );

  const confirmPopup = showConfirm ? (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={() => !submitting && setShowConfirm(false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-3xl w-full max-w-md shadow-2xl overflow-hidden border border-slate-100 p-6 space-y-4"
      >
        <div className="flex items-center justify-between">
          <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100">
            <Lock className="w-5 h-5" />
          </div>
          <button
            type="button"
            onClick={() => !submitting && setShowConfirm(false)}
            className="p-1.5 text-slate-400 hover:text-slate-600 rounded-xl"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div>
          <h3 className="text-lg font-black text-slate-800">Xác nhận đóng vụ nuôi?</h3>
          <p className="text-xs text-slate-500 mt-1">
            Toàn bộ chi phí ao ương, ao nuôi, con giống và phát sinh sẽ được chốt vào tổng kết của {cycle.name}.
          </p>
        </div>
        <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200/80 text-xs space-y-1.5">
          <div className="flex justify-between">
            <span className="text-slate-500">Tổng doanh thu:</span>
            <strong className="text-blue-700">{formatVND(computed.totalRevenue)} đ</strong>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Tổng chi phí toàn vụ:</span>
            <strong className="text-slate-800">{formatVND(computed.totalCycleCost)} đ</strong>
          </div>
          <div className="flex justify-between pt-1.5 border-t border-slate-200/70">
            <span className="font-bold text-slate-700">Lợi nhuận ròng:</span>
            <strong className={isProfitPositive ? 'text-emerald-700' : 'text-rose-700'}>
              {isProfitPositive ? '+' : ''}
              {formatVND(computed.totalCycleProfit)} đ
            </strong>
          </div>
        </div>
        <div className="flex items-center gap-3 pt-1">
          <button
            type="button"
            onClick={() => setShowConfirm(false)}
            disabled={submitting}
            className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl cursor-pointer"
          >
            Xem lại
          </button>
          <button
            type="button"
            onClick={handleConfirmClose}
            disabled={submitting}
            className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
            <span>{submitting ? 'Đang đóng vụ...' : 'Xác nhận đóng vụ'}</span>
          </button>
        </div>
      </div>
    </div>
  ) : null;

  if (asPage) {
    return (
      <div className="w-full space-y-4 animate-in fade-in duration-200 pb-12">
        {modalContent}
        {confirmPopup && createPortal(confirmPopup, document.body)}
      </div>
    );
  }

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-5 bg-slate-950/75 backdrop-blur-md">
      {modalContent}
      {confirmPopup}
    </div>,
    document.body,
  );
}
