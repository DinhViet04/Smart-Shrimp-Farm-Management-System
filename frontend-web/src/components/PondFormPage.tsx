import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Loader2,
  Plus,
  Save,
  Trash2,
  Waves,
} from 'lucide-react';
import { pondService } from '../services/pond.service';
import { getErrorMessage } from '../utils/errors';

interface PondFormPageProps {
  farms: any[];
  ponds: any[];
  editingPond?: any | null;
  initialFarmId?: string;
  lockFarm?: boolean;
  onBack: () => void;
  onSuccess: (
    message: string,
    createdPond?: { farmId: string; pondId: string; pondName: string },
  ) => void;
}

export default function PondFormPage({
  farms,
  ponds,
  editingPond,
  initialFarmId,
  lockFarm = false,
  onBack,
  onSuccess,
}: PondFormPageProps) {
  const isEditing = Boolean(editingPond?.id);
  const [farmId, setFarmId] = useState<string>(
    () => editingPond?.farmId || initialFarmId || (farms.length > 0 ? farms[0].id : ''),
  );
  const [editEntry, setEditEntry] = useState(() => ({
    name: editingPond?.name || '',
    areaSize: editingPond?.areaSize !== undefined ? String(editingPond.areaSize) : '',
    depth: editingPond?.depth !== undefined ? String(editingPond.depth) : '',
  }));
  const [pondEntries, setPondEntries] = useState<Array<{ name: string; areaSize: string; depth: string }>>([
    { name: '', areaSize: '', depth: '' },
  ]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const addPondEntry = () => {
    setPondEntries((prev) => {
      const last = prev[prev.length - 1];
      let nextName = '';
      if (last?.name) {
        const match = last.name.match(/^(.*?)(\d+)\s*$/);
        if (match) {
          nextName = `${match[1]}${Number(match[2]) + 1}`;
        }
      }
      return [
        ...prev,
        {
          name: nextName,
          areaSize: last?.areaSize || '',
          depth: last?.depth || '',
        },
      ];
    });
  };

  const removePondEntry = (index: number) => {
    setPondEntries((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : prev));
  };

  const updatePondEntry = (index: number, field: 'name' | 'areaSize' | 'depth', value: string) => {
    setPondEntries((prev) =>
      prev.map((item, i) => (i === index ? { ...item, [field]: value } : item)),
    );
  };

  const selectedFarm = useMemo(
    () => farms.find((f) => f.id === farmId) || null,
    [farms, farmId],
  );

  const usedFarmArea = useMemo(() => {
    if (!farmId) return 0;
    return ponds
      .filter((p) => p.farmId === farmId && p.id !== editingPond?.id)
      .reduce((sum, p) => sum + (Number(p.areaSize) || 0), 0);
  }, [ponds, farmId, editingPond?.id]);

  const pendingArea = useMemo(() => {
    if (isEditing) return Number(editEntry.areaSize) || 0;
    return pondEntries.reduce((sum, item) => sum + (Number(item.areaSize) || 0), 0);
  }, [isEditing, editEntry.areaSize, pondEntries]);

  const remainingFarmArea = selectedFarm
    ? Math.max(0, selectedFarm.area - usedFarmArea)
    : null;
  const isOverFarmArea = selectedFarm
    ? usedFarmArea + pendingArea > selectedFarm.area
    : false;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setError(null);

    try {
      setIsSubmitting(true);
      if (isEditing && editingPond?.id) {
        const data = {
          name: editEntry.name.trim(),
          areaSize: Number(editEntry.areaSize),
          depth: Number(editEntry.depth),
          farmId,
        };
        await pondService.update(editingPond.id, data);
        onSuccess('Cập nhật ao nuôi thành công!');
      } else if (pondEntries.length === 1) {
        const entry = pondEntries[0];
        const data = {
          name: entry.name.trim(),
          areaSize: Number(entry.areaSize),
          depth: Number(entry.depth),
          farmId,
        };
        const created = await pondService.create(data);
        onSuccess(
          'Thêm ao nuôi mới thành công!',
          created ? { farmId: data.farmId, pondId: created.id, pondName: data.name } : undefined,
        );
      } else {
        const created = await pondService.createBulk({
          farmId,
          ponds: pondEntries.map((entry) => ({
            name: entry.name.trim(),
            areaSize: Number(entry.areaSize),
            depth: Number(entry.depth),
          })),
        });
        const count = Array.isArray(created) ? created.length : pondEntries.length;
        onSuccess(`Đã thêm thành công ${count} ao nuôi mới!`);
      }
    } catch (err) {
      setError(getErrorMessage(err) || 'Không thể lưu ao nuôi. Vui lòng thử lại.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12 animate-in fade-in duration-300">
      {/* Header & Breadcrumb */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white/90 backdrop-blur-xl p-5 rounded-3xl shadow-sm border border-slate-200/80">
        <div className="flex items-center gap-3.5">
          <button
            type="button"
            onClick={onBack}
            disabled={isSubmitting}
            className="w-11 h-11 rounded-2xl border border-slate-200 bg-slate-50 hover:bg-blue-600 hover:text-white hover:border-blue-600 text-slate-600 flex items-center justify-center transition-all cursor-pointer disabled:opacity-50"
            title="Quay lại Quản lý Ao Nuôi"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-400">
              <span onClick={onBack} className="hover:text-blue-600 cursor-pointer transition-colors">
                Quản Lý Ao Nuôi
              </span>
              <span>/</span>
              <span className="text-blue-600 font-bold">
                {isEditing ? 'Cập nhật Ao Nuôi' : 'Thêm Ao Nuôi Mới'}
              </span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-slate-800 tracking-tight mt-0.5 flex items-center gap-2">
              <Waves className="w-6 h-6 text-blue-600" />
              <span>{isEditing ? 'Cập nhật Ao Nuôi' : 'Thêm Ao Nuôi Mới'}</span>
            </h2>
          </div>
        </div>

        <button
          type="button"
          onClick={onBack}
          disabled={isSubmitting}
          className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl border border-slate-200 transition-colors self-start sm:self-auto cursor-pointer disabled:opacity-50"
        >
          Quay lại danh sách
        </button>
      </div>

      {error && (
        <div className="bg-red-50 text-red-700 p-4 rounded-2xl text-sm font-semibold border border-red-200 flex items-start gap-3 shadow-xs">
          <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5 text-red-500" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Card 1: Thông tin Trang trại */}
        <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm p-6 space-y-4">
          {lockFarm && selectedFarm ? (
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center flex-shrink-0">
                  <Building2 className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Trang trại</p>
                  <p className="text-base font-black text-slate-800">{selectedFarm.name}</p>
                </div>
              </div>
              {selectedFarm.address && (
                <span className="text-xs font-medium text-slate-500 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200/70">
                  {selectedFarm.address}
                </span>
              )}
            </div>
          ) : (
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-1.5">
                Chọn Trang trại <span className="text-red-500">*</span>
              </label>
              <select
                required
                value={farmId}
                onChange={(e) => setFarmId(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition-all font-medium"
              >
                <option value="" disabled>-- Chọn trang trại --</option>
                {farms.map((f) => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </select>
              {farms.length === 0 && (
                <p className="text-xs text-amber-600 mt-1.5 font-medium">
                  Bạn chưa có trang trại nào, vui lòng tạo trang trại trước.
                </p>
              )}
            </div>
          )}

          {selectedFarm && (
            <div className={`px-4 py-3 rounded-2xl text-xs font-semibold flex flex-wrap items-center justify-between gap-3 border ${
              isOverFarmArea
                ? 'bg-rose-50 text-rose-700 border-rose-200'
                : 'bg-slate-50 text-slate-600 border-slate-200/70'
            }`}>
              <div className="flex flex-wrap items-center gap-4">
                <span>Tổng diện tích trại: <strong className="text-slate-900">{selectedFarm.area.toLocaleString('vi-VN')} m²</strong></span>
                <span>Đã dùng: <strong className="text-slate-900">{usedFarmArea.toLocaleString('vi-VN')} m²</strong></span>
                <span>Còn lại: <strong className={isOverFarmArea ? 'text-rose-700' : 'text-blue-700'}>{remainingFarmArea?.toLocaleString('vi-VN')} m²</strong></span>
              </div>
              {pendingArea > 0 && (
                <span>Đang nhập: <strong>{pendingArea.toLocaleString('vi-VN')} m²</strong></span>
              )}
            </div>
          )}

          {isOverFarmArea && (
            <p className="text-xs text-rose-600 font-semibold flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>Tổng diện tích các ao vượt quá diện tích trang trại.</span>
            </p>
          )}
        </div>

        {/* Card 2: Thông tin ao nuôi */}
        <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-base font-bold text-slate-800">
                {isEditing ? 'Thông tin ao nuôi' : 'Danh sách ao nuôi cần tạo'}
              </h3>
              {!isEditing && (
                <p className="text-xs text-slate-500 mt-0.5">
                  Nhập thông tin ao và bấm nút + để thêm nhiều ao cùng lúc ({pondEntries.length}/50 ao)
                </p>
              )}
            </div>
            {!isEditing && pondEntries.length > 1 && (
              <span className="px-3 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-xs font-bold">
                {pondEntries.length} ao
              </span>
            )}
          </div>

          {isEditing ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1.5">
                  Tên ao <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="VD: Ao số 1"
                  value={editEntry.name}
                  onChange={(e) => setEditEntry({ ...editEntry, name: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition-all font-medium"
                />
              </div>
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1.5">
                  Diện tích (m²) <span className="text-red-500">*</span>
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  required
                  placeholder="VD: 1500"
                  value={editEntry.areaSize}
                  onChange={(e) => setEditEntry({ ...editEntry, areaSize: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition-all font-medium"
                />
              </div>
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1.5">
                  Độ sâu (m) <span className="text-red-500">*</span>
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  required
                  placeholder="VD: 1.5"
                  value={editEntry.depth}
                  onChange={(e) => setEditEntry({ ...editEntry, depth: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition-all font-medium"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {pondEntries.map((entry, index) => (
                <div
                  key={index}
                  className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                      Ao #{index + 1}
                    </span>
                    {pondEntries.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removePondEntry(index)}
                        className="px-2.5 py-1 text-xs font-semibold text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                        title="Xóa ao này"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Xóa</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        Tên ao <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        placeholder={`VD: Ao số ${index + 1}`}
                        value={entry.name}
                        onChange={(e) => updatePondEntry(index, 'name', e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition-all font-medium"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        Diện tích (m²) <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="1"
                        required
                        placeholder="VD: 1500"
                        value={entry.areaSize}
                        onChange={(e) => updatePondEntry(index, 'areaSize', e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition-all font-medium"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        Độ sâu (m) <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        min="0.1"
                        required
                        placeholder="VD: 1.5"
                        value={entry.depth}
                        onChange={(e) => updatePondEntry(index, 'depth', e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition-all font-medium"
                      />
                    </div>
                  </div>
                </div>
              ))}

              <button
                type="button"
                onClick={addPondEntry}
                disabled={pondEntries.length >= 50}
                className="w-full py-3 px-4 border-2 border-dashed border-blue-200 hover:border-blue-400 hover:bg-blue-50/60 disabled:opacity-50 disabled:cursor-not-allowed text-blue-600 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Thêm ao nuôi</span>
              </button>
            </div>
          )}
        </div>

        {/* Bottom Actions */}
        <div className="flex items-center justify-end gap-3 bg-white rounded-3xl border border-slate-200/80 shadow-sm p-5">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onBack}
            className="px-6 py-2.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 rounded-xl font-bold text-sm transition-colors cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={!farmId || isSubmitting || isOverFarmArea}
            className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 disabled:cursor-not-allowed text-white rounded-xl font-bold text-sm shadow-md shadow-blue-500/20 transition-colors flex items-center gap-2 cursor-pointer"
          >
            {isSubmitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            <span>
              {isEditing
                ? 'Lưu Thay Đổi'
                : pondEntries.length > 1
                  ? `Lưu ${pondEntries.length} Ao Nuôi`
                  : 'Lưu Ao Nuôi'}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
}
