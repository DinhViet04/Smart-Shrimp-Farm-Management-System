import { useState, useEffect, useMemo, useId, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  AlertTriangle,
  CheckCircle2,
  Calendar,
  Sparkles,
  Scale,
  ShieldCheck,
  Waves,
  ArrowLeft,
  RefreshCw,
  TrendingUp,
} from 'lucide-react';
import {
  cropService,
  type Crop,
  type DetailedGrowthSample,
  type SplitCropPayload,
} from '../services/crop.service';
import { shrimpSizeService } from '../services/shrimpSizeService';
import { survivalRateService } from '../services/survival-rate.service';
import { scrollToTop } from '../utils/scrollHelper';
import { getErrorMessage } from '../utils/errors';
import { allocateShrimpByArea, MAX_SPLIT_DENSITY, splitPondCapacity } from '../utils/splitAllocation';

interface Pond {
  id: string;
  name: string;
  areaSize?: number;
  depth?: number;
  farmId: string;
}

interface SplitDestinationForm {
  pondId: string;
  shrimpCount: string;
  targetHarvestSize: string;
  targetSurvivalRate: string;
  expectedDurationDays: string;
}

const formatNumber = new Intl.NumberFormat('vi-VN');
const formatDensity = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

function densityLabel(density: number) {
  if (density > MAX_SPLIT_DENSITY) return 'Vượt giới hạn';
  if (density > 220) return 'Báo động';
  if (density > 200) return 'Cảnh báo';
  return 'Trong giới hạn';
}

interface SplitCropModalProps {
  crop: Crop;
  allPonds: Pond[];
  activeCrops: Crop[];
  onClose: () => void;
  onSuccess: (message: string) => void;
  asPage?: boolean;
}

export default function SplitCropModal({
  crop,
  allPonds,
  activeCrops,
  onClose,
  onSuccess,
  asPage = false,
}: SplitCropModalProps) {
  const formId = useId();
  useEffect(() => {
    if (asPage) {
      scrollToTop();
    }
  }, [asPage]);

  const farmId = crop.pond?.farmId;

  // Danh sách tất cả ao thuộc trang trại
  const farmPonds = useMemo(() => {
    return allPonds.filter((p) => p.farmId === farmId);
  }, [allPonds, farmId]);

  // Ao ương hiện tại
  const currentNurseryPond = useMemo(() => {
    return (
      farmPonds.find((p) => p.id === crop.pondId) ||
      (crop.pond ? { ...crop.pond, farmId: farmId || '' } : null)
    );
  }, [farmPonds, crop.pondId, crop.pond, farmId]);

  // ID các ao đang bận nuôi vụ khác
  const busyPondIdMap = useMemo(() => {
    const map = new Map<string, Crop>();
    activeCrops
      .filter((c) => c.status === 'ACTIVE' && c.id !== crop.id)
      .forEach((c) => {
        map.set(c.pondId, c);
      });
    return map;
  }, [activeCrops, crop.id]);

  // Các ao trống khác trong trang trại
  const otherEmptyPonds = useMemo(() => {
    return farmPonds.filter(
      (p) => p.id !== crop.pondId && !busyPondIdMap.has(p.id),
    );
  }, [farmPonds, crop.pondId, busyPondIdMap]);

  // Các ao đang bận
  const busyPonds = useMemo(() => {
    return farmPonds.filter((p) => p.id !== crop.pondId && busyPondIdMap.has(p.id));
  }, [farmPonds, crop.pondId, busyPondIdMap]);

  // Tất cả các ao có thể nhận tôm (Ao ương hiện tại + Các ao trống)
  const availablePonds = useMemo(() => {
    const list: (Pond & { isCurrentNursery?: boolean })[] = [];
    if (currentNurseryPond && !busyPondIdMap.has(currentNurseryPond.id)) {
      list.push({ ...currentNurseryPond, isCurrentNursery: true });
    }
    otherEmptyPonds.forEach((p) => {
      list.push({ ...p, isCurrentNursery: false });
    });
    return list;
  }, [currentNurseryPond, otherEmptyPonds, busyPondIdMap]);

  // Form State
  const [transferDate, setTransferDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [actualHarvestCount, setActualHarvestCount] = useState('');
  const [transferSize, setTransferSize] = useState('');
  const [splitNote, setSplitNote] = useState<string>('');

  // Tính lượng thức ăn dự kiến theo chuẩn FCR 1.1 dựa trên số tôm nhận, tỷ lệ sống và Target size của ao đó
  const calcProportionalFeedKg = (count: number, size: number, survival: number): string => {
    if (count <= 0 || size <= 0 || survival <= 0) return '';
    const targetBiomass = ((count * survival) / 100) / size;
    return String(Math.round(targetBiomass * 1.1));
  };

  const [destinations, setDestinations] = useState<SplitDestinationForm[]>([]);
  const [manualAllocation, setManualAllocation] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Dữ liệu đồng bộ từ Theo dõi tăng trưởng (Kích cỡ, Sinh khối, Tỷ lệ sống)
  const [growthSync, setGrowthSync] = useState<{
    loading: boolean;
    hasSample: boolean;
    doc: number | null;
    samplingDate: string | null;
    sizePerKg: number | null;
    estimatedTotalShrimp: number | null;
    estimatedBiomassKg: number | null;
    survivalRate: number | null;
  }>({
    loading: true,
    hasSample: false,
    doc: null,
    samplingDate: null,
    sizePerKg: null,
    estimatedTotalShrimp: null,
    estimatedBiomassKg: null,
    survivalRate: null,
  });

  useEffect(() => {
    let isMounted = true;
    const startMs = crop.startDate ? new Date(crop.startDate).getTime() : 0;

    Promise.all([
      shrimpSizeService.getSamplesByPond(crop.pondId).catch(() => []),
      survivalRateService.getSurvivalRate(crop.id).catch(() => null),
    ])
      .then(([samplesRaw, survivalStats]) => {
        if (!isMounted) return;
        const samples: DetailedGrowthSample[] = Array.isArray(samplesRaw) ? samplesRaw : [];
        const validSamples = samples.filter(
          (sample) => !startMs || new Date(sample.samplingDate).getTime() >= startMs,
        );
        const latestSample =
          validSamples.length > 0 ? validSamples[validSamples.length - 1] : null;

        const sampleSize = latestSample?.sizePerKg
          ? Math.round(Number(latestSample.sizePerKg))
          : null;
        const sampleCount = latestSample?.estimatedTotalShrimp
          ? Math.min(crop.initialShrimpCount, Math.round(Number(latestSample.estimatedTotalShrimp)))
          : null;
        const survivalCount =
          survivalStats?.currentShrimpCount ?? survivalStats?.harvestCount ?? null;
        const syncedCount =
          sampleCount ??
          (survivalCount && survivalCount > 0
            ? Math.min(crop.initialShrimpCount, Math.round(survivalCount))
            : null);
        const syncedRate =
          syncedCount && crop.initialShrimpCount > 0
            ? Number(((syncedCount / crop.initialShrimpCount) * 100).toFixed(1))
            : survivalStats?.survivalRate ?? null;

        setGrowthSync({
          loading: false,
          hasSample: Boolean(latestSample),
          doc: latestSample?.doc ?? null,
          samplingDate: latestSample?.samplingDate ?? null,
          sizePerKg: sampleSize,
          estimatedTotalShrimp: syncedCount,
          estimatedBiomassKg: latestSample?.estimatedBiomassKg
            ? Number(latestSample.estimatedBiomassKg)
            : null,
          survivalRate: syncedRate,
        });

      })
      .catch(() => {
        if (isMounted) {
          setGrowthSync((prev) => ({ ...prev, loading: false }));
        }
      });

    return () => {
      isMounted = false;
    };
  }, [crop.id, crop.pondId, crop.startDate, crop.initialShrimpCount]);

  const handleApplyGrowthSync = () => {
    setErrorMessage(null);
    if (growthSync.estimatedTotalShrimp && growthSync.estimatedTotalShrimp > 0) {
      setActualHarvestCount(String(growthSync.estimatedTotalShrimp));
    }
    if (growthSync.sizePerKg && growthSync.sizePerKg > 0) {
      setTransferSize(String(growthSync.sizePerKg));
    }
  };

  // Tính toán nghiệm thu
  const actualHarvestNumber = Number(actualHarvestCount);
  const initialShrimpCount = crop.initialShrimpCount || 0;
  const totalIsValid =
    Number.isSafeInteger(actualHarvestNumber) &&
    actualHarvestNumber > 0 &&
    actualHarvestNumber <= initialShrimpCount;

  const survivalRatePercent = useMemo(() => {
    if (initialShrimpCount <= 0 || actualHarvestNumber <= 0) return 0;
    return Number(((actualHarvestNumber / initialShrimpCount) * 100).toFixed(1));
  }, [initialShrimpCount, actualHarvestNumber]);

  const mortalityCount = useMemo(() => {
    const diff = initialShrimpCount - actualHarvestNumber;
    return diff > 0 ? diff : 0;
  }, [initialShrimpCount, actualHarvestNumber]);

  const selectedPonds = destinations.map((destination) => {
    const pond = availablePonds.find((item) => item.id === destination.pondId);
    const area = Number(pond?.areaSize);
    const capacity = Number.isFinite(area) && area > 0 ? splitPondCapacity(area) : 0;
    return { destination, pond, area, capacity };
  });
  const invalidPond = selectedPonds.find(({ capacity }) => capacity < 1);
  const totalArea = selectedPonds.reduce((sum, { area, capacity }) => sum + (capacity > 0 ? area : 0), 0);
  const totalCapacity = selectedPonds.reduce((sum, { capacity }) => sum + capacity, 0);
  const autoCounts = !manualAllocation && totalIsValid && !invalidPond
    ? allocateShrimpByArea(actualHarvestNumber, selectedPonds.map(({ area }) => area))
    : null;
  const allocation = selectedPonds.map((row, index) => {
    const count = manualAllocation ? Number(row.destination.shrimpCount) : autoCounts?.[index] ?? 0;
    return { ...row, count };
  });
  const totalAllocated = allocation.reduce((sum, { count }) => sum + count, 0);
  const remainingShrimp = actualHarvestNumber - totalAllocated;
  const isAllocationBalanced = totalIsValid && remainingShrimp === 0;
  const isAllocationExceeded = remainingShrimp < 0;

  const toggleDestination = (pondId: string) => {
    setErrorMessage(null);
    setDestinations((previous) =>
      previous.some((item) => item.pondId === pondId)
        ? previous.filter((item) => item.pondId !== pondId)
        : [
            ...previous,
            {
              pondId,
              shrimpCount: '',
              targetHarvestSize: String(crop.targetHarvestSize || 30),
              targetSurvivalRate: String(crop.targetSurvivalRate ?? 85),
              expectedDurationDays: '75',
            },
          ],
    );
  };

  const toggleAllocationMode = () => {
    setErrorMessage(null);
    if (!manualAllocation) {
      setDestinations(allocation.map(({ destination, count }) => ({
        ...destination,
        shrimpCount: count > 0 ? String(count) : '',
      })));
    }
    setManualAllocation(!manualAllocation);
  };

  const handleDestinationChange = (
    pondId: string,
    field: Exclude<keyof SplitDestinationForm, 'pondId'>,
    value: string,
  ) => {
    setErrorMessage(null);
    setDestinations((prev) =>
      prev.map((item) => item.pondId === pondId ? { ...item, [field]: value } : item),
    );
  };

  // Tính DOC
  const nurseryDoc = useMemo(() => {
    if (!crop.startDate) return 0;
    const start = new Date(crop.startDate);
    const now = new Date(transferDate || new Date());
    const diff = Math.floor((now.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
    return diff >= 0 ? diff : 0;
  }, [crop.startDate, transferDate]);

  let allocationIssue: string | null = null;
  if (actualHarvestCount && !totalIsValid) {
    allocationIssue = `Tổng tôm sau ương phải là số nguyên từ 1 đến ${formatNumber.format(initialShrimpCount)} con.`;
  } else if (invalidPond) {
    allocationIssue = invalidPond.pond
      ? `Kiểm tra lại diện tích của ao ${invalidPond.pond.name} trước khi phân bổ.`
      : 'Một ao đã chọn hiện không khả dụng. Bỏ chọn ao đó để tiếp tục.';
  } else if (destinations.length && totalIsValid && actualHarvestNumber > totalCapacity) {
    allocationIssue = `Các ao đã chọn còn thiếu sức chứa cho ${formatNumber.format(actualHarvestNumber - totalCapacity)} con. Hãy chọn thêm ao nhận.`;
  } else if (totalIsValid && actualHarvestNumber < destinations.length) {
    allocationIssue = 'Số tôm ít hơn số ao đã chọn. Hãy bỏ bớt ao nhận.';
  } else if (manualAllocation && allocation.some(({ count, capacity }) => count > capacity)) {
    allocationIssue = `Có ao vượt giới hạn ${MAX_SPLIT_DENSITY} con/m². Hãy điều chỉnh số tôm từng ao.`;
  } else if (manualAllocation && allocation.some(({ count }) => !Number.isSafeInteger(count) || count < 1)) {
    allocationIssue = 'Nhập số nguyên dương cho từng ao đã chọn.';
  } else if (!manualAllocation && destinations.length && totalIsValid && !autoCounts) {
    allocationIssue = 'Chưa tính được phương án phân bổ. Hãy kiểm tra lại diện tích các ao đã chọn.';
  }
  const canSubmit = !submitting && !allocationIssue && isAllocationBalanced && destinations.length > 0;

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!canSubmit) return;

    setErrorMessage(null);
    setSubmitting(true);
    try {
      const payload: SplitCropPayload = {
        transferDate,
        actualNurseryHarvest: actualHarvestNumber,
        transferSize: transferSize ? parseFloat(transferSize) : undefined,
        splitNote: splitNote.trim() || undefined,
        destinations: allocation.map(({ destination, count }) => {
          const { pondId, targetHarvestSize, targetSurvivalRate, expectedDurationDays } = destination;
          const size = Number(targetHarvestSize || crop.targetHarvestSize || 30);
          const survival = targetSurvivalRate === ''
            ? crop.targetSurvivalRate ?? 85
            : Number(targetSurvivalRate);
          const feedKg = calcProportionalFeedKg(count, size, survival);
          const days = expectedDurationDays ? Number(expectedDurationDays) : undefined;
          const harvestDate = new Date(transferDate);
          if (days) harvestDate.setUTCDate(harvestDate.getUTCDate() + days);

          return {
            pondId,
            shrimpCount: count,
            targetHarvestSize: size,
            targetSurvivalRate: survival,
            targetTotalFeedKg: feedKg ? Number(feedKg) : undefined,
            expectedHarvestDate: days ? harvestDate.toISOString().slice(0, 10) : undefined,
            expectedDurationDays: days,
          };
        }),
      };

      const result = await cropService.split(crop.id, payload);
      onSuccess(result.message || 'Tách ao thành công!');
      onClose();
    } catch (err) {
      setErrorMessage(getErrorMessage(err) || 'Lỗi khi tách ao.');
    } finally {
      setSubmitting(false);
    }
  };

  const modalContent = (
    <div className={`bg-white rounded-3xl border border-slate-100 w-full flex flex-col overflow-hidden relative ${asPage ? 'shadow-sm' : 'max-w-4xl lg:max-w-5xl max-h-[90vh] shadow-2xl'}`}>
        {/* Header */}
        <div className="px-6 py-4.5 border-b border-slate-100 flex items-center justify-between bg-slate-50/80">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-purple-600 text-white flex items-center justify-center shadow-md shadow-purple-500/20">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-bold text-slate-800">
                  Tách Ao Nuôi
                </h3>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-purple-100 text-purple-700">
                  {crop.pond?.name}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Nghiệm thu ao ương và phân bổ tôm theo diện tích ao nhận
              </p>
            </div>
          </div>
          {asPage ? (
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl transition-all text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs hover:scale-105"
            >
              <ArrowLeft className="w-4 h-4 text-slate-500" /> Quay lại
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 rounded-xl transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Body */}
        <form
          id={formId}
          onSubmit={handleSubmit}
          onInvalidCapture={(event) => {
            if (event.target instanceof HTMLElement) {
              const details = event.target.closest('details');
              if (details) details.open = true;
            }
          }}
          className={`p-5 space-y-5 ${asPage ? '' : 'flex-1 overflow-y-auto'}`}
        >
          {/* Error Banner */}
          {errorMessage && (
            <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-center gap-2 text-rose-800 text-xs font-medium">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Quick Info Ao Ương */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200/80 text-xs">
            <div>
              <span className="text-[11px] text-slate-400 block">Ao ương</span>
              <span className="font-bold text-slate-700 flex items-center gap-1">
                <Waves className="w-3.5 h-3.5 text-purple-600" />
                {crop.pond?.name}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-400 block">Thời gian ương</span>
              <span className="font-bold text-purple-700">Ngày {nurseryDoc} (DOC)</span>
            </div>
            <div>
              <span className="text-[11px] text-slate-400 block">Giống thả ban đầu</span>
              <span className="font-bold text-slate-800">{crop.initialShrimpCount.toLocaleString()} con</span>
            </div>
            <div>
              <span className="text-[11px] text-slate-400 block">Diện tích ao</span>
              <span className="font-bold text-slate-700">{crop.pond?.areaSize ? `${crop.pond.areaSize.toLocaleString()} m²` : '--'}</span>
            </div>
          </div>

          {/* 1. NGHIỆM THU */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <span className="w-4 h-4 rounded-full bg-purple-600 text-white text-[10px] font-bold flex items-center justify-center">1</span>
                Nghiệm thu ao ương
              </span>

              {/* Tỷ lệ sống Badge */}
              {totalIsValid && <div className="flex items-center gap-1.5 text-xs">
                <ShieldCheck className="w-3.5 h-3.5 text-purple-600" />
                <span className="text-slate-500 text-[11px]">Tỷ lệ sống:</span>
                <span className={`font-black ${survivalRatePercent >= 80 ? 'text-emerald-600' : survivalRatePercent >= 65 ? 'text-amber-600' : 'text-rose-600'}`}>
                  {survivalRatePercent}%
                </span>
                <span className="text-[10px] text-slate-400">(-{mortalityCount.toLocaleString()} con)</span>
              </div>}
            </div>

            {/* Banner đồng bộ Theo dõi tăng trưởng (Kích cỡ, Sinh khối, Tỷ lệ sống) */}
            <div className={`px-3 py-2 rounded-xl border text-[11px] flex flex-wrap items-center justify-between gap-2 ${
              growthSync.hasSample || growthSync.estimatedTotalShrimp
                ? 'bg-emerald-50/70 border-emerald-200/80 text-emerald-900'
                : 'bg-slate-50 border-slate-200/80 text-slate-600'
            }`}>
              <div className="flex items-center gap-1.5 flex-wrap">
                <TrendingUp className={`w-3.5 h-3.5 shrink-0 ${
                  growthSync.hasSample || growthSync.estimatedTotalShrimp ? 'text-emerald-600' : 'text-slate-400'
                }`} />
                {growthSync.loading ? (
                  <span>Đang đồng bộ số liệu từ Theo dõi tăng trưởng...</span>
                ) : growthSync.hasSample ? (
                  <span>
                    Liên kết <strong>Theo dõi tăng trưởng</strong>
                    {growthSync.doc ? ` (DOC ${growthSync.doc})` : ''}:{' '}
                    Size <strong>{growthSync.sizePerKg ?? '--'} con/kg</strong> •{' '}
                    Sinh khối <strong>{growthSync.estimatedBiomassKg ? `${Math.round(growthSync.estimatedBiomassKg).toLocaleString()} kg` : '--'}</strong> •{' '}
                    Ước tính <strong>{growthSync.estimatedTotalShrimp?.toLocaleString() ?? '--'} con</strong>{' '}
                    ({growthSync.survivalRate ?? '--'}%)
                  </span>
                ) : growthSync.estimatedTotalShrimp ? (
                  <span>
                    Ước tính từ theo dõi tỷ lệ sống <strong>{formatNumber.format(growthSync.estimatedTotalShrimp)} con</strong>
                  </span>
                ) : (
                  <span>Nhập số tôm theo kết quả nghiệm thu ao ương.</span>
                )}
              </div>
              {(growthSync.hasSample || growthSync.estimatedTotalShrimp) && (
                <button
                  type="button"
                  onClick={handleApplyGrowthSync}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white hover:bg-emerald-100/70 text-emerald-700 border border-emerald-200 font-bold transition-colors cursor-pointer shrink-0"
                >
                  <RefreshCw className="w-3 h-3" /> Áp dụng số liệu tăng trưởng
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor={`${formId}-date`} className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Ngày tách <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    id={`${formId}-date`}
                    type="date"
                    value={transferDate}
                    onChange={(e) => setTransferDate(e.target.value)}
                    required
                    className="w-full pl-8 pr-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium focus:bg-white focus:outline-none focus:border-purple-500"
                  />
                </div>
              </div>

              <div>
                <label htmlFor={`${formId}-count`} className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Tổng tôm sau ương (con) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  min="1"
                  id={`${formId}-count`}
                  step="1"
                  max={initialShrimpCount}
                  value={actualHarvestCount}
                  onChange={(e) => {
                    setErrorMessage(null);
                    setActualHarvestCount(e.target.value);
                  }}
                  required
                  placeholder="VD: 90000"
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-purple-700 focus:bg-white focus:outline-none focus:border-purple-500"
                />
              </div>

              <div>
                <label htmlFor={`${formId}-size`} className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Kích cỡ tách (con/kg)
                </label>
                <div className="relative">
                  <Scale className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="number"
                    id={`${formId}-size`}
                    min="0.01"
                    step="any"
                    value={transferSize}
                    onChange={(e) => setTransferSize(e.target.value)}
                    placeholder="VD: 1000"
                    className="w-full pl-8 pr-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium focus:bg-white focus:outline-none focus:border-purple-500"
                  />
                </div>
              </div>
            </div>
          </div>

          <section className="space-y-3 pt-1" aria-labelledby={`${formId}-allocation`}>
            <div>
              <h4 id={`${formId}-allocation`} className="text-sm font-bold text-slate-800">Chọn ao nhận tôm</h4>
              <p className="mt-1 text-xs text-slate-500">
                Chọn các ao đã chuẩn bị để nhận tôm. Chọn ao ương nếu muốn giữ lại một phần tôm để nuôi tiếp.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {availablePonds.map((pond) => {
                const selected = destinations.some((item) => item.pondId === pond.id);
                const area = pond.areaSize ?? 0;
                const usable = Number.isFinite(area) && splitPondCapacity(area) >= 1;
                return (
                  <button
                    key={pond.id}
                    type="button"
                    aria-pressed={selected}
                    disabled={submitting || (!usable && !selected)}
                    onClick={() => toggleDestination(pond.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                      selected ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {selected && <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                    {pond.name}{pond.isCurrentNursery && ' (ao ương)'}
                    <span className="font-normal">
                      {usable ? `${formatNumber.format(area)} m²` : 'Diện tích không hợp lệ'}
                    </span>
                  </button>
                );
              })}
              {busyPonds.map((pond) => (
                <span key={pond.id} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
                  {pond.name} · Đang nuôi
                </span>
              ))}
              {!availablePonds.length && <p className="text-xs text-slate-500">Chưa có ao khả dụng.</p>}
            </div>

            <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-slate-800">Phương án phân bổ</h4>
                  <p className="mt-1 text-xs text-slate-600">
                    {manualAllocation
                      ? 'Nhập số tôm cho từng ao và kiểm tra chênh lệch trước khi xác nhận.'
                      : 'Số tôm của mỗi ao = Tổng tôm sau ương × Tỷ lệ diện tích ao.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={toggleAllocationMode}
                  disabled={!destinations.length || submitting}
                  className="rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50"
                >
                  {manualAllocation ? 'Tự động chia theo diện tích' : 'Chỉnh số tôm thủ công'}
                </button>
              </div>

              <dl className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
                <div className="rounded-lg bg-white p-2">
                  <dt className="text-slate-500">Tổng diện tích đã chọn</dt>
                  <dd className="mt-1 font-bold text-slate-800">{formatNumber.format(totalArea)} m²</dd>
                </div>
                <div className="rounded-lg bg-white p-2">
                  <dt className="text-slate-500">Mật độ nếu phân bổ hết</dt>
                  <dd className="mt-1 font-bold text-slate-800">
                    {totalArea > 0 && totalIsValid && !invalidPond ? `${formatDensity.format(actualHarvestNumber / totalArea)} con/m²` : '—'}
                  </dd>
                </div>
                <div className="rounded-lg bg-white p-2">
                  <dt className="text-slate-500">Sức chứa tối đa theo ngưỡng hệ thống ({MAX_SPLIT_DENSITY} con/m²)</dt>
                  <dd className="mt-1 font-bold text-slate-800">{formatNumber.format(totalCapacity)} con</dd>
                </div>
              </dl>
              {allocationIssue && (
                <p role="status" className="mt-3 flex items-start gap-2 rounded-lg bg-rose-50 p-2 text-xs font-medium text-rose-800">
                  <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {allocationIssue}
                </p>
              )}
            </div>

            {allocation.length > 0 && (
              <>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table aria-label="Phân bổ tôm theo ao" className="w-full min-w-[36rem] text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th scope="col" className="px-3 py-2">Ao nhận</th>
                        <th scope="col" className="px-3 py-2 text-right">Diện tích</th>
                        <th scope="col" className="px-3 py-2 text-right">Tỷ lệ diện tích</th>
                        <th scope="col" className="px-3 py-2 text-right">Số tôm (con)</th>
                        <th scope="col" className="px-3 py-2 text-right">Mật độ (con/m²)</th>
                        <th scope="col" className="px-3 py-2">Đánh giá</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {allocation.map(({ destination, pond, area, capacity, count }) => {
                        const hasDensity = capacity > 0 && count > 0;
                        const density = hasDensity ? count / area : 0;
                        const exceedsCapacity = count > capacity && capacity > 0;
                        const status = exceedsCapacity ? 'Vượt giới hạn' : densityLabel(density);
                        return (
                          <tr key={destination.pondId}>
                            <th scope="row" className="px-3 py-2 font-semibold text-slate-800">
                              {pond?.name ?? allPonds.find((item) => item.id === destination.pondId)?.name ?? 'Ao đã chọn'}
                              {!pond && (
                                <button type="button" onClick={() => toggleDestination(destination.pondId)} className="ml-2 text-rose-700 underline">
                                  Bỏ chọn
                                </button>
                              )}
                            </th>
                            <td className="px-3 py-2 text-right">{capacity > 0 ? `${formatNumber.format(area)} m²` : '—'}</td>
                            <td className="px-3 py-2 text-right">{capacity > 0 && !invalidPond ? `${formatDensity.format(area / totalArea * 100)}%` : '—'}</td>
                            <td className="px-3 py-2 text-right font-bold text-blue-700">
                              {manualAllocation ? (
                                <input
                                  type="number"
                                  aria-label={`Số tôm ao ${pond?.name ?? destination.pondId}`}
                                  min="1"
                                  step="1"
                                  required
                                  value={destination.shrimpCount}
                                  onChange={(event) => handleDestinationChange(destination.pondId, 'shrimpCount', event.target.value)}
                                  className="w-28 rounded-md border border-slate-200 px-2 py-1 text-right"
                                />
                              ) : autoCounts ? formatNumber.format(count) : '—'}
                            </td>
                            <td className="px-3 py-2 text-right">{hasDensity ? formatDensity.format(density) : '—'}</td>
                            <td className={`px-3 py-2 font-semibold ${exceedsCapacity || density > 220 ? 'text-rose-700' : density > 200 ? 'text-amber-700' : 'text-slate-600'}`}>
                              {hasDensity ? status : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <details className="rounded-xl border border-slate-200 px-3 py-2 text-xs">
                  <summary className="cursor-pointer font-semibold text-slate-700">Thiết lập nâng cao cho ao nhận</summary>
                  <div className="mt-3 space-y-3">
                    {allocation.map(({ destination, pond, count }) => {
                      const size = Number(destination.targetHarvestSize || crop.targetHarvestSize || 30);
                      const survival = Number(destination.targetSurvivalRate === '' ? crop.targetSurvivalRate ?? 85 : destination.targetSurvivalRate);
                      const feedKg = calcProportionalFeedKg(count, size, survival);
                      return (
                        <fieldset key={destination.pondId} disabled={!pond} className="grid gap-2 rounded-lg border border-slate-200 p-2 sm:grid-cols-3">
                          <legend className="px-1 font-semibold text-slate-700">{pond?.name ?? 'Ao không khả dụng'}</legend>
                          <label className="text-slate-600">
                            Cỡ thu hoạch (con/kg)
                            <input type="number" min="1" step="any" value={destination.targetHarvestSize}
                              onChange={(event) => handleDestinationChange(destination.pondId, 'targetHarvestSize', event.target.value)}
                              className="mt-1 w-full rounded-md border border-slate-200 px-2 py-1" />
                          </label>
                          <label className="text-slate-600">
                            Tỷ lệ sống dự kiến (%)
                            <input type="number" min="0" max="100" step="any" value={destination.targetSurvivalRate}
                              onChange={(event) => handleDestinationChange(destination.pondId, 'targetSurvivalRate', event.target.value)}
                              className="mt-1 w-full rounded-md border border-slate-200 px-2 py-1" />
                          </label>
                          <label className="text-slate-600">
                            Thời gian nuôi (ngày)
                            <input type="number" min="1" step="1" value={destination.expectedDurationDays}
                              onChange={(event) => handleDestinationChange(destination.pondId, 'expectedDurationDays', event.target.value)}
                              className="mt-1 w-full rounded-md border border-slate-200 px-2 py-1" />
                          </label>
                          {count > 0 && size > 0 && (
                            <p className="text-slate-600 sm:col-span-3">
                              Dự kiến thu {formatNumber.format(Math.round(count * survival / 100 / size))} kg ·
                              Thức ăn dự kiến {formatNumber.format(Number(feedKg))} kg (FCR 1,1)
                            </p>
                          )}
                        </fieldset>
                      );
                    })}
                  </div>
                </details>
              </>
            )}

            {/* Note */}
            <div>
              <input
                type="text"
                value={splitNote}
                onChange={(e) => setSplitNote(e.target.value)}
                placeholder="Ghi chú tách ao (tùy chọn)..."
                className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:bg-white focus:outline-none focus:border-purple-500"
              />
            </div>
          </section>
        </form>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200/80 bg-slate-50/80 flex flex-col sm:flex-row items-center justify-between gap-3">
          {/* Progress */}
          <div className="w-full sm:w-auto flex-1 space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-600 font-medium">
                Đã chia:{' '}
                <strong className="text-slate-900 font-bold">{formatNumber.format(totalAllocated)}</strong>
                {' / '}{formatNumber.format(actualHarvestNumber)} con
              </span>
              <span
                className={`font-bold text-xs ${
                  allocationIssue || isAllocationExceeded
                    ? 'text-rose-600'
                    : isAllocationBalanced
                    ? 'text-emerald-600 flex items-center gap-1'
                    : 'text-amber-600'
                }`}
              >
                {!totalIsValid
                  ? 'Nhập tổng tôm sau ương'
                  : isAllocationBalanced
                  ? allocationIssue ? 'Cần điều chỉnh' : 'Đã phân bổ đủ'
                  : isAllocationExceeded
                  ? `Vượt ${formatNumber.format(Math.abs(remainingShrimp))} con`
                  : `Còn ${formatNumber.format(remainingShrimp)} con`}
              </span>
            </div>

            <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
              <div
                className={`h-full transition-all duration-300 rounded-full ${
                  allocationIssue || isAllocationExceeded
                    ? 'bg-rose-500'
                    : isAllocationBalanced
                    ? 'bg-emerald-500'
                    : 'bg-amber-500'
                }`}
                style={{
                  width: `${
                    actualHarvestNumber > 0
                      ? Math.max(0, Math.min(100, (totalAllocated / actualHarvestNumber) * 100))
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>

          {/* Buttons */}
          <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-200/60 rounded-xl transition-colors cursor-pointer"
            >
              {asPage ? 'Quay lại danh sách vụ nuôi' : 'Hủy'}
            </button>
            <button
              type="submit"
              form={formId}
              disabled={!canSubmit}
              className="px-5 py-2.5 text-sm font-bold bg-purple-600 hover:bg-purple-700 text-white rounded-xl shadow-sm transition-all cursor-pointer flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? 'Đang xử lý...' : 'Xác nhận tách ao'}
            </button>
          </div>
        </div>
      </div>
  );

  if (asPage) {
    return (
      <div className="w-full space-y-4 animate-in fade-in duration-200 pb-12">
        {modalContent}
      </div>
    );
  }

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-5 md:p-8 bg-slate-950/75 backdrop-blur-sm animate-in fade-in duration-200">
      {modalContent}
    </div>,
    document.body
  );
}
