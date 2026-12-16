import { useState, useEffect, useEffectEvent, useMemo } from 'react';
import { ChevronDown, Waves, AlertCircle, ArrowRight } from 'lucide-react';
import { pondService } from '../../services/pond.service';
import type { Crop } from '../../services/crop.service';
import { getErrorMessage } from '../../utils/errors';
import PondSizeDetail from './PondSizeDetail';
import GrowthHeaderTabs, { type GrowthTabType } from '../growth/GrowthHeaderTabs';
import { PondCropNote, PondStatusBadge } from '../growth/PondCropNote';
import LoadingMotion from '../../components/LoadingMotion';
import { useRealtimeRefresh } from '../../hooks/useRealtimeRefresh';

interface Farm {
  id: string;
  name: string;
}

interface Pond {
  id: string;
  name: string;
  farmId: string;
  areaSize?: number;
  depth?: number;
}

interface ShrimpSizeDashboardProps {
  viewOnly?: boolean;
  onNavigateTab?: (tab: GrowthTabType) => void;
  initialFarmId?: string;
  initialPondId?: string;
  onSelectFarm?: (farmId: string) => void;
  onSelectPond?: (pondId: string) => void;
}

export default function ShrimpSizeDashboard({
  viewOnly = false,
  onNavigateTab,
  initialFarmId,
  initialPondId,
  onSelectFarm,
  onSelectPond,
}: ShrimpSizeDashboardProps) {
  const [farms, setFarms] = useState<Farm[]>([]);
  const [allPonds, setAllPonds] = useState<Pond[]>([]);
  const [allCrops, setAllCrops] = useState<Crop[]>([]);
  const [selectedFarmId, setSelectedFarmId] = useState(initialFarmId || '');
  const [selectedPond, setSelectedPond] = useState<Pond | null>(null);

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ponds = useMemo(
    () => selectedFarmId ? allPonds.filter((p) => p.farmId === selectedFarmId) : [],
    [selectedFarmId, allPonds],
  );
  const activeCropByPond = useMemo(() => {
    const map = new Map<string, Crop>();
    for (const c of allCrops) {
      if (c.status === 'ACTIVE' && !map.has(c.pondId)) {
        map.set(c.pondId, c);
      }
    }
    return map;
  }, [allCrops]);

  const fetchOverview = async (silent?: unknown) => {
    try {
      if (silent !== true) setIsLoading(true);
      const overview = await pondService.getOverview();
      setFarms(overview.farms);
      setAllPonds(overview.ponds);
      setAllCrops(overview.crops || []);
      if (overview.farms.length > 0) {
        setSelectedFarmId((prev) => {
          if (initialFarmId && overview.farms.some((f) => f.id === initialFarmId)) {
            onSelectFarm?.(initialFarmId);
            return initialFarmId;
          }
          const chosen = prev || overview.farms[0].id;
          onSelectFarm?.(chosen);
          return chosen;
        });
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Lỗi tải danh sách trang trại'));
    } finally {
      setIsLoading(false);
    }
  };

  // Tải dữ liệu 1 lần khi mở màn hình
  const loadOnMount = useEffectEvent(() => {
    void fetchOverview();
  });
  useEffect(() => {
    loadOnMount();
  }, []);

  // Realtime: tự tải lại khi dữ liệu liên quan thay đổi trên server
  useRealtimeRefresh(['farms', 'ponds', 'crops', 'shrimp-size'], () => {
    void fetchOverview(true);
  });

  // Đồng bộ trang trại khi prop initialFarmId thay đổi
  const syncFarmFromProp = useEffectEvent((farmId: string) => {
    if (farmId !== selectedFarmId) {
      setSelectedFarmId(farmId);
      onSelectFarm?.(farmId);
    }
  });
  useEffect(() => {
    if (initialFarmId) syncFarmFromProp(initialFarmId);
  }, [initialFarmId]);

  useEffect(() => {
    if (initialPondId && ponds.length > 0) {
      const match = ponds.find((p) => p.id === initialPondId);
      if (match && selectedPond?.id !== match.id) {
        setSelectedPond(match);
      }
    }
  }, [initialPondId, ponds, selectedPond]);

  // If a pond is selected, render the detail view
  if (selectedPond) {
    return (
      <PondSizeDetail
        pond={selectedPond}
        availablePonds={ponds}
        onSelectPond={(pId) => {
          const match = ponds.find((p) => p.id === pId);
          if (match) setSelectedPond(match);
          onSelectPond?.(pId);
        }}
        viewOnly={viewOnly}
        onBack={() => {
          setSelectedPond(null);
          // Xóa ao đã chọn ở component cha, nếu không effect initialPondId sẽ mở lại ao ngay lập tức
          onSelectPond?.('');
        }}
        onNavigateTab={onNavigateTab}
      />
    );
  }

  if (isLoading && farms.length === 0) {
    return (
      <div className="w-full max-w-7xl mx-auto space-y-6 pb-10">
        <GrowthHeaderTabs
          activeTab="Theo dõi kích cỡ"
          onTabChange={onNavigateTab}
          title="Theo Dõi Kích Cỡ & Trọng Lượng Tôm"
          subtitle="Đánh giá tốc độ tăng trọng hàng ngày (ADG), trọng lượng trung bình (ABW) và phân hạng kích cỡ tôm"
        />
        <LoadingMotion
          mode="page"
          title="Đang tải dữ liệu Kích cỡ tôm..."
          subtitle="Hệ thống đang đồng bộ danh sách ao nuôi và mẫu kích cỡ từ trang trại..."
          icon={<Waves className="w-12 h-12 text-cyan-600" />}
          color="cyan"
        />
      </div>
    );
  }

  return (
    <div className="w-full max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300 pb-10">
      {/* Shared Header Navigation */}
      <GrowthHeaderTabs
        activeTab="Theo dõi kích cỡ"
        onTabChange={onNavigateTab}
        title="Theo Dõi Kích Cỡ & Trọng Lượng Tôm"
        subtitle="Đánh giá tốc độ tăng trọng hàng ngày (ADG), trọng lượng trung bình (ABW) và phân hạng kích cỡ tôm"
      />

      {error && (
        <div className="p-4 bg-red-50 text-red-700 rounded-2xl flex items-center gap-3 border border-red-100">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <p className="text-sm font-medium">{error}</p>
        </div>
      )}

      {/* Farm Selection & Quick Stats Banner */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
          <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-2">
            Chọn Trang Trại
          </label>
          <div className="relative">
            <select
              value={selectedFarmId}
              onChange={(e) => {
                const fId = e.target.value;
                setSelectedFarmId(fId);
                setSelectedPond(null);
                onSelectFarm?.(fId);
                onSelectPond?.('');
              }}
              className="w-full pl-4 pr-10 py-3 bg-slate-50 border border-slate-200 text-slate-800 rounded-xl focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 appearance-none font-semibold outline-none transition-all cursor-pointer text-sm"
            >
              <option value="">-- Chọn trang trại --</option>
              {farms.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
          </div>
        </div>

        <div className="bg-gradient-to-br from-indigo-50/70 to-blue-50/40 p-5 rounded-3xl border border-indigo-100 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-indigo-600/80 uppercase tracking-wider">Tổng số ao trong Farm</p>
            <p className="text-2xl font-black text-indigo-950 mt-1">{ponds.length} ao</p>
            <p className="text-xs text-indigo-700/70 mt-0.5">Sẵn sàng giám sát sinh trưởng</p>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
            <Waves className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-gradient-to-br from-emerald-50/70 to-teal-50/40 p-5 rounded-3xl border border-emerald-100 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-emerald-600/80 uppercase tracking-wider">Chu kỳ kiểm tra</p>
            <p className="text-2xl font-black text-emerald-950 mt-1">5 ngày / lần</p>
            <p className="text-xs text-emerald-700/70 mt-0.5">Bắt mẫu 5 mẻ chài chuẩn kỹ thuật</p>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-sm">
            <span className="font-black text-sm">5N</span>
          </div>
        </div>
      </div>

      {/* Ponds Grid */}
      {selectedFarmId && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-700 flex items-center gap-2 uppercase tracking-wider">
              <Waves className="w-4 h-4 text-blue-600" />
              Danh sách Ao Nuôi - Chọn ao để xem chi tiết & nhập mẫu
            </h2>
            <span className="text-xs font-medium text-slate-400">
              {ponds.length} ao sẵn có
            </span>
          </div>

          {isLoading ? (
            <LoadingMotion
              mode="card"
              title="Đang làm mới dữ liệu ao nuôi..."
              subtitle="Đang lấy dữ liệu kích cỡ và trọng lượng tôm mới nhất..."
              icon={<Waves className="w-10 h-10 text-cyan-600 animate-pulse" />}
              color="cyan"
            />
          ) : ponds.length === 0 ? (
            <div className="text-center p-12 bg-white border border-slate-200/80 rounded-3xl shadow-xs">
              <Waves className="w-12 h-12 text-slate-300 mx-auto mb-3" />
              <p className="text-slate-600 font-semibold">Chưa có ao nuôi nào trong trang trại này.</p>
              <p className="text-slate-400 text-sm mt-1">Hãy tạo ao trong mục Quản lý Ao/Vụ trước.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
              {ponds.map((pond) => {
                const activeCrop = activeCropByPond.get(pond.id);
                return (
                <button
                  key={pond.id}
                  onClick={() => {
                    setSelectedPond(pond);
                    onSelectPond?.(pond.id);
                  }}
                  className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs hover:border-blue-500 hover:shadow-md hover:-translate-y-0.5 transition-all text-left group flex flex-col justify-between relative overflow-hidden"
                >
                  <div className="flex items-start justify-between gap-2 mb-4">
                    <div className="w-11 h-11 rounded-2xl bg-blue-50 flex items-center justify-center text-blue-600 group-hover:bg-blue-600 group-hover:text-white transition-colors shadow-xs shrink-0">
                      <Waves className="w-5 h-5" />
                    </div>
                    <div className="flex flex-col items-end gap-1.5">
                      <PondStatusBadge activeCrop={activeCrop} />
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-400 group-hover:text-blue-600 transition-colors">
                        Chi tiết <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                      </span>
                    </div>
                  </div>

                  <div>
                    <h3 className="font-bold text-slate-800 text-base group-hover:text-blue-600 transition-colors">
                      {pond.name}
                    </h3>
                    <div className="flex items-center gap-3 mt-2 text-xs text-slate-500 font-medium">
                      <span>Diện tích: {pond.areaSize ? `${pond.areaSize.toLocaleString()} m²` : 'Chưa nhập'}</span>
                      {pond.depth && <span>Sâu: {pond.depth}m</span>}
                    </div>
                    <PondCropNote activeCrop={activeCrop} />
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                    <span className="text-slate-400 font-medium">Lấy mẫu kích cỡ</span>
                    <span className="text-blue-600 font-semibold bg-blue-50 px-2 py-0.5 rounded-md">
                      Mở bảng theo dõi
                    </span>
                  </div>
                </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
