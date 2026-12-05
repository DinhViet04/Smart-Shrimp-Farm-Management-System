import { useState, useEffect, useEffectEvent } from 'react';
import {
  ArrowLeft,
  Save,
  AlertCircle,
  Users,
  FlaskConical,
  UserCheck,
  Trash2,
  Mail,
  CheckCircle,
  Clock,
  Building2,
  UserPlus,
} from 'lucide-react';
import { farmService, type WorkspaceStaffCandidate } from '../../services/farm.service';
import { apiFetch } from '../../utils/api';
import { getErrorMessage } from '../../utils/errors';

const PROVINCES = [
  "An Giang", "Bà Rịa - Vũng Tàu", "Bắc Giang", "Bắc Kạn", "Bạc Liêu", "Bắc Ninh", "Bến Tre", "Bình Định", "Bình Dương", "Bình Phước", "Bình Thuận", "Cà Mau", "Cần Thơ", "Cao Bằng", "Đà Nẵng", "Đắk Lắk", "Đắk Nông", "Điện Biên", "Đồng Nai", "Đồng Tháp", "Gia Lai", "Hà Giang", "Hà Nam", "Hà Nội", "Hà Tĩnh", "Hải Dương", "Hải Phòng", "Hậu Giang", "Hòa Bình", "Hưng Yên", "Khánh Hòa", "Kiên Giang", "Kon Tum", "Lai Châu", "Lâm Đồng", "Lạng Sơn", "Lào Cai", "Long An", "Nam Định", "Nghệ An", "Ninh Bình", "Ninh Thuận", "Phú Thọ", "Phú Yên", "Quảng Bình", "Quảng Nam", "Quảng Ngãi", "Quảng Ninh", "Quảng Trị", "Sóc Trăng", "Sơn La", "Tây Ninh", "Thái Bình", "Thái Nguyên", "Thanh Hóa", "Thừa Thiên Huế", "Tiền Giang", "TP Hồ Chí Minh", "Trà Vinh", "Tuyên Quang", "Vĩnh Long", "Vĩnh Phúc", "Yên Bái"
];

interface AssignedStaffMember {
  id?: string;
  invitationId?: string;
  fullName?: string;
  email: string;
  role: 'FARMER' | 'TECHNICIAN';
  phone?: string;
  status: 'assigned' | 'invited';
  expiresAt?: string;
}

interface FarmFormPageProps {
  onBack: () => void;
  onSuccess: (message: string, createdFarmId?: string, type?: 'success' | 'error') => void;
  initialData?: any;
}

export default function FarmFormPage({ onBack, onSuccess, initialData }: FarmFormPageProps) {
  const [formData, setFormData] = useState<{
    workspaceId: string;
    name: string;
    address: string;
    area: number | string;
    description: string;
    status: string;
    farmingModel: string;
  }>({
    workspaceId: localStorage.getItem('active_workspace_id') || '',
    name: '',
    address: '',
    area: '',
    description: '',
    status: 'ACTIVE',
    farmingModel: 'HIGH_TECH',
  });
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [workspaces, setWorkspaces] = useState<Array<{ id: string; name: string }>>([]);
  const [workspaceCandidates, setWorkspaceCandidates] = useState<WorkspaceStaffCandidate[]>([]);
  const [loadingCandidates, setLoadingCandidates] = useState(false);

  const [assignedStaff, setAssignedStaff] = useState<AssignedStaffMember[]>([]);
  const [pendingInvites, setPendingInvites] = useState<{ email: string; role: 'FARMER' | 'TECHNICIAN' }[]>([]);

  const [farmerEmailInput, setFarmerEmailInput] = useState('');
  const [isSearchingFarmer, setIsSearchingFarmer] = useState(false);
  const [farmerSearchError, setFarmerSearchError] = useState<string | null>(null);
  const [farmerSearchSuccess, setFarmerSearchSuccess] = useState<string | null>(null);

  const [techEmailInput, setTechEmailInput] = useState('');
  const [isSearchingTech, setIsSearchingTech] = useState(false);
  const [techSearchError, setTechSearchError] = useState<string | null>(null);
  const [techSearchSuccess, setTechSearchSuccess] = useState<string | null>(null);

  const user = JSON.parse(localStorage.getItem('user') || '{}');

  const [loadingStaff, setLoadingStaff] = useState(false);
  const [removingStaffEmail, setRemovingStaffEmail] = useState<string | null>(null);
  const [staffToUnassign, setStaffToUnassign] = useState<AssignedStaffMember | null>(null);

  const resolveStaffRole = (s: any): 'FARMER' | 'TECHNICIAN' => {
    const farmRole = (s.role || '').toUpperCase();
    if (farmRole === 'TECHNICIAN') return 'TECHNICIAN';
    if (farmRole === 'FARMER') return 'FARMER';

    const userRole = (s.user?.role || '').toUpperCase();
    if (userRole === 'TECHNICIAN') return 'TECHNICIAN';

    return 'FARMER';
  };

  const loadCurrentStaff = async (farmId?: string) => {
    const id = farmId || initialData?.id;
    if (id) {
      setLoadingStaff(true);
      try {
        const [staff, invitations] = await Promise.all([
          farmService.getStaff(id),
          farmService.getInvitations(id).catch(() => []),
        ]);
        const assignedItems: AssignedStaffMember[] = staff.map((s: any) => ({
          id: s.user?.id || s.userId,
          fullName: s.user?.fullName || 'Thành viên',
          email: s.user?.email || '',
          role: resolveStaffRole(s),
          phone: s.user?.phone,
          status: 'assigned' as const,
        }));
        const assignedEmailSet = new Set(assignedItems.map((a) => a.email.toLowerCase()));
        const invitedItems: AssignedStaffMember[] = invitations
          .filter((inv) => !assignedEmailSet.has(inv.email.toLowerCase()))
          .map((inv) => ({
            invitationId: inv.id,
            email: inv.email,
            role: inv.role === 'TECHNICIAN' ? 'TECHNICIAN' : 'FARMER',
            status: 'invited' as const,
            expiresAt: inv.expiresAt,
          }));
        setAssignedStaff([...assignedItems, ...invitedItems]);
      } catch (e) {
        console.error('Failed to load farm staff', e);
      } finally {
        setLoadingStaff(false);
      }
    }
  };

  const loadStaffForFarm = useEffectEvent((farmId: string) => {
    void loadCurrentStaff(farmId);
  });

  useEffect(() => {
    if (initialData?.id) {
      setFormData({
        workspaceId: initialData.workspaceId || '',
        name: initialData.name || '',
        address: initialData.address || '',
        area: initialData.area !== undefined && initialData.area !== null ? initialData.area : '',
        description: initialData.description || '',
        status: initialData.status || 'ACTIVE',
        farmingModel: initialData.farmingModel || 'HIGH_TECH',
      });
      loadStaffForFarm(initialData.id);
    } else {
      setFormData({
        workspaceId: localStorage.getItem('active_workspace_id') || '',
        name: '',
        address: '',
        area: '',
        description: '',
        status: 'ACTIVE',
        farmingModel: 'HIGH_TECH',
      });
      setAssignedStaff([]);
      setPendingInvites([]);
    }
    setError(null);
    setFarmerEmailInput('');
    setTechEmailInput('');
    setFarmerSearchError(null);
    setFarmerSearchSuccess(null);
    setTechSearchError(null);
    setTechSearchSuccess(null);
    setStaffToUnassign(null);
  }, [initialData]);

  useEffect(() => {
    let cancelled = false;
    void apiFetch('/api/workspaces')
      .then(async (response) => {
        if (!response.ok) throw new Error('Không thể tải workspace');
        return response.json() as Promise<Array<{ id: string; name: string; status: string }>>;
      })
      .then((items) => {
        if (!cancelled) setWorkspaces(items.filter((item) => item.status === 'ACTIVE'));
      })
      .catch(() => {
        if (!cancelled) setWorkspaces([]);
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const activeWsId = formData.workspaceId || initialData?.workspaceId || '';
    if (!activeWsId) {
      setWorkspaceCandidates([]);
      return;
    }
    let cancelled = false;
    setLoadingCandidates(true);
    void farmService
      .getWorkspaceStaffCandidates(activeWsId)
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
  }, [formData.workspaceId, initialData?.workspaceId]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleAddFarmer = async (overrideCandidate?: WorkspaceStaffCandidate) => {
    setFarmerSearchError(null);
    setFarmerSearchSuccess(null);
    const email = (overrideCandidate?.email ?? farmerEmailInput).trim();
    if (!email) {
      setFarmerSearchError('Vui lòng chọn hoặc nhập địa chỉ email của Nông dân.');
      return;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      setFarmerSearchError('Email không đúng định dạng. Hãy chọn thành viên gợi ý bên dưới hoặc nhập email hợp lệ (VD: user@example.com).');
      return;
    }
    if (user?.email && user.email.toLowerCase() === email.toLowerCase()) {
      setFarmerSearchError('Không thể thêm chính email của Chủ trang trại vào danh sách nhân sự.');
      return;
    }
    const alreadyInList = assignedStaff.some(s => s.email.toLowerCase() === email.toLowerCase())
      || pendingInvites.some(p => p.email.toLowerCase() === email.toLowerCase());
    if (alreadyInList) {
      setFarmerSearchError('Email này đã có trong danh sách thành viên trang trại.');
      return;
    }
    const matchedCandidate =
      overrideCandidate ||
      workspaceCandidates.find(
        (c) => c.role === 'FARMER' && c.email.toLowerCase() === email.toLowerCase(),
      );
    setIsSearchingFarmer(true);
    try {
      if (initialData?.id) {
        const result = await farmService.inviteByEmail(initialData.id, email, 'FARMER');
        await loadCurrentStaff();
        setFarmerSearchSuccess(
          result.message || `Đã thêm ${result.email} vào trang trại và nhóm chat.`,
        );
      } else {
        setPendingInvites(prev => [...prev, { email, role: 'FARMER' }]);
        setAssignedStaff(prev => [
          ...prev,
          {
            id: matchedCandidate?.id,
            fullName: matchedCandidate?.fullName,
            email,
            role: 'FARMER',
            status: matchedCandidate ? 'assigned' : 'invited',
          },
        ]);
        setFarmerSearchSuccess(
          matchedCandidate
            ? `Đã chọn ${matchedCandidate.fullName} — sẽ tự động gán vào trang trại & nhóm chat khi lưu.`
            : 'Đã thêm vào danh sách — sẽ tự động gửi lời mời & thêm vào nhóm chat khi tạo trang trại.',
        );
      }
      setFarmerEmailInput('');
    } catch (err) {
      setFarmerSearchError(getErrorMessage(err) || 'Không thể thêm Nông dân.');
    } finally {
      setIsSearchingFarmer(false);
    }
  };

  const handleAddTech = async (overrideCandidate?: WorkspaceStaffCandidate) => {
    setTechSearchError(null);
    setTechSearchSuccess(null);
    const email = (overrideCandidate?.email ?? techEmailInput).trim();
    if (!email) {
      setTechSearchError('Vui lòng chọn hoặc nhập địa chỉ email của Kỹ thuật viên.');
      return;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      setTechSearchError('Email không đúng định dạng. Hãy chọn thành viên gợi ý bên dưới hoặc nhập email hợp lệ (VD: user@example.com).');
      return;
    }
    if (user?.email && user.email.toLowerCase() === email.toLowerCase()) {
      setTechSearchError('Không thể thêm chính email của Chủ trang trại vào danh sách nhân sự.');
      return;
    }
    const alreadyInList = assignedStaff.some(s => s.email.toLowerCase() === email.toLowerCase())
      || pendingInvites.some(p => p.email.toLowerCase() === email.toLowerCase());
    if (alreadyInList) {
      setTechSearchError('Email này đã có trong danh sách thành viên trang trại.');
      return;
    }
    const matchedCandidate =
      overrideCandidate ||
      workspaceCandidates.find(
        (c) => c.role === 'TECHNICIAN' && c.email.toLowerCase() === email.toLowerCase(),
      );
    setIsSearchingTech(true);
    try {
      if (initialData?.id) {
        const result = await farmService.inviteByEmail(initialData.id, email, 'TECHNICIAN');
        await loadCurrentStaff();
        setTechSearchSuccess(
          result.message || `Đã thêm ${result.email} vào trang trại và nhóm chat.`,
        );
      } else {
        setPendingInvites(prev => [...prev, { email, role: 'TECHNICIAN' }]);
        setAssignedStaff(prev => [
          ...prev,
          {
            id: matchedCandidate?.id,
            fullName: matchedCandidate?.fullName,
            email,
            role: 'TECHNICIAN',
            status: matchedCandidate ? 'assigned' : 'invited',
          },
        ]);
        setTechSearchSuccess(
          matchedCandidate
            ? `Đã chọn ${matchedCandidate.fullName} — sẽ tự động gán vào trang trại & nhóm chat khi lưu.`
            : 'Đã thêm vào danh sách — sẽ tự động gửi lời mời & thêm vào nhóm chat khi tạo trang trại.',
        );
      }
      setTechEmailInput('');
    } catch (err) {
      setTechSearchError(getErrorMessage(err) || 'Không thể thêm Kỹ thuật viên.');
    } finally {
      setIsSearchingTech(false);
    }
  };

  const handleRemoveStaff = async (staffMember: AssignedStaffMember) => {
    const isEditing = !!initialData?.id;
    const isJoined = staffMember.status === 'assigned' && !!staffMember.id;

    if (isEditing && isJoined) {
      setStaffToUnassign(staffMember);
    } else if (isEditing && staffMember.status === 'invited' && staffMember.invitationId) {
      setRemovingStaffEmail(staffMember.email);
      setError(null);
      try {
        await farmService.cancelInvitation(initialData.id, staffMember.invitationId);
        await loadCurrentStaff();
      } catch (err) {
        setError(getErrorMessage(err) || 'Không thể huỷ lời mời đang chờ.');
      } finally {
        setRemovingStaffEmail(null);
      }
    } else {
      setAssignedStaff(prev => prev.filter(s => s.email !== staffMember.email));
      setPendingInvites(prev => prev.filter(p => p.email !== staffMember.email));
    }
  };

  const confirmUnassignStaff = async () => {
    if (!staffToUnassign || !initialData?.id || !staffToUnassign.id) return;
    setRemovingStaffEmail(staffToUnassign.email);
    setError(null);
    try {
      await farmService.unassignStaff(initialData.id, staffToUnassign.id);
      await loadCurrentStaff();
      setStaffToUnassign(null);
    } catch (err) {
      setError(getErrorMessage(err) || 'Không thể gỡ phân công nhân sự này.');
    } finally {
      setRemovingStaffEmail(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = formData.name.trim();
    if (trimmedName.length < 2) {
      setError('Tên trang trại phải có ít nhất 2 ký tự.');
      return;
    }

    const trimmedAddress = formData.address.trim();
    if (!trimmedAddress) {
      setError('Vui lòng chọn Tỉnh/Thành phố cho trang trại.');
      return;
    }

    const parsedArea = parseFloat(String(formData.area));
    if (isNaN(parsedArea) || parsedArea <= 0) {
      setError('Vui lòng nhập diện tích trang trại hợp lệ (lớn hơn 0 m²).');
      return;
    }

    setIsLoading(true);

    try {
      const submitData = {
        ...formData,
        name: trimmedName,
        address: trimmedAddress,
        area: parsedArea,
      };

      if (initialData) {
        const { workspaceId: _workspaceId, ...updateData } = submitData;
        void _workspaceId;
        await farmService.update(initialData.id, updateData);
        onSuccess('Cập nhật trang trại thành công!');
      } else {
        const ownerId = user?.id || user?.userId || user?.sub;
        const newFarm = await farmService.create({ ...submitData, ...(ownerId && { ownerId }) });
        if (pendingInvites.length === 0 || !newFarm?.id) {
          onSuccess('Tạo trang trại và khởi tạo Nhóm Chat thành công!', newFarm?.id);
        } else {
          const results = await Promise.allSettled(
            pendingInvites.map(invite =>
              farmService.inviteByEmail(newFarm.id, invite.email, invite.role)
            )
          );
          const problems = results.flatMap((result, index) => {
            const email = pendingInvites[index].email;
            if (result.status === 'rejected') {
              return [`${email}: ${getErrorMessage(result.reason) || 'không thể mời'}`];
            }
            if (result.value.emailSent === false) {
              return [`${email}: đã thêm nhưng không gửi được email thông báo`];
            }
            return [];
          });
          const okCount = pendingInvites.length - problems.length;
          if (problems.length === 0) {
            onSuccess(
              `Tạo trang trại thành công và đã gửi email mời tới ${okCount} nhân sự!`,
              newFarm.id,
            );
          } else {
            onSuccess(
              `Đã tạo trang trại, nhưng ${problems.length}/${pendingInvites.length} lời mời gặp lỗi — ${problems.join('; ')}. Bạn có thể mời lại trong mục Sửa trang trại.`,
              newFarm.id,
              'error',
            );
          }
        }
      }
      onBack();
    } catch (err) {
      setError(getErrorMessage(err) || 'Đã có lỗi xảy ra. Vui lòng thử lại.');
    } finally {
      setIsLoading(false);
    }
  };

  const farmers = assignedStaff.filter(s => s.role === 'FARMER');
  const technicians = assignedStaff.filter(s => s.role === 'TECHNICIAN');

  const assignedEmailsLower = new Set([
    ...assignedStaff.map((s) => s.email.toLowerCase()),
    ...pendingInvites.map((p) => p.email.toLowerCase()),
    ...(user?.email ? [String(user.email).toLowerCase()] : []),
  ]);

  const farmerQuery = farmerEmailInput.trim().toLowerCase();
  const availableWorkspaceFarmers = workspaceCandidates.filter(
    (c) =>
      c.role === 'FARMER' &&
      !assignedEmailsLower.has(c.email.toLowerCase()) &&
      (!farmerQuery ||
        c.fullName.toLowerCase().includes(farmerQuery) ||
        c.email.toLowerCase().includes(farmerQuery)),
  );

  const techQuery = techEmailInput.trim().toLowerCase();
  const availableWorkspaceTechs = workspaceCandidates.filter(
    (c) =>
      c.role === 'TECHNICIAN' &&
      !assignedEmailsLower.has(c.email.toLowerCase()) &&
      (!techQuery ||
        c.fullName.toLowerCase().includes(techQuery) ||
        c.email.toLowerCase().includes(techQuery)),
  );

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12 animate-in fade-in duration-300">
      {/* Header & Breadcrumb */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white/90 backdrop-blur-xl p-5 rounded-3xl shadow-sm border border-slate-200/80">
        <div className="flex items-center gap-3.5">
          <button
            type="button"
            onClick={onBack}
            disabled={isLoading}
            className="w-11 h-11 rounded-2xl border border-slate-200 bg-slate-50 hover:bg-blue-600 hover:text-white hover:border-blue-600 text-slate-600 flex items-center justify-center transition-all cursor-pointer disabled:opacity-50"
            title="Quay lại danh sách trang trại"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-400">
              <span onClick={onBack} className="hover:text-blue-600 cursor-pointer transition-colors">
                Danh Sách Trang Trại
              </span>
              <span>/</span>
              <span className="text-blue-600 font-bold">
                {initialData ? 'Chỉnh Sửa Trang Trại' : 'Thêm Trang Trại Mới'}
              </span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-slate-800 tracking-tight mt-0.5 flex items-center gap-2">
              <Building2 className="w-6 h-6 text-blue-600" />
              <span>{initialData ? 'Chỉnh Sửa Trang Trại' : 'Thêm Trang Trại Mới'}</span>
            </h2>
          </div>
        </div>

        <button
          type="button"
          onClick={onBack}
          disabled={isLoading}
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

      <form id="farm-form-page" onSubmit={handleSubmit} className="space-y-6">
        {/* Card 1: Thông tin trang trại */}
        <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm p-6 space-y-5">
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
            <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Building2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-800">Thông tin trang trại</h3>
              <p className="text-xs text-slate-500">Khai báo thông tin cơ bản và mô hình nuôi trồng</p>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-700">
              Tổ chức sở hữu <span className="text-red-500">*</span>
            </label>
            <select
              name="workspaceId"
              value={formData.workspaceId}
              onChange={handleChange}
              required
              disabled={Boolean(initialData)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-2.5 text-sm text-slate-700 outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-70"
            >
              <option value="">-- Chọn tổ chức --</option>
              {workspaces.map((workspace) => (
                <option key={workspace.id} value={workspace.id}>
                  {workspace.name}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-slate-400">
              Trang trại và toàn bộ dữ liệu ao, vụ nuôi sẽ thuộc tổ chức này. Không thể đổi tại màn chỉnh sửa.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">
                Tên Trang Trại <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                name="name"
                value={formData.name}
                onChange={handleChange}
                required
                className="w-full px-4 py-2.5 text-sm rounded-xl border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none transition-all text-slate-700 bg-slate-50/70 focus:bg-white"
                placeholder="VD: Trại Bạc Liêu 1"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">
                Tỉnh/Thành phố <span className="text-red-500">*</span>
              </label>
              <select
                name="address"
                value={formData.address}
                onChange={handleChange}
                required
                className="w-full px-4 py-2.5 text-sm rounded-xl border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none transition-all text-slate-700 bg-slate-50/70 focus:bg-white"
              >
                <option value="" disabled>-- Chọn Tỉnh/Thành phố --</option>
                {PROVINCES.map(p => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">
                Diện Tích (m²) <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                name="area"
                value={formData.area}
                onChange={handleChange}
                min="0"
                step="any"
                required
                className="w-full px-4 py-2.5 text-sm rounded-xl border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none transition-all text-slate-700 bg-slate-50/70 focus:bg-white"
                placeholder="VD: 5000"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">Trạng Thái</label>
              <select
                name="status"
                value={formData.status}
                onChange={handleChange}
                className="w-full px-4 py-2.5 text-sm rounded-xl border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none transition-all text-slate-700 bg-slate-50/70 focus:bg-white"
              >
                <option value="ACTIVE">Hoạt động (Active)</option>
                <option value="INACTIVE">Tạm ngưng (Inactive)</option>
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-700 flex items-center gap-1">
              Mô hình nuôi tôm <span className="text-red-500">*</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <label
                className={`flex items-center justify-between p-4 rounded-2xl border-2 cursor-pointer transition-all ${
                  formData.farmingModel === 'TRADITIONAL'
                    ? 'border-blue-600 bg-blue-50/50 ring-2 ring-blue-500/10'
                    : 'border-slate-200 bg-slate-50/40 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <input
                    type="radio"
                    name="farmingModel"
                    value="TRADITIONAL"
                    checked={formData.farmingModel === 'TRADITIONAL'}
                    onChange={handleChange}
                    className="w-4 h-4 text-blue-600 focus:ring-blue-500 cursor-pointer"
                  />
                  <span className="text-sm font-bold text-slate-800">Mô hình truyền thống</span>
                </div>
              </label>

              <label
                className={`flex items-center justify-between p-4 rounded-2xl border-2 cursor-pointer transition-all ${
                  formData.farmingModel === 'HIGH_TECH'
                    ? 'border-blue-600 bg-blue-50/50 ring-2 ring-blue-500/10'
                    : 'border-slate-200 bg-slate-50/40 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <input
                    type="radio"
                    name="farmingModel"
                    value="HIGH_TECH"
                    checked={formData.farmingModel === 'HIGH_TECH'}
                    onChange={handleChange}
                    className="w-4 h-4 text-blue-600 focus:ring-blue-500 cursor-pointer"
                  />
                  <span className="text-sm font-bold text-slate-800">Mô hình công nghệ cao</span>
                </div>
                <span className="text-[10px] font-bold text-blue-700 bg-blue-100/80 px-2 py-0.5 rounded-md border border-blue-200">
                  Khuyên dùng
                </span>
              </label>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-700">Mô Tả</label>
            <textarea
              name="description"
              value={formData.description}
              onChange={handleChange}
              rows={3}
              className="w-full px-4 py-2.5 text-sm rounded-xl border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none transition-all text-slate-700 resize-none bg-slate-50/70 focus:bg-white"
              placeholder="Nhập mô tả thêm (không bắt buộc)"
            />
          </div>
        </div>

        {/* Card 2: Phân công nhân sự */}
        <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                <Users className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-800">
                  {initialData ? 'Quản lý nhân sự trang trại' : 'Phân công nhân sự trang trại'}
                </h3>
                <p className="text-xs text-slate-500">Chọn nhanh thành viên có sẵn trong tổ chức hoặc nhập Gmail để mời mới</p>
              </div>
            </div>
            <span className="text-xs font-semibold text-slate-500">
              Tổng nhân sự: <strong className="text-blue-600">{assignedStaff.length}</strong>
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Luồng 1: Nông Dân */}
            <div className="p-4 bg-emerald-50/40 rounded-2xl border border-emerald-100 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-emerald-600" />
                  <span className="text-xs font-bold text-emerald-950 uppercase tracking-wider">
                    1. Nông Dân (Farmer)
                  </span>
                </div>
                <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                  farmers.length > 0 ? 'bg-emerald-600 text-white' : 'bg-emerald-100 text-emerald-700'
                }`}>
                  Đã thêm: {farmers.length}
                </span>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={farmerEmailInput}
                  onChange={(e) => {
                    setFarmerEmailInput(e.target.value);
                    if (farmerSearchError) setFarmerSearchError(null);
                    if (farmerSearchSuccess) setFarmerSearchSuccess(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleAddFarmer();
                    }
                  }}
                  placeholder="Tìm tên trong tổ chức hoặc nhập Gmail mới..."
                  className="flex-1 px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white text-slate-800 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 transition-all"
                />
                <button
                  type="button"
                  onClick={() => void handleAddFarmer()}
                  disabled={isSearchingFarmer || !farmerEmailInput.trim()}
                  className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-sm flex-shrink-0 cursor-pointer"
                >
                  {isSearchingFarmer ? (
                    <div className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                  ) : (
                    <Mail className="w-3.5 h-3.5" />
                  )}
                  Mời Nông Dân
                </button>
              </div>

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
                    <div className="max-h-36 overflow-y-auto space-y-1 pr-0.5">
                      {availableWorkspaceFarmers.map((candidate) => (
                        <button
                          key={candidate.id}
                          type="button"
                          disabled={isSearchingFarmer}
                          onClick={() => void handleAddFarmer(candidate)}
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

              {farmerSearchError && (
                <div className="p-2.5 bg-red-50 border border-red-200 text-red-600 text-xs font-semibold rounded-xl flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span>{farmerSearchError}</span>
                </div>
              )}
              {farmerSearchSuccess && (
                <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold rounded-xl flex items-center gap-1.5">
                  <CheckCircle className="w-4 h-4 flex-shrink-0" />
                  <span>{farmerSearchSuccess}</span>
                </div>
              )}

              {loadingStaff ? (
                <div className="flex items-center justify-center py-4 gap-2 text-slate-400 text-xs">
                  <div className="w-4 h-4 border-2 border-slate-200 border-t-emerald-600 rounded-full animate-spin" />
                  <span>Đang tải danh sách Nông dân...</span>
                </div>
              ) : farmers.length === 0 ? (
                <p className="text-xs text-slate-400 italic py-1">
                  Chưa có Nông dân nào được thêm. Nhập email để mời.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2 max-h-48 overflow-y-auto pr-0.5">
                  {farmers.map((farmer) => (
                    <div
                      key={farmer.email}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white border border-emerald-200 shadow-2xs"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-slate-800 truncate">
                          {farmer.fullName || farmer.email}
                        </p>
                        <span className="text-[11px] text-slate-500 truncate block">{farmer.email}</span>
                        {farmer.status === 'assigned' ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded-full mt-1">
                            <CheckCircle className="w-2.5 h-2.5" /> Đã tham gia
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded-full mt-1">
                            <Clock className="w-2.5 h-2.5" /> Chờ đăng ký
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={removingStaffEmail === farmer.email}
                        onClick={() => handleRemoveStaff(farmer)}
                        className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                        title="Gỡ khỏi trang trại"
                      >
                        {removingStaffEmail === farmer.email ? (
                          <div className="w-3.5 h-3.5 border-2 border-red-500 border-t-transparent rounded-full animate-spin" />
                        ) : (
                          <Trash2 className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Luồng 2: Kỹ Thuật Viên */}
            <div className="p-4 bg-cyan-50/40 rounded-2xl border border-cyan-100 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FlaskConical className="w-4 h-4 text-cyan-600" />
                  <span className="text-xs font-bold text-cyan-950 uppercase tracking-wider">
                    2. Kỹ Thuật Viên (Technician)
                  </span>
                </div>
                <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                  technicians.length > 0 ? 'bg-cyan-600 text-white' : 'bg-cyan-100 text-cyan-700'
                }`}>
                  Đã thêm: {technicians.length}
                </span>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={techEmailInput}
                  onChange={(e) => {
                    setTechEmailInput(e.target.value);
                    if (techSearchError) setTechSearchError(null);
                    if (techSearchSuccess) setTechSearchSuccess(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleAddTech();
                    }
                  }}
                  placeholder="Tìm tên trong tổ chức hoặc nhập Gmail mới..."
                  className="flex-1 px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white text-slate-800 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100 transition-all"
                />
                <button
                  type="button"
                  onClick={() => void handleAddTech()}
                  disabled={isSearchingTech || !techEmailInput.trim()}
                  className="px-3.5 py-2 bg-cyan-600 hover:bg-cyan-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-sm flex-shrink-0 cursor-pointer"
                >
                  {isSearchingTech ? (
                    <div className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                  ) : (
                    <Mail className="w-3.5 h-3.5" />
                  )}
                  Mời KTV
                </button>
              </div>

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
                    <div className="max-h-36 overflow-y-auto space-y-1 pr-0.5">
                      {availableWorkspaceTechs.map((candidate) => (
                        <button
                          key={candidate.id}
                          type="button"
                          disabled={isSearchingTech}
                          onClick={() => void handleAddTech(candidate)}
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

              {techSearchError && (
                <div className="p-2.5 bg-red-50 border border-red-200 text-red-600 text-xs font-semibold rounded-xl flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span>{techSearchError}</span>
                </div>
              )}
              {techSearchSuccess && (
                <div className="p-2.5 bg-cyan-50 border border-cyan-200 text-cyan-700 text-xs font-semibold rounded-xl flex items-center gap-1.5">
                  <CheckCircle className="w-4 h-4 flex-shrink-0" />
                  <span>{techSearchSuccess}</span>
                </div>
              )}

              {loadingStaff ? (
                <div className="flex items-center justify-center py-4 gap-2 text-slate-400 text-xs">
                  <div className="w-4 h-4 border-2 border-slate-200 border-t-cyan-600 rounded-full animate-spin" />
                  <span>Đang tải danh sách Kỹ thuật viên...</span>
                </div>
              ) : technicians.length === 0 ? (
                <p className="text-xs text-slate-400 italic py-1">
                  Chưa có Kỹ thuật viên nào được thêm. Nhập email để mời.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2 max-h-48 overflow-y-auto pr-0.5">
                  {technicians.map((tech) => (
                    <div
                      key={tech.email}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white border border-cyan-200 shadow-2xs"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-slate-800 truncate">
                          {tech.fullName || tech.email}
                        </p>
                        <span className="text-[11px] text-slate-500 truncate block">{tech.email}</span>
                        {tech.status === 'assigned' ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-cyan-700 bg-cyan-100 px-1.5 py-0.5 rounded-full mt-1">
                            <CheckCircle className="w-2.5 h-2.5" /> Đã tham gia
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded-full mt-1">
                            <Clock className="w-2.5 h-2.5" /> Chờ đăng ký
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={removingStaffEmail === tech.email}
                        onClick={() => handleRemoveStaff(tech)}
                        className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                        title="Gỡ khỏi trang trại"
                      >
                        {removingStaffEmail === tech.email ? (
                          <div className="w-3.5 h-3.5 border-2 border-red-500 border-t-transparent rounded-full animate-spin" />
                        ) : (
                          <Trash2 className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Bottom Actions */}
        <div className="flex items-center justify-end gap-3 bg-white rounded-3xl border border-slate-200/80 shadow-sm p-5">
          <button
            type="button"
            onClick={onBack}
            disabled={isLoading}
            className="px-6 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-200 bg-slate-100 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={isLoading}
            className={`px-6 py-2.5 text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-all flex items-center gap-2 shadow-md shadow-blue-500/20 cursor-pointer ${isLoading ? 'opacity-70 cursor-not-allowed' : ''}`}
          >
            {isLoading ? (
              <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            <span>{initialData ? 'Cập Nhật Trang Trại' : 'Lưu Trang Trại'}</span>
          </button>
        </div>
      </form>

      {/* Modal Xác Nhận Gỡ Nhân Sự Khỏi Trang Trại */}
      {staffToUnassign && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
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
                {staffToUnassign.fullName || staffToUnassign.email}
              </span>{' '}
              ({staffToUnassign.role === 'TECHNICIAN' ? 'Kỹ thuật viên' : 'Nông dân'}) khỏi trang trại{' '}
              <span className="font-bold text-blue-700">{initialData?.name || 'này'}</span> không?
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
                disabled={removingStaffEmail === staffToUnassign.email}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition-colors text-xs cursor-pointer disabled:opacity-50"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={confirmUnassignStaff}
                disabled={removingStaffEmail === staffToUnassign.email}
                className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl transition-all shadow-md shadow-red-500/20 text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {removingStaffEmail === staffToUnassign.email ? (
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
    </div>
  );
}
