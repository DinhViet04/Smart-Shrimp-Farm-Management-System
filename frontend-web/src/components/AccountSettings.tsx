import {
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ChangeEvent,
} from "react";
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCircle2,
  Building2,
  FlaskConical,
  Users,
  Info,
  LifeBuoy,
  Trash2,
  X,
} from "lucide-react";
import { apiFetch, logoutSession } from "../utils/api";
import DeleteAccountPanel from "./DeleteAccountPanel";
import SupportTicketAttachment from "./SupportTicketAttachment";
import { createNotificationSocket } from "../services/realtime";
import { useRealtimeRefresh } from "../hooks/useRealtimeRefresh";

type TabKey = "profile" | "security" | "workspace" | "support" | "delete";

type ProfileForm = {
  fullName: string;
  email: string;
  phone: string;
  address: string;
  avatarUrl?: string;
  role?: string;
};

type PasswordForm = {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
};

type FeedbackState = {
  type: "success" | "error" | "info";
  message: string;
} | null;

const initialPasswordForm: PasswordForm = {
  currentPassword: "",
  newPassword: "",
  confirmPassword: "",
};

const getRoleBadgeInfo = (role?: string) => {
  switch (role) {
    case "ADMIN":
      return {
        name: "Quản trị viên (ADMIN)",
        desc: "Toàn quyền quản trị hệ thống, quản lý người dùng & trang trại",
        badgeBg: "bg-purple-50 border-purple-200 text-purple-800",
        icon: <ShieldCheck className="w-5 h-5 text-purple-600" />,
      };
    case "TECHNICIAN":
      return {
        name: "Kỹ thuật viên (TECHNICIAN)",
        desc: "Giám sát chỉ số nước, cảnh báo môi trường, sức khỏe tôm & mẫu kích cỡ",
        badgeBg: "bg-cyan-50 border-cyan-200 text-cyan-800",
        icon: <FlaskConical className="w-5 h-5 text-cyan-600" />,
      };
    case "FARMER":
      return {
        name: "Nông dân (FARMER)",
        desc: "Nhập nhật ký ao, lượng thức ăn hằng ngày, tôm hao & nhiệt độ",
        badgeBg: "bg-emerald-50 border-emerald-200 text-emerald-800",
        icon: <Users className="w-5 h-5 text-emerald-600" />,
      };
    case "FARM_MANAGER":
    default:
      return {
        name: "Quản lý trang trại (FARM MANAGER)",
        desc: "Quản lý ao nuôi, nhân sự, chi phí, kho bãi & quy trình nuôi",
        badgeBg: "bg-blue-50 border-blue-200 text-blue-800",
        icon: <Building2 className="w-5 h-5 text-blue-600" />,
      };
  }
};

export default function AccountSettings({
  initialTab = "profile",
  tabRequestKey,
}: {
  initialTab?: TabKey;
  tabRequestKey?: number;
} = {}) {
  const [activeTab, setActiveTab] = useState<TabKey>(initialTab);
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<ProfileForm>({
    fullName: "",
    email: "",
    phone: "",
    address: "",
    role: "FARM_MANAGER",
  });
  const [currentSavedRole, setCurrentSavedRole] =
    useState<string>("FARM_MANAGER");
  const [passwordForm, setPasswordForm] =
    useState<PasswordForm>(initialPasswordForm);
  const [showPassword, setShowPassword] = useState({
    current: false,
    next: false,
    confirm: false,
  });
  const [avatarPreview, setAvatarPreview] = useState<string>("");
  const [submittingProfile, setSubmittingProfile] = useState(false);
  const [submittingPassword, setSubmittingPassword] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackState>(null);
  const [hasPassword, setHasPassword] = useState<boolean>(true);
  const [isGoogleAccount, setIsGoogleAccount] = useState<boolean>(false);

  const apiUrl = import.meta.env.VITE_API_URL || "http://localhost:3000";

  useEffect(() => {
    if (tabRequestKey) {
      setActiveTab(initialTab);
    }
  }, [initialTab, tabRequestKey]);

  useEffect(() => {
    let cancelled = false;
    void apiFetch(`${apiUrl}/api/users/profile`)
      .then(async (response) => {
        if (!response.ok) throw new Error("Không thể tải hồ sơ");
        return response.json();
      })
      .then((data) => {
        if (cancelled) return;
        const userRole = data.role || "FARM_MANAGER";
        const nextProfile: ProfileForm = {
          fullName: data.fullName || "",
          email: data.email || "",
          phone: data.phone || "",
          address: data.address || "",
          avatarUrl: data.avatarUrl || "",
          role: userRole,
        };
        setProfile(nextProfile);
        setCurrentSavedRole(userRole);
        setAvatarPreview(data.avatarUrl || "");
        setHasPassword(data.hasPassword ?? true);
        setIsGoogleAccount(data.isGoogleAccount ?? false);
        const currentUser = JSON.parse(localStorage.getItem("user") || "{}");
        localStorage.setItem(
          "user",
          JSON.stringify({ ...currentUser, ...nextProfile }),
        );
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setFeedback({
            type: "error",
            message: error instanceof Error ? error.message : "Đã xảy ra lỗi",
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [apiUrl]);

  const validateProfile = () => {
    if (!profile.fullName.trim()) {
      return "Họ và tên là bắt buộc";
    }
    if (
      profile.fullName.trim().length < 3 ||
      profile.fullName.trim().length > 100
    ) {
      return "Họ và tên phải có từ 3 đến 100 ký tự";
    }
    if (profile.phone && !/^(0|\+84)(\d{9,10})$/.test(profile.phone)) {
      return "Số điện thoại không đúng định dạng";
    }
    if (profile.address && profile.address.length > 100) {
      return "Địa chỉ tối đa 100 ký tự";
    }
    return "";
  };

  const validatePassword = () => {
    if (hasPassword && !passwordForm.currentPassword.trim()) {
      return "Mật khẩu hiện tại là bắt buộc";
    }
    if (passwordForm.newPassword.length < 8) {
      return "Mật khẩu mới phải có ít nhất 8 ký tự";
    }
    if (!/[A-Z]/.test(passwordForm.newPassword)) {
      return "Mật khẩu mới phải có ít nhất 1 chữ hoa";
    }
    if (!/[a-z]/.test(passwordForm.newPassword)) {
      return "Mật khẩu mới phải có ít nhất 1 chữ thường";
    }
    if (!/\d/.test(passwordForm.newPassword)) {
      return "Mật khẩu mới phải có ít nhất 1 số";
    }
    if (!/[^A-Za-z0-9]/.test(passwordForm.newPassword)) {
      return "Mật khẩu mới phải có ít nhất 1 ký tự đặc biệt";
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      return "Xác nhận mật khẩu không khớp";
    }
    return "";
  };

  const handleProfileSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const validationError = validateProfile();
    if (validationError) {
      setFeedback({ type: "error", message: validationError });
      return;
    }

    await executeSaveProfile();
  };

  const executeSaveProfile = async () => {
    try {
      setSubmittingProfile(true);
      setFeedback(null);
      const response = await apiFetch(`${apiUrl}/api/users/profile`, {
        method: "PATCH",
        body: JSON.stringify({
          fullName: profile.fullName.trim(),
          phone: profile.phone.trim() || undefined,
          address: profile.address.trim() || undefined,
          avatarUrl: avatarPreview || profile.avatarUrl || undefined,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          Array.isArray(data.message)
            ? data.message[0]
            : data.message || "Cập nhật hồ sơ thất bại",
        );
      }

      const savedRole = data.role || currentSavedRole;

      setProfile((current) => ({
        ...current,
        role: savedRole,
        avatarUrl: avatarPreview || current.avatarUrl || "",
      }));
      setCurrentSavedRole(savedRole);

      const currentUser = JSON.parse(localStorage.getItem("user") || "{}");
      localStorage.setItem(
        "user",
        JSON.stringify({
          ...currentUser,
          ...profile,
          role: savedRole,
          avatarUrl: avatarPreview || profile.avatarUrl || "",
        }),
      );
      setFeedback({ type: "success", message: "Cập nhật hồ sơ thành công" });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Đã xảy ra lỗi";
      setFeedback({ type: "error", message });
    } finally {
      setSubmittingProfile(false);
    }
  };

  const handlePasswordSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const validationError = validatePassword();
    if (validationError) {
      setFeedback({ type: "error", message: validationError });
      return;
    }

    try {
      setSubmittingPassword(true);
      setFeedback(null);
      const response = await apiFetch(`${apiUrl}/api/users/password`, {
        method: "PATCH",
        body: JSON.stringify({
          currentPassword: hasPassword
            ? passwordForm.currentPassword
            : undefined,
          newPassword: passwordForm.newPassword,
          confirmPassword: passwordForm.confirmPassword,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          Array.isArray(data.message)
            ? data.message[0]
            : data.message ||
                (hasPassword
                  ? "Đổi mật khẩu thất bại"
                  : "Tạo mật khẩu thất bại"),
        );
      }

      setPasswordForm(initialPasswordForm);
      setHasPassword(true);
      setFeedback({
        type: "success",
        message:
          data.message ||
          "Cập nhật mật khẩu thành công. Vui lòng đăng nhập lại.",
      });
      setTimeout(async () => {
        await logoutSession();
        window.location.href = "/login";
      }, 1200);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Đã xảy ra lỗi";
      setFeedback({ type: "error", message });
    } finally {
      setSubmittingPassword(false);
    }
  };

  const handleAvatarChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    if (!["image/jpeg", "image/png"].includes(file.type)) {
      setFeedback({ type: "error", message: "Chỉ hỗ trợ ảnh JPG hoặc PNG" });
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setFeedback({ type: "error", message: "Ảnh tối đa 5MB" });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      setAvatarPreview(result);
      setFeedback({
        type: "success",
        message: "Ảnh đại diện đã sẵn sàng để lưu",
      });
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="w-full max-w-7xl mx-auto space-y-6 relative z-10">
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm shadow-slate-200/60">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="mt-2 text-2xl font-bold text-slate-900">
              Cài đặt tài khoản
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Quản lý hồ sơ cá nhân và bảo mật đăng nhập của bạn.
            </p>
          </div>
          <div className="rounded-2xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm font-semibold text-blue-700">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4" />
              Bảo mật được nâng cao
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
        <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-200/60">
          <div className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-600">
            <p className="font-semibold text-slate-800">
              Chọn mục cần chỉnh sửa
            </p>
          </div>
          <div className="mt-4 space-y-2">
            {[
              {
                key: "profile",
                label: "Hồ sơ",
                icon: <UserCircle2 className="h-4 w-4" />,
              },
              {
                key: "security",
                label: "Bảo mật",
                icon: <Lock className="h-4 w-4" />,
              },
              ...(currentSavedRole === "FARM_MANAGER"
                ? [
                    {
                      key: "workspace",
                      label: "Workspace",
                      icon: <Building2 className="h-4 w-4" />,
                    },
                  ]
                : []),
              ...(currentSavedRole === "ADMIN"
                ? []
                : [
                    {
                      key: "support",
                      label: "Hỗ trợ",
                      icon: <LifeBuoy className="h-4 w-4" />,
                    },
                  ]),
              {
                key: "delete",
                label: "Xoá tài khoản",
                icon: <Trash2 className="h-4 w-4" />,
              },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setActiveTab(item.key as TabKey);
                  setFeedback(null);
                }}
                className={`flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-sm font-semibold transition-all ${
                  activeTab === item.key
                    ? "bg-blue-600 text-white shadow-lg shadow-blue-500/20"
                    : "bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                }`}
              >
                {item.icon}
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm shadow-slate-200/60">
          {feedback && (
            <div
              className={`mb-6 rounded-2xl border px-4 py-3 text-sm ${feedback.type === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-rose-200 bg-rose-50 text-rose-700"}`}
            >
              {feedback.message}
            </div>
          )}

          {loading ? (
            <div className="flex min-h-[240px] items-center justify-center rounded-2xl bg-slate-50">
              <div className="text-center">
                <Loader2 className="mx-auto h-8 w-8 animate-spin text-blue-600" />
                <p className="mt-3 text-sm font-medium text-slate-500">
                  Đang tải dữ liệu...
                </p>
              </div>
            </div>
          ) : activeTab === "profile" ? (
            <form className="space-y-6" onSubmit={handleProfileSubmit}>
              <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
                <div className="flex flex-col items-center gap-3 rounded-3xl border border-slate-200 bg-slate-50 p-6 lg:min-w-[220px]">
                  <div className="relative">
                    {avatarPreview ? (
                      <img
                        src={avatarPreview}
                        alt="Avatar preview"
                        className="h-24 w-24 rounded-full object-cover shadow-md"
                      />
                    ) : (
                      <div className="flex h-24 w-24 items-center justify-center rounded-full bg-blue-100 text-blue-700 shadow-md">
                        <UserCircle2 className="h-12 w-12" />
                      </div>
                    )}
                    <label className="absolute bottom-0 right-0 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-sm transition hover:text-blue-600">
                      <Camera className="h-4 w-4" />
                      <input
                        type="file"
                        accept="image/png,image/jpeg"
                        onChange={handleAvatarChange}
                        className="hidden"
                      />
                    </label>
                  </div>
                  <div className="text-center">
                    <p className="text-sm font-semibold text-slate-800">
                      Ảnh đại diện
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      JPG/PNG · tối đa 5MB
                    </p>
                  </div>
                  <label className="cursor-pointer rounded-full border border-blue-200 bg-white px-4 py-2 text-sm font-semibold text-blue-700 transition hover:bg-blue-50">
                    Thay đổi ảnh đại diện
                    <input
                      type="file"
                      accept="image/png,image/jpeg"
                      onChange={handleAvatarChange}
                      className="hidden"
                    />
                  </label>
                </div>

                <div className="flex-1 space-y-4">
                  {/* Current Role Banner (Placed above Full Name) */}
                  {(() => {
                    const badgeInfo = getRoleBadgeInfo(currentSavedRole);
                    return (
                      <div
                        className={`p-4 rounded-2xl border ${badgeInfo.badgeBg} flex items-center justify-between`}
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-white flex items-center justify-center shadow-sm flex-shrink-0">
                            {badgeInfo.icon}
                          </div>
                          <div>
                            <div className="text-sm font-extrabold">
                              {badgeInfo.name}
                            </div>
                            <div className="text-xs opacity-90 mt-0.5 leading-tight">
                              {badgeInfo.desc}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  <div>
                    <label className="mb-2 block text-sm font-semibold text-slate-700">
                      Họ và tên
                    </label>
                    <input
                      value={profile.fullName}
                      onChange={(event) =>
                        setProfile((current) => ({
                          ...current,
                          fullName: event.target.value,
                        }))
                      }
                      className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:bg-white focus:ring-4 focus:ring-blue-100"
                      placeholder="Nhập họ và tên"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="block text-sm font-semibold text-slate-700">
                        Email
                      </label>
                      {isGoogleAccount && (
                        <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full border border-blue-200">
                          Tài khoản Google
                        </span>
                      )}
                    </div>
                    <input
                      value={profile.email}
                      readOnly
                      className="w-full cursor-not-allowed rounded-2xl border border-slate-200 bg-slate-100 px-4 py-3 text-sm text-slate-500 outline-none"
                    />
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <div>
                      <label className="mb-2 block text-sm font-semibold text-slate-700">
                        Số điện thoại
                      </label>
                      <input
                        value={profile.phone}
                        onChange={(event) =>
                          setProfile((current) => ({
                            ...current,
                            phone: event.target.value,
                          }))
                        }
                        className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:bg-white focus:ring-4 focus:ring-blue-100"
                        placeholder="0901234567"
                      />
                    </div>
                    <div>
                      <label className="mb-2 block text-sm font-semibold text-slate-700">
                        Địa chỉ
                      </label>
                      <input
                        value={profile.address}
                        onChange={(event) =>
                          setProfile((current) => ({
                            ...current,
                            address: event.target.value,
                          }))
                        }
                        className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:bg-white focus:ring-4 focus:ring-blue-100"
                        placeholder="Nhập địa chỉ"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  disabled={submittingProfile}
                  className="inline-flex items-center gap-2 rounded-full bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-70"
                  type="submit"
                >
                  {submittingProfile ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : null}
                  Lưu thay đổi
                </button>
              </div>
            </form>
          ) : activeTab === "workspace" ? (
            <WorkspaceMemberSettings />
          ) : activeTab === "support" ? (
            <SupportRequestPanel />
          ) : activeTab === "delete" ? (
            <DeleteAccountPanel />
          ) : (
            <form className="space-y-6" onSubmit={handlePasswordSubmit}>
              {!hasPassword && (
                <div className="rounded-2xl border border-blue-200 bg-blue-50/80 p-4 text-xs text-blue-900 flex items-start gap-3 shadow-sm">
                  <Info className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-bold text-blue-950 text-sm">
                      Tài khoản đăng nhập Google
                    </div>
                    <p className="text-blue-800 leading-relaxed">
                      Tài khoản của bạn hiện chưa có mật khẩu trực tiếp. Bạn chỉ
                      cần nhập <strong>Mật khẩu mới</strong> và{" "}
                      <strong>Xác nhận mật khẩu mới</strong> để hoàn tất thiết
                      lập. Sau khi tạo thành công, hệ thống sẽ tự động gửi email
                      thông báo xác nhận về hộp thư Gmail của bạn.
                    </p>
                  </div>
                </div>
              )}

              <div className="space-y-4">
                {hasPassword && (
                  <div>
                    <label className="mb-2 block text-sm font-semibold text-slate-700">
                      Mật khẩu hiện tại
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword.current ? "text" : "password"}
                        value={passwordForm.currentPassword}
                        onChange={(event) =>
                          setPasswordForm((current) => ({
                            ...current,
                            currentPassword: event.target.value,
                          }))
                        }
                        className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 pr-12 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:bg-white focus:ring-4 focus:ring-blue-100"
                        placeholder="Nhập mật khẩu hiện tại"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setShowPassword((current) => ({
                            ...current,
                            current: !current.current,
                          }))
                        }
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        {showPassword.current ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                <div>
                  <label className="mb-2 block text-sm font-semibold text-slate-700">
                    {hasPassword ? "Mật khẩu mới" : "Tạo mật khẩu mới"}
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword.next ? "text" : "password"}
                      value={passwordForm.newPassword}
                      onChange={(event) =>
                        setPasswordForm((current) => ({
                          ...current,
                          newPassword: event.target.value,
                        }))
                      }
                      className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 pr-12 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:bg-white focus:ring-4 focus:ring-blue-100"
                      placeholder="Ít nhất 8 ký tự"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setShowPassword((current) => ({
                          ...current,
                          next: !current.next,
                        }))
                      }
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      {showPassword.next ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="mb-2 block text-sm font-semibold text-slate-700">
                    Xác nhận mật khẩu mới
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword.confirm ? "text" : "password"}
                      value={passwordForm.confirmPassword}
                      onChange={(event) =>
                        setPasswordForm((current) => ({
                          ...current,
                          confirmPassword: event.target.value,
                        }))
                      }
                      className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 pr-12 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:bg-white focus:ring-4 focus:ring-blue-100"
                      placeholder="Nhập lại mật khẩu mới"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setShowPassword((current) => ({
                          ...current,
                          confirm: !current.confirm,
                        }))
                      }
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      {showPassword.confirm ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
                <p className="font-semibold text-slate-800">
                  Yêu cầu mật khẩu mới
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  <li>Tối thiểu 8 ký tự</li>
                  <li>Có ít nhất 1 chữ hoa</li>
                  <li>Có ít nhất 1 chữ thường</li>
                  <li>Có ít nhất 1 số</li>
                  <li>Có ít nhất 1 ký tự đặc biệt</li>
                </ul>
              </div>

              <div className="flex justify-end">
                <button
                  disabled={submittingPassword}
                  className="inline-flex items-center gap-2 rounded-full bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-70 shadow-sm"
                  type="submit"
                >
                  {submittingPassword ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : null}
                  {hasPassword ? "Đổi mật khẩu" : "Tạo mật khẩu mới"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

type MemberWorkspace = { id: string; name: string };

type AddRole = "TECHNICIAN" | "FARMER" | "FARM_MANAGER";

type WorkspaceMemberRow = {
  id: string;
  /** OWNER = người tạo tổ chức; các đồng quản lý khác là MEMBER */
  role: "OWNER" | "ADMIN" | "MEMBER";
  isActive: boolean;
  user: {
    id: string;
    fullName: string;
    email: string;
    role: string;
    isActive: boolean;
  };
};

/** Nhóm hiển thị trong danh sách thành viên tổ chức (theo thứ tự) */
const MEMBER_GROUPS: Array<{
  key: string;
  label: string;
  hint: string;
  badge: string;
  match: (member: WorkspaceMemberRow) => boolean;
}> = [
  {
    key: "manager",
    label: "Đồng quản lý",
    hint: "Cùng quản lý mọi trang trại; chỉ người tạo vô hiệu hoá được đồng quản lý",
    badge: "bg-blue-100 text-blue-700",
    match: (m) => m.isActive && m.user.role === "FARM_MANAGER",
  },
  {
    key: "technician",
    label: "Kỹ thuật viên",
    hint: "Làm việc tại trang trại được phân công",
    badge: "bg-cyan-100 text-cyan-700",
    match: (m) => m.isActive && m.user.role === "TECHNICIAN",
  },
  {
    key: "farmer",
    label: "Nông dân",
    hint: "Làm việc tại trang trại được phân công",
    badge: "bg-emerald-100 text-emerald-700",
    match: (m) =>
      m.isActive && !["FARM_MANAGER", "TECHNICIAN"].includes(m.user.role),
  },
  {
    key: "inactive",
    label: "Đã vô hiệu hoá",
    hint: "Không còn truy cập trang trại của tổ chức",
    badge: "bg-slate-200 text-slate-600",
    match: (m) => !m.isActive,
  },
];

const SYSTEM_ROLE_LABEL: Record<string, string> = {
  FARM_MANAGER: "Quản lý trang trại",
  TECHNICIAN: "Kỹ thuật viên",
  FARMER: "Nông dân",
};

function readCurrentUser(): { id?: string; role?: string } {
  try {
    return JSON.parse(localStorage.getItem("user") || "{}");
  } catch {
    return {};
  }
}

function WorkspaceMemberSettings() {
  const [currentUser] = useState(readCurrentUser);
  const canManage =
    currentUser.role === "FARM_MANAGER" || currentUser.role === "ADMIN";
  const [workspaces, setWorkspaces] = useState<MemberWorkspace[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [workspaceId, setWorkspaceId] = useState("");
  const [members, setMembers] = useState<WorkspaceMemberRow[]>([]);
  const [email, setEmail] = useState("");
  const [addRole, setAddRole] = useState<AddRole>("TECHNICIAN");
  const [busy, setBusy] = useState(false);
  const [pendingTransfer, setPendingTransfer] =
    useState<WorkspaceMemberRow | null>(null);
  const [message, setMessage] = useState<FeedbackState>(null);
  const [revision, setRevision] = useState(0);

  useRealtimeRefresh(
    ["workspaces", "users"],
    () => setRevision((value) => value + 1),
    { enabled: canManage },
  );

  const activeCount = members.filter((member) => member.isActive).length;

  useEffect(() => {
    if (!canManage) {
      setLoaded(true);
      return;
    }
    let cancelled = false;
    void apiFetch("/api/workspaces")
      .then(async (response) => {
        if (!response.ok) throw new Error("Không thể tải tổ chức");
        return response.json() as Promise<MemberWorkspace[]>;
      })
      .then((data) => {
        if (cancelled) return;
        setWorkspaces(data);
        const storedWorkspaceId = localStorage.getItem("active_workspace_id");
        setWorkspaceId(
          (value) =>
            data.find((workspace) => workspace.id === value)?.id ||
            data.find((workspace) => workspace.id === storedWorkspaceId)?.id ||
            data[0]?.id ||
            "",
        );
      })
      .catch((error: unknown) => {
        if (!cancelled)
          setMessage({
            type: "error",
            message:
              error instanceof Error ? error.message : "Không thể tải tổ chức",
          });
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [canManage]);

  useEffect(() => {
    if (!workspaceId) return;
    let cancelled = false;
    void apiFetch(`/api/workspaces/${workspaceId}/members`)
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok)
          throw new Error(body.message || "Không thể tải thành viên tổ chức");
        return body as WorkspaceMemberRow[];
      })
      .then((value) => {
        if (!cancelled) setMembers(value);
      })
      .catch((error: unknown) => {
        if (!cancelled)
          setMessage({
            type: "error",
            message:
              error instanceof Error
                ? error.message
                : "Không thể tải thành viên",
          });
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, revision]);

  const addCoManager = async () => {
    try {
      setBusy(true);
      const response = await apiFetch(
        `/api/workspaces/${workspaceId}/members`,
        {
          method: "POST",
          body: JSON.stringify({ email: email.trim(), role: addRole }),
        },
      );
      const body = await response.json().catch(() => ({}));
      if (!response.ok)
        throw new Error(body.message || "Không thể thêm thành viên");
      setEmail("");
      setMessage({
        type: "success",
        message: body.message || "Đã thêm thành viên.",
      });
      setRevision((value) => value + 1);
    } catch (error) {
      setMessage({
        type: "error",
        message:
          error instanceof Error ? error.message : "Không thể thêm thành viên",
      });
    } finally {
      setBusy(false);
    }
  };

  const toggleMember = async (member: WorkspaceMemberRow) => {
    try {
      setBusy(true);
      const response = await apiFetch(
        `/api/workspaces/${workspaceId}/members/${member.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ isActive: !member.isActive }),
        },
      );
      const body = await response.json().catch(() => ({}));
      if (!response.ok)
        throw new Error(body.message || "Không thể cập nhật thành viên");
      setMessage({
        type: "success",
        message: member.isActive
          ? `Đã vô hiệu hoá ${member.user.fullName}. Họ không còn truy cập các trang trại của tổ chức.`
          : `Đã kích hoạt lại ${member.user.fullName}.`,
      });
      setRevision((value) => value + 1);
    } catch (error) {
      setMessage({
        type: "error",
        message:
          error instanceof Error
            ? error.message
            : "Không thể cập nhật thành viên",
      });
    } finally {
      setBusy(false);
    }
  };

  const transferFounder = async (member: WorkspaceMemberRow) => {
    try {
      setBusy(true);
      const response = await apiFetch(
        `/api/workspaces/${workspaceId}/founder`,
        {
          method: "PATCH",
          body: JSON.stringify({ newFounderId: member.user.id }),
        },
      );
      const body = await response.json().catch(() => ({}));
      if (!response.ok)
        throw new Error(
          body.message || "Không thể nhượng quyền người tạo tổ chức",
        );
      setPendingTransfer(null);
      setMessage({
        type: "success",
        message: `Đã chuyển quyền người tạo tổ chức cho ${member.user.fullName}.`,
      });
      setRevision((value) => value + 1);
    } catch (error) {
      setMessage({
        type: "error",
        message:
          error instanceof Error
            ? error.message
            : "Không thể nhượng quyền người tạo tổ chức",
      });
    } finally {
      setBusy(false);
    }
  };

  const isSystemAdmin = currentUser.role === "ADMIN";
  // Người tạo tổ chức (hoặc Admin hệ thống) mới vô hiệu hoá được đồng quản lý
  const iAmFounder =
    isSystemAdmin ||
    members.some(
      (m) => m.user.id === currentUser.id && m.role === "OWNER" && m.isActive,
    );

  const renderMemberRow = (member: WorkspaceMemberRow) => {
    const isSelf = member.user.id === currentUser.id;
    const isFounder = member.role === "OWNER";
    const isCoManager = member.user.role === "FARM_MANAGER";
    // Người tạo: chỉ Admin hệ thống vô hiệu hoá được. Đồng quản lý: chỉ người tạo
    // vô hiệu hoá / kích hoạt lại. Nhân sự: mọi đồng quản lý.
    const canToggle =
      !isSelf &&
      (isFounder
        ? isSystemAdmin || !member.isActive
        : !isCoManager || iAmFounder);
    const canTransferFounder =
      iAmFounder && !isFounder && isCoManager && member.isActive && !isSelf;
    return (
      <div
        key={member.id}
        className={`flex flex-wrap items-center justify-between gap-3 py-4 ${member.isActive ? "" : "opacity-60"}`}
      >
        <div>
          <p className="text-sm font-bold">
            {member.user.fullName}
            {isFounder && (
              <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-700">
                Người tạo
              </span>
            )}
            {isSelf && (
              <span className="ml-2 text-xs font-medium text-slate-400">
                (bạn)
              </span>
            )}
          </p>
          <p className="text-xs text-slate-500">
            {member.user.email}
            {!member.isActive &&
              ` · ${SYSTEM_ROLE_LABEL[member.user.role] ?? member.user.role}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canTransferFounder && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setPendingTransfer(member)}
              className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800 transition hover:bg-amber-100 disabled:opacity-40 cursor-pointer"
            >
              Nhượng quyền người tạo
            </button>
          )}
          {canToggle && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void toggleMember(member)}
              className="rounded-xl border px-3 py-2 text-xs font-bold disabled:opacity-40 cursor-pointer"
            >
              {member.isActive ? "Vô hiệu hóa" : "Kích hoạt"}
            </button>
          )}
        </div>
      </div>
    );
  };

  if (loaded && (!canManage || !workspaces.length)) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 text-sm leading-6 text-slate-600">
        {canManage ? (
          <>
            Bạn chưa thuộc tổ chức nào. Hãy nhờ một đồng quản lý thêm email của
            bạn, hoặc liên hệ Quản trị viên để tạo tổ chức mới.
          </>
        ) : (
          <>
            Chỉ <strong>đồng quản lý</strong> (tài khoản Quản lý trang trại) mới
            quản lý được thành viên tổ chức.
          </>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-blue-100 bg-blue-50 p-5">
        <span className="text-xs font-bold uppercase tracking-wider text-blue-600">
          Tổ chức của bạn
        </span>
        <h3 className="mt-1 text-lg font-bold text-slate-900">
          Đồng quản lý &amp; thành viên
        </h3>
        <p className="mt-1 text-sm leading-6 text-slate-600">
          Đồng quản lý cùng quản lý tất cả trang trại trong tổ chức. Thêm Kỹ
          thuật viên, Nông dân hoặc đồng quản lý bằng Gmail ngay tại đây.
        </p>
      </div>
      {message && (
        <div
          className={`rounded-2xl border p-4 text-sm ${message.type === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-rose-200 bg-rose-50 text-rose-700"}`}
        >
          {message.message}
        </div>
      )}
      {workspaces.length > 1 && (
        <label className="block text-sm font-semibold">
          Tổ chức
          <select
            value={workspaceId}
            onChange={(event) => {
              setMessage(null);
              setWorkspaceId(event.target.value);
            }}
            className="mt-2 w-full rounded-2xl border border-slate-200 p-3"
          >
            {workspaces.map((workspace) => (
              <option key={workspace.id} value={workspace.id}>
                {workspace.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void addCoManager();
        }}
        className="grid gap-2 rounded-2xl border bg-slate-50 p-4 md:grid-cols-[1fr_auto_auto]"
      >
        <input
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="Gmail của người cần thêm"
          className="min-w-0 rounded-xl border p-2.5"
        />
        <select
          value={addRole}
          onChange={(event) => setAddRole(event.target.value as AddRole)}
          className="rounded-xl border p-2.5"
        >
          <option value="TECHNICIAN">Kỹ thuật viên</option>
          <option value="FARMER">Nông dân</option>
          {iAmFounder && <option value="FARM_MANAGER">Đồng quản lý</option>}
        </select>
        <button
          type="submit"
          disabled={busy || !email.trim() || !workspaceId}
          className="rounded-xl bg-blue-600 px-4 py-2.5 font-semibold text-white disabled:opacity-50"
        >
          Thêm thành viên
        </button>
        <ul className="list-disc space-y-0.5 pl-5 text-xs text-slate-500 md:col-span-3">
          <li>
            Email đã có tài khoản <strong>đúng vai trò</strong>: được thêm vào
            tổ chức ngay.
          </li>
          <li>
            Email <strong>chưa có tài khoản</strong>: hệ thống gửi lời mời qua
            Gmail; người nhận đăng nhập Google bằng email đó là vào tổ chức với
            đúng vai trò đã chọn.
          </li>
          <li>
            Kỹ thuật viên / Nông dân cần được{" "}
            <strong>phân công vào trang trại</strong> (mục Quản lý Trang Trại)
            để bắt đầu làm việc.
          </li>
          <li>
            {iAmFounder ? (
              <>
                Chỉ <strong>người tạo tổ chức</strong> (là bạn) mới thêm được
                đồng quản lý; Nông dân / Kỹ thuật viên không thể làm đồng quản
                lý.
              </>
            ) : (
              <>
                Chỉ <strong>người tạo tổ chức</strong> mới thêm được đồng quản
                lý.
              </>
            )}
          </li>
        </ul>
      </form>
      <div className="space-y-4">
        <h4 className="text-sm font-bold">
          Danh sách thành viên ({activeCount} đang hoạt động)
        </h4>
        {MEMBER_GROUPS.map((group) => {
          const rows = members.filter(group.match);
          if (!rows.length) return null;
          return (
            <section key={group.key}>
              <div className="mb-2 flex items-center gap-2">
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-bold ${group.badge}`}
                >
                  {group.label}
                </span>
                <span className="text-xs font-semibold text-slate-400">
                  {rows.length}
                </span>
                <span className="hidden text-xs text-slate-400 sm:inline">
                  · {group.hint}
                </span>
              </div>
              <div className="divide-y rounded-2xl border px-4">
                {rows.map(renderMemberRow)}
              </div>
            </section>
          );
        })}
        {!members.length && (
          <p className="rounded-2xl border py-8 text-center text-sm text-slate-500">
            Chưa có thành viên.
          </p>
        )}
      </div>
      {pendingTransfer && (
        <div
          className="fixed inset-0 z-[220] flex items-center justify-center bg-slate-950/55 p-4"
          onClick={() => {
            if (!busy) setPendingTransfer(null);
          }}
        >
          <section
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl"
          >
            <h3 className="text-lg font-bold text-slate-900">
              Nhượng quyền người tạo tổ chức?
            </h3>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              <strong>{pendingTransfer.user.fullName}</strong> sẽ trở thành
              người tạo mới của tổ chức và có quyền thêm/vô hiệu hóa các đồng
              quản lý khác. Bạn vẫn là đồng quản lý của tổ chức.
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setPendingTransfer(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void transferFounder(pendingTransfer)}
                className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-4 py-2 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Xác nhận nhượng quyền
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

type UserSupportTicket = {
  id: string;
  subject: string;
  description: string;
  status: "OPEN" | "IN_PROGRESS" | "RESOLVED" | "CLOSED";
  priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  scope: "SYSTEM" | "WORKSPACE";
  createdAt: string;
  updatedAt?: string;
  resolvedAt?: string | null;
  resolution?: string | null;
  attachment?: { contentType: string } | null;
  workspace: { id?: string; name: string } | null;
  assignedTo?: { fullName: string; email?: string } | null;
};

type UserSupportTab = "all" | "OPEN" | "IN_PROGRESS" | "RESOLVED" | "CLOSED";

function SupportRequestPanel() {
  const [workspaces, setWorkspaces] = useState<
    Array<{ id: string; name: string }>
  >([]);
  const [tickets, setTickets] = useState<UserSupportTicket[]>([]);
  const [view, setView] = useState<"list" | "create">("list");
  const [tab, setTab] = useState<UserSupportTab>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedTicket, setSelectedTicket] =
    useState<UserSupportTicket | null>(null);
  const [form, setForm] = useState({
    scope: "SYSTEM" as "SYSTEM" | "WORKSPACE",
    workspaceId: "",
    subject: "",
    description: "",
    priority: "MEDIUM",
  });
  const [saving, setSaving] = useState(false);
  const [loadingTickets, setLoadingTickets] = useState(true);
  const [message, setMessage] = useState<FeedbackState>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(null), 4500);
    return () => window.clearTimeout(timer);
  }, [message]);

  useEffect(() => {
    let cancelled = false;
    setLoadingTickets(true);
    void Promise.all([
      apiFetch("/api/workspaces"),
      apiFetch("/api/support-tickets?pageSize=100"),
    ])
      .then(async ([workspaceResponse, ticketResponse]) => {
        if (!workspaceResponse.ok || !ticketResponse.ok) {
          throw new Error("Không thể tải dữ liệu hỗ trợ");
        }
        return Promise.all([
          workspaceResponse.json() as Promise<
            Array<{ id: string; name: string }>
          >,
          ticketResponse.json() as Promise<{ items: UserSupportTicket[] }>,
        ]);
      })
      .then(([workspaceData, ticketData]) => {
        if (!cancelled) {
          setWorkspaces(workspaceData);
          setTickets(ticketData.items);
          setForm((current) => ({
            ...current,
            workspaceId: current.workspaceId || workspaceData[0]?.id || "",
          }));
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setMessage({
            type: "error",
            message:
              error instanceof Error
                ? error.message
                : "Không thể tải dữ liệu hỗ trợ",
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingTickets(false);
      });
    return () => {
      cancelled = true;
    };
  }, [revision]);

  useEffect(() => {
    const token = localStorage.getItem("accessToken");
    if (!token) return;
    const socket = createNotificationSocket({
      transports: ["websocket", "polling"],
      reconnectionAttempts: 10,
    });
    const handleUpdated = (
      updated: Partial<UserSupportTicket> & Pick<UserSupportTicket, "id">,
    ) => {
      setTickets((current) =>
        current.map((ticket) =>
          ticket.id === updated.id ? { ...ticket, ...updated } : ticket,
        ),
      );
      setSelectedTicket((current) =>
        current?.id === updated.id ? { ...current, ...updated } : current,
      );
    };
    socket.on("supportTicketUpdated", handleUpdated);
    return () => {
      socket.off("supportTicketUpdated", handleUpdated);
      socket.disconnect();
    };
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const response = await apiFetch("/api/support-tickets", {
        method: "POST",
        body: JSON.stringify({
          scope: form.scope,
          ...(form.scope === "WORKSPACE"
            ? { workspaceId: form.workspaceId }
            : {}),
          subject: form.subject,
          description: form.description,
          priority: form.priority,
        }),
      });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(
          Array.isArray(body.message)
            ? body.message.join(". ")
            : body.message || "Không thể gửi yêu cầu",
        );
      }
      setMessage({
        type: "success",
        message: "Đã gửi yêu cầu hỗ trợ đến đội vận hành SSFM.",
      });
      setForm((current) => ({
        ...current,
        subject: "",
        description: "",
        priority: "MEDIUM",
      }));
      setTab("all");
      setView("list");
      setRevision((value) => value + 1);
    } catch (error) {
      setMessage({
        type: "error",
        message:
          error instanceof Error ? error.message : "Không thể gửi yêu cầu",
      });
    } finally {
      setSaving(false);
    }
  };

  const statusMeta: Record<
    string,
    { label: string; badge: string; activeTab: string }
  > = {
    OPEN: {
      label: "Mới",
      badge: "border-blue-200 bg-blue-50 text-blue-700",
      activeTab: "bg-blue-600 text-white shadow-xs",
    },
    IN_PROGRESS: {
      label: "Đang xử lý",
      badge: "border-amber-200 bg-amber-50 text-amber-700",
      activeTab: "bg-amber-500 text-white shadow-xs",
    },
    RESOLVED: {
      label: "Đã xử lý",
      badge: "border-emerald-200 bg-emerald-50 text-emerald-700",
      activeTab: "bg-emerald-600 text-white shadow-xs",
    },
    CLOSED: {
      label: "Đã đóng",
      badge: "border-slate-200 bg-slate-100 text-slate-600",
      activeTab: "bg-slate-700 text-white shadow-xs",
    },
  };

  const priorityMeta: Record<string, { label: string; className: string }> = {
    URGENT: {
      label: "Khẩn cấp",
      className: "bg-rose-600 text-white font-bold",
    },
    HIGH: {
      label: "Cao",
      className: "border border-amber-300 bg-amber-100 text-amber-900 font-bold",
    },
    MEDIUM: {
      label: "Trung bình",
      className: "border border-blue-200 bg-blue-50 text-blue-700 font-semibold",
    },
    LOW: {
      label: "Thấp",
      className:
        "border border-slate-200 bg-slate-100 text-slate-600 font-medium",
    },
  };

  const statusCounts = useMemo(
    () => ({
      all: tickets.length,
      OPEN: tickets.filter((t) => t.status === "OPEN").length,
      IN_PROGRESS: tickets.filter((t) => t.status === "IN_PROGRESS").length,
      RESOLVED: tickets.filter((t) => t.status === "RESOLVED").length,
      CLOSED: tickets.filter((t) => t.status === "CLOSED").length,
    }),
    [tickets],
  );

  const visibleTickets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tickets.filter((ticket) => {
      if (tab !== "all" && ticket.status !== tab) return false;
      if (!q) return true;
      return (
        ticket.subject.toLowerCase().includes(q) ||
        (ticket.description || "").toLowerCase().includes(q) ||
        (ticket.workspace?.name || "hệ thống ssfm").toLowerCase().includes(q)
      );
    });
  }, [tickets, tab, searchQuery]);

  const formIncomplete =
    !form.subject.trim() ||
    !form.description.trim() ||
    (form.scope === "WORKSPACE" && !form.workspaceId);

  const formatDateTime = (value?: string | null) => {
    if (!value) return "—";
    return new Date(value).toLocaleString("vi-VN", {
      dateStyle: "short",
      timeStyle: "short",
    });
  };

  if (view === "create") {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => setView("list")}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          Quay lại danh sách yêu cầu
        </button>

        {message && (
          <div
            className={`flex items-center justify-between gap-3 rounded-2xl border p-4 text-sm ${
              message.type === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-rose-200 bg-rose-50 text-rose-700"
            }`}
          >
            <span>{message.message}</span>
            <button
              type="button"
              onClick={() => setMessage(null)}
              className="text-current opacity-60 hover:opacity-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <form
          onSubmit={submit}
          className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
        >
          <div className="border-b border-blue-100 bg-gradient-to-r from-blue-50 to-cyan-50 px-5 py-4 sm:px-6">
            <div className="flex items-start gap-3">
              <span className="rounded-xl bg-blue-600 p-2.5 text-white shadow-xs">
                <LifeBuoy className="h-5 w-5" />
              </span>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Gửi yêu cầu hỗ trợ mới
                </h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  Mô tả vấn đề cụ thể để đội vận hành xử lý đúng nơi và nhanh hơn.
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-5 p-5 sm:p-6">
            <fieldset>
              <legend className="text-sm font-semibold text-slate-700">
                Vấn đề của bạn liên quan đến đâu?
              </legend>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  aria-pressed={form.scope === "SYSTEM"}
                  onClick={() => setForm({ ...form, scope: "SYSTEM" })}
                  className={
                    "rounded-2xl border p-4 text-left transition cursor-pointer " +
                    (form.scope === "SYSTEM"
                      ? "border-blue-500 bg-blue-50 ring-2 ring-blue-100"
                      : "border-slate-200 hover:border-blue-300 hover:bg-slate-50")
                  }
                >
                  <span className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <ShieldCheck className="h-4 w-4 text-blue-600" /> Hệ thống
                    SSFM
                  </span>
                  <span className="mt-1.5 block text-xs leading-5 text-slate-500">
                    Lỗi giao diện, tài khoản, đăng nhập, thông báo hoặc hiệu năng.
                  </span>
                </button>
                <button
                  type="button"
                  aria-pressed={form.scope === "WORKSPACE"}
                  onClick={() => setForm({ ...form, scope: "WORKSPACE" })}
                  className={
                    "rounded-2xl border p-4 text-left transition cursor-pointer " +
                    (form.scope === "WORKSPACE"
                      ? "border-blue-500 bg-blue-50 ring-2 ring-blue-100"
                      : "border-slate-200 hover:border-blue-300 hover:bg-slate-50")
                  }
                >
                  <span className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <Building2 className="h-4 w-4 text-blue-600" /> Workspace
                  </span>
                  <span className="mt-1.5 block text-xs leading-5 text-slate-500">
                    Vấn đề về dữ liệu, quyền truy cập, thành viên hoặc trang trại.
                  </span>
                </button>
              </div>
            </fieldset>

            {form.scope === "WORKSPACE" && (
              <label className="block text-sm font-semibold text-slate-700">
                Workspace
                <select
                  required
                  value={form.workspaceId}
                  onChange={(event) =>
                    setForm({ ...form, workspaceId: event.target.value })
                  }
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
                >
                  <option value="">Chọn workspace</option>
                  {workspaces.map((workspace) => (
                    <option key={workspace.id} value={workspace.id}>
                      {workspace.name}
                    </option>
                  ))}
                </select>
                {!workspaces.length && (
                  <span className="mt-1.5 block text-xs font-normal text-amber-700">
                    Bạn chưa thuộc workspace đang hoạt động. Hãy chọn Hệ thống
                    SSFM để báo lỗi chung.
                  </span>
                )}
              </label>
            )}

            <div className="grid gap-4 sm:grid-cols-3">
              <label className="block text-sm font-semibold text-slate-700 sm:col-span-2">
                Tiêu đề
                <input
                  required
                  maxLength={160}
                  value={form.subject}
                  onChange={(event) =>
                    setForm({ ...form, subject: event.target.value })
                  }
                  placeholder="Ví dụ: Không nhận được thông báo cảnh báo"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
                />
              </label>
              <label className="block text-sm font-semibold text-slate-700">
                Mức độ ảnh hưởng
                <select
                  value={form.priority}
                  onChange={(event) =>
                    setForm({ ...form, priority: event.target.value })
                  }
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
                >
                  <option value="LOW">Thấp</option>
                  <option value="MEDIUM">Trung bình</option>
                  <option value="HIGH">Cao</option>
                  <option value="URGENT">Khẩn cấp</option>
                </select>
              </label>
            </div>

            <label className="block text-sm font-semibold text-slate-700">
              Mô tả chi tiết
              <textarea
                required
                maxLength={5000}
                rows={5}
                value={form.description}
                onChange={(event) =>
                  setForm({ ...form, description: event.target.value })
                }
                placeholder="Bạn gặp lỗi ở màn hình nào, thao tác gì đã thực hiện và kết quả mong đợi là gì?"
                className="mt-1.5 w-full resize-y rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
              />
              <span className="mt-1 block text-right text-xs font-normal text-slate-400">
                {form.description.length}/5000
              </span>
            </label>

            <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-end">
              <button
                type="button"
                onClick={() => setView("list")}
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                disabled={saving || formIncomplete}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                {saving ? "Đang gửi..." : "Gửi yêu cầu"}
              </button>
            </div>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {message && (
        <div
          className={`flex items-center justify-between gap-3 rounded-2xl border p-4 text-sm ${
            message.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : "border-rose-200 bg-rose-50 text-rose-700"
          }`}
        >
          <span className="flex items-center gap-2 font-medium">
            {message.type === "success" && (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            )}
            {message.message}
          </span>
          <button
            type="button"
            onClick={() => setMessage(null)}
            className="text-current opacity-60 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Header */}
      <div className="rounded-2xl border border-slate-200 bg-white px-5 py-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <LifeBuoy className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Yêu cầu hỗ trợ
              </h3>
              <p className="text-xs text-slate-500">
                Theo dõi tiến độ xử lý và phản hồi từ đội vận hành SSFM.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setRevision((value) => value + 1)}
              disabled={loadingTickets}
              title="Tải lại danh sách"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw
                className={`h-4 w-4 ${loadingTickets ? "animate-spin" : ""}`}
              />
            </button>
            <button
              type="button"
              onClick={() => {
                setMessage(null);
                setView("create");
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700 cursor-pointer"
            >
              <Plus className="h-4 w-4 stroke-[2.5]" />
              Gửi yêu cầu
            </button>
          </div>
        </div>
      </div>

      {/* Filter & Status Tabs Toolbar */}
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 lg:pb-0">
            {(
              [
                { key: "all", label: "Tất cả" },
                { key: "OPEN", label: "Mới" },
                { key: "IN_PROGRESS", label: "Đang xử lý" },
                { key: "RESOLVED", label: "Đã xử lý" },
                { key: "CLOSED", label: "Đã đóng" },
              ] as const
            ).map((item) => {
              const active = tab === item.key;
              const activeClass =
                item.key === "all"
                  ? "bg-slate-900 text-white shadow-xs"
                  : statusMeta[item.key].activeTab;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                    active
                      ? activeClass
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <span>{item.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                      active
                        ? "bg-white/20 text-white"
                        : "bg-slate-200/80 text-slate-700"
                    }`}
                  >
                    {statusCounts[item.key]}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full lg:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Tìm tiêu đề, nội dung..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-1.5 pl-9 pr-8 text-xs text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:bg-white"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Ticket List */}
      <div className="space-y-3">
        {loadingTickets &&
          !tickets.length &&
          [0, 1, 2].map((item) => (
            <div
              key={item}
              className="h-28 animate-pulse rounded-2xl border border-slate-100 bg-slate-50"
            />
          ))}

        {visibleTickets.map((ticket) => {
          const st = statusMeta[ticket.status] ?? {
            label: ticket.status,
            badge: "border-slate-200 bg-slate-100 text-slate-600",
          };
          const pr = priorityMeta[ticket.priority] ?? {
            label: ticket.priority,
            className: "border border-slate-200 bg-slate-100 text-slate-600",
          };
          return (
            <button
              key={ticket.id}
              type="button"
              onClick={() => setSelectedTicket(ticket)}
              className="block w-full rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-blue-300 hover:shadow-sm cursor-pointer"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                  {ticket.scope === "WORKSPACE" ? (
                    <Building2 className="h-3.5 w-3.5 text-blue-600" />
                  ) : (
                    <ShieldCheck className="h-3.5 w-3.5 text-blue-600" />
                  )}
                  {ticket.workspace?.name ?? "Hệ thống SSFM"}
                </span>
                <div className="flex items-center gap-1.5">
                  <span
                    className={`rounded-lg px-2 py-0.5 text-[11px] ${pr.className}`}
                  >
                    ● {pr.label}
                  </span>
                  <span
                    className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold ${st.badge}`}
                  >
                    {st.label}
                  </span>
                </div>
              </div>

              <h4 className="mt-2.5 text-sm font-bold text-slate-900">
                {ticket.subject}
              </h4>
              {ticket.description && (
                <p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-500">
                  {ticket.description}
                </p>
              )}

              {ticket.resolution && (
                <div className="mt-3 rounded-xl border border-emerald-100 bg-emerald-50/80 px-3 py-2 text-xs text-emerald-800">
                  <span className="font-bold text-emerald-700">
                    Phản hồi xử lý:{" "}
                  </span>
                  <span className="line-clamp-2">{ticket.resolution}</span>
                </div>
              )}

              <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" />
                  Gửi lúc {formatDateTime(ticket.createdAt)}
                </span>
                <span className="font-semibold text-blue-600">
                  Xem chi tiết →
                </span>
              </div>
            </button>
          );
        })}

        {!loadingTickets && !visibleTickets.length && (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-4 py-10 text-center">
            <LifeBuoy className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-2.5 text-sm font-semibold text-slate-700">
              {tickets.length
                ? "Không có yêu cầu phù hợp bộ lọc"
                : "Chưa có yêu cầu hỗ trợ nào"}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              {tickets.length
                ? "Thử chuyển tab trạng thái hoặc xóa từ khóa tìm kiếm."
                : "Khi gặp sự cố hệ thống hoặc vấn đề về workspace, bạn có thể gửi yêu cầu tại đây."}
            </p>
            {tickets.length ? (
              <button
                type="button"
                onClick={() => {
                  setTab("all");
                  setSearchQuery("");
                }}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Xem tất cả yêu cầu
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setView("create")}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Gửi yêu cầu đầu tiên
              </button>
            )}
          </div>
        )}
      </div>

      {/* Ticket Detail Modal */}
      {selectedTicket && (
        <div
          className="fixed inset-0 z-[220] flex items-center justify-center bg-slate-950/55 p-4"
          onClick={() => setSelectedTicket(null)}
        >
          <section
            onClick={(event) => event.stopPropagation()}
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold ${
                      statusMeta[selectedTicket.status]?.badge ??
                      "border-slate-200 bg-slate-100 text-slate-600"
                    }`}
                  >
                    {statusMeta[selectedTicket.status]?.label ??
                      selectedTicket.status}
                  </span>
                  <span
                    className={`rounded-lg px-2 py-0.5 text-[11px] ${
                      priorityMeta[selectedTicket.priority]?.className ??
                      "border border-slate-200 bg-slate-100 text-slate-600"
                    }`}
                  >
                    ●{" "}
                    {priorityMeta[selectedTicket.priority]?.label ??
                      selectedTicket.priority}
                  </span>
                </div>
                <h3 className="mt-2 text-lg font-bold text-slate-900">
                  {selectedTicket.subject}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTicket(null)}
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 rounded-2xl border border-slate-100 bg-slate-50/80 p-3.5 text-xs">
              <div>
                <span className="text-slate-400">Phạm vi</span>
                <p className="mt-0.5 font-semibold text-slate-800">
                  {selectedTicket.workspace?.name ?? "Hệ thống SSFM"}
                </p>
              </div>
              <div>
                <span className="text-slate-400">Thời gian gửi</span>
                <p className="mt-0.5 font-semibold text-slate-800">
                  {formatDateTime(selectedTicket.createdAt)}
                </p>
              </div>
              {selectedTicket.assignedTo && (
                <div>
                  <span className="text-slate-400">Người phụ trách</span>
                  <p className="mt-0.5 font-semibold text-slate-800">
                    {selectedTicket.assignedTo.fullName}
                  </p>
                </div>
              )}
              {selectedTicket.resolvedAt && (
                <div>
                  <span className="text-slate-400">Hoàn tất lúc</span>
                  <p className="mt-0.5 font-semibold text-slate-800">
                    {formatDateTime(selectedTicket.resolvedAt)}
                  </p>
                </div>
              )}
            </div>

            <div className="mt-4">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Nội dung yêu cầu
              </p>
              <p className="mt-1.5 whitespace-pre-wrap rounded-2xl border border-slate-100 bg-slate-50 p-4 text-sm leading-6 text-slate-700">
                {selectedTicket.description || "Không có mô tả chi tiết."}
              </p>
            </div>

            {selectedTicket.attachment && (
              <SupportTicketAttachment key={selectedTicket.id} ticketId={selectedTicket.id} />
            )}

            <div className="mt-4">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Phản hồi từ đội vận hành
              </p>
              {selectedTicket.resolution ? (
                <div className="mt-1.5 whitespace-pre-wrap rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm leading-6 text-emerald-900">
                  {selectedTicket.resolution}
                </div>
              ) : (
                <div className="mt-1.5 rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 p-4 text-xs text-slate-500">
                  {selectedTicket.status === "IN_PROGRESS"
                    ? "Đội vận hành đang tiếp nhận và xử lý yêu cầu của bạn."
                    : "Chưa có phản hồi xử lý từ đội vận hành."}
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setSelectedTicket(null)}
                className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-semibold text-white transition hover:bg-slate-800 cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
