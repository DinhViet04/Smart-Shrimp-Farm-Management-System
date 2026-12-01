import { Target, CheckCircle2, AlertTriangle, Clock } from 'lucide-react';
import { type CropCycle } from '../utils/cropCycleGrouping';

interface CycleTargetComparisonPanelProps {
  cycle: CropCycle;
  compact?: boolean;
}

export default function CycleTargetComparisonPanel({
  cycle,
  compact = false,
}: CycleTargetComparisonPanelProps) {
  const { targets, totals, commercialPonds, allCommercialHarvested } = cycle;
  const harvestedCount = commercialPonds.filter((cp) => cp.status === 'HARVESTED').length;
  const totalPonds = commercialPonds.length;

  const hasTargets =
    targets.targetHarvestSize !== null ||
    targets.targetSurvivalRate !== null ||
    targets.targetTotalFeedKg !== null;

  if (!hasTargets) return null;

  // Xây dựng 5 dòng đối chiếu toàn vụ khi đã thu hoạch hết các ao nuôi
  const rows = [
    {
      key: 'size',
      label: 'Kích cỡ tôm (Size)',
      targetText: targets.targetHarvestSize ? `${targets.targetHarvestSize} con/kg` : '--',
      actualText: totals.avgHarvestSize ? `${totals.avgHarvestSize} con/kg` : '--',
      diffText:
        targets.targetHarvestSize && totals.avgHarvestSize
          ? totals.avgHarvestSize <= targets.targetHarvestSize
            ? `Lớn hơn +${(targets.targetHarvestSize - totals.avgHarvestSize).toFixed(1)} size`
            : `Nhỏ hơn -${(totals.avgHarvestSize - targets.targetHarvestSize).toFixed(1)} size`
          : '--',
      passed:
        targets.targetHarvestSize !== null && totals.avgHarvestSize !== null
          ? totals.avgHarvestSize <= targets.targetHarvestSize
          : null,
      passLabel: 'Đạt chuẩn',
      failLabel: 'Chưa đạt',
    },
    {
      key: 'survival',
      label: 'Tỷ lệ sống toàn vụ (%)',
      targetText: targets.targetSurvivalRate ? `${targets.targetSurvivalRate}%` : '--',
      actualText: totals.overallSurvivalRate !== null ? `${totals.overallSurvivalRate}%` : '--',
      diffText:
        targets.targetSurvivalRate !== null && totals.overallSurvivalRate !== null
          ? totals.overallSurvivalRate >= targets.targetSurvivalRate
            ? `+${(totals.overallSurvivalRate - targets.targetSurvivalRate).toFixed(1)}%`
            : `-${(targets.targetSurvivalRate - totals.overallSurvivalRate).toFixed(1)}%`
          : '--',
      passed:
        targets.targetSurvivalRate !== null && totals.overallSurvivalRate !== null
          ? totals.overallSurvivalRate >= targets.targetSurvivalRate
          : null,
      passLabel: 'Đạt chỉ tiêu',
      failLabel: 'Hụt chỉ tiêu',
    },
    {
      key: 'biomass',
      label: 'Tổng sản lượng sinh khối',
      targetText: targets.targetBiomassKg
        ? `${targets.targetBiomassKg.toLocaleString('vi-VN')} kg (~${(targets.targetBiomassKg / 1000).toFixed(2)} tấn)`
        : '--',
      actualText:
        totals.totalHarvestKg > 0
          ? `${totals.totalHarvestKg.toLocaleString('vi-VN')} kg (~${totals.totalHarvestTons} tấn)`
          : '--',
      diffText:
        targets.targetBiomassKg && totals.totalHarvestKg > 0
          ? totals.totalHarvestKg >= targets.targetBiomassKg
            ? `+${(totals.totalHarvestKg - targets.targetBiomassKg).toLocaleString('vi-VN')} kg (+${(((totals.totalHarvestKg - targets.targetBiomassKg) / targets.targetBiomassKg) * 100).toFixed(1)}%)`
            : `-${(targets.targetBiomassKg - totals.totalHarvestKg).toLocaleString('vi-VN')} kg (-${(((targets.targetBiomassKg - totals.totalHarvestKg) / targets.targetBiomassKg) * 100).toFixed(1)}%)`
          : '--',
      passed:
        targets.targetBiomassKg !== null && totals.totalHarvestKg > 0
          ? totals.totalHarvestKg >= targets.targetBiomassKg
          : null,
      passLabel: 'Đạt kế hoạch',
      failLabel: 'Thấp hơn kế hoạch',
    },
    {
      key: 'feed',
      label: 'Tổng lượng thức ăn (kg)',
      targetText: targets.targetTotalFeedKg ? `${targets.targetTotalFeedKg.toLocaleString('vi-VN')} kg` : '--',
      actualText: totals.totalFeedKg > 0 ? `${totals.totalFeedKg.toLocaleString('vi-VN')} kg` : '--',
      diffText:
        targets.targetTotalFeedKg && totals.totalFeedKg > 0
          ? totals.totalFeedKg <= targets.targetTotalFeedKg
            ? `Tiết kiệm ${(targets.targetTotalFeedKg - totals.totalFeedKg).toLocaleString('vi-VN')} kg`
            : `Vượt ${(totals.totalFeedKg - targets.targetTotalFeedKg).toLocaleString('vi-VN')} kg`
          : '--',
      passed:
        targets.targetTotalFeedKg !== null && totals.totalFeedKg > 0
          ? totals.totalFeedKg <= targets.targetTotalFeedKg
          : null,
      passLabel: 'Trong định mức',
      failLabel: 'Vượt định mức',
    },
    {
      key: 'fcr',
      label: 'Hệ số FCR toàn vụ',
      targetText: targets.targetFcr !== null ? `~${targets.targetFcr.toFixed(2)}` : '--',
      actualText: totals.avgFcr !== null ? totals.avgFcr.toFixed(2) : '--',
      diffText:
        targets.targetFcr !== null && totals.avgFcr !== null
          ? totals.avgFcr <= targets.targetFcr
            ? `Tốt hơn -${(targets.targetFcr - totals.avgFcr).toFixed(2)}`
            : `Cao hơn +${(totals.avgFcr - targets.targetFcr).toFixed(2)}`
          : '--',
      passed:
        targets.targetFcr !== null && totals.avgFcr !== null
          ? totals.avgFcr <= targets.targetFcr
          : null,
      passLabel: 'Hiệu quả tốt',
      failLabel: 'Cần tối ưu',
    },
  ];

  const evaluatedRows = rows.filter((r) => r.passed !== null);
  const passedCount = evaluatedRows.filter((r) => r.passed === true).length;

  return (
    <div className="bg-white rounded-3xl border border-indigo-200/80 shadow-xs overflow-hidden">
      {/* Header */}
      <div className={`px-5 py-3 bg-gradient-to-r from-indigo-50 via-blue-50 to-cyan-50/70 border-b border-indigo-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${compact ? 'py-2.5' : ''}`}>
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Target className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-xs sm:text-sm font-black text-slate-800 uppercase tracking-wide">
              Chỉ Tiêu & Dự Báo Kỹ Thuật Toàn Vụ
            </h4>
            <p className="text-[11px] text-slate-500 font-medium">
              {allCommercialHarvested
                ? 'Đã thu hoạch hết các ao nuôi — Tổng hợp thực tế toàn vụ đối chiếu với chỉ tiêu ban đầu.'
                : 'Chỉ tiêu đặt cho toàn vụ nuôi, tự động tổng hợp & đối chiếu khi thu hoạch hết tất cả các ao.'}
            </p>
          </div>
        </div>

        {allCommercialHarvested && evaluatedRows.length > 0 ? (
          <span
            className={`px-3 py-1 rounded-full text-xs font-black border shrink-0 self-start sm:self-center inline-flex items-center gap-1.5 ${
              passedCount === evaluatedRows.length
                ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                : passedCount >= Math.ceil(evaluatedRows.length / 2)
                  ? 'bg-blue-100 text-blue-800 border-blue-200'
                  : 'bg-amber-100 text-amber-800 border-amber-200'
            }`}
          >
            {passedCount === evaluatedRows.length ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
            )}
            Đạt {passedCount}/{evaluatedRows.length} chỉ tiêu
          </span>
        ) : (
          <span className="px-3 py-1 rounded-full text-[11px] font-bold bg-white text-indigo-700 border border-indigo-200 shrink-0 self-start sm:self-center inline-flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-indigo-500" />
            {totalPonds > 0
              ? `Đang chờ thu đủ ao (${harvestedCount}/${totalPonds} ao)`
              : 'Đang giai đoạn ao ương'}
          </span>
        )}
      </div>

      {/* Body */}
      {!allCommercialHarvested ? (
        <div className="p-4 sm:p-5 grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
          <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
            <span className="text-[10.5px] font-bold text-slate-400 uppercase block">Size mục tiêu</span>
            <strong className="text-sm font-black text-slate-800 mt-1 block">
              {targets.targetHarvestSize ? `${targets.targetHarvestSize} con/kg` : '--'}
            </strong>
            {targets.targetHarvestSize && (
              <span className="text-[10.5px] text-slate-500">
                ~{(1000 / targets.targetHarvestSize).toFixed(1)} g/con
              </span>
            )}
          </div>

          <div className="p-3 rounded-2xl bg-emerald-50/70 border border-emerald-100">
            <span className="text-[10.5px] font-bold text-emerald-700 uppercase block">Tỷ lệ sống mục tiêu</span>
            <strong className="text-sm font-black text-emerald-900 mt-1 block">
              {targets.targetSurvivalRate ? `${targets.targetSurvivalRate}%` : '--'}
            </strong>
            {targets.targetHarvestCount && (
              <span className="text-[10.5px] text-emerald-700">
                ~{targets.targetHarvestCount.toLocaleString('vi-VN')} con
              </span>
            )}
          </div>

          <div className="p-3 rounded-2xl bg-blue-50/70 border border-blue-100">
            <span className="text-[10.5px] font-bold text-blue-700 uppercase block">Sản lượng kỳ vọng</span>
            <strong className="text-sm font-black text-blue-900 mt-1 block">
              {targets.targetBiomassKg
                ? targets.targetBiomassKg >= 1000
                  ? `~${(targets.targetBiomassKg / 1000).toFixed(2)} tấn`
                  : `${targets.targetBiomassKg.toLocaleString('vi-VN')} kg`
                : '--'}
            </strong>
            {targets.targetBiomassKg && (
              <span className="text-[10.5px] text-blue-700">
                {targets.targetBiomassKg.toLocaleString('vi-VN')} kg
              </span>
            )}
          </div>

          <div className="p-3 rounded-2xl bg-amber-50/70 border border-amber-100">
            <span className="text-[10.5px] font-bold text-amber-800 uppercase block">Thức ăn dự kiến</span>
            <strong className="text-sm font-black text-amber-950 mt-1 block">
              {targets.targetTotalFeedKg ? `${targets.targetTotalFeedKg.toLocaleString('vi-VN')} kg` : '--'}
            </strong>
            <span className="text-[10.5px] text-amber-700">Định mức cả vụ</span>
          </div>

          <div className="p-3 rounded-2xl bg-indigo-50/70 border border-indigo-100 col-span-2 sm:col-span-1">
            <span className="text-[10.5px] font-bold text-indigo-700 uppercase block">FCR mục tiêu</span>
            <strong className="text-sm font-black text-indigo-900 mt-1 block">
              {targets.targetFcr ? `~${targets.targetFcr.toFixed(2)}` : '--'}
            </strong>
            <span className="text-[10.5px] text-indigo-700">Chờ tổng kết các ao</span>
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200">
                <th className="py-2.5 px-4">Chỉ tiêu kỹ thuật toàn vụ</th>
                <th className="py-2.5 px-3 text-center">Mục tiêu ban đầu</th>
                <th className="py-2.5 px-3 text-center">Thực tế toàn vụ</th>
                <th className="py-2.5 px-3 text-center">Chênh lệch</th>
                <th className="py-2.5 px-4 text-center">Đánh giá</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => (
                <tr key={row.key} className="hover:bg-slate-50/60 transition-colors">
                  <td className="py-2.5 px-4">
                    <div className="font-bold text-slate-800">{row.label}</div>
                  </td>
                  <td className="py-2.5 px-3 text-center font-bold text-slate-700">
                    {row.targetText}
                  </td>
                  <td className="py-2.5 px-3 text-center font-black text-indigo-900">
                    {row.actualText}
                  </td>
                  <td className="py-2.5 px-3 text-center font-bold">
                    {row.passed === null ? (
                      <span className="text-slate-400">--</span>
                    ) : (
                      <span className={row.passed ? 'text-emerald-600' : 'text-amber-600'}>
                        {row.diffText}
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-4 text-center">
                    {row.passed === null ? (
                      <span className="text-slate-400">--</span>
                    ) : row.passed ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                        <CheckCircle2 className="w-3 h-3" /> {row.passLabel}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                        <AlertTriangle className="w-3 h-3" /> {row.failLabel}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
