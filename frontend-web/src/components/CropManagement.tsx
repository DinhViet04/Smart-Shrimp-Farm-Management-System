import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Plus,
  Calendar,
  Waves,
  Edit2,
  Trash2,
  Search,
  CheckCircle2,
  ChevronDown,
  Gauge,
  FileText,
  TrendingUp,
  Check,
  Target,
  X,
  Users,
  Clock,
  RefreshCw,
  AlertCircle,
  Building2,
  Sparkles,
  Scale,
  Utensils,
  Activity,
  CalendarDays,
  ArrowRight,
  ArrowLeft,
  ShieldCheck,
  Filter,
  LayoutGrid,
  Table as TableIcon,
  RotateCcw,
  Eye,
  AlertTriangle,
  Loader2,
  Tag,
  ExternalLink,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Lock,
} from 'lucide-react';
import LoadingMotion from './LoadingMotion';
import { pondService } from '../services/pond.service';
import { cropService, type Crop, type SeedMarketPrice } from '../services/crop.service';
import SplitCropModal from './SplitCropModal';
import HarvestCropModal from './HarvestCropModal';
import CropDetailReportModal from './CropDetailReportModal';
import CloseCycleModal from './CloseCycleModal';
import CropCycleCard from './CropCycleCard';
import CropCycleDetailModal from './CropCycleDetailModal';
import { groupCropsIntoCycles } from '../utils/cropCycleGrouping';
import { GitFork, Layers } from 'lucide-react';
import { analyzeCropHistory, type HistoryMetricKey } from '../utils/cropHistoryAnalysis';
import { scrollToTop } from '../utils/scrollHelper';
import { useRealtimeRefresh } from '../hooks/useRealtimeRefresh';
import { sortCropsActiveFirst } from '../utils/pondOrder';

/** Lời / lỗ thực tế của 1 vụ (ưu tiên số đã chốt khi thu hoạch) */
const cropProfit = (c: Crop): number =>
  c.actualHarvestProfit !== null && c.actualHarvestProfit !== undefined
    ? c.actualHarvestProfit
    : (c.actualHarvestRevenue || 0) - (c.actualHarvestCost || 0);

type HistorySortKey = 'date' | 'harvest' | 'survival' | 'fcr' | 'profit';
const HISTORY_VIEW_KEY = 'crop_history_view_mode';

const formatVND = (num: number | null | undefined): string => {
  if (num === null || num === undefined || isNaN(num)) return '0';
  return new Intl.NumberFormat('vi-VN').format(Math.round(num));
};

interface Farm {
  id: string;
  name: string;
  address?: string;
  area?: number;
  status?: string;
  farmingModel?: string | null;
}

interface Pond {
  id: string;
  name: string;
  farmId: string;
  areaSize?: number;
  depth?: number;
}

const CROP_STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Đang nuôi',
  HARVESTED: 'Đã thu hoạch',
  FAILED: 'Thất thu',
};

const CROP_STATUS_BADGES: Record<string, { dot: string; bg: string }> = {
  ACTIVE: { dot: 'bg-emerald-500 animate-pulse', bg: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
  HARVESTED: { dot: 'bg-blue-500', bg: 'border-blue-200 bg-blue-50 text-blue-700' },
  FAILED: { dot: 'bg-rose-500', bg: 'border-rose-200 bg-rose-50 text-rose-700' },
};

// Date helper functions
const addDaysToDateString = (dateStr: string, days: number): string => {
  if (!dateStr || isNaN(days) || days <= 0) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

const getDaysDifference = (startDateStr: string, endDateStr: string): number => {
  if (!startDateStr || !endDateStr) return 0;
  const start = new Date(startDateStr);
  const end = new Date(endDateStr);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) return 0;
  const diffTime = end.getTime() - start.getTime();
  const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));
  return diffDays > 0 ? diffDays : 0;
};

interface CropManagementProps {
  initialView?: 'active' | 'history';
  initialFilterFarmId?: string;
  initialFilterPondId?: string;
  initialFilterYear?: string;
  initialFilterQuarter?: string;
  initialEditCrop?: Crop | null;
  onClearEditCrop?: () => void;
  initialCreateCropConfig?: {
    farmId?: string;
    pondId?: string;
  } | null;
  onClearCreateCropConfig?: () => void;
  onNavigateToGrowth?: (config: { farmId: string; pondId: string; cropId?: string }) => void;
}

export default function CropManagement({
  initialView,
  initialFilterFarmId = '',
  initialFilterPondId = '',
  initialFilterYear = '',
  initialFilterQuarter = '',
  initialEditCrop,
  onClearEditCrop,
  initialCreateCropConfig,
  onClearCreateCropConfig,
  onNavigateToGrowth,
}: CropManagementProps = {}) {
  const [crops, setCrops] = useState<Crop[]>([]);
  const [farms, setFarms] = useState<Farm[]>([]);
  const [ponds, setPonds] = useState<Pond[]>([]);
  const [loading, setLoading] = useState(true);

  // ── Filters ─────────────────────────────────────────────────────────────────
  const [filterStatus, setFilterStatus] = useState(() => (initialView === 'history' ? 'COMPLETED' : ''));
  const [search, setSearch] = useState('');
  const [filterYear, setFilterYear] = useState(initialFilterYear);
  const [filterQuarter, setFilterQuarter] = useState(initialFilterQuarter);
  const [filterFarmId, setFilterFarmId] = useState(initialFilterFarmId);
  const [filterPondId, setFilterPondId] = useState(initialFilterPondId);
  const [historyDisplayMode, setHistoryDisplayModeState] = useState<'cycle' | 'grid' | 'table'>(() => {
    try {
      const saved = localStorage.getItem(HISTORY_VIEW_KEY);
      if (saved === 'cycle' || saved === 'grid' || saved === 'table') return saved;
    } catch {
      /* localStorage có thể bị chặn */
    }
    return 'cycle';
  });
  // Ghi nhớ kiểu xem danh sách người dùng đã chọn
  const setHistoryDisplayMode = (mode: 'cycle' | 'grid' | 'table') => {
    setHistoryDisplayModeState(mode);
    try {
      localStorage.setItem(HISTORY_VIEW_KEY, mode);
    } catch {
      /* bỏ qua */
    }
  };
  const [historySort, setHistorySort] = useState<{ key: HistorySortKey; dir: 'asc' | 'desc' }>({ key: 'date', dir: 'desc' });
  const [harvestDetailCrop, setHarvestDetailCrop] = useState<Crop | null>(null);
  const [selectedCycleId, setSelectedCycleId] = useState<string | null>(null);
  const [closeCycleId, setCloseCycleId] = useState<string | null>(null);
  const [returnToCycleId, setReturnToCycleId] = useState<string | null>(null);

  // ── Modal State ─────────────────────────────────────────────────────────────
  const [showModal, setShowModal] = useState(false);
  const [editingCropId, setEditingCropId] = useState<string | null>(null);
  const [marketSeedPrice, setMarketSeedPrice] = useState<SeedMarketPrice | null>(null);
  const [formData, setFormData] = useState({
    farmId: '',
    pondId: '',
    startDate: new Date().toISOString().slice(0, 10),
    initialShrimpCount: '100000',
    seedUnitPrice: '70',
    seedType: 'Tôm thẻ chân trắng Post 10',
    seedSource: 'tepbac.com',
    status: 'ACTIVE',
    stage: 'COMMERCIAL' as 'NURSERY' | 'COMMERCIAL',
    expectedTransferDate: '',
    targetHarvestSize: '30',
    targetSurvivalRate: '85',
    targetTotalFeedKg: '3117',
    expectedHarvestDate: '',
    expectedDurationDays: '95',
  });
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [harvestCrop, setHarvestCrop] = useState<Crop | null>(null);
  const [splitCropTarget, setSplitCropTarget] = useState<Crop | null>(null);
  const [cropToDelete, setCropToDelete] = useState<Crop | null>(null);
  const [isDeletingCrop, setIsDeletingCrop] = useState(false);
  const [currentUserRole] = useState<string>(() => {
    try {
      const raw = localStorage.getItem('user');
      return raw ? (JSON.parse(raw)?.role || '') : '';
    } catch {
      return '';
    }
  });
  const canManageCrop = currentUserRole === 'FARM_MANAGER' || currentUserRole === 'FARMER';
  // Chỉ Quản lý được tạo vụ mới
  const canCreateCrop = currentUserRole === 'FARM_MANAGER';
  // Nông dân: lời lẽ đơn giản, bỏ số liệu trùng lặp & số liệu tài chính của quản lý
  const isFarmer = currentUserRole === 'FARMER';

  // Tự động cuộn lên đầu trang khi chuyển sang bất kỳ page view chức năng nào
  useEffect(() => {
    if (showModal || harvestCrop || splitCropTarget || harvestDetailCrop || selectedCycleId || closeCycleId) {
      scrollToTop();
    }
  }, [showModal, harvestCrop, splitCropTarget, harvestDetailCrop, selectedCycleId, closeCycleId]);

  const canSplitCrop = useCallback(
    (crop: Crop) => {
      const farm = farms.find((f) => f.id === crop.pond?.farmId);
      const farmModel = crop.pond?.farm?.farmingModel || farm?.farmingModel;
      return (
        crop.status === 'ACTIVE' &&
        crop.stage === 'NURSERY' &&
        farmModel === 'HIGH_TECH'
      );
    },
    [farms],
  );

  // ── Toast ────────────────────────────────────────────────────────────────────
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const showToast = (message: string, type: 'success' | 'error') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  // ── Derived Data ─────────────────────────────────────────────────────────────
  const formPondsList = formData.farmId
    ? ponds.filter((p) => p.farmId === formData.farmId)
    : ponds;

  // Selected Pond for Stocking Density calculation
  const selectedPond = useMemo(() => {
    return ponds.find((p) => p.id === formData.pondId);
  }, [ponds, formData.pondId]);

  // Stocking Density calculation & Assessment
  const densityAssessment = useMemo(() => {
    const area = selectedPond?.areaSize || 0;
    const count = parseFloat(formData.initialShrimpCount);
    if (area <= 0 || isNaN(count) || count <= 0) {
      return {
        density: 0,
        densityFormatted: '0',
        level: 'NONE' as const,
        label: '',
        sublabel: '',
        boxBg: 'bg-slate-50',
        borderColor: 'border-slate-200',
        textColor: 'text-slate-800',
        badgeBg: 'bg-slate-100 text-slate-600 border-slate-200',
        isWarning: false,
        isDanger: false,
        isBlocked: false,
      };
    }

    const density = count / area;
    const densityFormatted = density % 1 === 0 ? density.toString() : density.toFixed(1);

    if (density < 100) {
      return {
        density,
        densityFormatted,
        level: 'LOW' as const,
        label: 'Mật độ thấp / Quảng canh (< 100 con/m²)',
        sublabel: 'Phù hợp mô hình bán thâm canh hoặc ít quạt nước.',
        boxBg: 'bg-sky-50/70',
        borderColor: 'border-sky-300',
        textColor: 'text-sky-700',
        badgeBg: 'bg-sky-50 text-sky-700 border-sky-200',
        isWarning: false,
        isDanger: false,
        isBlocked: false,
      };
    } else if (density <= 200) {
      return {
        density,
        densityFormatted,
        level: 'SAFE' as const,
        label: 'Mật độ an toàn, hiệu quả cao (100 – 200 con/m²)',
        sublabel: 'Chuẩn tối ưu hóa tăng trưởng và FCR.',
        boxBg: 'bg-emerald-50/80',
        borderColor: 'border-emerald-400',
        textColor: 'text-emerald-700',
        badgeBg: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        isWarning: false,
        isDanger: false,
        isBlocked: false,
      };
    } else if (density <= 220) {
      return {
        density,
        densityFormatted,
        level: 'WARNING' as const,
        label: 'Mật độ cao (200 – 220 con/m²)',
        sublabel: 'Yêu cầu oxy đáy mạnh và quạt nước liên tục.',
        boxBg: 'bg-amber-50/90',
        borderColor: 'border-amber-400',
        textColor: 'text-amber-700',
        badgeBg: 'bg-amber-50 text-amber-700 border-amber-200',
        isWarning: true,
        isDanger: false,
        isBlocked: false,
      };
    } else {
      return {
        density,
        densityFormatted,
        level: 'DANGER' as const,
        label: 'VƯỢT BÁO ĐỘNG (> 220 – 250 con/m²)',
        sublabel: 'Mật độ quá tải nghiêm trọng, tuyệt đối không nên thả!',
        boxBg: 'bg-rose-50',
        borderColor: 'border-rose-400',
        textColor: 'text-rose-700',
        badgeBg: 'bg-rose-50 text-rose-700 border-rose-300',
        isWarning: false,
        isDanger: true,
        isBlocked: density > 250,
      };
    }
  }, [selectedPond, formData.initialShrimpCount]);

  // Estimated harvested shrimp count calculation
  const estimatedHarvestCount = useMemo(() => {
    const count = parseFloat(formData.initialShrimpCount) || 0;
    const rate = parseFloat(formData.targetSurvivalRate) || 0;
    return Math.round((count * rate) / 100);
  }, [formData.initialShrimpCount, formData.targetSurvivalRate]);

  // Estimated harvest biomass in kg
  const estimatedBiomassKg = useMemo(() => {
    const size = parseFloat(formData.targetHarvestSize) || 0;
    if (size <= 0 || estimatedHarvestCount <= 0) return 0;
    return Math.round((estimatedHarvestCount / size) * 10) / 10;
  }, [estimatedHarvestCount, formData.targetHarvestSize]);

  // Average weight per shrimp (g) = 1000 / targetHarvestSize
  const targetAvgWeightG = useMemo(() => {
    const size = parseFloat(formData.targetHarvestSize) || 0;
    if (size <= 0) return null;
    return (1000 / size).toFixed(1);
  }, [formData.targetHarvestSize]);

  // Estimated FCR = Total Feed (kg) / Harvest Biomass (kg)
  const estimatedFCR = useMemo(() => {
    const feed = parseFloat(formData.targetTotalFeedKg) || 0;
    if (feed <= 0 || estimatedBiomassKg <= 0) return null;
    const fcr = feed / estimatedBiomassKg;
    return fcr.toFixed(2);
  }, [formData.targetTotalFeedKg, estimatedBiomassKg]);

  const fcrRating = useMemo(() => {
    if (!estimatedFCR) return null;
    const num = parseFloat(estimatedFCR);
    if (num <= 1.25) return { label: 'Tối ưu (< 1.25)', color: 'text-emerald-700 bg-emerald-100/80 border-emerald-200' };
    if (num <= 1.45) return { label: 'Tiêu chuẩn (1.25 - 1.45)', color: 'text-blue-700 bg-blue-100/80 border-blue-200' };
    if (num <= 1.65) return { label: 'Cần lưu ý (1.45 - 1.65)', color: 'text-amber-700 bg-amber-100/80 border-amber-200' };
    return { label: 'Cao (> 1.65)', color: 'text-rose-700 bg-rose-100/80 border-rose-200' };
  }, [estimatedFCR]);

  // Calculated duration in days = (expectedHarvestDate - startDate) tự động tính
  const calculatedDurationDays = useMemo(() => {
    if (!formData.startDate || !formData.expectedHarvestDate) return 0;
    return getDaysDifference(formData.startDate, formData.expectedHarvestDate);
  }, [formData.startDate, formData.expectedHarvestDate]);

  // Calculated transfer days = (expectedTransferDate - startDate) nếu là ao ương dưỡng
  const calculatedTransferDays = useMemo(() => {
    if (!formData.startDate || !formData.expectedTransferDate) return 0;
    return getDaysDifference(formData.startDate, formData.expectedTransferDate);
  }, [formData.startDate, formData.expectedTransferDate]);

  // ── Fetch Initial Data ───────────────────────────────────────────────────────
  const fetchData = useCallback(async (silent?: unknown) => {
    if (silent !== true) setLoading(true);
    try {
      const [overview, cropsData] = await Promise.all([
        pondService.getOverview(),
        cropService.getAll({}),
      ]);
      setFarms(overview.farms);
      setPonds(overview.ponds);
      setCrops(cropsData);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Lỗi khi tải dữ liệu vụ nuôi', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  // Realtime: tự tải lại khi dữ liệu liên quan thay đổi trên server
  // Mọi thao tác lưu vụ nuôi trên màn hình này (kể cả thu hoạch / tách vụ / đóng vụ) đều tự gọi fetchData()
  useRealtimeRefresh(['farms', 'ponds', 'crops', 'incidents', 'shrimp-size', 'survival-rate', 'feeding-logs', 'environment', 'water-quality'], () => {
    void fetchData(true);
  }, { skipOwnChanges: ['crops'] });

  useEffect(() => {
    let isMounted = true;
    Promise.all([
      pondService.getOverview(),
      cropService.getAll({}),
    ])
      .then(([overview, cropsData]) => {
        if (!isMounted) return;
        setFarms(overview.farms);
        setPonds(overview.ponds);
        setCrops(cropsData);
      })
      .catch((err: unknown) => {
        if (!isMounted) return;
        showToast(err instanceof Error ? err.message : 'Lỗi khi tải dữ liệu vụ nuôi', 'error');
      })
      .finally(() => {
        if (isMounted) {
          setLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  // Tự động tải giá tôm giống thị trường từ Tép Bạc (tepbac.com)
  useEffect(() => {
    let isMounted = true;
    cropService
      .getMarketSeedPrice()
      .then((data) => {
        if (!isMounted || !data) return;
        setMarketSeedPrice(data);
        setFormData((prev) => ({
          ...prev,
          seedUnitPrice: prev.seedUnitPrice || (data.price ? data.price.toString() : '70'),
        }));
      })
      .catch((err) => console.warn('Lỗi lấy giá tôm giống thị trường:', err));

    return () => {
      isMounted = false;
    };
  }, []);

  // ── Available Filter Options ──────────────────────────────────────────────
  const availableYears = useMemo(() => {
    const years = new Set<string>();
    crops.forEach((c) => {
      if (c.startDate) {
        years.add(new Date(c.startDate).getFullYear().toString());
      }
      if (c.actualHarvestDate) {
        years.add(new Date(c.actualHarvestDate).getFullYear().toString());
      }
    });
    if (years.size === 0) years.add(new Date().getFullYear().toString());
    return Array.from(years).sort().reverse();
  }, [crops]);

  const availableFilterPonds = useMemo(() => {
    if (!filterFarmId) return ponds;
    return ponds.filter((p) => p.farmId === filterFarmId);
  }, [ponds, filterFarmId]);

  // ── Crop Cycles Calculation ───────────────────────────────────────────────
  const allCropCycles = useMemo(() => {
    return groupCropsIntoCycles(crops, farms, ponds);
  }, [crops, farms, ponds]);

  const selectedCycleForDetail = useMemo(
    () => (selectedCycleId ? allCropCycles.find((c) => c.id === selectedCycleId) || null : null),
    [allCropCycles, selectedCycleId],
  );

  const closeCycleTarget = useMemo(
    () => (closeCycleId ? allCropCycles.find((c) => c.id === closeCycleId) || null : null),
    [allCropCycles, closeCycleId],
  );

  // ── Grouped Farms Calculation ──────────────────────────────────────────────
  const groupedFarms = useMemo(() => {
    const searchLower = search.trim().toLowerCase();
    const readyToCloseCropIds = new Set(
      allCropCycles
        .filter((cycle) => cycle.status === 'READY_TO_CLOSE')
        .flatMap((cycle) => cycle.allCrops.map((c) => c.id)),
    );

    return farms
      .filter((farm) => {
        if (filterFarmId && farm.id !== filterFarmId) return false;
        return true;
      })
      .map((farm) => {
        // Ponds belonging to this farm
        const farmPonds = ponds.filter((p) => p.farmId === farm.id);
        const farmPondIds = new Set(farmPonds.map((p) => p.id));

        // Crops belonging to this farm (vụ đang nuôi lên trước)
        const farmCrops = sortCropsActiveFirst(crops).filter((crop) => {
          const isThisFarm = crop.pond?.farmId === farm.id || farmPondIds.has(crop.pondId);
          if (!isThisFarm) return false;

          if (filterStatus) {
            if (filterStatus === 'IN_PROGRESS' || filterStatus === 'ACTIVE') {
              if (crop.status !== 'ACTIVE') return false;
            } else if (filterStatus === 'READY_TO_CLOSE') {
              if (!readyToCloseCropIds.has(crop.id)) return false;
            } else if (filterStatus === 'COMPLETED' || filterStatus === 'HARVESTED') {
              if (crop.status !== 'HARVESTED') return false;
            } else if (crop.status !== filterStatus) {
              return false;
            }
          }
          if (filterPondId && crop.pondId !== filterPondId) return false;

          if (filterYear) {
            const startYear = crop.startDate ? new Date(crop.startDate).getFullYear().toString() : '';
            const harvestYear = crop.actualHarvestDate ? new Date(crop.actualHarvestDate).getFullYear().toString() : '';
            if (startYear !== filterYear && harvestYear !== filterYear) return false;
          }
          if (filterQuarter) {
            if (!crop.actualHarvestDate) return false;
            const harvestQuarter = Math.floor(new Date(crop.actualHarvestDate).getMonth() / 3) + 1;
            if (harvestQuarter.toString() !== filterQuarter) return false;
          }

          if (searchLower) {
            const pName = crop.pond?.name?.toLowerCase() || '';
            const fName = farm.name?.toLowerCase() || '';
            const reviewText = [crop.harvestNote, crop.harvestEvaluation, crop.harvestLessonsLearned, crop.harvestNextRecommendation]
              .filter(Boolean)
              .join(' ')
              .toLowerCase();
            if (!pName.includes(searchLower) && !fName.includes(searchLower) && !reviewText.includes(searchLower)) return false;
          }
          return true;
        });

        const activeFarmCrops = crops.filter(
          (c) => (c.pond?.farmId === farm.id || farmPondIds.has(c.pondId)) && c.status === 'ACTIVE'
        );
        const totalFarmShrimp = activeFarmCrops.reduce(
          (sum, c) => sum + (Number(c.initialShrimpCount) || 0),
          0
        );

        const totalPondArea = farmPonds.reduce((acc, p) => acc + (Number(p.areaSize) || 0), 0);
        const farmArea = Number(farm.area) || 0;
        const usagePercentage = farmArea > 0 ? Math.min(100, Math.round((totalPondArea / farmArea) * 100)) : 0;

        const farmCycles = allCropCycles.filter((cycle) => {
          if (cycle.farmId !== farm.id) return false;
          if (filterStatus) {
            if (filterStatus === 'ACTIVE') {
              if (cycle.status !== 'IN_PROGRESS') return false;
            } else if (filterStatus === 'HARVESTED') {
              if (cycle.status !== 'COMPLETED' && cycle.status !== 'READY_TO_CLOSE') return false;
            } else if (cycle.status !== filterStatus) {
              return false;
            }
          }
          if (filterPondId && !cycle.allCrops.some((c) => c.pondId === filterPondId)) return false;
          if (filterYear) {
            const startYear = cycle.startDate ? new Date(cycle.startDate).getFullYear().toString() : '';
            const harvestYear = cycle.endDate ? new Date(cycle.endDate).getFullYear().toString() : '';
            if (startYear !== filterYear && harvestYear !== filterYear) return false;
          }
          if (filterQuarter) {
            if (!cycle.endDate) return false;
            const harvestQuarter = Math.floor(new Date(cycle.endDate).getMonth() / 3) + 1;
            if (harvestQuarter.toString() !== filterQuarter) return false;
          }
          if (searchLower) {
            const matchName = cycle.name.toLowerCase().includes(searchLower);
            const matchCode = cycle.code.toLowerCase().includes(searchLower);
            const matchPonds = cycle.allCrops.some((c) => c.pond?.name?.toLowerCase().includes(searchLower));
            const matchFarm = farm.name?.toLowerCase().includes(searchLower);
            if (!matchName && !matchCode && !matchPonds && !matchFarm) return false;
          }
          return true;
        });

        return {
          ...farm,
          crops: farmCrops,
          cycles: farmCycles,
          activeCropsCount: activeFarmCrops.length,
          totalFarmShrimp,
          farmPonds,
          totalPondArea,
          farmArea,
          usagePercentage,
        };
      })
      // Trang trại có vụ lên trước, trang trại chưa có vụ xuống cuối (sort ổn định)
      .sort((a, b) => {
        const count = (g: { crops: Crop[]; cycles: unknown[] }) =>
          historyDisplayMode === 'cycle' ? g.cycles.length : g.crops.length;
        return Number(count(b) > 0) - Number(count(a) > 0);
      });
  }, [farms, ponds, crops, allCropCycles, historyDisplayMode, filterStatus, filterYear, filterQuarter, filterFarmId, filterPondId, search]);

  // Flattened filtered crops & cycles
  const allFilteredHistoryCrops = useMemo(() => {
    return groupedFarms.flatMap((f) => f.crops);
  }, [groupedFarms]);

  const allFilteredCycles = useMemo(() => {
    return groupedFarms.flatMap((f) => f.cycles);
  }, [groupedFarms]);

  const comparisonCrops = useMemo(() => {
    if (!filterPondId) return [];
    return crops
      .filter((crop) => crop.status === 'HARVESTED' && crop.pondId === filterPondId)
      .sort((a, b) => new Date(b.actualHarvestDate || b.startDate).getTime() - new Date(a.actualHarvestDate || a.startDate).getTime())
      .slice(0, 3);
  }, [crops, filterPondId]);

  // History Statistics KPIs
  // Bảng lịch sử: sắp xếp theo cột người dùng chọn (mặc định vụ mới nhất trước)
  const sortedHistoryCrops = useMemo(() => {
    const value = (c: Crop): number | null => {
      switch (historySort.key) {
        case 'date':
          return new Date(c.actualHarvestDate || c.startDate).getTime();
        case 'harvest':
          return c.actualHarvestKg ?? null;
        case 'survival':
          return c.actualHarvestSurvivalRate ?? null;
        case 'fcr':
          return c.actualHarvestFcr ?? null;
        case 'profit':
          return cropProfit(c);
      }
    };
    const sign = historySort.dir === 'asc' ? 1 : -1;
    return [...allFilteredHistoryCrops].sort((a, b) => {
      const va = value(a);
      const vb = value(b);
      if (va === null && vb === null) return 0;
      if (va === null) return 1; // vụ thiếu số liệu luôn xuống cuối
      if (vb === null) return -1;
      return (va - vb) * sign;
    });
  }, [allFilteredHistoryCrops, historySort]);

  const toggleHistorySort = (key: HistorySortKey) =>
    setHistorySort((prev) =>
      prev.key === key ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'fcr' ? 'asc' : 'desc' },
    );

  const historyStats = useMemo(() => {
    if (historyDisplayMode === 'cycle') {
      const totalHarvestKg = allFilteredCycles.reduce((sum, c) => sum + c.totals.totalHarvestKg, 0);
      const totalRevenue = allFilteredCycles.reduce((sum, c) => sum + c.totals.totalRevenue, 0);
      const totalCost = allFilteredCycles.reduce((sum, c) => sum + c.totals.totalCost, 0);
      const totalProfit = allFilteredCycles.reduce((sum, c) => sum + c.totals.totalProfit, 0);
      return {
        totalCount: allFilteredCycles.length,
        totalHarvestKg,
        totalHarvestTons: (totalHarvestKg / 1000).toFixed(2),
        totalRevenue,
        totalCost,
        totalProfit,
      };
    }

    const list = allFilteredHistoryCrops;
    const totalHarvestKg = list.reduce((sum, c) => sum + (c.actualHarvestKg || 0), 0);
    const totalRevenue = list.reduce((sum, c) => sum + (c.actualHarvestRevenue || 0), 0);
    const totalCost = list.reduce((sum, c) => sum + (c.actualHarvestCost || 0), 0);
    const totalProfit = list.reduce((sum, c) => {
      if (c.actualHarvestProfit !== null && c.actualHarvestProfit !== undefined) {
        return sum + c.actualHarvestProfit;
      }
      const rev = c.actualHarvestRevenue || 0;
      const cost = c.actualHarvestCost || 0;
      return sum + (rev - cost);
    }, 0);

    return {
      totalCount: list.length,
      totalHarvestKg,
      totalHarvestTons: (totalHarvestKg / 1000).toFixed(2),
      totalRevenue,
      totalCost,
      totalProfit,
    };
  }, [historyDisplayMode, allFilteredCycles, allFilteredHistoryCrops]);

  // Total Summary KPIs
  const activeCropsCount = useMemo(() => crops.filter((c) => c.status === 'ACTIVE').length, [crops]);
  const totalActiveShrimp = useMemo(
    () => crops.filter((c) => c.status === 'ACTIVE').reduce((sum, c) => sum + (Number(c.initialShrimpCount) || 0), 0),
    [crops]
  );
  const activePondIds = useMemo(
    () => new Set(crops.filter((c) => c.status === 'ACTIVE').map((c) => c.pondId)),
    [crops]
  );
  const activeWaterArea = useMemo(
    () => ponds.filter((p) => activePondIds.has(p.id)).reduce((sum, p) => sum + (Number(p.areaSize) || 0), 0),
    [ponds, activePondIds]
  );

  // ── Modal Handlers ──────────────────────────────────────────────────────────
  const openAddModal = (defaultFarmId?: string, defaultPondId?: string) => {
    setEditingCropId(null);
    const today = new Date().toISOString().slice(0, 10);
    const defaultHarvest = addDaysToDateString(today, 95);
    const defaultTransfer = addDaysToDateString(today, 25);

    let chosenFarmId = defaultFarmId;
    if (!chosenFarmId && defaultPondId) {
      const foundPond = ponds.find((p) => p.id === defaultPondId);
      if (foundPond) chosenFarmId = foundPond.farmId;
    }
    if (!chosenFarmId) {
      chosenFarmId = farms.length > 0 ? farms[0].id : '';
    }

    const matchingPonds = chosenFarmId ? ponds.filter((p) => p.farmId === chosenFarmId) : ponds;
    const chosenPondId = defaultPondId || (matchingPonds.length > 0 ? matchingPonds[0].id : (ponds.length > 0 ? ponds[0].id : ''));

    const selectedFarm = farms.find((f) => f.id === chosenFarmId);
    const isHighTech = selectedFarm?.farmingModel === 'HIGH_TECH';

    setFormData({
      farmId: chosenFarmId,
      pondId: chosenPondId,
      startDate: today,
      initialShrimpCount: '100000',
      seedUnitPrice: marketSeedPrice?.price ? marketSeedPrice.price.toString() : '70',
      seedType: 'Tôm thẻ chân trắng Post 10',
      seedSource: 'tepbac.com',
      status: 'ACTIVE',
      stage: isHighTech ? 'NURSERY' : 'COMMERCIAL',
      expectedTransferDate: defaultTransfer,
      targetHarvestSize: '30',
      targetSurvivalRate: '85',
      targetTotalFeedKg: '3117',
      expectedHarvestDate: defaultHarvest,
      expectedDurationDays: '95',
    });
    setFormErrors({});
    scrollToTop();
    setShowModal(true);
  };

  const closeCropFormModal = () => {
    setShowModal(false);
    if (returnToCycleId) {
      setSelectedCycleId(returnToCycleId);
      setReturnToCycleId(null);
    }
  };

  const openEditModal = (crop: Crop) => {
    scrollToTop();
    setEditingCropId(crop.id);
    const dateStr = crop.startDate ? new Date(crop.startDate).toISOString().slice(0, 10) : '';
    const harvestDateStr = crop.expectedHarvestDate ? new Date(crop.expectedHarvestDate).toISOString().slice(0, 10) : '';
    const transferDateStr = crop.expectedTransferDate ? new Date(crop.expectedTransferDate).toISOString().slice(0, 10) : '';

    let days = crop.expectedDurationDays?.toString() || '';
    if (!days && dateStr && harvestDateStr) {
      days = getDaysDifference(dateStr, harvestDateStr).toString();
    }

    setFormData({
      farmId: crop.pond?.farmId || '',
      pondId: crop.pondId,
      startDate: dateStr,
      initialShrimpCount: crop.initialShrimpCount.toString(),
      seedUnitPrice: crop.seedUnitPrice ? crop.seedUnitPrice.toString() : (marketSeedPrice?.price ? marketSeedPrice.price.toString() : '70'),
      seedType: crop.seedType || 'Tôm thẻ chân trắng Post 10',
      seedSource: crop.seedSource || 'tepbac.com',
      status: crop.status,
      stage: (crop.stage as 'NURSERY' | 'COMMERCIAL') || 'COMMERCIAL',
      expectedTransferDate: transferDateStr || (dateStr ? addDaysToDateString(dateStr, 25) : ''),
      targetHarvestSize: crop.targetHarvestSize?.toString() || '30',
      targetSurvivalRate: crop.targetSurvivalRate?.toString() || '85',
      targetTotalFeedKg: crop.targetTotalFeedKg?.toString() || '3400',
      expectedHarvestDate: harvestDateStr || (dateStr ? addDaysToDateString(dateStr, 95) : ''),
      expectedDurationDays: days || '95',
    });
    setFormErrors({});
    setShowModal(true);
  };

  useEffect(() => {
    if (initialEditCrop) {
      queueMicrotask(() => {
        if (canManageCrop) {
          openEditModal(initialEditCrop);
        } else {
          setHarvestDetailCrop(initialEditCrop);
        }
        onClearEditCrop?.();
      });
    }
  }, [initialEditCrop, canManageCrop]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (initialCreateCropConfig && ponds.length > 0) {
      queueMicrotask(() => {
        if (canCreateCrop) openAddModal(initialCreateCropConfig.farmId, initialCreateCropConfig.pondId);
        onClearCreateCropConfig?.();
      });
    }
  }, [initialCreateCropConfig, ponds]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Date Change Handlers ──────────────────────────────────────────────────
  const handleStartDateChange = (newStartDate: string) => {
    setFormData((prev) => ({
      ...prev,
      startDate: newStartDate,
    }));
  };

  const handleHarvestDateChange = (newHarvestDate: string) => {
    setFormData((prev) => ({
      ...prev,
      expectedHarvestDate: newHarvestDate,
    }));
  };

  // Tính toán các chỉ tiêu kỹ thuật hoàn hảo theo số giống thả & FCR mặc định = 1.1
  const calculatePerfectTargets = (
    shrimpCountStr: string,
    sizeStr?: string,
    survivalStr?: string,
    targetFcr: number = 1.1
  ) => {
    const count = parseFloat(shrimpCountStr) || 0;
    const size = parseFloat(sizeStr !== undefined ? sizeStr : formData.targetHarvestSize) || 30;
    const rate = parseFloat(survivalStr !== undefined ? survivalStr : formData.targetSurvivalRate) || 85;

    if (count <= 0 || size <= 0) {
      return { harvestCount: 0, biomassKg: 0, feedKg: 0 };
    }
    const harvestCount = Math.round((count * rate) / 100);
    const biomassKg = harvestCount / size;
    const feedKg = Math.round(biomassKg * targetFcr);
    return { harvestCount, biomassKg, feedKg };
  };

  const handleInitialShrimpCountChange = (value: string) => {
    const targets = calculatePerfectTargets(value);
    setFormData((prev) => ({
      ...prev,
      initialShrimpCount: value,
      targetTotalFeedKg: targets.feedKg > 0 ? targets.feedKg.toString() : prev.targetTotalFeedKg,
    }));
  };

  const handleTargetSizeChange = (value: string) => {
    const targets = calculatePerfectTargets(formData.initialShrimpCount, value);
    setFormData((prev) => ({
      ...prev,
      targetHarvestSize: value,
      targetTotalFeedKg: targets.feedKg > 0 ? targets.feedKg.toString() : prev.targetTotalFeedKg,
    }));
  };

  const handleTargetSurvivalRateChange = (value: string) => {
    const targets = calculatePerfectTargets(formData.initialShrimpCount, undefined, value);
    setFormData((prev) => ({
      ...prev,
      targetSurvivalRate: value,
      targetTotalFeedKg: targets.feedKg > 0 ? targets.feedKg.toString() : prev.targetTotalFeedKg,
    }));
  };

  const handleDelete = (e: React.MouseEvent, crop: Crop) => {
    e.stopPropagation();
    setCropToDelete(crop);
  };

  const confirmDeleteCrop = async () => {
    if (!cropToDelete) return;
    try {
      setIsDeletingCrop(true);
      await cropService.remove(cropToDelete.id);
      showToast('Xóa vụ nuôi thành công!', 'success');
      setCropToDelete(null);
      fetchData();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Không thể xóa vụ nuôi', 'error');
    } finally {
      setIsDeletingCrop(false);
    }
  };

  const handleHarvest = async (e: React.MouseEvent, crop: Crop) => {
    e.stopPropagation();
    scrollToTop();
    setHarvestCrop(crop);
  };

  const validateForm = (): boolean => {
    const errs: Record<string, string> = {};
    if (!formData.farmId) errs.farmId = 'Vui lòng chọn trang trại';
    if (!formData.pondId) errs.pondId = 'Vui lòng chọn ao nuôi';
    if (!formData.startDate) errs.startDate = 'Vui lòng chọn ngày thả giống';

    const cnt = parseInt(formData.initialShrimpCount, 10);
    if (!formData.initialShrimpCount || isNaN(cnt) || cnt <= 0) {
      errs.initialShrimpCount = 'Số lượng giống thả phải là số nguyên dương (> 0)';
    } else if (selectedPond?.areaSize && selectedPond.areaSize > 0) {
      const density = cnt / selectedPond.areaSize;
      if (density > 250) {
        errs.initialShrimpCount = `Mật độ thả (${density.toFixed(1)} con/m²) vượt ngưỡng báo động tối đa (> 250 con/m²). Tuyệt đối không được thả!`;
      }
    }

    if (formData.targetHarvestSize) {
      const hSize = parseFloat(formData.targetHarvestSize);
      if (isNaN(hSize) || hSize <= 0) {
        errs.targetHarvestSize = 'Kích thước thu hoạch dự kiến phải là số dương (> 0 con/kg)';
      }
    }

    if (formData.targetSurvivalRate) {
      const rate = parseFloat(formData.targetSurvivalRate);
      if (isNaN(rate) || rate < 0 || rate > 100) {
        errs.targetSurvivalRate = 'Tỷ lệ sống phải từ 0% đến 100% (không được âm)';
      }
    }

    if (formData.targetTotalFeedKg) {
      const feed = parseFloat(formData.targetTotalFeedKg);
      if (isNaN(feed) || feed < 0) {
        errs.targetTotalFeedKg = 'Tổng lượng thức ăn phải là số không âm (≥ 0 kg)';
      }
    }

    const selectedFarm = farms.find((f) => f.id === formData.farmId);
    const isHighTech = selectedFarm?.farmingModel === 'HIGH_TECH';

    if (!editingCropId && isHighTech && formData.stage !== 'NURSERY') {
      errs.stage = 'Đối với mô hình nuôi Công nghệ cao, vụ nuôi mới bắt buộc phải bắt đầu là ao Ương dưỡng (NURSERY).';
    }

    if (formData.stage === 'NURSERY') {
      if (!formData.expectedTransferDate) {
        errs.expectedTransferDate = 'Vui lòng chọn ngày dự tính tách ao';
      } else if (!formData.startDate) {
        errs.startDate = 'Vui lòng chọn ngày thả giống trước';
      } else {
        const s = new Date(formData.startDate);
        const t = new Date(formData.expectedTransferDate);
        if (isNaN(t.getTime())) {
          errs.expectedTransferDate = 'Ngày dự tính tách ao không hợp lệ';
        } else if (t <= s) {
          errs.expectedTransferDate = 'Ngày dự tính tách ao phải sau ngày thả giống ít nhất 1 ngày';
        }
      }
    } else {
      if (!formData.expectedHarvestDate) {
        errs.expectedHarvestDate = 'Vui lòng chọn ngày thu hoạch dự kiến';
      } else if (!formData.startDate) {
        errs.startDate = 'Vui lòng chọn ngày thả giống trước';
      } else {
        const s = new Date(formData.startDate);
        const h = new Date(formData.expectedHarvestDate);
        if (isNaN(h.getTime())) {
          errs.expectedHarvestDate = 'Ngày thu hoạch dự kiến không hợp lệ';
        } else if (h <= s) {
          errs.expectedHarvestDate = 'Ngày thu hoạch dự kiến phải sau ngày thả giống ít nhất 1 ngày';
        }
      }
    }

    setFormErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    setSaving(true);
    try {
      const isNursery = formData.stage === 'NURSERY';
      const payload = {
        pondId: formData.pondId,
        startDate: new Date(formData.startDate).toISOString(),
        initialShrimpCount: parseInt(formData.initialShrimpCount, 10),
        status: formData.status,
        stage: formData.stage,
        expectedTransferDate: isNursery && formData.expectedTransferDate
          ? new Date(formData.expectedTransferDate).toISOString()
          : undefined,
        targetHarvestSize: formData.targetHarvestSize ? parseFloat(formData.targetHarvestSize) : undefined,
        targetSurvivalRate: formData.targetSurvivalRate ? parseFloat(formData.targetSurvivalRate) : undefined,
        targetTotalFeedKg: formData.targetTotalFeedKg ? parseFloat(formData.targetTotalFeedKg) : undefined,
        expectedHarvestDate: !isNursery && formData.expectedHarvestDate
          ? new Date(formData.expectedHarvestDate).toISOString()
          : (isNursery && formData.expectedTransferDate ? new Date(formData.expectedTransferDate).toISOString() : undefined),
        expectedDurationDays: isNursery
          ? (calculatedTransferDays > 0 ? calculatedTransferDays : undefined)
          : (calculatedDurationDays > 0 ? calculatedDurationDays : undefined),
        seedUnitPrice: parseFloat(formData.seedUnitPrice) || 70,
        seedCost: (parseFloat(formData.seedUnitPrice) || 70) * parseInt(formData.initialShrimpCount, 10),
        seedType: formData.seedType || 'Tôm thẻ chân trắng Post 10',
        seedSource: formData.seedSource || 'tepbac.com',
      };

      if (editingCropId) {
        await cropService.update(editingCropId, {
          startDate: payload.startDate,
          initialShrimpCount: payload.initialShrimpCount,
          status: payload.status,
          stage: payload.stage,
          expectedTransferDate: payload.expectedTransferDate,
          targetHarvestSize: payload.targetHarvestSize,
          targetSurvivalRate: payload.targetSurvivalRate,
          targetTotalFeedKg: payload.targetTotalFeedKg,
          expectedHarvestDate: payload.expectedHarvestDate,
          expectedDurationDays: payload.expectedDurationDays,
        });
        showToast('Cập nhật vụ nuôi thành công!', 'success');
      } else {
        await cropService.create(payload);
        showToast('Tạo vụ nuôi mới thành công!', 'success');
      }

      closeCropFormModal();
      fetchData();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Lỗi khi lưu vụ nuôi', 'error');
    } finally {
      setSaving(false);
    }
  };

  // Helper for computing Days in Culture (DOC)
  const getDOC = (startDateStr: string) => {
    const start = new Date(startDateStr).getTime();
    const now = new Date().getTime();
    const diffDays = Math.floor((now - start) / (1000 * 60 * 60 * 24));
    return diffDays >= 0 ? diffDays : 0;
  };

  if (loading && crops.length === 0) {
    return (
      <LoadingMotion
        title="Đang tải dữ liệu Vụ nuôi..."
        subtitle="Hệ thống đang đồng bộ chu kỳ nuôi, mật độ giống và mục tiêu sản lượng..."
        icon={<CalendarDays className="w-11 h-11 text-indigo-600 animate-pulse" />}
        headerTitle="Quản Lý Vụ Nuôi"
        headerSubtitle="Theo dõi chu kỳ nuôi, mật độ giống, FCR và mục tiêu sản lượng phân chia theo từng trang trại"
        headerIcon={<CalendarDays className="w-7 h-7 text-indigo-600" />}
        color="indigo"
      />
    );
  }

  // ── 1. Page View: Thu Hoạch Vụ Nuôi ──────────────────────────────
  if (harvestCrop) {
    return (
      <div className="relative z-10 max-w-7xl mx-auto space-y-4 animate-in fade-in duration-200 pb-12">
        <div id="crop-page-top" className="h-0 w-0 pointer-events-none opacity-0" />
        {toast && (
          <div
            className={`fixed top-6 right-6 z-[100] px-4 py-3 rounded-2xl shadow-lg border flex items-center gap-3 animate-in slide-in-from-right-8 fade-in duration-300 ${toast.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-red-50 border-red-200 text-red-700'
              }`}
          >
            {toast.type === 'success' ? <CheckCircle2 className="w-5 h-5" /> : <AlertCircle className="w-5 h-5" />}
            <p className="text-sm font-semibold">{toast.message}</p>
          </div>
        )}
        <div className="flex items-center justify-between pb-3 border-b border-slate-200">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setHarvestCrop(null)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold shadow-2xs hover:border-slate-300 transition-all cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 text-slate-500" /> Quay lại Quản lý Vụ Nuôi
            </button>
            <div className="h-4 w-px bg-slate-200" />
            <span className="text-xs font-semibold text-slate-400">Quản lý vụ nuôi</span>
            <span className="text-xs text-slate-300">/</span>
            <span className="text-xs font-bold text-slate-700">Thu hoạch vụ nuôi ({harvestCrop.pond?.name || 'Ao nuôi'})</span>
          </div>
        </div>
        <HarvestCropModal
          isOpen={true}
          asPage={true}
          crop={harvestCrop}
          onClose={() => {
            setHarvestCrop(null);
            if (returnToCycleId) {
              setSelectedCycleId(returnToCycleId);
              setReturnToCycleId(null);
            }
          }}
          onSuccess={(msg) => {
            showToast(msg, 'success');
            setHarvestCrop(null);
            if (returnToCycleId) {
              setSelectedCycleId(returnToCycleId);
              setReturnToCycleId(null);
            }
            fetchData();
          }}
        />
      </div>
    );
  }

  // ── 2. Page View: Tách Ao Nuôi ────────────────────────────────────
  if (splitCropTarget) {
    return (
      <div className="relative z-10 max-w-7xl mx-auto space-y-4 animate-in fade-in duration-200 pb-12">
        <div id="crop-page-top" className="h-0 w-0 pointer-events-none opacity-0" />
        {toast && (
          <div
            className={`fixed top-6 right-6 z-[100] px-4 py-3 rounded-2xl shadow-lg border flex items-center gap-3 animate-in slide-in-from-right-8 fade-in duration-300 ${toast.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-red-50 border-red-200 text-red-700'
              }`}
          >
            {toast.type === 'success' ? <CheckCircle2 className="w-5 h-5" /> : <AlertCircle className="w-5 h-5" />}
            <p className="text-sm font-semibold">{toast.message}</p>
          </div>
        )}
        <div className="flex items-center justify-between pb-3 border-b border-slate-200">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setSplitCropTarget(null);
                if (returnToCycleId) {
                  setSelectedCycleId(returnToCycleId);
                  setReturnToCycleId(null);
                }
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold shadow-2xs hover:border-slate-300 transition-all cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 text-slate-500" />
              {returnToCycleId ? 'Quay lại chi tiết vụ nuôi' : 'Quay lại Quản lý Vụ Nuôi'}
            </button>
            <div className="h-4 w-px bg-slate-200" />
            <span className="text-xs font-semibold text-slate-400">Quản lý vụ nuôi</span>
            <span className="text-xs text-slate-300">/</span>
            <span className="text-xs font-bold text-slate-700">Tách ao ({splitCropTarget.pond?.name || 'Ao nuôi'})</span>
          </div>
        </div>
        <SplitCropModal
          crop={splitCropTarget}
          allPonds={ponds}
          activeCrops={crops}
          asPage={true}
          onClose={() => {
            setSplitCropTarget(null);
            if (returnToCycleId) {
              setSelectedCycleId(returnToCycleId);
              setReturnToCycleId(null);
            }
          }}
          onSuccess={(msg) => {
            showToast(msg, 'success');
            setSplitCropTarget(null);
            if (returnToCycleId) {
              setSelectedCycleId(returnToCycleId);
              setReturnToCycleId(null);
            }
            fetchData();
          }}
        />
      </div>
    );
  }

  // ── 2b. Page View: Đóng Vụ Nuôi (Quyết toán toàn vụ) ────────────────
  if (closeCycleTarget) {
    return (
      <div className="relative z-10 max-w-7xl mx-auto space-y-4 animate-in fade-in duration-200 pb-12">
        <div id="crop-page-top" className="h-0 w-0 pointer-events-none opacity-0" />
        {toast && (
          <div
            className={`fixed top-6 right-6 z-[100] px-4 py-3 rounded-2xl shadow-lg border flex items-center gap-3 animate-in slide-in-from-right-8 fade-in duration-300 ${toast.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-red-50 border-red-200 text-red-700'
              }`}
          >
            {toast.type === 'success' ? <CheckCircle2 className="w-5 h-5" /> : <AlertCircle className="w-5 h-5" />}
            <p className="text-sm font-semibold">{toast.message}</p>
          </div>
        )}
        <div className="flex items-center justify-between pb-3 border-b border-slate-200">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setCloseCycleId(null);
                if (returnToCycleId) {
                  setSelectedCycleId(returnToCycleId);
                  setReturnToCycleId(null);
                }
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold shadow-2xs hover:border-slate-300 transition-all cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 text-slate-500" />
              {returnToCycleId ? `Quay lại vụ ${closeCycleTarget.name}` : 'Quay lại Quản lý Vụ Nuôi'}
            </button>
            <div className="h-4 w-px bg-slate-200" />
            <span className="text-xs font-semibold text-slate-400">Quản lý vụ nuôi</span>
            <span className="text-xs text-slate-300">/</span>
            <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-amber-600" /> Đóng vụ ({closeCycleTarget.name})
            </span>
          </div>
        </div>
        <CloseCycleModal
          isOpen={true}
          asPage={true}
          cycle={closeCycleTarget}
          onClose={() => {
            setCloseCycleId(null);
            if (returnToCycleId) {
              setSelectedCycleId(returnToCycleId);
              setReturnToCycleId(null);
            }
          }}
          onSuccess={(msg) => {
            showToast(msg, 'success');
            setCloseCycleId(null);
            if (returnToCycleId) {
              setSelectedCycleId(returnToCycleId);
              setReturnToCycleId(null);
            }
            fetchData();
          }}
        />
      </div>
    );
  }

  // ── 3. Page View: Báo Cáo Chi Tiết Ao ────────────────────────────
  if (harvestDetailCrop) {
    const returnCycleObj = returnToCycleId ? allCropCycles.find((c) => c.id === returnToCycleId) || null : null;
    return (
      <div className="relative z-10 max-w-7xl mx-auto space-y-4 animate-in fade-in duration-200 pb-12">
        <div id="crop-page-top" className="h-0 w-0 pointer-events-none opacity-0" />
        {toast && (
          <div
            className={`fixed top-6 right-6 z-[100] px-4 py-3 rounded-2xl shadow-lg border flex items-center gap-3 animate-in slide-in-from-right-8 fade-in duration-300 ${toast.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-red-50 border-red-200 text-red-700'
              }`}
          >
            {toast.type === 'success' ? <CheckCircle2 className="w-5 h-5" /> : <AlertCircle className="w-5 h-5" />}
            <p className="text-sm font-semibold">{toast.message}</p>
          </div>
        )}
        <div className="flex items-center justify-between pb-3 border-b border-slate-200">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setHarvestDetailCrop(null);
                if (returnToCycleId) {
                  setSelectedCycleId(returnToCycleId);
                  setReturnToCycleId(null);
                }
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold shadow-2xs hover:border-slate-300 transition-all cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 text-slate-500" />
              {returnCycleObj ? `Quay lại vụ ${returnCycleObj.name}` : 'Quay lại Quản lý Vụ Nuôi'}
            </button>
            <div className="h-4 w-px bg-slate-200" />
            <span className="text-xs font-semibold text-slate-400">Quản lý vụ nuôi</span>
            <span className="text-xs text-slate-300">/</span>
            <span className="text-xs font-bold text-slate-700">Báo cáo chi tiết ao ({harvestDetailCrop.pond?.name || 'Ao nuôi'})</span>
          </div>
        </div>
        <CropDetailReportModal
          isOpen={true}
          asPage={true}
          crop={harvestDetailCrop}
          onClose={() => {
            setHarvestDetailCrop(null);
            if (returnToCycleId) {
              setSelectedCycleId(returnToCycleId);
              setReturnToCycleId(null);
            }
          }}
        />
      </div>
    );
  }

  // ── 4. Page View: Xem Chi Tiết Vụ & Các Ao ───────────────────────
  if (selectedCycleForDetail) {
    return (
      <div className="relative z-10 max-w-7xl mx-auto space-y-4 animate-in fade-in duration-200 pb-12">
        <div id="crop-page-top" className="h-0 w-0 pointer-events-none opacity-0" />
        {toast && (
          <div
            className={`fixed top-6 right-6 z-[100] px-4 py-3 rounded-2xl shadow-lg border flex items-center gap-3 animate-in slide-in-from-right-8 fade-in duration-300 ${toast.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-red-50 border-red-200 text-red-700'
              }`}
          >
            {toast.type === 'success' ? <CheckCircle2 className="w-5 h-5" /> : <AlertCircle className="w-5 h-5" />}
            <p className="text-sm font-semibold">{toast.message}</p>
          </div>
        )}
        <div className="flex items-center justify-between pb-3 border-b border-slate-200">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSelectedCycleId(null)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold shadow-2xs hover:border-slate-300 transition-all cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 text-slate-500" /> Quay lại Quản lý Vụ Nuôi
            </button>
            <div className="h-4 w-px bg-slate-200" />
            <span className="text-xs font-semibold text-slate-400">Quản lý vụ nuôi</span>
            <span className="text-xs text-slate-300">/</span>
            <span className="text-xs font-bold text-slate-700">Chi tiết vụ: {selectedCycleForDetail.name}</span>
          </div>
        </div>
        <CropCycleDetailModal
          isOpen={true}
          asPage={true}
          cycle={selectedCycleForDetail}
          canManageCrop={canManageCrop}
          canCloseCycle={currentUserRole === 'FARM_MANAGER'}
          onClose={() => setSelectedCycleId(null)}
          onOpenCropReport={(crop) => {
            setReturnToCycleId(selectedCycleForDetail.id);
            setSelectedCycleId(null);
            setHarvestDetailCrop(crop);
          }}
          onSplitCrop={(crop) => {
            setReturnToCycleId(selectedCycleForDetail.id);
            setSelectedCycleId(null);
            setSplitCropTarget(crop);
          }}
          onHarvestCrop={(crop) => {
            setReturnToCycleId(selectedCycleForDetail.id);
            setSelectedCycleId(null);
            setHarvestCrop(crop);
          }}
          onCloseCycle={(cycle) => {
            setReturnToCycleId(selectedCycleForDetail.id);
            setSelectedCycleId(null);
            setCloseCycleId(cycle.id);
          }}
          onNavigateToGrowth={onNavigateToGrowth}
          onEditCrop={(crop) => {
            setReturnToCycleId(selectedCycleForDetail.id);
            setSelectedCycleId(null);
            openEditModal(crop);
          }}
          onDeleteCrop={(crop) => setCropToDelete(crop)}
        />
      </div>
    );
  }

  return (
    <div className="relative z-10 max-w-7xl mx-auto space-y-6">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed top-6 right-6 z-[100] px-4 py-3 rounded-2xl shadow-lg border flex items-center gap-3 animate-in slide-in-from-right-8 fade-in duration-300 ${toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
              : 'bg-red-50 border-red-200 text-red-700'
            }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5" />
          ) : (
            <AlertCircle className="w-5 h-5" />
          )}
          <p className="text-sm font-semibold">{toast.message}</p>
        </div>
      )}

      {/* Main List View when not in Create/Edit mode */}
      {!showModal && (
        <>
          {/* Header Actions */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white/80 backdrop-blur-xl p-4 sm:p-6 rounded-3xl shadow-xl shadow-blue-900/5 border border-white/60">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 bg-gradient-to-br from-blue-50 to-indigo-50 text-blue-600 rounded-2xl flex items-center justify-center shadow-inner border border-blue-100/50">
            <CalendarDays className="w-7 h-7" />
          </div>
          <div>
            <h2 className="text-2xl font-black bg-clip-text text-transparent bg-gradient-to-r from-blue-700 via-indigo-600 to-cyan-500 tracking-tight">
              {isFarmer ? 'Vụ nuôi của tôi' : 'Quản Lý Vụ Nuôi'}
            </h2>
            <p className={`${isFarmer ? 'text-base' : 'text-sm'} text-slate-500 font-medium`}>
              {isFarmer
                ? 'Các vụ tôm đang nuôi và các vụ đã thu hoạch ở ao của bạn.'
                : 'Theo dõi chu kỳ nuôi, mật độ giống, FCR và mục tiêu sản lượng phân chia theo từng trang trại'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              placeholder="Tìm tên ao hoặc trại..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-4 py-2.5 bg-slate-50/50 border border-slate-200 rounded-xl text-sm font-medium focus:bg-white focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 outline-none transition-all shadow-inner"
            />
          </div>
          {canCreateCrop && (
            <button
              onClick={() => openAddModal()}
              className="px-5 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-sm font-bold rounded-xl flex items-center gap-2 transition-all duration-300 shadow-lg shadow-blue-500/30 hover:shadow-blue-500/50 hover:-translate-y-0.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Thêm vụ mới
            </button>
          )}
        </div>
      </div>

      {/* Summary KPI Cards — Nông dân: ẩn vì trùng với số trên tab Đang nuôi / Lịch sử */}
      {!isFarmer && (
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* KPI 1: Active Crops */}
        <div className="bg-white/80 backdrop-blur-xl p-4 sm:p-5 rounded-3xl border border-white/60 shadow-lg shadow-blue-900/5 flex items-center gap-4 transition-all hover:-translate-y-0.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-50 to-indigo-50 border border-blue-100 flex items-center justify-center text-blue-600 shadow-inner">
            <Waves className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Vụ Nuôi Hoạt Động</p>
            <p className="text-2xl font-black text-slate-800">
              {activeCropsCount}{' '}
              <span className="text-xs font-bold text-slate-400 font-normal">/ {crops.length} tổng vụ</span>
            </p>
          </div>
        </div>

        {/* KPI 2: Total Active Shrimp */}
        <div className="bg-white/80 backdrop-blur-xl p-4 sm:p-5 rounded-3xl border border-white/60 shadow-lg shadow-blue-900/5 flex items-center gap-4 transition-all hover:-translate-y-0.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-cyan-50 to-blue-50 border border-cyan-100 flex items-center justify-center text-cyan-600 shadow-inner">
            <Users className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Tổng Giống Đang Thả</p>
            <p className="text-2xl font-black text-slate-800">
              {totalActiveShrimp.toLocaleString()}{' '}
              <span className="text-xs font-bold text-slate-400 font-normal">con giống</span>
            </p>
          </div>
        </div>

        {/* KPI 3: Water Area in Active Production */}
        <div className="bg-white/80 backdrop-blur-xl p-4 sm:p-5 rounded-3xl border border-white/60 shadow-lg shadow-blue-900/5 flex items-center gap-4 transition-all hover:-translate-y-0.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-50 to-teal-50 border border-emerald-100 flex items-center justify-center text-emerald-600 shadow-inner">
            <Activity className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Ao Đang Vận Hành</p>
            <p className="text-2xl font-black text-slate-800">
              {activePondIds.size}{' '}
              <span className="text-xs font-bold text-slate-400 font-normal">
                ao ({activeWaterArea.toLocaleString()} m²)
              </span>
            </p>
          </div>
        </div>
      </div>
      )}

      {/* Unified Filter & View Switcher Bar */}
      <div className="bg-white/80 backdrop-blur-md rounded-3xl p-4 sm:p-5 border border-white/60 shadow-xl shadow-blue-900/5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {/* Quick status pills */}
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: '', label: 'Tất cả vụ', count: allCropCycles.length },
              { id: 'IN_PROGRESS', label: 'Đang nuôi', count: allCropCycles.filter((c) => c.status === 'IN_PROGRESS').length },
              { id: 'READY_TO_CLOSE', label: 'Chờ đóng vụ', count: allCropCycles.filter((c) => c.status === 'READY_TO_CLOSE').length },
              { id: 'COMPLETED', label: 'Đã đóng vụ', count: allCropCycles.filter((c) => c.status === 'COMPLETED').length },
            ].map((pill) => {
              const active = filterStatus === pill.id;
              return (
                <button
                  key={pill.id || 'all'}
                  type="button"
                  onClick={() => setFilterStatus(pill.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer border ${
                    active
                      ? pill.id === 'READY_TO_CLOSE'
                        ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                        : 'bg-blue-600 text-white border-blue-600 shadow-sm'
                      : 'bg-slate-100/80 text-slate-600 border-transparent hover:bg-slate-200/70'
                  }`}
                >
                  <span>{pill.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-black ${
                      active ? 'bg-white/20 text-white' : 'bg-white text-slate-700'
                    }`}
                  >
                    {pill.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Right controls */}
          <div className="flex items-center gap-3">
            <div className="flex items-center bg-slate-100/80 p-1 rounded-xl">
              <button
                onClick={() => setHistoryDisplayMode('cycle')}
                className={`p-1.5 px-2.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  historyDisplayMode === 'cycle'
                    ? 'bg-white text-blue-600 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
                title="Mỗi thẻ là 1 vụ nuôi, gom các ao ương & ao thương phẩm của cùng vụ"
              >
                <Layers className="w-3.5 h-3.5" /> Theo vụ
              </button>
              <button
                onClick={() => setHistoryDisplayMode('grid')}
                className={`p-1.5 px-2.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  historyDisplayMode === 'grid'
                    ? 'bg-white text-blue-600 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
                title="Mỗi thẻ là kết quả của 1 ao trong 1 vụ"
              >
                <LayoutGrid className="w-3.5 h-3.5" /> Theo ao
              </button>
              <button
                onClick={() => setHistoryDisplayMode('table')}
                className={`p-1.5 px-2.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  historyDisplayMode === 'table'
                    ? 'bg-white text-blue-600 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
                title="Bảng so sánh tất cả các vụ, bấm tiêu đề cột để sắp xếp"
              >
                <TableIcon className="w-3.5 h-3.5" /> Bảng so sánh
              </button>
            </div>

            <button
              onClick={fetchData}
              className="p-2.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-blue-600 transition-colors shadow-inner cursor-pointer"
              title="Tải lại danh sách"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Advanced Filter Bar */}
        <div className="pt-3 border-t border-slate-100 space-y-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5 text-xs font-black text-slate-700 mr-1">
              <Filter className="w-3.5 h-3.5 text-blue-600" />
              Bộ lọc:
            </div>

            {/* 1. Filter Year */}
            <div className="relative">
              <select
                value={filterYear}
                onChange={(e) => setFilterYear(e.target.value)}
                className="pl-3 pr-7 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 outline-none focus:bg-white focus:border-blue-500 appearance-none transition-all cursor-pointer shadow-2xs"
              >
                <option value="">Tất cả các năm</option>
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    Năm {yr}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

            <div className="relative">
              <select
                value={filterQuarter}
                onChange={(e) => setFilterQuarter(e.target.value)}
                className="pl-3 pr-7 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 outline-none focus:bg-white focus:border-blue-500 appearance-none transition-all cursor-pointer shadow-2xs"
              >
                <option value="">Cả năm</option>
                {[1, 2, 3, 4].map((quarter) => <option key={quarter} value={quarter}>Quý {quarter}</option>)}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

            {/* 2. Filter Farm */}
            <div className="relative">
              <select
                value={filterFarmId}
                onChange={(e) => {
                  setFilterFarmId(e.target.value);
                  setFilterPondId('');
                }}
                className="pl-3 pr-7 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 outline-none focus:bg-white focus:border-blue-500 appearance-none transition-all cursor-pointer shadow-2xs"
              >
                <option value="">Tất cả trang trại</option>
                {farms.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

            {/* 3. Filter Pond */}
            <div className="relative">
              <select
                value={filterPondId}
                onChange={(e) => setFilterPondId(e.target.value)}
                className="pl-3 pr-7 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 outline-none focus:bg-white focus:border-blue-500 appearance-none transition-all cursor-pointer shadow-2xs"
              >
                <option value="">Tất cả ao nuôi</option>
                {availableFilterPonds.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

            {/* 4. Filter Status */}
            <div className="relative">
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="pl-3 pr-7 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 outline-none focus:bg-white focus:border-blue-500 appearance-none transition-all cursor-pointer shadow-2xs"
              >
                <option value="">Tất cả trạng thái</option>
                <option value="IN_PROGRESS">Đang nuôi</option>
                <option value="READY_TO_CLOSE">Chờ đóng vụ</option>
                <option value="COMPLETED">Đã đóng vụ</option>
                <option value="FAILED">Thất thu</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

            {/* Reset button */}
            {(filterYear || filterQuarter || filterFarmId || filterPondId || filterStatus || search) && (
              <button
                type="button"
                onClick={() => {
                  setFilterYear('');
                  setFilterQuarter('');
                  setFilterFarmId('');
                  setFilterPondId('');
                  setFilterStatus('');
                  setSearch('');
                }}
                className="px-2.5 py-1.5 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 border border-rose-200 flex items-center gap-1 transition-colors cursor-pointer"
                title="Xóa tất cả bộ lọc"
              >
                <RotateCcw className="w-3 h-3" /> Xóa lọc
              </button>
            )}

            <span className="ml-auto text-xs font-semibold text-slate-500 whitespace-nowrap">
              Đang xem <strong className="text-slate-800">{historyStats.totalCount}</strong> {historyDisplayMode === 'cycle' ? 'vụ nuôi' : 'lượt ao'}
            </span>
          </div>

          {/* KPI summary banner */}
          <div className={`grid grid-cols-2 ${isFarmer ? '' : 'sm:grid-cols-5'} gap-2.5 pt-2 border-t border-slate-100`}>
            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                {historyDisplayMode === 'cycle' ? 'Tổng số vụ nuôi' : 'Tổng số ao'}
              </span>
              <span className="text-base font-black text-slate-800 mt-0.5 block">
                {historyStats.totalCount} {historyDisplayMode === 'cycle' ? 'vụ' : 'ao'}
              </span>
            </div>

            <div className="p-2.5 rounded-xl bg-blue-50/70 border border-blue-100">
              <span className="text-[10px] font-bold text-blue-700 uppercase tracking-wider block">
                Tổng sản lượng thu
              </span>
              <span className="text-base font-black text-blue-900 mt-0.5 block">
                {historyStats.totalHarvestTons} tấn
              </span>
            </div>

            {!isFarmer && (<>
            <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-100">
              <span className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider block">
                Tổng doanh thu
              </span>
              <span className="text-base font-black text-emerald-900 mt-0.5 block">
                {formatVND(historyStats.totalRevenue)} đ
              </span>
            </div>

            <div className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-100">
              <span className="text-[10px] font-bold text-amber-700 uppercase tracking-wider block">
                Tổng chi phí
              </span>
              <span className="text-base font-black text-amber-900 mt-0.5 block">
                {formatVND(historyStats.totalCost)} đ
              </span>
            </div>

            <div
              className={`p-2.5 rounded-xl border col-span-2 sm:col-span-1 ${
                historyStats.totalProfit >= 0
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              <span className="text-[10px] font-bold uppercase tracking-wider block opacity-75">
                {historyStats.totalProfit >= 0 ? 'Tổng tiền lời (+)' : 'Tổng tiền lỗ (-)'}
              </span>
              <span className="text-base font-black mt-0.5 block">
                {historyStats.totalProfit >= 0
                  ? `+${formatVND(historyStats.totalProfit)} đ`
                  : `${formatVND(historyStats.totalProfit)} đ`}
              </span>
            </div>
            </>)}
          </div>
        </div>
      </div>

      {filterPondId && (
        <CropComparisonPanel crops={comparisonCrops} pondName={ponds.find((pond) => pond.id === filterPondId)?.name || 'Ao nuôi'} onOpen={setHarvestDetailCrop} />
      )}

      {/* Loading state */}
      {loading ? (
        <LoadingMotion
          mode="card"
          title="Đang tải danh sách vụ nuôi..."
          subtitle="Đang làm mới dữ liệu vụ nuôi và tiến độ..."
          icon={<CalendarDays className="w-10 h-10 text-indigo-600 animate-pulse" />}
          color="indigo"
        />
      ) : farms.length === 0 ? (
        /* No Farms State */
        <div className="flex flex-col items-center justify-center h-64 bg-white/90 backdrop-blur-xl rounded-3xl border border-slate-200/80 shadow-sm text-center px-6">
          <div className="w-16 h-16 bg-blue-50 text-blue-500 rounded-2xl flex items-center justify-center mb-4 shadow-inner border border-blue-100/50">
            <Building2 className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-bold text-slate-800 mb-1">Bạn chưa tạo Trang Trại nào</h3>
          <p className="text-slate-500 text-sm mb-4">Vui lòng tạo trang trại và ao nuôi trước khi bắt đầu tạo các vụ nuôi.</p>
        </div>
      ) : groupedFarms.every((g) => g.crops.length === 0) && search ? (
        /* No Search Results */
        <div className="flex flex-col items-center justify-center h-64 bg-white/80 backdrop-blur-xl rounded-3xl border border-white/60 shadow-sm text-center px-6">
          <div className="w-16 h-16 bg-slate-100 text-slate-400 rounded-2xl flex items-center justify-center mb-4">
            <Search className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-bold text-slate-700 mb-1">Không tìm thấy vụ nuôi phù hợp</h3>
          <p className="text-slate-500 text-sm">Không có kết quả nào khớp với từ khóa "{search}".</p>
        </div>
      ) : historyDisplayMode === 'table' ? (
        /* History Table View */
        <div className="bg-white/90 backdrop-blur-xl rounded-3xl border border-slate-200/80 shadow-xl shadow-blue-900/5 overflow-hidden">
          <div className="h-1.5 bg-gradient-to-r from-blue-600 via-indigo-500 to-cyan-400"></div>
          <div className="p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-blue-50 to-indigo-50 text-blue-600 flex items-center justify-center border border-blue-100 shadow-inner">
                  <TableIcon className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-800 tracking-tight">
                    Bảng Thống Kê & Lịch Sử Thu Hoạch Vụ Nuôi
                  </h3>
                  <p className="text-xs text-slate-500">
                    Hiển thị {allFilteredHistoryCrops.length} vụ nuôi đã hoàn thành hoặc kết thúc
                  </p>
                </div>
              </div>
            </div>

            {allFilteredHistoryCrops.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-sm font-bold text-slate-700">Không có vụ nuôi nào phù hợp với bộ lọc hiện tại</p>
                <p className="text-xs text-slate-400 mt-1">Vui lòng điều chỉnh hoặc xóa bộ lọc để xem các vụ khác.</p>
              </div>
            ) : (
              <div className="overflow-auto max-h-[70vh] rounded-2xl border border-slate-200/80">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 z-10">
                    <tr className="bg-slate-50 text-slate-500 font-bold uppercase tracking-wider text-[11px] border-b border-slate-200">
                      <th className="py-3 px-3.5">Trang trại / Ao</th>
                      <th className="py-3 px-3.5">Trạng thái</th>
                      <th className="py-3 px-3.5">
                        <button
                          type="button"
                          onClick={() => toggleHistorySort('date')}
                          className={`inline-flex items-center gap-1 uppercase tracking-wider cursor-pointer hover:text-slate-800 ${historySort.key === 'date' ? 'text-blue-700' : ''}`}
                          title="Bấm để sắp xếp"
                        >
                          Thời gian & DOC
                          {historySort.key === 'date' ? (
                            historySort.dir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />
                          ) : (
                            <ArrowUpDown className="w-3 h-3 opacity-40" />
                          )}
                        </button>
                      </th>
                      <th className="py-3 px-3.5">
                        <button
                          type="button"
                          onClick={() => toggleHistorySort('harvest')}
                          className={`inline-flex items-center gap-1 uppercase tracking-wider cursor-pointer hover:text-slate-800 ${historySort.key === 'harvest' ? 'text-blue-700' : ''}`}
                          title="Bấm để sắp xếp"
                        >
                          Sản lượng thu
                          {historySort.key === 'harvest' ? (
                            historySort.dir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />
                          ) : (
                            <ArrowUpDown className="w-3 h-3 opacity-40" />
                          )}
                        </button>
                      </th>
                      <th className="py-3 px-3.5">Size tôm</th>
                      <th className="py-3 px-3.5">
                        <button
                          type="button"
                          onClick={() => toggleHistorySort('survival')}
                          className={`inline-flex items-center gap-1 uppercase tracking-wider cursor-pointer hover:text-slate-800 ${historySort.key === 'survival' ? 'text-blue-700' : ''}`}
                          title="Bấm để sắp xếp"
                        >
                          Tỷ lệ sống
                          {historySort.key === 'survival' ? (
                            historySort.dir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />
                          ) : (
                            <ArrowUpDown className="w-3 h-3 opacity-40" />
                          )}
                        </button>
                      </th>
                      <th className="py-3 px-3.5">
                        <button
                          type="button"
                          onClick={() => toggleHistorySort('fcr')}
                          className={`inline-flex items-center gap-1 uppercase tracking-wider cursor-pointer hover:text-slate-800 ${historySort.key === 'fcr' ? 'text-blue-700' : ''}`}
                          title="Bấm để sắp xếp"
                        >
                          FCR
                          {historySort.key === 'fcr' ? (
                            historySort.dir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />
                          ) : (
                            <ArrowUpDown className="w-3 h-3 opacity-40" />
                          )}
                        </button>
                      </th>
                      <th className="py-3 px-3.5">
                        <button
                          type="button"
                          onClick={() => toggleHistorySort('profit')}
                          className={`inline-flex items-center gap-1 uppercase tracking-wider cursor-pointer hover:text-slate-800 ${historySort.key === 'profit' ? 'text-blue-700' : ''}`}
                          title="Bấm để sắp xếp"
                        >
                          Tài chính (Lời / Lỗ)
                          {historySort.key === 'profit' ? (
                            historySort.dir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />
                          ) : (
                            <ArrowUpDown className="w-3 h-3 opacity-40" />
                          )}
                        </button>
                      </th>
                      <th className="py-3 px-3.5 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                    {sortedHistoryCrops.map((crop) => {
                      const farmName = crop.pond?.farm?.name || farms.find((f) => f.id === crop.pond?.farmId)?.name || 'Trang trại';
                      const pondArea = crop.pond?.areaSize || 0;
                      const harvestDurationDays = crop.actualHarvestDate
                        ? Math.max(1, Math.round((new Date(crop.actualHarvestDate).getTime() - new Date(crop.startDate).getTime()) / (1000 * 60 * 60 * 24)))
                        : (crop.expectedDurationDays || 90);
                      const tons = crop.actualHarvestKg ? (crop.actualHarvestKg / 1000).toFixed(2) : null;
                      const profitVal = cropProfit(crop);
                      const isProfit = profitVal > 0;
                      const isLoss = profitVal < 0;

                      return (
                        <tr key={crop.id} className="hover:bg-blue-50/40 transition-colors">
                          <td className="py-3 px-3.5">
                            <div className="font-bold text-slate-900 text-sm">{crop.pond?.name || 'Ao nuôi'}</div>
                            <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                              <span>{farmName}</span>
                              {pondArea > 0 && <span>• {pondArea.toLocaleString()} m²</span>}
                            </div>
                          </td>
                          <td className="py-3 px-3.5">
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border ${CROP_STATUS_BADGES[crop.status]?.bg || 'bg-slate-100 border-slate-200 text-slate-600'}`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${CROP_STATUS_BADGES[crop.status]?.dot || 'bg-slate-400'}`} />
                              {CROP_STATUS_LABELS[crop.status] || crop.status}
                            </span>
                          </td>
                          <td className="py-3 px-3.5">
                            <div className="font-bold text-slate-800">
                              {new Date(crop.startDate).toLocaleDateString('vi-VN')}
                              {crop.actualHarvestDate && ` → ${new Date(crop.actualHarvestDate).toLocaleDateString('vi-VN')}`}
                            </div>
                            <div className="text-[11px] text-emerald-700 font-bold mt-0.5">
                              {harvestDurationDays} ngày (DOC)
                            </div>
                          </td>
                          <td className="py-3 px-3.5">
                            {crop.actualHarvestKg ? (
                              <div>
                                <span className="font-bold text-slate-900">{crop.actualHarvestKg.toLocaleString()} kg</span>
                                <span className="block text-[11px] text-slate-500 font-semibold">(~{tons} tấn)</span>
                              </div>
                            ) : (
                              <span className="text-slate-400">--</span>
                            )}
                          </td>
                          <td className="py-3 px-3.5">
                            {crop.actualHarvestSize ? (
                              <div>
                                <span className="font-bold text-slate-900">{crop.actualHarvestSize} con/kg</span>
                                <span className="block text-[11px] text-slate-500">~{(1000 / crop.actualHarvestSize).toFixed(1)} g/con</span>
                              </div>
                            ) : (
                              <span className="text-slate-400">--</span>
                            )}
                          </td>
                          <td className="py-3 px-3.5">
                            {crop.actualHarvestSurvivalRate !== null && crop.actualHarvestSurvivalRate !== undefined ? (
                              <div>
                                <span className="font-bold text-emerald-700">{crop.actualHarvestSurvivalRate}%</span>
                                {crop.targetSurvivalRate && (
                                  <span className="block text-[10.5px] text-slate-400">Kế hoạch: {crop.targetSurvivalRate}%</span>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400">--</span>
                            )}
                          </td>
                          <td className="py-3 px-3.5">
                            {crop.actualHarvestFcr !== null && crop.actualHarvestFcr !== undefined ? (
                              <div>
                                <span className="font-bold text-blue-700">{crop.actualHarvestFcr.toFixed(2)}</span>
                                {crop.targetTotalFeedKg && crop.targetHarvestSize && (
                                  <span className="block text-[10.5px] text-slate-400">
                                    Kế hoạch: {(crop.targetTotalFeedKg / ((crop.initialShrimpCount * (crop.targetSurvivalRate || 80) / 100) / crop.targetHarvestSize)).toFixed(2)}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400">--</span>
                            )}
                          </td>
                          <td className="py-3 px-3.5">
                            <div className={`inline-flex flex-col px-2.5 py-1 rounded-xl border ${
                              isProfit
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                                : isLoss
                                ? 'bg-rose-50 border-rose-200 text-rose-900'
                                : 'bg-slate-50 border-slate-200 text-slate-700'
                            }`}>
                              <span className="text-[10px] font-bold uppercase opacity-75">
                                {isProfit ? 'Lời (+)' : isLoss ? 'Lỗ (-)' : 'Hòa vốn'}
                              </span>
                              <span className="text-xs font-black">
                                {isProfit ? `+${formatVND(profitVal)} đ` : `${formatVND(profitVal)} đ`}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-3.5 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  if (crop.status === 'HARVESTED') {
                                    setHarvestDetailCrop(crop);
                                  } else {
                                    showToast(
                                      `Ao ${crop.pond?.name || ''} đang nuôi. Cần các ao của vụ nuôi hoàn tất thu hoạch mới có thể xuất báo cáo!`,
                                      'error'
                                    );
                                  }
                                }}
                                className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200/80 flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                                title="Xem báo cáo chi tiết thu hoạch & so sánh chỉ tiêu"
                              >
                                <Eye className="w-3.5 h-3.5" /> Báo cáo
                              </button>
                              {canManageCrop && !crop.parentCropId && crop.status === 'ACTIVE' && (
                                <>
                                  <button
                                    onClick={() => openEditModal(crop)}
                                    className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition-colors cursor-pointer"
                                    title="Chỉnh sửa"
                                  >
                                    <Edit2 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    onClick={(e) => handleDelete(e, crop)}
                                    className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
                                    title="Xóa"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="sticky bottom-0">
                    <tr className="bg-slate-100 border-t-2 border-slate-200 font-bold text-slate-800">
                      <td className="py-3 px-3.5" colSpan={3}>
                        Tổng cộng {historyStats.totalCount} vụ
                      </td>
                      <td className="py-3 px-3.5">
                        {historyStats.totalHarvestKg.toLocaleString()} kg
                        <span className="block text-[11px] text-slate-500 font-semibold">(~{historyStats.totalHarvestTons} tấn)</span>
                      </td>
                      <td className="py-3 px-3.5" colSpan={3}>
                        <span className="text-[11px] text-slate-500 font-semibold">Doanh thu</span>{' '}
                        {formatVND(historyStats.totalRevenue)} đ
                        <span className="block text-[11px] text-slate-500 font-semibold">Chi phí {formatVND(historyStats.totalCost)} đ</span>
                      </td>
                      <td className={`py-3 px-3.5 font-black ${historyStats.totalProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`} colSpan={2}>
                        {historyStats.totalProfit >= 0 ? `+${formatVND(historyStats.totalProfit)} đ` : `${formatVND(historyStats.totalProfit)} đ`}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (filterYear || filterQuarter || filterFarmId || filterPondId || filterStatus || search) &&
        groupedFarms.every((g) => (historyDisplayMode === 'cycle' ? g.cycles.length : g.crops.length) === 0) ? (
        /* Không có vụ nào khớp bộ lọc */
        <div className="flex flex-col items-center justify-center h-64 bg-white/90 rounded-3xl border border-slate-200/80 shadow-sm text-center px-6">
          <div className="w-14 h-14 bg-slate-100 text-slate-400 rounded-2xl flex items-center justify-center mb-3">
            <Layers className="w-7 h-7" />
          </div>
          <h3 className="text-base font-bold text-slate-700 mb-1">Không có vụ nuôi nào khớp bộ lọc</h3>
          <p className="text-slate-500 text-sm">Thử đổi hoặc xóa bộ lọc để xem toàn bộ vụ đang nuôi và lịch sử vụ nuôi.</p>
        </div>
      ) : (
        /* Grouped By Farm Sections */
        <div className="space-y-8">
          {groupedFarms
            .filter(
              (farmGroup) =>
                (!filterYear && !filterQuarter && !filterFarmId && !filterPondId && !filterStatus && !search) ||
                (historyDisplayMode === 'cycle' ? farmGroup.cycles.length : farmGroup.crops.length) > 0,
            )
            .map((farmGroup) => (
            <div
              key={farmGroup.id}
              className="bg-white/80 backdrop-blur-xl rounded-3xl border border-white/80 shadow-xl shadow-blue-900/5 overflow-hidden transition-all duration-300"
            >
              {/* Farm Section Header Banner */}
              <div className="h-1.5 bg-gradient-to-r from-blue-600 via-indigo-500 to-cyan-400"></div>

              <div className="p-5 sm:p-6 space-y-5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100">
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-blue-50 to-indigo-50 text-blue-600 flex items-center justify-center border border-blue-100 shadow-inner">
                        <Building2 className="w-5 h-5" />
                      </div>
                      <h3 className="text-xl font-black text-slate-800 tracking-tight">
                        {farmGroup.name}
                      </h3>

                      {/* Status badge */}
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-bold rounded-full border ${farmGroup.status === 'ACTIVE'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                            : 'bg-rose-50 text-rose-700 border-rose-200/80'
                          }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${farmGroup.status === 'ACTIVE' ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'
                            }`}
                        />
                        {farmGroup.status === 'ACTIVE' ? 'Hoạt động' : 'Tạm ngưng'}
                      </span>

                      {/* Farming Model Badge */}
                      <span
                        className={`inline-flex items-center gap-1.5 px-3 py-0.5 text-xs font-bold rounded-full border ${farmGroup.farmingModel === 'TRADITIONAL'
                            ? 'bg-amber-50 text-amber-700 border-amber-200/80'
                            : 'bg-blue-50 text-blue-700 border-blue-200/80'
                          }`}
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {farmGroup.farmingModel === 'TRADITIONAL'
                          ? 'Mô hình truyền thống'
                          : 'Mô hình công nghệ cao'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 sm:gap-4 text-xs font-medium text-slate-500 pl-0 sm:pl-13">
                      {farmGroup.address && (
                        <span className="inline-flex items-center gap-1 bg-slate-50 px-2.5 py-1 rounded-lg border border-slate-100">
                          <Building2 className="w-3.5 h-3.5 text-blue-500" />
                          {farmGroup.address}
                        </span>
                      )}
                      <span>
                        Quy mô: <strong className="text-slate-700 font-bold">{farmGroup.farmPonds?.length || 0} ao nuôi</strong>
                      </span>
                      <span>•</span>
                      {farmGroup.activeCropsCount > 0 ? (
                        <span>
                          Đang thả:{' '}
                          <strong className="text-blue-600 font-bold">
                            {farmGroup.totalFarmShrimp?.toLocaleString() || 0} con giống
                          </strong>
                        </span>
                      ) : (() => {
                        const harvested = farmGroup.crops.filter((c: Crop) => c.status === 'HARVESTED');
                        if (harvested.length === 0) {
                          return <span className="text-slate-400">Chưa có vụ nuôi hoạt động</span>;
                        }
                        if (isFarmer) {
                          return (
                            <span>
                              Đã thu hoạch:{' '}
                              <strong className="text-slate-700 font-bold">{harvested.length} lượt ao</strong>
                            </span>
                          );
                        }
                        const farmProfit = farmGroup.cycles.reduce((sum, cy) => sum + cy.totals.totalProfit, 0);
                        return (
                          <span>
                            Lời / lỗ tổng hợp:{' '}
                            <strong className={`font-bold ${farmProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                              {farmProfit >= 0 ? `+${formatVND(farmProfit)} đ` : `${formatVND(farmProfit)} đ`}
                            </strong>
                          </span>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Right side controls */}
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-bold text-slate-600 bg-slate-50 px-3.5 py-2 rounded-xl border border-slate-200/60 shadow-inner">
                      🌾 <strong>{historyDisplayMode === 'cycle' ? farmGroup.cycles.length : farmGroup.crops.length}</strong>{' '}
                      {historyDisplayMode === 'cycle' ? 'vụ nuôi' : 'lượt ao'}
                    </span>
                    {canCreateCrop && (
                      <button
                        onClick={() => openAddModal(farmGroup.id)}
                        className="px-4 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition-all shadow-md shadow-blue-500/20 hover:shadow-blue-500/40 hover:-translate-y-0.5 whitespace-nowrap cursor-pointer"
                      >
                        <Plus className="w-4 h-4" /> Thêm vụ cho trại này
                      </button>
                    )}
                  </div>
                </div>

                {/* Crops / Cycles Grid for this farm */}
                {historyDisplayMode === 'cycle' ? (
                  farmGroup.cycles.length === 0 ? (
                    <div className="bg-slate-50/50 rounded-2xl border-2 border-dashed border-slate-200/80 p-8 text-center">
                      <div className="w-12 h-12 bg-white text-slate-400 rounded-2xl flex items-center justify-center mx-auto mb-2 border border-slate-100 shadow-sm">
                        <Layers className="w-6 h-6 text-indigo-400" />
                      </div>
                      <p className="text-sm font-bold text-slate-700 mb-1">
                        Trang trại này chưa có vụ nuôi nào
                      </p>
                      <p className="text-xs text-slate-400 mb-4">
                        {canCreateCrop
                          ? 'Khởi tạo vụ nuôi mới để quản lý từ Ao ương (Giai đoạn 1) → Tách ao → Ao nuôi (Giai đoạn 2) → Đóng vụ.'
                          : 'Vụ nuôi mới do Quản lý trang trại khởi tạo sẽ hiển thị tại đây.'}
                      </p>
                      {canCreateCrop && (
                        <button
                          onClick={() => openAddModal(farmGroup.id)}
                          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 shadow-sm transition-all hover:-translate-y-0.5 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" /> Tạo vụ nuôi mới
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                      {farmGroup.cycles.map((cycle) => (
                        <CropCycleCard
                          key={cycle.id}
                          cycle={cycle}
                          onOpenDetail={(c) => setSelectedCycleId(c.id)}
                          onOpenPondReport={(crop) => setHarvestDetailCrop(crop)}
                        />
                      ))}
                    </div>
                  )
                ) : farmGroup.crops.length === 0 ? (
                  <div className="bg-slate-50/50 rounded-2xl border-2 border-dashed border-slate-200/80 p-8 text-center">
                    <div className="w-12 h-12 bg-white text-slate-400 rounded-2xl flex items-center justify-center mx-auto mb-2 border border-slate-100 shadow-sm">
                      <CalendarDays className="w-6 h-6 text-blue-400" />
                    </div>
                    <p className="text-sm font-bold text-slate-700 mb-1">
                      Trang trại này chưa có lượt ao nào phù hợp
                    </p>
                    <p className="text-xs text-slate-400 mb-4">
                      {canCreateCrop
                        ? 'Bắt đầu khởi tạo vụ nuôi để kiểm soát mật độ giống, FCR và theo dõi tăng trưởng.'
                        : 'Vụ nuôi mới do Quản lý trang trại tạo.'}
                    </p>
                    {canCreateCrop && (
                      <button
                        onClick={() => openAddModal(farmGroup.id)}
                        className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 shadow-sm transition-all hover:-translate-y-0.5 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> Tạo vụ nuôi mới
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                    {farmGroup.crops.map((crop: Crop) => {
                      const statusBadge = CROP_STATUS_BADGES[crop.status] || CROP_STATUS_BADGES.ACTIVE;
                      const doc = getDOC(crop.startDate);
                      const startDateFormatted = new Date(crop.startDate).toLocaleDateString('vi-VN');
                      const cropArea = crop.pond?.areaSize || 0;
                      const densityVal = cropArea > 0 ? crop.initialShrimpCount / cropArea : null;
                      const cropDensity = densityVal !== null
                        ? (densityVal % 1 === 0 ? densityVal.toString() : densityVal.toFixed(1))
                        : null;

                      // Density Badge color
                      let densityBadgeBg = 'bg-slate-100 text-slate-600 border-slate-200';
                      if (densityVal !== null) {
                        if (densityVal < 100) {
                          densityBadgeBg = 'bg-sky-50 text-sky-700 border-sky-200';
                        } else if (densityVal <= 200) {
                          densityBadgeBg = 'bg-emerald-50 text-emerald-700 border-emerald-200';
                        } else if (densityVal <= 220) {
                          densityBadgeBg = 'bg-amber-50 text-amber-700 border-amber-200';
                        } else {
                          densityBadgeBg = 'bg-rose-50 text-rose-700 border-rose-200';
                        }
                      }

                      return (
                        <div
                          key={crop.id}
                          className="bg-white rounded-2xl border border-slate-200/80 shadow-xs hover:shadow-lg hover:shadow-blue-500/10 transition-all hover:-translate-y-1 duration-300 group flex flex-col overflow-hidden relative"
                        >
                          {/* Card Gradient Top Cover - Compact & Modern */}
                          <div className="h-16 bg-gradient-to-r from-blue-600 via-indigo-600 to-cyan-500 relative overflow-hidden">
                            <div className="absolute inset-0 bg-white/15 backdrop-blur-xs pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
                            <div className="absolute -bottom-4 -right-4 w-16 h-16 bg-white/15 rounded-full blur-md" />
                          </div>

                          <div className="p-5 pt-0 relative flex-1 flex flex-col">
                            {/* Floating Icon */}
                            <div className="w-11 h-11 bg-white border border-slate-100 rounded-2xl flex items-center justify-center absolute -top-6 left-5 shadow-lg shadow-blue-900/10 group-hover:scale-105 transition-all duration-300 z-10">
                              <Waves className="w-5 h-5 text-blue-600" />
                            </div>

                            <div className="mt-8 flex-1 flex flex-col justify-between space-y-3">
                              <div>
                                <div className="flex items-start justify-between gap-2 mb-2">
                                  <div>
                                    <h4 className="text-base font-bold text-slate-900 tracking-tight group-hover:text-blue-600 transition-colors">
                                      {crop.pond?.name || 'Ao nuôi'}
                                    </h4>
                                    <p className="text-xs font-medium text-slate-400">
                                      {cropArea > 0 ? `Diện tích: ${cropArea.toLocaleString()} m²` : 'Ao nuôi tôm'}
                                    </p>
                                  </div>

                                  <div className="flex flex-col items-end gap-1">
                                    {/* Chỉ hiện status badge nếu là trạng thái đặc biệt khác ACTIVE và HARVESTED */}
                                    {crop.status !== 'ACTIVE' && crop.status !== 'HARVESTED' && (
                                      <span
                                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-bold rounded-full border ${statusBadge.bg}`}
                                      >
                                        <span className={`w-1.5 h-1.5 rounded-full ${statusBadge.dot}`} />
                                        {CROP_STATUS_LABELS[crop.status] || crop.status}
                                      </span>
                                    )}

                                    {/* Stage Badge */}
                                    <span
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-bold rounded-md border ${crop.stage === 'NURSERY'
                                          ? 'bg-purple-50 text-purple-700 border-purple-200'
                                          : 'bg-blue-50 text-blue-700 border-blue-200'
                                        }`}
                                    >
                                      <span>{crop.stage === 'NURSERY' ? '🌱' : '🦐'}</span>
                                      {crop.stage === 'NURSERY' ? 'Ao Ương dưỡng' : 'Nuôi Thương phẩm'}
                                    </span>

                                    {/* Lineage: Parent Crop */}
                                    {crop.parentCrop && (
                                      <span
                                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium rounded-md border bg-indigo-50/80 text-indigo-700 border-indigo-200"
                                        title={`Tách từ ao: ${crop.parentCrop.pond?.name || 'Ao ương'}`}
                                      >
                                        <span>🌿</span> Tách từ {crop.parentCrop.pond?.name || 'ao ương'}
                                      </span>
                                    )}

                                    {/* Lineage: Child Crops */}
                                    {crop.childCrops && crop.childCrops.length > 0 && (
                                      <span
                                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium rounded-md border bg-emerald-50/80 text-emerald-700 border-emerald-200"
                                        title={`Đã tách sang ${crop.childCrops.length} ao thương phẩm`}
                                      >
                                        <span>✨</span> Đã tách ({crop.childCrops.length} ao)
                                      </span>
                                    )}
                                  </div>
                                </div>

                                {/* Nursery Transfer Callout if applicable */}
                                {crop.stage === 'NURSERY' && crop.expectedTransferDate && crop.status === 'ACTIVE' && (
                                  <div className="mb-2 px-2.5 py-1.5 bg-purple-50/90 rounded-xl border border-purple-200/80 flex items-center justify-between text-xs">
                                    <span className="flex items-center gap-1 text-[11px] font-bold text-purple-900">
                                      <ArrowRight className="w-3.5 h-3.5 text-purple-600" /> Dự kiến tách ao:
                                    </span>
                                    <span className="font-bold text-purple-900 text-[11px] bg-white px-2 py-0.5 rounded-md border border-purple-100 shadow-2xs">
                                      {new Date(crop.expectedTransferDate).toLocaleDateString('vi-VN')}
                                    </span>
                                  </div>
                                )}

                                {/* Nursery Harvested & Split Summary for Historical Cards */}
                                {crop.stage === 'NURSERY' && crop.actualNurseryHarvest && (
                                  <div className="mb-2 px-2.5 py-1.5 bg-purple-50/90 rounded-xl border border-purple-200 flex items-center justify-between text-[11px]">
                                    <span className="font-bold text-purple-900">
                                      Đã xuất ương: {crop.actualNurseryHarvest.toLocaleString()} con
                                    </span>
                                    <span className="font-black text-emerald-700 bg-white px-2 py-0.5 rounded-md border border-purple-100">
                                      Sống: {crop.nurserySurvivalRate || 0}%
                                    </span>
                                  </div>
                                )}

                                {crop.status !== 'ACTIVE' ? (
                                  /* CARD CHO LỊCH SỬ VỤ NUÔI */
                                  (() => {
                                    const harvestDurationDays = crop.actualHarvestDate
                                      ? Math.max(1, Math.round((new Date(crop.actualHarvestDate).getTime() - new Date(crop.startDate).getTime()) / (1000 * 60 * 60 * 24)))
                                      : (crop.expectedDurationDays || 90);
                                    const tonsVal = crop.actualHarvestKg ? (crop.actualHarvestKg / 1000).toFixed(2) : '0';

                                    return (
                                      <div className="my-2.5">
                                        {/* 4 thông số chính: Ngày thả giống, Thời gian nuôi, Số lượng tôm thu, Size */}
                                        <div className="grid grid-cols-2 gap-2 bg-slate-50/90 p-2.5 rounded-xl border border-slate-100/90 shadow-2xs">
                                          {/* 1. Ngày thả giống */}
                                          <div className="flex flex-col gap-0.5">
                                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                                              <Calendar className="w-3 h-3 text-blue-500" /> Ngày thả giống
                                            </span>
                                            <span className="text-xs font-black text-slate-800">{startDateFormatted}</span>
                                          </div>

                                          {/* 2. Thời gian nuôi */}
                                          <div className="flex flex-col gap-0.5">
                                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                                              <Clock className="w-3 h-3 text-emerald-500" /> Thời gian nuôi
                                            </span>
                                            <span className="text-xs font-black text-emerald-700">
                                              {harvestDurationDays} ngày
                                            </span>
                                          </div>

                                          {/* 3. Số lượng tôm thu (kg/tấn) */}
                                          <div className="flex flex-col gap-0.5 pt-2 border-t border-slate-200/50">
                                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                                              <Scale className="w-3 h-3 text-blue-500" /> Số lượng tôm thu
                                            </span>
                                            <span className="text-xs font-black text-blue-900">
                                              {crop.actualHarvestKg ? (
                                                <>
                                                  {crop.actualHarvestKg.toLocaleString()} kg{' '}
                                                  <span className="text-[10px] font-medium text-slate-500">
                                                    (~{tonsVal} tấn)
                                                  </span>
                                                </>
                                              ) : (
                                                '--'
                                              )}
                                            </span>
                                          </div>

                                          {/* 4. Size tôm */}
                                          <div className="flex flex-col gap-0.5 pt-2 border-t border-slate-200/50">
                                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                                              <Gauge className="w-3 h-3 text-purple-500" /> {isFarmer ? 'Cỡ tôm' : 'Size tôm'}
                                            </span>
                                            <span className="text-xs font-black text-slate-800">
                                              {crop.actualHarvestSize ? (
                                                <>
                                                  {crop.actualHarvestSize}{' '}
                                                  <span className="text-[10px] font-medium text-slate-400">con/kg</span>
                                                </>
                                              ) : (
                                                '--'
                                              )}
                                            </span>
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  })()
                                ) : (
                                  <>
                                    {/* Matrix stats (Cho vụ đang nuôi) */}
                                    <div className="grid grid-cols-2 gap-2 bg-slate-50/90 p-2.5 rounded-xl border border-slate-100/90 shadow-2xs my-2.5">
                                      <div className="flex flex-col gap-0.5">
                                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                                          <Calendar className="w-3 h-3 text-blue-500" /> Ngày thả giống
                                        </span>
                                        <span className="text-xs font-black text-slate-800">{startDateFormatted}</span>
                                      </div>

                                      <div className="flex flex-col gap-0.5">
                                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                                          <Clock className="w-3 h-3 text-blue-500" /> Thời gian nuôi
                                        </span>
                                        <span className="text-xs font-black text-blue-600">
                                          {crop.status === 'ACTIVE' ? (isFarmer ? `Ngày thứ ${doc}` : `Ngày ${doc} (DOC)`) : 'Đã kết thúc'}
                                        </span>
                                      </div>

                                      <div className="flex flex-col gap-0.5 pt-2 border-t border-slate-200/50">
                                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                                          <Users className="w-3 h-3 text-blue-500" /> Số lượng giống
                                        </span>
                                        <span className="text-xs font-black text-slate-800">
                                          {crop.initialShrimpCount.toLocaleString()}{' '}
                                          <span className="text-[10px] font-medium text-slate-400">con</span>
                                        </span>
                                      </div>

                                      <div className="flex flex-col gap-0.5 pt-2 border-t border-slate-200/50">
                                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                                          <Gauge className="w-3 h-3 text-blue-500" /> Mật độ thả
                                        </span>
                                        <div>
                                          {cropDensity ? (
                                            <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold border ${densityBadgeBg}`}>
                                              {cropDensity} con/m²
                                            </span>
                                          ) : (
                                            <span className="text-xs font-semibold text-slate-400">--</span>
                                          )}
                                        </div>
                                      </div>
                                    </div>

                                    {/* Target & Planning Snippet */}
                                    {(crop.targetHarvestSize || crop.targetSurvivalRate || crop.targetTotalFeedKg || crop.expectedHarvestDate) && (
                                      <div className="p-2.5 bg-gradient-to-r from-blue-50/70 via-indigo-50/50 to-blue-50/70 rounded-xl border border-blue-100/80 space-y-1.5 text-xs">
                                        <div className="flex items-center justify-between font-bold text-slate-700">
                                          <span className="flex items-center gap-1.5 text-blue-700 text-xs font-bold">
                                            <Target className="w-3.5 h-3.5 text-blue-600" /> Kế hoạch mục tiêu
                                          </span>
                                          {crop.expectedDurationDays && (
                                            <span className="text-[10px] px-2 py-0.5 rounded-md bg-blue-100/90 text-blue-800 font-bold">
                                              {crop.expectedDurationDays} ngày
                                            </span>
                                          )}
                                        </div>
                                        <div className="grid grid-cols-3 gap-2 text-[11px] pt-1.5 border-t border-blue-100/60 text-slate-600">
                                          <div>
                                            <span className="text-slate-400 block text-[10px]">{isFarmer ? 'Cỡ tôm mục tiêu' : 'Size đích'}</span>
                                            <span className="font-bold text-slate-800">
                                              {crop.targetHarvestSize ? `${crop.targetHarvestSize} con/kg` : '--'}
                                            </span>
                                          </div>
                                          <div>
                                            <span className="text-slate-400 block text-[10px]">Tỷ lệ sống</span>
                                            <span className="font-bold text-emerald-700">
                                              {crop.targetSurvivalRate ? `${crop.targetSurvivalRate}%` : '--'}
                                            </span>
                                          </div>
                                          <div>
                                            <span className="text-slate-400 block text-[10px]">Thức ăn (kg)</span>
                                            <span className="font-bold text-amber-700">
                                              {crop.targetTotalFeedKg ? `${crop.targetTotalFeedKg.toLocaleString()} kg` : '--'}
                                            </span>
                                          </div>
                                        </div>
                                      </div>
                                    )}
                                  </>
                                )}
                              </div>

                              {/* Card Footer Actions */}
                              <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {crop.status !== 'ACTIVE' ? (
                                    <>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setHarvestDetailCrop(crop);
                                        }}
                                        className="px-3 py-1.5 bg-gradient-to-r from-blue-50 to-indigo-50 hover:from-blue-100 hover:to-indigo-100 text-blue-700 rounded-xl transition-all text-xs font-bold flex items-center gap-1.5 cursor-pointer border border-blue-200/90 shadow-2xs hover:scale-105"
                                        title="Xem báo cáo chi tiết vụ nuôi, phân tích kỹ thuật và tài chính toàn diện"
                                      >
                                        <Target className="w-3.5 h-3.5 text-blue-600" /> Báo cáo chi tiết vụ nuôi
                                      </button>
                                      {(() => {
                                        const parentCycle = allCropCycles.find((c) => c.allCrops.some((member) => member.id === crop.id));
                                        if (!parentCycle) return null;
                                        return (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setSelectedCycleId(parentCycle.id);
                                            }}
                                            className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl transition-all text-xs font-bold flex items-center gap-1.5 cursor-pointer border border-indigo-200/80 shadow-2xs hover:scale-105"
                                            title="Xem toàn bộ vụ nuôi gom tất cả các ao liên quan"
                                          >
                                            <GitFork className="w-3.5 h-3.5 text-indigo-600" /> Toàn vụ ({parentCycle.totals.totalPondsCount} ao)
                                          </button>
                                        );
                                      })()}
                                    </>
                                  ) : (
                                    <>
                                      {onNavigateToGrowth && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            onNavigateToGrowth({
                                              farmId: farmGroup.id,
                                              pondId: crop.pondId || crop.pond?.id,
                                              cropId: crop.id,
                                            });
                                          }}
                                          className="px-3 py-1.5 bg-gradient-to-r from-blue-50 to-indigo-50 hover:from-blue-100 hover:to-indigo-100 text-blue-700 rounded-xl transition-all text-xs font-black flex items-center gap-1.5 cursor-pointer border border-blue-200/90 shadow-2xs hover:scale-105 hover:shadow-blue-500/10"
                                          title="Chuyển nhanh sang màn hình theo dõi tăng trưởng, kích cỡ và sinh khối của vụ nuôi này"
                                        >
                                          <TrendingUp className="w-3.5 h-3.5 text-blue-600" /> Tăng trưởng
                                        </button>
                                      )}

                                      {canManageCrop && canSplitCrop(crop) && (
                                        <button
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setSplitCropTarget(crop);
                                          }}
                                          className="px-2.5 py-1.5 bg-purple-50 hover:bg-purple-100 text-purple-700 rounded-xl transition-all text-xs font-bold flex items-center gap-1.5 cursor-pointer border border-purple-200/80 shadow-2xs hover:scale-105"
                                          title="Tách ao và chuyển sang các ao nuôi thương phẩm"
                                        >
                                          <Sparkles className="w-3.5 h-3.5 text-purple-600" /> Tách ao
                                        </button>
                                      )}

                                      {canManageCrop && (
                                        <button
                                          onClick={(e) => handleHarvest(e, crop)}
                                          className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-xl transition-colors text-xs font-bold flex items-center gap-1 cursor-pointer border border-emerald-200/60"
                                          title="Mở bảng thu hoạch và tổng kết vụ nuôi"
                                        >
                                          <CheckCircle2 className="w-3.5 h-3.5" /> Thu hoạch
                                        </button>
                                      )}
                                    </>
                                  )}
                                </div>

                                {canManageCrop && !crop.parentCropId && crop.status === 'ACTIVE' && (
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      onClick={() => openEditModal(crop)}
                                      className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition-colors cursor-pointer"
                                      title="Chỉnh sửa / Cập nhật mục tiêu"
                                    >
                                      <Edit2 className="w-4 h-4" />
                                    </button>
                                    <button
                                      onClick={(e) => handleDelete(e, crop)}
                                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
                                      title="Xóa vụ nuôi"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
        </>
      )}

      {/* Create / Edit Page View (Toàn màn hình, không dùng pop-up) */}
      {showModal && (
        <div className="w-full space-y-4 animate-in fade-in duration-200 pb-12">
          <div id="crop-page-top" className="h-0 w-0 pointer-events-none opacity-0" />
          {/* Top Breadcrumb & Back */}
          <div className="flex items-center justify-between pb-3 border-b border-slate-200">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={closeCropFormModal}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold shadow-2xs hover:border-slate-300 transition-all cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4 text-slate-500" /> {returnToCycleId ? 'Quay lại chi tiết vụ nuôi' : 'Quay lại Quản lý Vụ Nuôi'}
              </button>
              <div className="h-4 w-px bg-slate-200" />
              <span className="text-xs font-semibold text-slate-400">Quản lý vụ nuôi</span>
              <span className="text-xs text-slate-300">/</span>
              <span className="text-xs font-bold text-slate-700">
                {editingCropId ? 'Cập nhật vụ nuôi' : 'Tạo vụ nuôi mới'}
              </span>
            </div>
          </div>

          <div className="bg-white rounded-3xl w-full shadow-sm overflow-hidden border border-slate-200/80 flex flex-col relative">

            {/* ── Header ─────────────────────────────────────────── */}
            {(() => {
              const model = farms.find(f => f.id === formData.farmId)?.farmingModel;
              const isTraditional = model === 'TRADITIONAL';
              const gradientClass = 'from-blue-600 via-indigo-600 to-cyan-500';
              return (
                <>
                  <div className={`h-1.5 bg-gradient-to-r ${gradientClass}`} />
                  <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-white flex-shrink-0">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 shadow-blue-500/20 text-white flex items-center justify-center shadow-md flex-shrink-0">
                        {isTraditional ? <Sparkles className="w-5 h-5" /> : <Target className="w-5 h-5" />}
                      </div>
                      <div>
                        <h3 className="text-base sm:text-lg font-black text-slate-800 tracking-tight leading-snug">
                          {editingCropId ? 'Cập Nhật Vụ Nuôi' : 'Tạo Vụ Nuôi Mới'}
                        </h3>
                        {model && (
                          <div className="flex items-center gap-1.5 mt-1">
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200/80">
                              {isTraditional ? <Sparkles className="w-3.5 h-3.5 text-blue-600" /> : <Target className="w-3.5 h-3.5 text-blue-600" />}
                              {isTraditional ? 'Mô Hình Truyền Thống' : 'Mô Hình Công Nghệ Cao'}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={closeCropFormModal}
                      className="px-3.5 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl transition-all text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs hover:scale-105"
                      title="Quay lại"
                    >
                      <ArrowLeft className="w-4 h-4 text-slate-500" /> Quay lại
                    </button>
                  </div>
                </>
              );
            })()}

            {/* ── Form Body (Spacious Perfectly Symmetrical 2-Column Grid) ──────── */}
            <form id="cropForm" onSubmit={handleSubmit} className="p-4 sm:p-6 bg-slate-50/40">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">

                {/* ── CỘT TRÁI: Vị trí ao & Thả giống ────── */}
                <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-2xs space-y-3 flex flex-col justify-between">
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                      <FileText className="w-4.5 h-4.5 text-blue-600" />
                      <h4 className="text-sm font-bold text-slate-800 uppercase tracking-wide">
                        Vị Trí Ao & Thả Giống
                      </h4>
                    </div>

                    {/* Hàng 1: Trang trại & Ao nuôi */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                          <Building2 className="w-4 h-4 text-slate-400" />
                          Trang trại <span className="text-red-500">*</span>
                        </label>
                        <div className="relative">
                          <select
                            disabled={!!editingCropId}
                            value={formData.farmId}
                            onChange={(e) => {
                              const newFarmId = e.target.value;
                              const relatedPonds = ponds.filter(p => p.farmId === newFarmId);
                              const selectedFarm = farms.find(f => f.id === newFarmId);
                              const isHighTech = selectedFarm?.farmingModel === 'HIGH_TECH';
                              setFormData({
                                ...formData,
                                farmId: newFarmId,
                                pondId: relatedPonds.length > 0 ? relatedPonds[0].id : '',
                                stage: isHighTech ? 'NURSERY' : (selectedFarm?.farmingModel === 'TRADITIONAL' ? 'COMMERCIAL' : formData.stage),
                                expectedTransferDate: isHighTech && !formData.expectedTransferDate
                                  ? (formData.startDate ? addDaysToDateString(formData.startDate, 25) : '')
                                  : formData.expectedTransferDate,
                              });
                            }}
                            className="w-full bg-slate-50/70 hover:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:bg-white focus:border-blue-500 appearance-none transition-all cursor-pointer pr-8 disabled:opacity-60"
                          >
                            <option value="" disabled>-- Chọn trang trại --</option>
                            {farms.map((f) => (
                              <option key={f.id} value={f.id}>{f.name}</option>
                            ))}
                          </select>
                          <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>
                        {formErrors.farmId && (
                          <p className="text-xs text-red-600 font-medium mt-1">{formErrors.farmId}</p>
                        )}
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                            <Waves className="w-4 h-4 text-slate-400" />
                            Ao nuôi <span className="text-red-500">*</span>
                          </label>
                          {selectedPond?.areaSize && (
                            <span className="text-xs font-bold text-blue-600">
                              {selectedPond.areaSize.toLocaleString('vi-VN')} m²
                            </span>
                          )}
                        </div>
                        <div className="relative">
                          <select
                            disabled={!!editingCropId || !formData.farmId}
                            value={formData.pondId}
                            onChange={(e) => setFormData({ ...formData, pondId: e.target.value })}
                            className="w-full bg-slate-50/70 hover:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:bg-white focus:border-blue-500 appearance-none transition-all cursor-pointer pr-8 disabled:opacity-60"
                          >
                            <option value="" disabled>-- Chọn ao nuôi --</option>
                            {formPondsList.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} {p.areaSize ? `(${p.areaSize.toLocaleString('vi-VN')} m²)` : ''}
                              </option>
                            ))}
                          </select>
                          <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>
                        {formErrors.pondId && (
                          <p className="text-xs text-red-600 font-medium mt-1">{formErrors.pondId}</p>
                        )}
                      </div>
                    </div>

                    {/* Hàng 2: Giai đoạn nuôi */}
                    {(() => {
                      const currentFarm = farms.find(f => f.id === formData.farmId);
                      const isHighTech = currentFarm?.farmingModel === 'HIGH_TECH';
                      const isTraditional = currentFarm?.farmingModel === 'TRADITIONAL';

                      if (isTraditional) return null;

                      return (
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1.5">
                            Giai đoạn nuôi <span className="text-red-500">*</span>
                          </label>

                          <div className="grid grid-cols-2 gap-2.5 p-1.5 bg-slate-100/80 rounded-xl border border-slate-200/80">
                            <button
                              type="button"
                              onClick={() => {
                                setFormData((prev) => ({
                                  ...prev,
                                  stage: 'NURSERY',
                                  expectedTransferDate: prev.expectedTransferDate || (prev.startDate ? addDaysToDateString(prev.startDate, 25) : ''),
                                }));
                              }}
                              className={`py-2.5 px-3 rounded-lg text-sm font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                                formData.stage === 'NURSERY'
                                  ? 'bg-purple-600 text-white shadow-sm'
                                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                              }`}
                            >
                              <span>🌱</span> Ương Dưỡng
                            </button>

                            <button
                              type="button"
                              disabled={isHighTech && !editingCropId}
                              onClick={() => {
                                if (isHighTech && !editingCropId) return;
                                setFormData((prev) => ({
                                  ...prev,
                                  stage: 'COMMERCIAL',
                                  expectedHarvestDate: prev.expectedHarvestDate || (prev.startDate ? addDaysToDateString(prev.startDate, 95) : ''),
                                }));
                              }}
                              title={
                                isHighTech && !editingCropId
                                  ? 'Mô hình công nghệ cao bắt buộc phải bắt đầu từ ao ương dưỡng'
                                  : ''
                              }
                              className={`py-2.5 px-3 rounded-lg text-sm font-bold transition-all flex items-center justify-center gap-1.5 ${
                                isHighTech && !editingCropId
                                  ? 'opacity-40 cursor-not-allowed bg-slate-200/50 text-slate-400'
                                  : formData.stage === 'COMMERCIAL'
                                  ? 'bg-blue-600 text-white shadow-sm cursor-pointer'
                                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70 cursor-pointer'
                              }`}
                            >
                              <span>🦐</span> Thương Phẩm
                            </button>
                          </div>

                          {formErrors.stage && (
                            <p className="text-xs text-red-600 font-medium mt-1">{formErrors.stage}</p>
                          )}
                        </div>
                      );
                    })()}

                    {/* Hàng 3: Ngày thả giống & Trạng thái */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                          <Calendar className="w-4 h-4 text-slate-400" />
                          Ngày thả giống <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="date"
                          value={formData.startDate}
                          onChange={(e) => handleStartDateChange(e.target.value)}
                          className="w-full bg-slate-50/70 hover:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:bg-white focus:border-blue-500"
                        />
                        {formErrors.startDate && (
                          <p className="text-xs text-red-600 font-medium mt-1">{formErrors.startDate}</p>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-slate-400" />
                          Trạng thái <span className="text-red-500">*</span>
                        </label>
                        <div className="relative">
                          <select
                            value={formData.status}
                            onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                            className="w-full bg-slate-50/70 hover:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:bg-white focus:border-blue-500 appearance-none pr-8 cursor-pointer"
                          >
                            <option value="ACTIVE">Đang nuôi</option>
                            <option value="HARVESTED">Đã thu hoạch</option>
                            <option value="FAILED">Thất thu</option>
                          </select>
                          <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>
                      </div>
                    </div>

                    {/* Hàng 4: Số lượng giống thả & Mật độ thả */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-end">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                          <Users className="w-4 h-4 text-slate-400" />
                          Số giống thả (con) <span className="text-red-500">*</span>
                        </label>
                        <div className="relative">
                          <input
                            type="number"
                            min="1"
                            step="1"
                            placeholder="100000"
                            value={formData.initialShrimpCount}
                            onChange={(e) => handleInitialShrimpCountChange(e.target.value)}
                            className={`w-full bg-slate-50/70 hover:bg-white border rounded-xl px-3.5 py-2.5 text-sm font-bold text-slate-800 outline-none pr-12 ${formErrors.initialShrimpCount
                                ? 'border-red-400 focus:border-red-500'
                                : 'border-slate-200 focus:bg-white focus:border-blue-500'
                              }`}
                          />
                          <span className="text-xs font-bold text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                            con
                          </span>
                        </div>
                        {formErrors.initialShrimpCount && (
                          <p className="text-xs text-red-600 font-medium mt-1">{formErrors.initialShrimpCount}</p>
                        )}
                      </div>

                      {/* Mật độ thả */}
                      <div className={`p-2.5 rounded-xl border ${densityAssessment.boxBg} ${densityAssessment.borderColor} flex flex-col justify-between h-[58px]`}>
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-600 flex items-center gap-1">
                            <Gauge className="w-3.5 h-3.5 text-slate-400" /> Mật độ:
                          </span>
                          <span className={`px-2 py-0.5 rounded font-bold text-[11px] border ${densityAssessment.badgeBg}`}>
                            {densityAssessment.level === 'SAFE' && 'Tối ưu'}
                            {densityAssessment.level === 'WARNING' && 'Cảnh báo'}
                            {densityAssessment.level === 'DANGER' && 'Báo động'}
                            {densityAssessment.level === 'LOW' && 'Mật độ thấp'}
                            {densityAssessment.level === 'NONE' && '--'}
                          </span>
                        </div>
                        <div className="flex items-baseline justify-between">
                          <span className="text-sm font-black text-slate-800">
                            {densityAssessment.densityFormatted} <span className="text-xs font-normal text-slate-500">con/m²</span>
                          </span>
                          <div className="w-20 h-1.5 rounded-full overflow-hidden bg-slate-200 flex gap-0.5">
                            <div className={`h-full flex-1 ${densityAssessment.level === 'LOW' ? 'bg-sky-500' : 'bg-slate-200'}`} />
                            <div className={`h-full flex-1 ${densityAssessment.level === 'SAFE' ? 'bg-emerald-500' : 'bg-slate-200'}`} />
                            <div className={`h-full flex-1 ${densityAssessment.level === 'WARNING' ? 'bg-amber-500' : 'bg-slate-200'}`} />
                            <div className={`h-full flex-1 ${densityAssessment.level === 'DANGER' ? 'bg-rose-500' : 'bg-slate-200'}`} />
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Hàng 5: Giá tiền tôm giống kết nối thị trường Tép Bạc */}
                    <div className="pt-0.5">
                      <div className="rounded-xl border border-blue-100 bg-gradient-to-br from-blue-50/80 to-indigo-50/40 p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-blue-900 flex items-center gap-1.5">
                            <Tag className="w-3.5 h-3.5 text-blue-600" />
                            Giá giống thị trường:
                          </span>
                          <a
                            href={marketSeedPrice?.sourceUrl || 'https://tepbac.com/gia-thuy-san/giong-tom-the-chan-trang-p10'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[11px] font-bold text-blue-600 hover:text-blue-800 hover:underline flex items-center gap-1 bg-white px-2 py-0.5 rounded-md border border-blue-200 shadow-2xs"
                            title="Bấm để xem trực tiếp tại tepbac.com"
                          >
                            <span>Tép Bạc: {marketSeedPrice?.price || 70} đ/con</span>
                            <ExternalLink className="w-3 h-3 text-blue-500" />
                          </a>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              Đơn giá con giống (đ/con)
                            </label>
                            <div className="relative">
                              <input
                                type="number"
                                min="1"
                                step="1"
                                value={formData.seedUnitPrice}
                                onChange={(e) => setFormData({ ...formData, seedUnitPrice: e.target.value })}
                                className="w-full bg-white border border-slate-200 rounded-lg px-3 text-xs font-bold text-slate-800 outline-none focus:border-blue-500 pr-12 h-[34px]"
                              />
                              <span className="text-[11px] font-bold text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
                                đ/con
                              </span>
                            </div>
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              Tổng tiền tôm giống
                            </label>
                            <div className="w-full bg-white border border-blue-200/90 rounded-lg px-3 text-xs font-black text-blue-700 flex items-center justify-between h-[34px] shadow-2xs">
                              <span className="truncate">
                                {formatVND(
                                  (parseFloat(formData.seedUnitPrice) || 70) *
                                    (parseInt(formData.initialShrimpCount, 10) || 0),
                                )}
                              </span>
                              <span className="text-[11px] font-bold text-blue-500 ml-1">
                                VNĐ
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-[10.5px] text-slate-500 pt-0.5">
                          <span>
                            {(parseInt(formData.initialShrimpCount, 10) || 0).toLocaleString()} con ×{' '}
                            {(parseFloat(formData.seedUnitPrice) || 70).toLocaleString()} đ
                          </span>
                          {marketSeedPrice &&
                            parseFloat(formData.seedUnitPrice) !== marketSeedPrice.price && (
                              <button
                                type="button"
                                onClick={() =>
                                  setFormData({
                                    ...formData,
                                    seedUnitPrice: marketSeedPrice.price.toString(),
                                  })
                                }
                                className="text-[10.5px] text-blue-600 hover:text-blue-800 underline font-semibold cursor-pointer"
                              >
                                Đặt lại giá Tép Bạc ({marketSeedPrice.price} đ)
                              </button>
                            )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* ── CỘT PHẢI: Chỉ tiêu kỹ thuật & Dự báo ────── */}
                <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-2xs space-y-3 flex flex-col justify-between">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
                      <div className="flex items-center gap-2">
                        <TrendingUp className={`w-4.5 h-4.5 ${formData.stage === 'NURSERY' ? 'text-purple-600' : 'text-emerald-600'}`} />
                        <div>
                          <h4 className="text-sm font-bold text-slate-800 uppercase tracking-wide">
                            Chỉ Tiêu & Dự Báo Kỹ Thuật Toàn Vụ
                          </h4>
                          <p className="text-[11px] text-slate-400 font-medium">
                            Mục tiêu cho cả chu kỳ vụ nuôi (đối chiếu khi thu hoạch hết các ao)
                          </p>
                        </div>
                      </div>
                      <span className="text-[10.5px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200" title="Chỉ tiêu tính tự động cho vụ nuôi hoàn hảo với FCR = 1.1">
                        Chuẩn vụ hoàn hảo (FCR 1.1)
                      </span>
                    </div>

                    {/* Hàng 1: Kích cỡ mục tiêu & Tỷ lệ sống */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                            <Scale className="w-4 h-4 text-slate-400" />
                            Kích cỡ mục tiêu
                          </label>
                          {targetAvgWeightG && (
                            <span className="text-xs font-bold text-emerald-600">
                              ~{targetAvgWeightG} g/con
                            </span>
                          )}
                        </div>
                        <div className="relative">
                          <input
                            type="number"
                            step="0.1"
                            min="0.1"
                            placeholder="30"
                            value={formData.targetHarvestSize}
                            onChange={(e) => handleTargetSizeChange(e.target.value)}
                            className="w-full bg-slate-50/70 hover:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-bold text-slate-800 outline-none focus:bg-white focus:border-blue-500 pr-14"
                          />
                          <span className="text-xs font-bold text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                            con/kg
                          </span>
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                            <Activity className="w-4 h-4 text-slate-400" />
                            Tỷ lệ sống mục tiêu
                          </label>
                          <span className="text-xs font-bold text-emerald-600">
                            ~{estimatedHarvestCount.toLocaleString('vi-VN')} con
                          </span>
                        </div>
                        <div className="relative">
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="0.5"
                            placeholder="85"
                            value={formData.targetSurvivalRate}
                            onChange={(e) => handleTargetSurvivalRateChange(e.target.value)}
                            className="w-full bg-slate-50/70 hover:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-bold text-slate-800 outline-none focus:bg-white focus:border-blue-500 pr-9"
                          />
                          <span className="text-xs font-bold text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                            %
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Hàng 2: Tổng thức ăn & Ngày kết thúc giai đoạn (Đồng nhất vị trí 100%) */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                            <Utensils className="w-4 h-4 text-slate-400" />
                            Tổng thức ăn (kg)
                          </label>
                          {fcrRating && (
                            <span className={`px-2 py-0.5 text-[11px] rounded-md font-bold border ${fcrRating.color}`}>
                              FCR ~{estimatedFCR}
                            </span>
                          )}
                        </div>
                        <div className="relative">
                          <input
                            type="number"
                            step="1"
                            min="0"
                            placeholder="3117"
                            value={formData.targetTotalFeedKg}
                            onChange={(e) => setFormData({ ...formData, targetTotalFeedKg: e.target.value })}
                            className="w-full bg-slate-50/70 hover:bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-bold text-slate-800 outline-none focus:bg-white focus:border-blue-500 pr-10"
                          />
                          <span className="text-xs font-bold text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                            kg
                          </span>
                        </div>
                        {parseFloat(formData.initialShrimpCount) > 0 && (
                          <div className="flex items-center justify-between text-[10.5px] text-slate-500 mt-1">
                            <span className="text-emerald-700 font-semibold">Tự động tính: FCR = 1.1</span>
                            {estimatedFCR && estimatedFCR !== '1.10' && (
                              <button
                                type="button"
                                onClick={() => {
                                  const targets = calculatePerfectTargets(formData.initialShrimpCount);
                                  if (targets.feedKg > 0) {
                                    setFormData((prev) => ({ ...prev, targetTotalFeedKg: targets.feedKg.toString() }));
                                  }
                                }}
                                className="text-blue-600 hover:text-blue-800 underline font-semibold cursor-pointer"
                              >
                                Đặt lại FCR 1.1 ({calculatePerfectTargets(formData.initialShrimpCount).feedKg.toLocaleString('vi-VN')} kg)
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                          <Calendar className="w-4 h-4 text-slate-400" />
                          {formData.stage === 'NURSERY' ? 'Ngày dự tính tách ao' : 'Ngày thu hoạch dự kiến'} <span className="text-red-500">*</span>
                        </label>
                        {formData.stage === 'NURSERY' ? (
                          <input
                            type="date"
                            value={formData.expectedTransferDate}
                            onChange={(e) => setFormData((prev) => ({ ...prev, expectedTransferDate: e.target.value }))}
                            className={`w-full bg-slate-50/70 hover:bg-white border rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:bg-white ${formErrors.expectedTransferDate
                                ? 'border-red-400 focus:border-red-500'
                                : 'border-slate-200 focus:border-purple-500'
                              }`}
                          />
                        ) : (
                          <input
                            type="date"
                            value={formData.expectedHarvestDate}
                            onChange={(e) => handleHarvestDateChange(e.target.value)}
                            className={`w-full bg-slate-50/70 hover:bg-white border rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:bg-white ${formErrors.expectedHarvestDate
                                ? 'border-red-400 focus:border-red-500'
                                : 'border-slate-200 focus:border-blue-500'
                              }`}
                          />
                        )}
                        {formData.stage === 'NURSERY' && formErrors.expectedTransferDate && (
                          <p className="text-xs text-red-600 font-medium mt-1">{formErrors.expectedTransferDate}</p>
                        )}
                        {formData.stage === 'COMMERCIAL' && formErrors.expectedHarvestDate && (
                          <p className="text-xs text-red-600 font-medium mt-1">{formErrors.expectedHarvestDate}</p>
                        )}
                      </div>
                    </div>

                    {/* Hàng 3: Chu kỳ (DOC) & Sinh khối */}
                    <div className="grid grid-cols-2 gap-3.5 p-3 bg-slate-50/80 rounded-xl border border-slate-200/80 text-sm">
                      <div>
                        <span className="text-xs text-slate-400 block font-medium">
                          {formData.stage === 'NURSERY' ? 'Chu kỳ ương (DOC)' : 'Chu kỳ nuôi (DOC)'}
                        </span>
                        <span className={`font-bold flex items-center gap-1.5 text-sm mt-0.5 ${formData.stage === 'NURSERY' ? 'text-purple-700' : 'text-blue-700'}`}>
                          <CalendarDays className="w-4 h-4" />
                          {formData.stage === 'NURSERY'
                            ? (calculatedTransferDays > 0 ? `${calculatedTransferDays} ngày` : '--')
                            : (calculatedDurationDays > 0 ? `${calculatedDurationDays} ngày` : '--')}
                        </span>
                      </div>
                      <div>
                        <span className="text-xs text-slate-400 block font-medium">
                          Sinh khối mục tiêu toàn vụ
                        </span>
                        <span className="font-bold text-slate-800 text-sm mt-0.5 block">
                          {estimatedBiomassKg >= 1000 ? `~${(estimatedBiomassKg / 1000).toFixed(2)} tấn` : `~${estimatedBiomassKg.toLocaleString('vi-VN')} kg`}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Hàng 4: Live Executive Summary Ribbon */}
                  <div className="pt-3 border-t border-slate-100 grid grid-cols-3 gap-3 text-center">
                    <div className="bg-blue-50/80 p-2.5 rounded-xl border border-blue-100">
                      <span className="text-xs text-slate-500 block font-medium">Ước tính thu</span>
                      <span className="font-black text-blue-800 text-sm">~{estimatedHarvestCount.toLocaleString('vi-VN')}</span>
                    </div>
                    <div className="bg-emerald-50/80 p-2.5 rounded-xl border border-emerald-100">
                      <span className="text-xs text-slate-500 block font-medium">Sản lượng</span>
                      <span className="font-black text-emerald-800 text-sm">
                        {estimatedBiomassKg >= 1000 ? `${(estimatedBiomassKg / 1000).toFixed(1)} tấn` : `${estimatedBiomassKg} kg`}
                      </span>
                    </div>
                    <div className="bg-indigo-50/80 p-2.5 rounded-xl border border-indigo-100">
                      <span className="text-xs text-slate-500 block font-medium">FCR mục tiêu</span>
                      <span className="font-black text-indigo-800 text-sm">{estimatedFCR ? `~${estimatedFCR}` : '--'}</span>
                    </div>
                  </div>
                </div>

              </div>
            </form>

            {/* ── Fixed Footer ────────────────────────────────────── */}
            {(() => {
              const submitGradient = densityAssessment.isBlocked
                ? 'bg-slate-300 cursor-not-allowed shadow-none'
                : 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 shadow-blue-500/20';
              return (
                <div className="px-7 py-4 border-t border-slate-100 flex items-center justify-end gap-3 bg-white flex-shrink-0">
                  <button
                    type="button"
                    onClick={closeCropFormModal}
                    disabled={saving}
                    className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-sm transition-colors cursor-pointer"
                  >
                    {returnToCycleId ? 'Quay lại chi tiết vụ nuôi' : 'Quay lại danh sách vụ nuôi'}
                  </button>
                  <button
                    type="submit"
                    form="cropForm"
                    disabled={saving || densityAssessment.isBlocked}
                    className={`px-6 py-2.5 text-white font-bold rounded-xl text-sm shadow-md transition-all flex items-center gap-2 cursor-pointer ${submitGradient}`}
                  >
                    {saving ? (
                      <>
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        Đang lưu...
                      </>
                    ) : (
                      <>
                        <Check className="w-4 h-4" />
                        {editingCropId ? 'Lưu Thay Đổi' : 'Tạo Vụ Nuôi Mới'}
                      </>
                    )}
                  </button>
                </div>
              );
            })()}

          </div>
        </div>
      )}

      {/* Modal Xác nhận Xóa Vụ Nuôi (thay thế hộp thoại localhost của trình duyệt) */}
      {cropToDelete && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={() => !isDeletingCrop && setCropToDelete(null)}
        >
          <div 
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl w-full max-w-md shadow-2xl overflow-hidden border border-slate-100 animate-in zoom-in-95 duration-200"
          >
            {/* Top Danger Bar */}
            <div className="h-1.5 bg-gradient-to-r from-rose-500 via-red-500 to-amber-500"></div>

            <div className="p-6">
              {/* Header with Danger Icon */}
              <div className="flex items-start justify-between mb-4">
                <div className="w-12 h-12 rounded-2xl bg-rose-50 border border-rose-100 flex items-center justify-center text-rose-600 shadow-inner">
                  <AlertTriangle className="w-6 h-6 animate-pulse" />
                </div>
                <button
                  type="button"
                  onClick={() => !isDeletingCrop && setCropToDelete(null)}
                  disabled={isDeletingCrop}
                  className="w-8 h-8 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-colors disabled:opacity-50 cursor-pointer"
                  title="Đóng"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Title & Info */}
              <h3 className="text-xl font-black text-slate-800 tracking-tight">
                Xác nhận xóa vụ nuôi?
              </h3>
              <p className="text-sm text-slate-500 mt-1">
                Vụ nuôi sẽ bị xóa hoàn toàn khỏi cơ sở dữ liệu hệ thống.
              </p>

              {/* Crop badge details */}
              <div className="mt-4 p-3.5 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-400">Ao nuôi:</span>
                  <span className="font-black text-slate-800">{cropToDelete.pond?.name || 'Không xác định'}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-400">Ngày bắt đầu:</span>
                  <span className="font-bold text-slate-700">
                    {cropToDelete.startDate ? new Date(cropToDelete.startDate).toLocaleDateString('vi-VN') : '--'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-400">Số lượng giống thả:</span>
                  <span className="font-bold text-blue-600">
                    {cropToDelete.initialShrimpCount ? `${cropToDelete.initialShrimpCount.toLocaleString()} con` : '--'}
                  </span>
                </div>
              </div>

              {/* Detailed Warning Box */}
              <div className="mt-4 p-4 rounded-2xl bg-rose-50/80 border border-rose-200/70 text-left space-y-2">
                <div className="flex items-center gap-2 text-rose-800 font-bold text-xs uppercase tracking-wider">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  Cảnh báo dữ liệu quan trọng
                </div>
                <p className="text-xs text-rose-900 leading-relaxed font-medium">
                  Hành động này sẽ làm <strong className="font-black text-rose-700 underline">MẤT TOÀN BỘ dữ liệu liên quan</strong> và không thể khôi phục:
                </p>
                <ul className="text-xs text-rose-800/90 list-disc list-inside space-y-1 font-medium pl-1">
                  <li>Toàn bộ nhật ký cho ăn hàng ngày & chi phí thức ăn</li>
                  <li>Dữ liệu đo đạc chỉ số môi trường (pH, Oxy, kiềm, khí độc...)</li>
                  <li>Lịch sử tăng trưởng và theo dõi kích thước tôm</li>
                  <li>Dữ liệu thu hoạch và phân tích lợi nhuận vụ (nếu có)</li>
                </ul>
                <p className="text-[11px] font-bold text-rose-600 pt-1 border-t border-rose-200/60">
                  ⚠️ Thao tác này không thể hoàn tác sau khi xác nhận!
                </p>
              </div>

              {/* Action Buttons */}
              <div className="mt-6 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setCropToDelete(null)}
                  disabled={isDeletingCrop}
                  className="flex-1 px-4 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-sm rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                >
                  Hủy bỏ
                </button>
                <button
                  type="button"
                  onClick={confirmDeleteCrop}
                  disabled={isDeletingCrop}
                  className="flex-1 px-4 py-3 bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-700 hover:to-red-700 text-white font-bold text-sm rounded-xl shadow-lg shadow-rose-500/25 hover:shadow-rose-500/40 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {isDeletingCrop ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Đang xóa...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-4 h-4" />
                      <span>Xác nhận xóa</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function CropComparisonPanel({ crops, pondName, onOpen }: { crops: Crop[]; pondName: string; onOpen: (crop: Crop) => void }) {
  if (crops.length < 2) {
    return <div className="rounded-3xl border border-dashed border-indigo-200 bg-indigo-50/40 p-5 text-center">
      <p className="text-sm font-black text-indigo-900">So sánh lịch sử {pondName}</p>
      <p className="mt-1 text-xs text-indigo-600">Cần ít nhất hai vụ đã thu hoạch để hệ thống đối chiếu hiệu quả.</p>
    </div>;
  }

  const analysis = analyzeCropHistory(crops);
  const metricBadges: Record<HistoryMetricKey, string> = {
    profit: 'Lợi nhuận cao nhất',
    fcr: 'FCR tốt nhất',
    survival: 'Tỷ lệ sống cao nhất',
    harvest: 'Sản lượng cao nhất',
  };
  const rows: Array<{ label: string; metric?: HistoryMetricKey; value: (crop: Crop) => string }> = [
    { label: 'Thời gian nuôi', value: (crop: Crop) => crop.actualHarvestDate ? `${Math.max(1, Math.round((new Date(crop.actualHarvestDate).getTime() - new Date(crop.startDate).getTime()) / 86_400_000))} ngày` : '--' },
    { label: 'Sản lượng', metric: 'harvest', value: (crop: Crop) => crop.actualHarvestKg ? `${crop.actualHarvestKg.toLocaleString('vi-VN')} kg` : '--' },
    { label: 'Tỷ lệ sống', metric: 'survival', value: (crop: Crop) => crop.actualHarvestSurvivalRate !== null && crop.actualHarvestSurvivalRate !== undefined ? `${crop.actualHarvestSurvivalRate}%` : '--' },
    { label: 'FCR', metric: 'fcr', value: (crop: Crop) => crop.actualHarvestFcr !== null && crop.actualHarvestFcr !== undefined ? crop.actualHarvestFcr.toFixed(2) : '--' },
    { label: 'Doanh thu', value: (crop: Crop) => `${formatVND(crop.actualHarvestRevenue || 0)} đ` },
    { label: 'Lợi nhuận', metric: 'profit', value: (crop: Crop) => `${formatVND(crop.actualHarvestProfit || 0)} đ` },
  ];

  const bestCrop = analysis.overallBestIds.length === 1
    ? crops.find((crop) => crop.id === analysis.overallBestIds[0])
    : null;
  const bestMetricCount = bestCrop
    ? Object.values(analysis.winners).filter((ids) => ids.includes(bestCrop.id)).length
    : 0;

  return <section className="overflow-hidden rounded-3xl border border-indigo-100 bg-white shadow-sm">
    <div className="flex flex-col gap-2 border-b border-indigo-100 bg-indigo-50/50 p-5 sm:flex-row sm:items-center sm:justify-between">
      <div><h3 className="text-base font-black text-slate-900">So sánh các vụ gần nhất · {pondName}</h3><p className="mt-1 text-xs text-slate-500">Ba vụ gần nhất của ao được đối chiếu xuyên suốt các kỳ để nhận biết xu hướng hiệu quả.</p></div>
      <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-indigo-600">{crops.length} vụ được so sánh</span>
    </div>
    <div className="grid gap-3 border-b border-indigo-100 bg-gradient-to-r from-indigo-50/70 to-cyan-50/60 p-5 lg:grid-cols-[minmax(0,1fr)_auto]">
      <div>
        <div className="flex items-center gap-2 text-sm font-black text-indigo-950"><Sparkles className="h-4 w-4 text-indigo-600" /> Phân tích hiệu quả thông minh</div>
        {bestCrop ? (
          <p className="mt-2 text-sm text-slate-700">
            <span className="font-black text-indigo-700">Vụ {new Date(bestCrop.actualHarvestDate || bestCrop.startDate).toLocaleDateString('vi-VN')}</span> có hiệu quả tổng thể tốt nhất, đạt {analysis.scores[bestCrop.id]}/100 điểm và dẫn đầu {bestMetricCount}/4 chỉ số chính.
          </p>
        ) : (
          <p className="mt-2 text-sm text-slate-700">Các vụ đang đồng hạng hiệu quả tổng thể; xem huy hiệu từng chỉ số để lựa chọn theo mục tiêu quản lý.</p>
        )}
        <div className="mt-3 space-y-1.5">
          {analysis.insights.length > 0 ? analysis.insights.map((insight) => <p key={insight} className="text-xs font-medium text-slate-600">• {insight}</p>) : <p className="text-xs text-slate-500">Các chỉ số của vụ gần nhất chưa có thay đổi đáng kể so với vụ trước.</p>}
        </div>
      </div>
      <div className="rounded-2xl border border-white bg-white/80 px-4 py-3 text-[11px] text-slate-500 shadow-sm">
        <p className="font-black uppercase tracking-wider text-slate-700">Quy tắc chấm điểm</p>
        <p className="mt-1">Lợi nhuận 40% · FCR 25%</p>
        <p>Tỷ lệ sống 20% · Sản lượng 15%</p>
        <p className="mt-1 text-slate-400">Dữ liệu thiếu không được suy đoán.</p>
      </div>
    </div>
    <div className="overflow-x-auto p-5">
      <table className="w-full min-w-[700px] text-left text-xs">
        <thead><tr className="border-b border-slate-100 text-slate-400"><th className="pb-3 uppercase tracking-wider">Chỉ số</th>{crops.map((crop, index) => <th key={crop.id} className="pb-3"><button type="button" onClick={() => onOpen(crop)} className="text-left font-black text-blue-600 hover:underline">{index === 0 ? 'Vụ gần nhất' : `Trước đó ${index}`} · {new Date(crop.actualHarvestDate || crop.startDate).toLocaleDateString('vi-VN')}</button>{analysis.overallBestIds.includes(crop.id) && <span className="mt-1 block w-fit rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-black text-indigo-700">Hiệu quả tổng thể · {analysis.scores[crop.id]}/100</span>}</th>)}</tr></thead>
        <tbody>{rows.map((row) => <tr key={row.label} className="border-b border-slate-50 last:border-0"><td className="py-3 font-bold text-slate-500">{row.label}</td>{crops.map((crop) => <td key={crop.id} className={`py-3 font-bold ${row.label === 'Lợi nhuận' && (crop.actualHarvestProfit || 0) < 0 ? 'text-rose-600' : 'text-slate-800'}`}><span>{row.value(crop)}</span>{row.metric && analysis.winners[row.metric].includes(crop.id) && <span className="ml-2 inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[9px] font-black text-emerald-700">{metricBadges[row.metric]}</span>}</td>)}</tr>)}</tbody>
      </table>
    </div>
  </section>;
}
