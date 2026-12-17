import { useState, useEffect, useEffectEvent, useMemo } from 'react';
import { Plus, Search, Edit2, Trash2, MapPin, Maximize, AlertCircle, Building2, CheckCircle2, Eye, Waves, User, ArrowRight, UserCog, X, Calendar } from 'lucide-react';
import { farmService } from '../../services/farm.service';
import FarmFormPage from './FarmFormPage';
import FarmDetailPanel from './FarmDetailPanel';
import PondFormPage from '../../components/PondFormPage';
import LoadingMotion from '../../components/LoadingMotion';
import { useRealtimeRefresh } from '../../hooks/useRealtimeRefresh';
import { getErrorMessage } from '../../utils/errors';

interface FarmListProps {
  onNavigateToPonds?: (farmId?: string) => void;
  onNavigateToCreateCrop?: (config: { farmId: string; pondId: string }) => void;
}

interface TransferableFarm {
  id: string;
  name: string;
  ownerId: string;
  workspaceId: string;
}

export default function FarmList({ onNavigateToPonds, onNavigateToCreateCrop }: FarmListProps = {}) {
  const [farms, setFarms] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [workspaceRevision, setWorkspaceRevision] = useState(0);
  
  // Form Page State
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingFarm, setEditingFarm] = useState<any>(null);
  const [pondFormState, setPondFormState] = useState<{
    farmId?: string;
    editingPond?: any | null;
  } | null>(null);
  
  // Delete Modal State
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [farmToDelete, setFarmToDelete] = useState<any>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // View Modal State
  const [isViewOpen, setIsViewOpen] = useState(false);
  const [viewingFarm, setViewingFarm] = useState<any>(null);
  const [transferFarm, setTransferFarm] = useState<TransferableFarm | null>(null);
  const [managers, setManagers] = useState<Array<{ id: string; fullName: string; email: string }>>([]);
  const [newOwnerId, setNewOwnerId] = useState('');
  const [isTransferring, setIsTransferring] = useState(false);

  // Toast State
  const [toast, setToast] = useState<{
    message: string;
    type: 'success' | 'error';
    farmId?: string;
    createdPond?: { farmId: string; pondId: string; pondName: string };
  } | null>(null);

  const user = JSON.parse(localStorage.getItem('user') || '{}');
  const canEdit = user.role === 'FARM_MANAGER';

  const allPonds = useMemo(
    () =>
      farms.flatMap((f) =>
        (f.ponds || []).map((p: any) => ({ ...p, farmId: p.farmId || f.id })),
      ),
    [farms],
  );

  const activeViewingFarm = useMemo(
    () => (viewingFarm ? farms.find((f) => f.id === viewingFarm.id) || viewingFarm : null),
    [farms, viewingFarm],
  );

  const showToast = (
    message: string,
    type: 'success' | 'error',
    farmId?: string,
    createdPond?: { farmId: string; pondId: string; pondName: string },
  ) => {
    setToast({ message, type, farmId, createdPond });
    setTimeout(() => setToast(null), farmId || createdPond ? 7000 : 3500);
  };

  const fetchFarms = async (silent?: unknown) => {
    if (silent !== true) setIsLoading(true);
    try {
      const workspaceId = user.role === 'ADMIN'
        ? undefined
        : localStorage.getItem('active_workspace_id') || undefined;
      const data = await farmService.getAll(search, undefined, workspaceId);
      setFarms(data);
    } catch {
      showToast('Không thể tải danh sách trang trại', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  // Realtime: tự tải lại khi dữ liệu liên quan thay đổi trên server
  useRealtimeRefresh(['farms', 'ponds', 'farm-staffs', 'workspaces'], () => {
    void fetchFarms(true);
  });

  const loadFarms = useEffectEvent(() => {
    void fetchFarms();
  });
  useEffect(() => {
    if (!search) {
      loadFarms();
      return;
    }
    const timer = setTimeout(() => {
      loadFarms();
    }, 150);
    return () => clearTimeout(timer);
  }, [search, workspaceRevision]);

  useEffect(() => {
    const handleWorkspaceChange = () => setWorkspaceRevision((value) => value + 1);
    window.addEventListener('workspace-changed', handleWorkspaceChange);
    return () => window.removeEventListener('workspace-changed', handleWorkspaceChange);
  }, []);

  const handleDelete = async () => {
    if (!farmToDelete) return;
    setIsDeleting(true);
    try {
      await farmService.remove(farmToDelete.id);
      showToast('Xóa trang trại thành công!', 'success');
      fetchFarms();
    } catch (error) {
      showToast(getErrorMessage(error) || 'Không thể xóa trang trại này', 'error');
    } finally {
      setIsDeleting(false);
      setIsDeleteModalOpen(false);
      setFarmToDelete(null);
    }
  };

  const handleOpenForm = (farm?: any) => {
    setEditingFarm(farm || null);
    setIsFormOpen(true);
  };

  const handleViewFarm = (farm: any) => {
    setViewingFarm(farm);
    setIsViewOpen(true);
  };

  const openTransfer = async (farm: TransferableFarm) => {
    setTransferFarm(farm); setNewOwnerId('');
    try {
      const values = await farmService.getWorkspaceManagers(farm.workspaceId);
      setManagers(values.filter((manager) => manager.id !== farm.ownerId));
    }
    catch (error: unknown) { showToast(error instanceof Error ? error.message : 'Không thể tải danh sách quản lý', 'error'); setTransferFarm(null); }
  };

  const transferOwnership = async () => {
    if (!transferFarm || !newOwnerId) return;
    setIsTransferring(true);
    try { await farmService.transferOwnership(transferFarm.id, newOwnerId); showToast('Đã chuyển quyền quản lý trang trại', 'success'); setTransferFarm(null); await fetchFarms(); }
    catch (error: unknown) { showToast(error instanceof Error ? error.message : 'Không thể chuyển quyền quản lý', 'error'); }
    finally { setIsTransferring(false); }
  };

  if (isFormOpen) {
    return (
      <div className="max-w-7xl mx-auto relative">
        {toast && (
          <div className={`fixed top-6 right-6 z-[100] px-5 py-4 rounded-2xl shadow-xl border flex items-center gap-3.5 animate-in slide-in-from-right-8 fade-in duration-300 ${
            toast.type === 'success' ? 'bg-emerald-50/95 border-emerald-200 text-emerald-800' : 'bg-red-50/95 border-red-200 text-red-700'
          }`}>
            {toast.type === 'success' ? <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" /> : <AlertCircle className="w-5 h-5 flex-shrink-0" />}
            <div className="flex items-center gap-3">
              <p className="text-sm font-semibold">{toast.message}</p>
            </div>
          </div>
        )}
        <FarmFormPage
          initialData={editingFarm}
          onBack={() => {
            setIsFormOpen(false);
            setEditingFarm(null);
          }}
          onSuccess={(msg, newFarmId, type = 'success') => {
            showToast(msg, type, newFarmId);
            fetchFarms();
          }}
        />
      </div>
    );
  }

  if (pondFormState) {
    return (
      <div className="max-w-7xl mx-auto relative">
        <PondFormPage
          farms={farms}
          ponds={allPonds}
          editingPond={pondFormState.editingPond || null}
          initialFarmId={pondFormState.farmId}
          lockFarm={Boolean(pondFormState.farmId)}
          onBack={() => setPondFormState(null)}
          onSuccess={(msg, createdPond) => {
            setPondFormState(null);
            showToast(msg, 'success', undefined, createdPond);
            void fetchFarms(true);
          }}
        />
      </div>
    );
  }

  if (isViewOpen && activeViewingFarm) {
    return (
      <div className="max-w-7xl mx-auto relative">
        {toast && (
          <div className={`fixed top-6 right-6 z-[100] px-5 py-4 rounded-2xl shadow-xl border flex items-center gap-3.5 animate-in slide-in-from-right-8 fade-in duration-300 ${
            toast.type === 'success' ? 'bg-emerald-50/95 border-emerald-200 text-emerald-800' : 'bg-red-50/95 border-red-200 text-red-700'
          }`}>
            {toast.type === 'success' ? <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" /> : <AlertCircle className="w-5 h-5 flex-shrink-0" />}
            <div className="flex items-center gap-3">
              <p className="text-sm font-semibold">{toast.message}</p>
            </div>
          </div>
        )}
        <FarmDetailPanel
          isOpen={isViewOpen}
          farm={activeViewingFarm}
          onClose={() => {
            setIsViewOpen(false);
            setViewingFarm(null);
          }}
          onEditFarm={(farmToEdit) => handleOpenForm(farmToEdit)}
          onOpenPondForm={(farmId, editingPond) =>
            setPondFormState({ farmId, editingPond })
          }
          onCreateCropForPond={onNavigateToCreateCrop}
          onPondsUpdated={() => void fetchFarms(true)}
        />
      </div>
    );
  }

  if (isLoading && farms.length === 0) {
    return (
      <LoadingMotion
        title="Đang tải dữ liệu Trang trại..."
        subtitle="Hệ thống đang đồng bộ danh sách trang trại và dữ liệu nuôi trồng..."
        icon={<Building2 className="w-11 h-11 text-blue-600 animate-pulse" />}
        headerTitle="Danh Sách Trang Trại"
        headerSubtitle="Quản lý thông tin và các ao nuôi trong từng trang trại"
        headerIcon={<Building2 className="w-7 h-7 text-blue-600" />}
        color="cyan"
      />
    );
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6 relative">
      {/* Custom Toast */}
      {toast && (
        <div className={`fixed top-6 right-6 z-[100] px-5 py-4 rounded-2xl shadow-xl border flex items-center gap-3.5 animate-in slide-in-from-right-8 fade-in duration-300 ${
          toast.type === 'success' ? 'bg-emerald-50/95 border-emerald-200 text-emerald-800' : 'bg-red-50/95 border-red-200 text-red-700'
        }`}>
          {toast.type === 'success' ? <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" /> : <AlertCircle className="w-5 h-5 flex-shrink-0" />}
          <div className="flex items-center gap-3 flex-wrap">
            <p className="text-sm font-semibold">{toast.message}</p>
            {toast.farmId && canEdit && (
              <button
                onClick={() => {
                  setPondFormState({ farmId: toast.farmId });
                  setToast(null);
                }}
                className="ml-2 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-md shadow-emerald-600/30 transition-all hover:scale-105 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tạo ao nuôi ngay</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            {toast.createdPond && onNavigateToCreateCrop && (
              <button
                onClick={() => {
                  onNavigateToCreateCrop({
                    farmId: toast.createdPond!.farmId,
                    pondId: toast.createdPond!.pondId,
                  });
                  setToast(null);
                }}
                className="ml-2 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-md shadow-blue-600/30 transition-all hover:scale-105 whitespace-nowrap cursor-pointer"
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>Mở vụ nuôi cho {toast.createdPond.pondName}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Header Actions */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white/80 backdrop-blur-xl p-4 sm:p-6 rounded-3xl shadow-xl shadow-blue-900/5 border border-white/60">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 bg-gradient-to-br from-blue-50 to-cyan-50 text-blue-600 rounded-2xl flex items-center justify-center shadow-inner border border-blue-100/50">
            <Building2 className="w-7 h-7" />
          </div>
          <div>
            <h2 className="text-2xl font-black bg-clip-text text-transparent bg-gradient-to-r from-blue-700 to-cyan-500 tracking-tight">Danh Sách Trang Trại</h2>
            <p className="text-sm text-slate-500 font-medium">Quản lý tổng quan các khu vực nuôi trồng</p>
          </div>
        </div>

        <div className="flex items-center gap-3 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              placeholder="Tìm tên trang trại..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-4 py-2.5 bg-slate-50/50 border border-slate-200 rounded-xl text-sm font-medium focus:bg-white focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 outline-none transition-all shadow-inner"
            />
          </div>
          {canEdit && (
            <button
              onClick={() => handleOpenForm()}
              className="px-5 py-2.5 bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-700 hover:to-cyan-600 text-white text-sm font-bold rounded-xl flex items-center gap-2 transition-all duration-300 shadow-lg shadow-blue-500/30 hover:shadow-blue-500/50 hover:-translate-y-0.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" /> Thêm mới
            </button>
          )}
        </div>
      </div>

      {/* List / Loading state */}
      {isLoading ? (
        <LoadingMotion
          mode="card"
          title="Đang tìm kiếm trang trại..."
          subtitle="Đang lọc danh sách trang trại theo từ khóa..."
          icon={<Building2 className="w-10 h-10 text-cyan-600 animate-pulse" />}
          color="cyan"
        />
      ) : farms.length === 0 ? (
        <div className="flex flex-col items-center justify-center h-64 bg-white rounded-3xl border border-slate-100 shadow-sm text-center px-6">
          <div className="w-16 h-16 bg-slate-50 rounded-full flex items-center justify-center mb-4">
            <Building2 className="w-8 h-8 text-slate-300" />
          </div>
          <h3 className="text-lg font-bold text-slate-700 mb-1">Chưa có trang trại nào</h3>
          <p className="text-slate-500 text-sm mb-4">Bạn có thể thêm trang trại mới để bắt đầu quản lý.</p>
          {canEdit && (
            <button
              onClick={() => handleOpenForm()}
              className="text-blue-600 font-semibold text-sm hover:underline flex items-center gap-1"
            >
              <Plus className="w-4 h-4" /> Thêm trang trại ngay
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {farms.map((farm) => (
            <div 
              key={farm.id} 
              onClick={() => handleViewFarm(farm)}
              className="bg-white/90 backdrop-blur-lg rounded-3xl border border-white/60 shadow-lg shadow-slate-200/50 hover:shadow-2xl hover:shadow-blue-500/10 transition-all hover:-translate-y-1.5 duration-500 group flex flex-col cursor-pointer overflow-hidden relative"
            >
              <div className="h-24 bg-gradient-to-br from-blue-600 via-blue-500 to-cyan-400 relative overflow-hidden">
                <div className="absolute inset-0 bg-white/20 backdrop-blur-md pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-500"></div>
                <div className="absolute -bottom-8 -right-8 w-32 h-32 bg-white/10 rounded-full blur-2xl"></div>
              </div>
              <div className="p-6 relative flex-1 flex flex-col">
                <div className="absolute top-4 right-4 flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity z-10">
                  <button 
                    onClick={(e) => { e.stopPropagation(); handleViewFarm(farm); }}
                    className="p-2 bg-white/90 text-blue-600 hover:bg-blue-50 rounded-xl shadow-sm transition-colors"
                    title="Xem chi tiết"
                  >
                    <Eye className="w-4 h-4" />
                  </button>
                  {canEdit && (
                    <>
                      <button 
                        onClick={(e) => { e.stopPropagation(); handleOpenForm(farm); }}
                        className="p-2 bg-white/90 text-blue-600 hover:bg-blue-50 rounded-xl shadow-sm transition-colors"
                        title="Chỉnh sửa"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          setFarmToDelete(farm);
                          setIsDeleteModalOpen(true);
                        }}
                        className="p-2 bg-white/90 text-rose-600 hover:bg-rose-50 rounded-xl shadow-sm transition-colors"
                        title="Xóa"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>

                <div className="w-14 h-14 bg-white border border-white/80 rounded-2xl flex items-center justify-center absolute -top-10 shadow-xl shadow-blue-900/10 group-hover:scale-110 group-hover:-translate-y-1 transition-all duration-500 z-20">
                  <Building2 className="w-7 h-7 text-blue-600" />
                </div>
                
                <div className="mt-5">
                  <div className="flex justify-between items-start mb-2">
                    <h3 className="text-xl font-bold text-slate-800 line-clamp-1 flex-1 pr-2" title={farm.name}>
                      {farm.name}
                    </h3>
                  </div>
                  
                  <div className="flex flex-wrap gap-2 mb-4">
                    <span className={`inline-block px-2.5 py-1 text-xs font-bold rounded-lg border whitespace-nowrap ${
                      farm.status === 'ACTIVE' 
                        ? 'bg-emerald-50 text-emerald-600 border-emerald-100' 
                        : 'bg-rose-50 text-rose-600 border-rose-200'
                    }`}>
                      {farm.status === 'ACTIVE' ? 'Hoạt động' : 'Tạm ngưng'}
                    </span>

                    <span className={`inline-block px-2.5 py-1 text-xs font-bold rounded-lg border whitespace-nowrap ${
                      farm.farmingModel === 'TRADITIONAL'
                        ? 'bg-amber-50 text-amber-700 border-amber-200/70'
                        : 'bg-blue-50 text-blue-700 border-blue-200/70'
                    }`}>
                      {farm.farmingModel === 'TRADITIONAL' ? 'Mô hình truyền thống' : 'Mô hình công nghệ cao'}
                    </span>
                    
                    {user.role === 'ADMIN' && farm.owner && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold rounded-lg border whitespace-nowrap bg-indigo-50 text-indigo-600 border-indigo-100">
                        <User className="w-3.5 h-3.5" />
                        {farm.owner.fullName || 'Không rõ'}
                      </span>
                    )}
                    {user.role === 'ADMIN' && <button onClick={(event) => { event.stopPropagation(); void openTransfer(farm); }} className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-700"><UserCog className="h-3.5 w-3.5" />Chuyển quản lý</button>}
                  </div>
                  
                  <div className="space-y-4 mb-2 flex-1">
                    <div className="flex items-start gap-2 text-slate-600 text-sm bg-slate-50/80 p-3 rounded-xl border border-slate-100/50 shadow-inner">
                      <MapPin className="w-4 h-4 flex-shrink-0 mt-0.5 text-blue-500" />
                      <span className="line-clamp-2 font-medium leading-relaxed">{farm.address}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="bg-blue-50/50 p-3 rounded-2xl border border-blue-100/50 flex flex-col gap-1 items-start transition-colors group-hover:bg-blue-50">
                        <div className="flex items-center gap-1.5 text-blue-600/80 text-xs font-bold uppercase tracking-wider">
                          <Maximize className="w-3.5 h-3.5" />
                          Diện tích
                        </div>
                        <p className="text-lg font-black text-slate-800">{farm.area.toLocaleString()} <span className="text-sm font-bold text-slate-400">m²</span></p>
                      </div>
                      <div className="bg-cyan-50/50 p-3 rounded-2xl border border-cyan-100/50 flex flex-col gap-1 items-start transition-colors group-hover:bg-cyan-50">
                        <div className="flex items-center gap-1.5 text-cyan-600/80 text-xs font-bold uppercase tracking-wider">
                          <Waves className="w-3.5 h-3.5" />
                          Số ao nuôi
                        </div>
                        <p className="text-lg font-black text-slate-800">{farm.ponds?.length || 0} <span className="text-sm font-bold text-slate-400">ao</span></p>
                      </div>
                    </div>

                    {/* Card Bottom Actions: Chi tiết Trang trại + Tạo Ao nuôi */}
                    <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleViewFarm(farm);
                        }}
                        className="px-3 py-1.5 bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-700 text-xs font-bold rounded-xl flex items-center gap-1.5 transition-all cursor-pointer"
                        title="Xem thông tin trang trại, danh sách ao nuôi và nhân sự"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Chi tiết trại</span>
                      </button>

                      {canEdit ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPondFormState({ farmId: farm.id });
                          }}
                          className="px-3 py-1.5 bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-700 hover:to-cyan-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-md shadow-blue-500/20 hover:shadow-blue-500/35 hover:-translate-y-0.5 transition-all cursor-pointer"
                          title="Mở trang Tạo ao nuôi mới cho trang trại này"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Tạo ao nuôi</span>
                        </button>
                      ) : onNavigateToPonds ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onNavigateToPonds(farm.id);
                          }}
                          className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold rounded-xl flex items-center gap-1.5 transition-all cursor-pointer"
                        >
                          <Waves className="w-3.5 h-3.5" />
                          <span>Ao nuôi</span>
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {transferFarm && <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/50 p-4"><div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl"><div className="flex justify-between"><div><h3 className="text-xl font-black">Chuyển quyền quản lý</h3><p className="text-sm text-slate-500">{transferFarm.name}</p></div><button disabled={isTransferring} onClick={() => setTransferFarm(null)}><X /></button></div><label className="mt-6 block text-sm font-bold">Quản lý mới<select value={newOwnerId} onChange={(event) => setNewOwnerId(event.target.value)} className="mt-2 w-full rounded-xl border p-3"><option value="">Chọn Farm Manager đang hoạt động</option>{managers.map((manager) => <option key={manager.id} value={manager.id}>{manager.fullName} · {manager.email}</option>)}</select></label><p className="mt-4 rounded-xl bg-amber-50 p-3 text-xs text-amber-700">Dữ liệu ao và vụ nuôi không thay đổi. Quản lý cũ sẽ mất quyền sở hữu trang trại này.</p><div className="mt-6 flex justify-end gap-3"><button onClick={() => setTransferFarm(null)} className="rounded-xl border px-5 py-2.5 font-bold">Hủy</button><button disabled={!newOwnerId || isTransferring} onClick={() => void transferOwnership()} className="rounded-xl bg-blue-600 px-5 py-2.5 font-black text-white disabled:opacity-50">{isTransferring ? 'Đang chuyển...' : 'Xác nhận'}</button></div></div></div>}

      {/* Delete Confirmation Modal */}
      {isDeleteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl w-full max-w-sm shadow-2xl p-6 text-center">
            <div className="w-16 h-16 bg-red-50 text-red-500 rounded-full flex items-center justify-center mx-auto mb-4">
              <AlertCircle className="w-8 h-8" />
            </div>
            <h3 className="text-lg font-bold text-slate-800 mb-2">Xác nhận xóa</h3>
            <p className="text-slate-500 text-sm mb-6">
              Bạn có chắc chắn muốn xóa trang trại <span className="font-semibold text-slate-700">{farmToDelete?.name}</span>? 
              <br/><br/>
              <span className="text-red-500 font-medium">⚠️ Cảnh báo: Việc xoá trang trại sẽ làm MẤT TOÀN BỘ dữ liệu liên quan (tất cả các ao nuôi, vụ nuôi, thông số môi trường, nhật ký...) và không thể khôi phục!</span>
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setIsDeleteModalOpen(false)}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl transition-colors text-sm"
              >
                Hủy bỏ
              </button>
              <button
                onClick={handleDelete}
                disabled={isDeleting}
                className="flex-1 py-2.5 bg-red-500 hover:bg-red-600 text-white font-semibold rounded-xl transition-colors text-sm flex items-center justify-center"
              >
                {isDeleting ? (
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  'Xóa ngay'
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
