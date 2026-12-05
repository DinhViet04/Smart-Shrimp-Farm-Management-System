import { useState, useEffect, useEffectEvent } from 'react';
import { X, MapPin, Maximize, Calendar, Activity, Building2, Waves, Eye, Users, UserPlus, Trash2, Cpu, UserCheck, FlaskConical, AlertCircle, CheckCircle, Clock, RotateCcw, Plus, Edit2 } from 'lucide-react';
import PondDetailPanel from '../../components/PondDetailPanel';
import { farmService, type FarmInvitationItem, type WorkspaceStaffCandidate } from '../../services/farm.service';
import { pondService } from '../../services/pond.service';
import { useRealtimeRefresh } from '../../hooks/useRealtimeRefresh';
import { getErrorMessage } from '../../utils/errors';
import type { StoredUser } from '../../types/user';

interface FarmDetailPanelProps {
  farm: any | null;
  isOpen: boolean;
  onClose: () => void;
  onOpenPondForm?: (farmId: string, editingPond?: any) => void;
  onCreateCropForPond?: (config: { farmId: string; pondId: string }) => void;
  onPondsUpdated?: () => void;
}

export default function FarmDetailPanel({
  farm,
  isOpen,
  onClose,
  onOpenPondForm,
  onCreateCropForPond,
  onPondsUpdated,
}: FarmDetailPanelProps) {
  const [viewingPond, setViewingPond] = useState<any | null>(null);
  const [pondToDelete, setPondToDelete] = useState<any | null>(null);
  const [deletingPond, setDeletingPond] = useState(false);
  const [staffList, setStaffList] = useState<any[]>([]);
  const [invitationList, setInvitationList] = useState<FarmInvitationItem[]>([]);
  const [cancelingInviteId, setCancelingInviteId] = useState<string | null>(null);
  const [farmerEmailToAssign, setFarmerEmailToAssign] = useState('');
  const [techEmailToAssign, setTechEmailToAssign] = useState('');
  const [loadingStaff, setLoadingStaff] = useState(false);
  const [assigningRole, setAssigningRole] = useState<'FARMER' | 'TECHNICIAN' | null>(null);
  const [unassigningId, setUnassigningId] = useState<string | null>(null);
  const [staffToUnassign, setStaffToUnassign] = useState<any | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<StoredUser | null>(null);
  const [workspaceCandidates, setWorkspaceCandidates] = useState<WorkspaceStaffCandidate[]>([]);
  const [loadingCandidates, setLoadingCandidates] = useState(false);

  // Get currently logged in user info
  useEffect(() => {
    const userStr = localStorage.getItem('user');
    if (userStr) {
      try {
        setCurrentUser(JSON.parse(userStr));
      } catch (e) {
        console.error(e);
      }
    }
  }, []);

  const isOwner = currentUser?.id === farm?.ownerId;
  const canManagePonds = currentUser?.role === 'FARM_MANAGER';

  const fetchStaff = async (silent?: unknown) => {
    if (silent !== true) setLoadingStaff(true);
    try {
      const [data, invites] = await Promise.all([
        farmService.getStaff(farm.id),
        farmService.getInvitations(farm.id).catch(() => []),
      ]);
      setStaffList(data);
      setInvitationList(invites);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingStaff(false);
    }
  };

  // Fetch staff list when farm details open
  const loadStaff = useEffectEvent(() => {
    void fetchStaff();
  });
  useEffect(() => {
    if (isOpen && farm?.id) {
      loadStaff();
    } else {
      setStaffList([]);
      setInvitationList([]);
      setFarmerEmailToAssign('');
      setTechEmailToAssign('');
      setErrorMessage(null);
      setSuccessMessage(null);
      setStaffToUnassign(null);
      setPondToDelete(null);
    }
  }, [isOpen, farm?.id]);

  useEffect(() => {
    const wsId = farm?.workspaceId || localStorage.getItem('active_workspace_id') || '';
    if (!isOpen || !isOwner || !wsId) {
      setWorkspaceCandidates([]);
      return;
    }
    let cancelled = false;
    setLoadingCandidates(true);
    void farmService
      .getWorkspaceStaffCandidates(wsId)
      .then((items) => {
        if (!cancelled) setWorkspaceCandidates(items);
      })
      .catch(() => {
        if (!cancelled) setWorkspaceCandidates([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingCandidates(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, isOwner, farm?.workspaceId]);

  // Realtime: tự tải lại khi dữ liệu liên quan thay đổi trên server
  useRealtimeRefresh(['farm-staffs', 'farms'], () => {
    void fetchStaff(true);
  }, { enabled: Boolean(isOpen && farm?.id) });

  const getStaffRole = (staff: any): 'TECHNICIAN' | 'FARMER' => {
    const farmRole = (staff.role || '').toUpperCase();
    if (farmRole === 'TECHNICIAN') return 'TECHNICIAN';
    if (farmRole === 'FARMER') return 'FARMER';
    const userRole = (staff.user?.role || '').toUpperCase();
    if (userRole === 'TECHNICIAN') return 'TECHNICIAN';
    return 'FARMER';
  };

  const farmers = staffList.filter((s) => getStaffRole(s) === 'FARMER');
  const technicians = staffList.filter((s) => getStaffRole(s) === 'TECHNICIAN');
  const pendingFarmers = invitationList.filter((inv) => inv.role === 'FARMER');
  const pendingTechnicians = invitationList.filter((inv) => inv.role === 'TECHNICIAN');

  const formatExpiryDays = (expiresAt: string) => {
    const diffMs = new Date(expiresAt).getTime() - Date.now();
    const days = Math.max(1, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
    return `Còn ${days} ngày`;
  };

  const assignedEmailsLower = new Set([
    ...staffList
      .map((s: any) => s.user?.email?.toLowerCase())
      .filter((e): e is string => Boolean(e)),
    ...invitationList.map((inv) => inv.email.toLowerCase()),
    ...(currentUser?.email ? [currentUser.email.toLowerCase()] : []),
  ]);

  const farmerQuery = farmerEmailToAssign.trim().toLowerCase();
  const availableWorkspaceFarmers = workspaceCandidates.filter(
    (c) =>
      c.role === 'FARMER' &&
      !assignedEmailsLower.has(c.email.toLowerCase()) &&
      (!farmerQuery ||
        c.fullName.toLowerCase().includes(farmerQuery) ||
        c.email.toLowerCase().includes(farmerQuery)),
  );

  const techQuery = techEmailToAssign.trim().toLowerCase();
  const availableWorkspaceTechs = workspaceCandidates.filter(
    (c) =>
      c.role === 'TECHNICIAN' &&
      !assignedEmailsLower.has(c.email.toLowerCase()) &&
      (!techQuery ||
        c.fullName.toLowerCase().includes(techQuery) ||
        c.email.toLowerCase().includes(techQuery)),
  );

  const assignStaffByEmail = async (
    role: 'FARMER' | 'TECHNICIAN',
    rawEmail: string,
    isResend = false,
  ) => {
    const email = rawEmail.trim();
    if (!email) {
      setErrorMessage(`Vui lòng chọn hoặc nhập địa chỉ email của ${role === 'FARMER' ? 'Nông dân' : 'Kỹ thuật viên'}`);
      return;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      setErrorMessage('Email không đúng định dạng. Hãy chọn thành viên gợi ý bên dưới hoặc nhập email hợp lệ (VD: user@example.com).');
      return;
    }
    if (currentUser?.email && currentUser.email.toLowerCase() === email.toLowerCase()) {
      setErrorMessage('Không thể thêm chính email của Chủ trang trại vào danh sách nhân sự.');
      return;
    }
    const alreadyAssigned = staffList.some(
      (s: any) => s.user?.email?.toLowerCase() === email.toLowerCase(),
    );
    if (alreadyAssigned) {
      setErrorMessage('Thành viên này đã có trong trang trại và nhóm chat.');
      return;
    }
    if (
      !isResend &&
      invitationList.some((inv) => inv.email.toLowerCase() === email.toLowerCase())
    ) {
      setErrorMessage('Email này đã được gửi lời mời và đang chờ đăng ký.');
      return;
    }
    setAssigningRole(role);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const res = await farmService.inviteByEmail(farm.id, email, role);
      if (!isResend) {
        if (role === 'FARMER') setFarmerEmailToAssign('');
        else setTechEmailToAssign('');
      }

      setSuccessMessage(res.message || `✅ Đã thêm ${res.email} vào trang trại và nhóm chat.`);
      void fetchStaff(true);
    } catch (err) {
      setErrorMessage(getErrorMessage(err) || 'Lỗi khi phân công nhân sự');
    } finally {
      setAssigningRole(null);
    }
  };

  const handleCancelInvitation = async (inv: FarmInvitationItem) => {
    setCancelingInviteId(inv.id);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      await farmService.cancelInvitation(farm.id, inv.id);
      setSuccessMessage(`Đã huỷ lời mời đối với ${inv.email}.`);
      void fetchStaff(true);
    } catch (err) {
      setErrorMessage(getErrorMessage(err) || 'Không thể huỷ lời mời');
    } finally {
      setCancelingInviteId(null);
    }
  };

  const handleAssignByRole = async (e: React.FormEvent, role: 'FARMER' | 'TECHNICIAN') => {
    e.preventDefault();
    await assignStaffByEmail(role, role === 'FARMER' ? farmerEmailToAssign : techEmailToAssign);
  };

  const confirmUnassign = async () => {
    if (!staffToUnassign) return;
    const userId = staffToUnassign.userId || staffToUnassign.id;
    setErrorMessage(null);
    setSuccessMessage(null);
    setUnassigningId(userId);
    try {
      await farmService.unassignStaff(farm.id, userId);
      const name = staffToUnassign.user?.fullName || staffToUnassign.user?.email || 'thành viên';
      setSuccessMessage(`Đã gỡ ${name} khỏi trang trại thành công.`);
      setStaffToUnassign(null);
      fetchStaff();
    } catch (err) {
      setErrorMessage(getErrorMessage(err) || 'Lỗi khi gỡ phân công');
    } finally {
      setUnassigningId(null);
    }
  };

  const confirmDeletePond = async () => {
    if (!pondToDelete) return;
    setDeletingPond(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      await pondService.remove(pondToDelete.id);
      setSuccessMessage(`Đã xóa ao "${pondToDelete.name}" thành công.`);
      setPondToDelete(null);
      onPondsUpdated?.();
    } catch (err) {
      setErrorMessage(getErrorMessage(err) || 'Không thể xóa ao nuôi này');
      setPondToDelete(null);
    } finally {
      setDeletingPond(false);
    }
  };

  if (!farm) return null;

  return (
    <>
      {/* Overlay & Modal */}
      {isOpen && (
        <div 
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-40 flex items-center justify-center p-4 animate-in fade-in duration-300"
          onClick={onClose}
        >
          {/* Centered Modal */}
          <div 
            className="bg-white/95 backdrop-blur-xl rounded-3xl w-full max-w-2xl shadow-2xl border border-white/60 overflow-hidden flex flex-col max-h-[90vh] transform transition-all animate-in zoom-in-95 duration-300"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-6 py-5 border-b border-slate-100/50 flex items-center justify-between bg-gradient-to-r from-slate-50/80 to-white/80">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 bg-gradient-to-br from-blue-50 to-cyan-50 text-blue-600 rounded-2xl flex items-center justify-center shadow-inner border border-blue-100/50">
                  <Building2 className="w-6 h-6" />
                </div>
                <h2 className="text-xl font-black bg-clip-text text-transparent bg-gradient-to-r from-blue-700 to-cyan-500 tracking-tight">Chi tiết Trang Trại</h2>
              </div>
              <button 
                onClick={onClose}
                className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-200/50 rounded-full transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              
              {/* Main Info */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-2xl font-black text-slate-800 leading-tight">{farm.name}</h3>
                  <span className={`px-3 py-1 text-xs font-bold rounded-xl border whitespace-nowrap shadow-sm ${
                    farm.status === 'ACTIVE' 
                      ? 'bg-emerald-50 text-emerald-600 border-emerald-200' 
                      : 'bg-rose-50 text-rose-600 border-rose-200'
                  }`}>
                    {farm.status === 'ACTIVE' ? 'Hoạt động' : 'Tạm ngưng'}
                  </span>
                </div>
                
                {farm.description && (
                  <p className="text-slate-500 text-sm leading-relaxed mb-4">
                    {farm.description}
                  </p>
                )}
              </div>

              {/* Details Grid (Premium Pills) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="bg-blue-50/50 p-4 rounded-2xl border border-blue-100/50 flex flex-col gap-1 items-start shadow-inner">
                  <div className="flex items-center gap-1.5 text-blue-600/80 text-xs font-bold uppercase tracking-wider">
                    <Maximize className="w-4 h-4" />
                    Diện tích
                  </div>
                  <p className="text-xl font-black text-slate-800">{farm.area?.toLocaleString() || 0} <span className="text-sm font-bold text-slate-400">m²</span></p>
                </div>

                <div className="bg-cyan-50/50 p-4 rounded-2xl border border-cyan-100/50 flex flex-col gap-1 items-start shadow-inner">
                  <div className="flex items-center gap-1.5 text-cyan-600/80 text-xs font-bold uppercase tracking-wider">
                    <Activity className="w-4 h-4" />
                    Số lượng ao
                  </div>
                  <p className="text-xl font-black text-slate-800">{farm.ponds?.length || 0} <span className="text-sm font-bold text-slate-400">ao</span></p>
                </div>

                <div className="bg-indigo-50/50 p-4 rounded-2xl border border-indigo-100/50 flex flex-col gap-1 items-start shadow-inner">
                  <div className="flex items-center gap-1.5 text-indigo-600/80 text-xs font-bold uppercase tracking-wider">
                    <Cpu className="w-4 h-4" />
                    Mô hình nuôi
                  </div>
                  <p className="text-sm font-black text-indigo-900 mt-1">
                    {farm.farmingModel === 'TRADITIONAL' ? 'Truyền thống' : 'Công nghệ cao'}
                  </p>
                </div>
              </div>

              {/* List Info */}
              <div className="space-y-4 pt-4 border-t border-slate-100/50">
                <div className="flex items-start gap-4">
                  <div className="w-8 h-8 rounded-full bg-blue-50/80 text-blue-600 flex items-center justify-center flex-shrink-0 mt-0.5 border border-blue-100/50 shadow-sm">
                    <MapPin className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-slate-800">Địa chỉ chi tiết</p>
                    <p className="text-sm text-slate-500 mt-1 font-medium">{farm.address}</p>
                  </div>
                </div>

                <div className="flex items-start gap-4">
                  <div className="w-8 h-8 rounded-full bg-blue-50/80 text-blue-600 flex items-center justify-center flex-shrink-0 mt-0.5 border border-blue-100/50 shadow-sm">
                    <Calendar className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-slate-800">Ngày tạo</p>
                    <p className="text-sm text-slate-500 mt-1 font-medium">
                      {farm.createdAt ? new Date(farm.createdAt).toLocaleDateString('vi-VN') : 'Không xác định'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Pond List */}
              <div className="space-y-4 pt-6 border-t border-slate-100/50">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h4 className="text-sm font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2">
                    <Waves className="w-4 h-4 text-blue-500" />
                    Danh sách Ao nuôi ({farm.ponds?.length || 0})
                  </h4>
                  {canManagePonds && onOpenPondForm && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenPondForm(farm.id);
                      }}
                      className="px-3 py-1.5 bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-700 hover:to-cyan-600 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Tạo ao nuôi
                    </button>
                  )}
                </div>

                {!farm.ponds || farm.ponds.length === 0 ? (
                  <div className="p-5 bg-slate-50/70 border border-dashed border-slate-200 rounded-2xl text-center space-y-2">
                    <p className="text-xs text-slate-500 font-medium">
                      Trang trại này chưa có ao nuôi nào.
                    </p>
                    {canManagePonds && onOpenPondForm && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenPondForm(farm.id);
                        }}
                        className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> Tạo ao nuôi đầu tiên
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3">
                    {farm.ponds.map((pond: any) => (
                      <div
                        key={pond.id}
                        onClick={() => setViewingPond(pond)}
                        className="p-4 bg-white border border-slate-100 rounded-2xl cursor-pointer hover:shadow-lg hover:shadow-blue-500/10 hover:-translate-y-0.5 hover:border-blue-200 transition-all flex justify-between items-center gap-3 group"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-bold text-slate-800 group-hover:text-blue-700 transition-colors truncate">
                            {pond.name}
                          </p>
                          <p className="text-xs text-slate-500 font-medium mt-1">
                            {pond.areaSize?.toLocaleString()} m² • Sâu {pond.depth}m
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 flex-shrink-0">
                          {canManagePonds && onCreateCropForPond && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onClose();
                                onCreateCropForPond({ farmId: farm.id, pondId: pond.id });
                              }}
                              className="px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200/80 text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                              title="Mở vụ nuôi mới trên ao này"
                            >
                              <Calendar className="w-3.5 h-3.5" /> Mở vụ
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setViewingPond(pond);
                            }}
                            className="p-2 rounded-xl bg-blue-50 text-blue-600 hover:bg-blue-100 transition-colors cursor-pointer"
                            title="Xem chi tiết ao"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {canManagePonds && onOpenPondForm && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onClose();
                                onOpenPondForm(farm.id, { ...pond, farmId: pond.farmId || farm.id });
                              }}
                              className="p-2 rounded-xl bg-slate-50 text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                              title="Chỉnh sửa ao nuôi"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                          )}
                          {canManagePonds && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPondToDelete(pond);
                              }}
                              className="p-2 rounded-xl bg-slate-50 text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                              title="Xóa ao nuôi"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Staff Management - Tách thành 2 mục Farmer và Technician giống khi tạo/sửa */}
              <div className="space-y-4 pt-6 border-t border-slate-100/50">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h4 className="text-sm font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2">
                    <Users className="w-4 h-4 text-blue-500" />
                    Thành viên trang trại ({staffList.length})
                  </h4>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                      {farmers.length} Nông dân
                    </span>
                    <span className="text-[11px] font-bold text-cyan-700 bg-cyan-50 px-2.5 py-0.5 rounded-full border border-cyan-200">
                      {technicians.length} Kỹ thuật viên
                    </span>
                    {invitationList.length > 0 && (
                      <span className="text-[11px] font-bold text-amber-700 bg-amber-50 px-2.5 py-0.5 rounded-full border border-amber-200">
                        {invitationList.length} Chờ đăng ký
                      </span>
                    )}
                  </div>
                </div>

                {errorMessage && (
                  <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs font-semibold rounded-xl flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 flex-shrink-0" />
                    <span>{errorMessage}</span>
                  </div>
                )}
                {successMessage && (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold rounded-xl flex items-center gap-2">
                    <CheckCircle className="w-4 h-4 flex-shrink-0" />
                    <span>{successMessage}</span>
                  </div>
                )}

                {/* ── MỤC 1: NÔNG DÂN (FARMER) ── */}
                <div className="p-4 bg-emerald-50/40 rounded-2xl border border-emerald-100 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <UserCheck className="w-4 h-4 text-emerald-600" />
                      <span className="text-xs font-bold text-emerald-950 uppercase tracking-wider">
                        1. Nông Dân (Farmer)
                      </span>
                    </div>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      farmers.length > 0 ? 'bg-emerald-600 text-white' : 'bg-emerald-100 text-emerald-700'
                    }`}>
                      {farmers.length} tham gia{pendingFarmers.length > 0 ? ` • ${pendingFarmers.length} chờ` : ''}
                    </span>
                  </div>

                  {/* Form phân công Nông dân (chỉ chủ trại/admin) */}
                  {isOwner && (
                    <>
                      <form onSubmit={(e) => handleAssignByRole(e, 'FARMER')} className="flex gap-2">
                        <input
                          type="text"
                          value={farmerEmailToAssign}
                          onChange={(e) => {
                            setFarmerEmailToAssign(e.target.value);
                            if (errorMessage) setErrorMessage(null);
                          }}
                          placeholder="Tìm tên trong tổ chức hoặc nhập Gmail mới..."
                          className="flex-1 px-3 py-2 border border-slate-200 bg-white rounded-xl text-xs font-medium text-slate-800 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 transition-all"
                        />
                        <button
                          type="submit"
                          disabled={assigningRole === 'FARMER' || !farmerEmailToAssign.trim()}
                          className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
                        >
                          {assigningRole === 'FARMER' ? (
                            <div className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                          ) : (
                            <UserPlus className="w-3.5 h-3.5" />
                          )}
                          Thêm Nông Dân
                        </button>
                      </form>

                      {(loadingCandidates || availableWorkspaceFarmers.length > 0) && (
                        <div className="rounded-xl border border-emerald-200/70 bg-white/90 p-2.5 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-emerald-800">
                              Có sẵn trong tổ chức ({availableWorkspaceFarmers.length})
                            </span>
                            <span className="text-[10px] text-slate-400">Bấm để thêm ngay</span>
                          </div>
                          {loadingCandidates ? (
                            <p className="text-[11px] text-slate-400 py-1">Đang tải thành viên tổ chức...</p>
                          ) : (
                            <div className="max-h-32 overflow-y-auto space-y-1 pr-0.5">
                              {availableWorkspaceFarmers.map((candidate) => (
                                <button
                                  key={candidate.id}
                                  type="button"
                                  disabled={assigningRole === 'FARMER'}
                                  onClick={() => void assignStaffByEmail('FARMER', candidate.email)}
                                  className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-emerald-50 border border-transparent hover:border-emerald-200 text-left transition-all cursor-pointer disabled:opacity-50 group"
                                >
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs font-bold text-slate-800 truncate group-hover:text-emerald-800">
                                      {candidate.fullName}
                                    </p>
                                    <p className="text-[10px] text-slate-500 truncate">{candidate.email}</p>
                                  </div>
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-100 group-hover:bg-emerald-600 group-hover:text-white px-2 py-0.5 rounded-md transition-colors flex-shrink-0">
                                    <UserPlus className="w-3 h-3" /> Chọn
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}

                  {/* Danh sách Nông dân */}
                  {loadingStaff ? (
                    <div className="flex items-center justify-center py-3 gap-2 text-slate-400 text-xs">
                      <div className="w-4 h-4 border-2 border-slate-200 border-t-emerald-600 rounded-full animate-spin" />
                      <span>Đang tải danh sách Nông dân...</span>
                    </div>
                  ) : farmers.length === 0 && pendingFarmers.length === 0 ? (
                    <p className="text-slate-400 text-xs font-medium italic py-1">Chưa có Nông dân nào được phân công.</p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {farmers.map((staff: any) => (
                        <div
                          key={staff.id}
                          className="p-2.5 bg-white border border-emerald-200/80 rounded-xl flex justify-between items-center shadow-sm group/staff"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 border border-emerald-200 shadow-sm flex items-center justify-center font-bold text-xs uppercase flex-shrink-0">
                              {staff.user?.fullName?.split(' ').pop()?.substring(0, 2) || 'ND'}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-slate-800 truncate">{staff.user?.fullName || staff.user?.email || 'Nông dân'}</p>
                              <span className="text-[10px] text-slate-500 truncate block">{staff.user?.email}</span>
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200/70 px-1.5 py-0.5 rounded-full mt-1">
                                <CheckCircle className="w-2.5 h-2.5" /> Đã tham gia
                              </span>
                            </div>
                          </div>

                          {isOwner && (
                            <button
                              onClick={() => setStaffToUnassign(staff)}
                              disabled={unassigningId === staff.userId}
                              className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all ml-1 flex-shrink-0 cursor-pointer disabled:opacity-50"
                              title="Gỡ khỏi trang trại"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                      {pendingFarmers.map((inv) => (
                        <div
                          key={inv.id}
                          className="p-2.5 bg-amber-50/60 border border-amber-200 rounded-xl flex justify-between items-center shadow-2xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 border border-amber-200 flex items-center justify-center flex-shrink-0">
                              <Clock className="w-4 h-4" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-slate-800 truncate">{inv.email}</p>
                              <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded-full">
                                  <Clock className="w-2.5 h-2.5" /> Chờ đăng ký
                                </span>
                                <span className="text-[10px] text-slate-500">
                                  {formatExpiryDays(inv.expiresAt)}
                                </span>
                              </div>
                            </div>
                          </div>

                          {isOwner && (
                            <div className="flex items-center gap-0.5 ml-1 flex-shrink-0">
                              <button
                                type="button"
                                onClick={() => void assignStaffByEmail('FARMER', inv.email, true)}
                                disabled={assigningRole === 'FARMER' || cancelingInviteId === inv.id}
                                className="p-1.5 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-all cursor-pointer disabled:opacity-50"
                                title="Gửi lại email lời mời"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleCancelInvitation(inv)}
                                disabled={cancelingInviteId === inv.id}
                                className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all cursor-pointer disabled:opacity-50"
                                title="Huỷ lời mời"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* ── MỤC 2: KỸ THUẬT VIÊN (TECHNICIAN) ── */}
                <div className="p-4 bg-cyan-50/40 rounded-2xl border border-cyan-100 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <FlaskConical className="w-4 h-4 text-cyan-600" />
                      <span className="text-xs font-bold text-cyan-950 uppercase tracking-wider">
                        2. Kỹ Thuật Viên (Technician)
                      </span>
                    </div>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      technicians.length > 0 ? 'bg-cyan-600 text-white' : 'bg-cyan-100 text-cyan-700'
                    }`}>
                      {technicians.length} tham gia{pendingTechnicians.length > 0 ? ` • ${pendingTechnicians.length} chờ` : ''}
                    </span>
                  </div>

                  {/* Form phân công Kỹ thuật viên (chỉ chủ trại/admin) */}
                  {isOwner && (
                    <>
                      <form onSubmit={(e) => handleAssignByRole(e, 'TECHNICIAN')} className="flex gap-2">
                        <input
                          type="text"
                          value={techEmailToAssign}
                          onChange={(e) => {
                            setTechEmailToAssign(e.target.value);
                            if (errorMessage) setErrorMessage(null);
                          }}
                          placeholder="Tìm tên trong tổ chức hoặc nhập Gmail mới..."
                          className="flex-1 px-3 py-2 border border-slate-200 bg-white rounded-xl text-xs font-medium text-slate-800 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100 transition-all"
                        />
                        <button
                          type="submit"
                          disabled={assigningRole === 'TECHNICIAN' || !techEmailToAssign.trim()}
                          className="px-3.5 py-2 bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
                        >
                          {assigningRole === 'TECHNICIAN' ? (
                            <div className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                          ) : (
                            <UserPlus className="w-3.5 h-3.5" />
                          )}
                          Thêm Kỹ Thuật Viên
                        </button>
                      </form>

                      {(loadingCandidates || availableWorkspaceTechs.length > 0) && (
                        <div className="rounded-xl border border-cyan-200/70 bg-white/90 p-2.5 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-cyan-800">
                              Có sẵn trong tổ chức ({availableWorkspaceTechs.length})
                            </span>
                            <span className="text-[10px] text-slate-400">Bấm để thêm ngay</span>
                          </div>
                          {loadingCandidates ? (
                            <p className="text-[11px] text-slate-400 py-1">Đang tải thành viên tổ chức...</p>
                          ) : (
                            <div className="max-h-32 overflow-y-auto space-y-1 pr-0.5">
                              {availableWorkspaceTechs.map((candidate) => (
                                <button
                                  key={candidate.id}
                                  type="button"
                                  disabled={assigningRole === 'TECHNICIAN'}
                                  onClick={() => void assignStaffByEmail('TECHNICIAN', candidate.email)}
                                  className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-cyan-50 border border-transparent hover:border-cyan-200 text-left transition-all cursor-pointer disabled:opacity-50 group"
                                >
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs font-bold text-slate-800 truncate group-hover:text-cyan-800">
                                      {candidate.fullName}
                                    </p>
                                    <p className="text-[10px] text-slate-500 truncate">{candidate.email}</p>
                                  </div>
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-cyan-700 bg-cyan-100 group-hover:bg-cyan-600 group-hover:text-white px-2 py-0.5 rounded-md transition-colors flex-shrink-0">
                                    <UserPlus className="w-3 h-3" /> Chọn
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}

                  {/* Danh sách Kỹ thuật viên */}
                  {loadingStaff ? (
                    <div className="flex items-center justify-center py-3 gap-2 text-slate-400 text-xs">
                      <div className="w-4 h-4 border-2 border-slate-200 border-t-cyan-600 rounded-full animate-spin" />
                      <span>Đang tải danh sách Kỹ thuật viên...</span>
                    </div>
                  ) : technicians.length === 0 && pendingTechnicians.length === 0 ? (
                    <p className="text-slate-400 text-xs font-medium italic py-1">Chưa có Kỹ thuật viên nào được phân công.</p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {technicians.map((staff: any) => (
                        <div
                          key={staff.id}
                          className="p-2.5 bg-white border border-cyan-200/80 rounded-xl flex justify-between items-center shadow-sm group/staff"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <div className="w-8 h-8 rounded-lg bg-cyan-100 text-cyan-700 border border-cyan-200 shadow-sm flex items-center justify-center font-bold text-xs uppercase flex-shrink-0">
                              {staff.user?.fullName?.split(' ').pop()?.substring(0, 2) || 'KT'}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-slate-800 truncate">{staff.user?.fullName || staff.user?.email || 'Kỹ thuật viên'}</p>
                              <span className="text-[10px] text-slate-500 truncate block">{staff.user?.email}</span>
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-cyan-700 bg-cyan-50 border border-cyan-200/70 px-1.5 py-0.5 rounded-full mt-1">
                                <CheckCircle className="w-2.5 h-2.5" /> Đã tham gia
                              </span>
                            </div>
                          </div>

                          {isOwner && (
                            <button
                              onClick={() => setStaffToUnassign(staff)}
                              disabled={unassigningId === staff.userId}
                              className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all ml-1 flex-shrink-0 cursor-pointer disabled:opacity-50"
                              title="Gỡ khỏi trang trại"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                      {pendingTechnicians.map((inv) => (
                        <div
                          key={inv.id}
                          className="p-2.5 bg-amber-50/60 border border-amber-200 rounded-xl flex justify-between items-center shadow-2xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 border border-amber-200 flex items-center justify-center flex-shrink-0">
                              <Clock className="w-4 h-4" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-slate-800 truncate">{inv.email}</p>
                              <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded-full">
                                  <Clock className="w-2.5 h-2.5" /> Chờ đăng ký
                                </span>
                                <span className="text-[10px] text-slate-500">
                                  {formatExpiryDays(inv.expiresAt)}
                                </span>
                              </div>
                            </div>
                          </div>

                          {isOwner && (
                            <div className="flex items-center gap-0.5 ml-1 flex-shrink-0">
                              <button
                                type="button"
                                onClick={() => void assignStaffByEmail('TECHNICIAN', inv.email, true)}
                                disabled={assigningRole === 'TECHNICIAN' || cancelingInviteId === inv.id}
                                className="p-1.5 text-slate-400 hover:text-cyan-600 hover:bg-cyan-50 rounded-lg transition-all cursor-pointer disabled:opacity-50"
                                title="Gửi lại email lời mời"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleCancelInvitation(inv)}
                                disabled={cancelingInviteId === inv.id}
                                className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all cursor-pointer disabled:opacity-50"
                                title="Huỷ lời mời"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

            </div>

            {/* Footer */}
            <div className="p-6 border-t border-slate-100/50 bg-slate-50/80">
              <button 
                onClick={onClose}
                className="w-full py-3 bg-slate-200/70 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors shadow-sm"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Xác Nhận Gỡ Nhân Sự Khỏi Trang Trại */}
      {staffToUnassign && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl w-full max-w-sm shadow-2xl p-6 text-center animate-in zoom-in-95 duration-200 border border-slate-100">
            <div className="w-16 h-16 bg-red-50 text-red-500 rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-inner border border-red-100">
              <Trash2 className="w-8 h-8" />
            </div>
            <h3 className="text-lg font-black text-slate-800 mb-2">
              Xác nhận gỡ nhân sự
            </h3>
            <p className="text-slate-600 text-xs mb-4 leading-relaxed">
              Bạn có chắc chắn muốn gỡ{' '}
              <span className="font-bold text-slate-900">
                {staffToUnassign.user?.fullName || staffToUnassign.user?.email || 'thành viên này'}
              </span>{' '}
              khỏi trang trại <span className="font-bold text-blue-700">{farm.name}</span> không?
            </p>
            <div className="p-3 bg-amber-50 border border-amber-200/80 rounded-2xl text-[11px] text-amber-800 font-medium mb-5 text-left flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
              <span>
                Sau khi gỡ, nhân sự này sẽ không còn quyền truy cập dữ liệu và nhật ký của trang trại.
              </span>
            </div>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setStaffToUnassign(null)}
                disabled={unassigningId === (staffToUnassign.userId || staffToUnassign.id)}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition-colors text-xs cursor-pointer disabled:opacity-50"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={confirmUnassign}
                disabled={unassigningId === (staffToUnassign.userId || staffToUnassign.id)}
                className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl transition-all shadow-md shadow-red-500/20 text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {unassigningId === (staffToUnassign.userId || staffToUnassign.id) ? (
                  <div className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Gỡ ngay</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {pondToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl w-full max-w-sm shadow-2xl p-6 text-center animate-in zoom-in-95 duration-200 border border-slate-100">
            <div className="w-16 h-16 bg-red-50 text-red-500 rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-inner border border-red-100">
              <Trash2 className="w-8 h-8" />
            </div>
            <h3 className="text-lg font-black text-slate-800 mb-2">Xác nhận xóa ao nuôi</h3>
            <p className="text-slate-600 text-xs mb-5 leading-relaxed">
              Bạn có chắc chắn muốn xóa ao <span className="font-bold text-slate-900">{pondToDelete.name}</span> khỏi trang trại <span className="font-bold text-blue-700">{farm.name}</span>? Dữ liệu vụ nuôi và nhật ký gắn với ao này sẽ bị xóa.
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setPondToDelete(null)}
                disabled={deletingPond}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition-colors text-xs cursor-pointer disabled:opacity-50"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={() => void confirmDeletePond()}
                disabled={deletingPond}
                className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl transition-all shadow-md shadow-red-500/20 text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {deletingPond ? (
                  <div className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Xóa ao</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      <PondDetailPanel 
        pond={viewingPond} 
        isOpen={!!viewingPond} 
        onClose={() => setViewingPond(null)} 
      />
    </>
  );
}
