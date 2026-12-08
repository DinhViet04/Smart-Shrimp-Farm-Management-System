import { lazy, Suspense, useState, useEffect } from 'react';

import { useNavigate } from 'react-router-dom';

import { useUnreadChatConversations } from '../hooks/useUnreadChatConversations';
import { useActionBadgeCounts } from '../hooks/useActionBadgeCounts';

import { 

  LayoutDashboard, 

  Waves, 

  Droplets, 

  ClipboardList, 

  Settings, 

  LogOut, 

  Search, 


  Package,

  HeartPulse,

  TrendingUp,

  PanelLeftClose,

  PanelLeftOpen,

  AlertTriangle,

  MessageSquare,

} from 'lucide-react';



import NotificationDropdown from '../components/NotificationDropdown';
import SupportMenu from '../components/SupportMenu';
import { isSupportTab } from '../components/supportNavigation';

import WorkspaceSwitcher from '../components/WorkspaceSwitcher';

import FarmerDashboardHome from '../features/farmer/FarmerDashboardHome';

import { logoutSession } from '../utils/api';

import { type GrowthTabType } from '../features/growth/GrowthHeaderTabs';

import LoadingMotion from '../components/LoadingMotion';



const AccountSettings = lazy(() => import('../components/AccountSettings'));
const SupportContent = lazy(() => import('../components/SupportContent'));

const InventoryManagement = lazy(() => import('../features/inventory/InventoryManagement'));

const FarmIncidentDashboard = lazy(() => import('../features/incidents/FarmIncidentDashboard'));

const EnvironmentDashboard = lazy(() => import('../features/environment/EnvironmentDashboard'));

const ShrimpHealthDashboard = lazy(() => import('../features/shrimp-health/ShrimpHealthDashboard'));

const PondCropDashboard = lazy(() => import('../components/PondCropDashboard'));

const FeedingLogDashboard = lazy(() => import('../features/feeding-logs/FeedingLogDashboard'));

const ShrimpSizeDashboard = lazy(() => import('../features/shrimp-size/ShrimpSizeDashboard'));

const BiomassDashboard = lazy(() => import('../features/biomass/BiomassDashboard'));

const SurvivalRateDashboard = lazy(() => import('../features/survival-rate/SurvivalRateDashboard'));

const FcrDashboard = lazy(() => import('../features/fcr/FcrDashboard'));

const FarmChatGroupView = lazy(() => import('../features/chat-groups/FarmChatGroupView'));



interface CurrentUser {

  id?: string;

  name?: string;

  fullName?: string;

  email?: string;

  role?: string;

  avatarUrl?: string;

}



export default function FarmerDashboard() {

  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState('Dashboard');

  const unreadChatCount = useUnreadChatConversations(activeTab === 'Nhóm Chat');
  const actionBadges = useActionBadgeCounts('FARMER');

  const [growthSubTab, setGrowthSubTab] = useState<GrowthTabType>('Theo dõi kích cỡ');

  const [growthConfig, setGrowthConfig] = useState<{ farmId?: string; pondId?: string; cropId?: string } | null>(() => {

    const savedPondId = localStorage.getItem('growth_active_pond_id');

    const savedFarmId = localStorage.getItem('growth_active_farm_id');

    if (savedPondId || savedFarmId) {

      return { pondId: savedPondId || undefined, farmId: savedFarmId || undefined };

    }

    return null;

  });

  const [envConfig, setEnvConfig] = useState<{ farmId?: string; pondId?: string } | null>(null);

  const [healthConfig, setHealthConfig] = useState<{ farmId?: string; pondId?: string; subTab?: 'record' | 'history' | 'incident' } | null>(null);

  const [settingsTabRequest, setSettingsTabRequest] = useState<{ tab: 'profile' | 'support'; key: number }>({ tab: 'profile', key: 0 });

  useEffect(() => {
    if (activeTab !== 'Cài đặt' && settingsTabRequest.tab !== 'profile') {
      setSettingsTabRequest({ tab: 'profile', key: 0 });
    }
  }, [activeTab, settingsTabRequest.tab]);

  const [currentUser] = useState<CurrentUser | null>(() => {

    const userStr = localStorage.getItem('user');

    if (userStr) {

      try {

        return JSON.parse(userStr) as CurrentUser;

      } catch (e) {

        console.error('Failed to parse user from localStorage', e);

      }

    }

    return null;

  });



  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {

    return localStorage.getItem('sidebar_collapsed_farmer') === 'true';

  });



  useEffect(() => {

    localStorage.setItem('sidebar_collapsed_farmer', String(isSidebarCollapsed));

  }, [isSidebarCollapsed]);



  const [hoveredTooltip, setHoveredTooltip] = useState<{

    text: string;

    top: number;

    subtext?: string;

    isDanger?: boolean;

  } | null>(null);



  const handleNavigateToGrowth = (config: { farmId: string; pondId: string; cropId?: string }) => {

    setGrowthConfig(config);

    setGrowthSubTab('Theo dõi kích cỡ');

    setActiveTab('Theo dõi tăng trưởng');

  };



  const getInitials = (name: string) => {

    if (!name) return 'U';

    return name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase();

  };



  const handleLogout = async () => {

    await logoutSession();

    navigate('/');

  };



  // Đặt `hidden: true` để ẩn mục khỏi thanh điều hướng (code màn hình vẫn giữ nguyên).
  // Muốn hiện lại: xoá `hidden: true` hoặc đổi thành `hidden: false`.
  const allNavItems: { name: string; icon: React.ReactNode; hidden?: boolean }[] = [

    { name: 'Dashboard', icon: <LayoutDashboard className="w-5 h-5" /> },

    { name: 'Quản lý Ao của tôi', icon: <Waves className="w-5 h-5" /> },

    { name: 'Môi trường nước', icon: <Droplets className="w-5 h-5" />, hidden: true },

    { name: 'Sức khỏe tôm', icon: <HeartPulse className="w-5 h-5" />, hidden: true },

    { name: 'Theo dõi tăng trưởng', icon: <TrendingUp className="w-5 h-5 text-teal-600" />, hidden: true },

    { name: 'Nhật ký cho ăn', icon: <ClipboardList className="w-5 h-5" /> },

    { name: 'Kho thức ăn', icon: <Package className="w-5 h-5" /> },

    { name: 'Báo cáo sự cố', icon: <AlertTriangle className="w-5 h-5 text-amber-500" /> },

    { name: 'Nhóm Chat', icon: <MessageSquare className="w-5 h-5" /> },

    { name: 'Cài đặt', icon: <Settings className="w-5 h-5" /> },

  ];

  const navItems = allNavItems.filter((item) => !item.hidden);

  // Quy đổi tên trang đích (từ thông báo / dashboard) sang tên mục menu của Nông dân
  const resolveFarmerTab = (tab: string) => {
    if (tab === 'Sự cố trang trại' || tab === 'Sự cố' || tab === 'Sự cố & Điều trị') return 'Báo cáo sự cố';
    if (tab === 'Quản Lý Kho') return 'Kho thức ăn';
    if (tab === 'Hỗ trợ') return 'Cài đặt';
    return tab;
  };
  // Chỉ cho chuyển tới trang đang hiển thị trên thanh điều hướng (mục đã ẩn thì không mở)
  const canNavigateTo = (tab: string) => navItems.some((item) => item.name === resolveFarmerTab(tab));



  return (

    <div className="flex h-screen bg-stone-50 font-sans overflow-hidden">

      {/* Sidebar - Earthy / Nature Theme */}

      <aside

        onMouseLeave={() => setHoveredTooltip(null)}

        className={`relative flex flex-col z-30 flex-shrink-0 transition-all duration-500 ease-out ${

          isSidebarCollapsed

            ? 'w-20 h-screen bg-white border-r border-teal-100 shadow-sm'

            : 'w-72 h-screen bg-white border-r border-teal-100 shadow-sm'

        }`}

      >

        {/* Header / Logo & Top Toggle */}

        {isSidebarCollapsed ? (

          <div className="flex h-20 items-center justify-center border-b border-teal-50 flex-shrink-0">
            {/* Logo: hover để hiện nút mở rộng */}
            <button
              onClick={() => {
                setIsSidebarCollapsed(false);
                setHoveredTooltip(null);
              }}
              onMouseEnter={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setHoveredTooltip({
                  text: 'Mở rộng thanh điều hướng',
                  top: rect.top + rect.height / 2,
                });
              }}
              onMouseLeave={() => setHoveredTooltip(null)}
              title="Mở rộng thanh điều hướng"
              aria-label="Mở rộng thanh điều hướng"
              className="group relative w-10 h-10 rounded-full cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 focus-visible:ring-offset-2"
            >
              <img
                src="/logonen.jpg"
                alt="SSFM Logo"
                className="w-10 h-10 rounded-full object-cover bg-white shadow-sm border border-slate-200 transition-opacity duration-200 group-hover:opacity-0 group-focus-visible:opacity-0"
              />
              <span className="absolute inset-0 flex items-center justify-center rounded-full bg-teal-50 text-teal-600 border border-teal-100 shadow-sm opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
                <PanelLeftOpen className="w-5 h-5" />
              </span>
            </button>
          </div>

        ) : (

          <div className="h-20 flex items-center justify-between px-6 border-b border-teal-50 flex-shrink-0">

            <div className="flex items-center gap-3 overflow-hidden">

              <img

                src="/logonen.jpg"

                alt="SSFM Logo"

                className="w-10 h-10 rounded-full object-cover bg-white shadow-sm border border-slate-200 flex-shrink-0 transition-transform duration-300 hover:scale-105"

              />

              <span className="text-2xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-slate-900 to-teal-900 tracking-tight whitespace-nowrap">

                SSFM

              </span>

            </div>

            <button

              onClick={() => setIsSidebarCollapsed(true)}

              title="Thu gọn thanh điều hướng"

              className="p-1.5 rounded-xl text-slate-400 hover:text-teal-600 hover:bg-teal-50 transition-colors cursor-pointer"

            >

              <PanelLeftClose className="w-5 h-5" />

            </button>

          </div>

        )}

        

        {/* Navigation List */}

        <div className={`flex-1 min-h-0 ${

          isSidebarCollapsed

            ? 'py-2.5 px-2 flex flex-col items-center overflow-visible'

            : 'px-6 py-4 overflow-y-auto custom-scrollbar'

        }`}>

          {!isSidebarCollapsed && (

            <p className="text-xs font-bold text-teal-600/70 uppercase tracking-wider mb-4 px-1">Công việc hàng ngày</p>

          )}

          <nav className={isSidebarCollapsed ? 'space-y-1.5 flex flex-col items-center w-full' : 'space-y-2 w-full'}>

            {navItems.map((item) => {

              const isActive = activeTab === item.name;

              const badgeCount =
                item.name === 'Nhóm Chat'
                  ? unreadChatCount
                  : item.name === 'Báo cáo sự cố'
                    ? actionBadges.pendingIncidents
                    : 0;



              if (isSidebarCollapsed) {

                return (

                  <button

                    key={item.name}

                    type="button"

                    onClick={() => setActiveTab(item.name)}

                    onMouseEnter={(e) => {

                      const rect = e.currentTarget.getBoundingClientRect();

                      setHoveredTooltip({

                        text: item.name,

                        top: rect.top + rect.height / 2,

                      });

                    }}

                    onMouseLeave={() => setHoveredTooltip(null)}

                    title={item.name}

                    className={`group relative flex items-center justify-center w-10 h-10 rounded-xl transition-all duration-300 cursor-pointer ${

                      isActive

                        ? 'bg-gradient-to-tr from-teal-600 to-emerald-500 text-white shadow-lg shadow-teal-500/25 scale-105 ring-2 ring-teal-400/20'

                        : 'text-stone-500 hover:text-teal-600 hover:bg-white hover:shadow-xs hover:scale-105'

                    }`}

                  >

                    <div className="transition-transform duration-200 group-hover:scale-110">

                      {item.icon}

                    </div>

                    {badgeCount > 0 && (

                      <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-red-500 text-white text-[9px] font-black flex items-center justify-center shadow-xs">

                        {badgeCount > 99 ? '99+' : badgeCount}

                      </span>

                    )}

                  </button>

                );

              }



              return (

                <button

                  key={item.name}

                  onClick={() => setActiveTab(item.name)}

                  className={`w-full flex items-center gap-3 px-4 py-3.5 rounded-xl transition-all duration-300 cursor-pointer ${

                    isActive 

                      ? 'bg-teal-50 text-teal-700 font-bold shadow-sm border border-teal-200/60 translate-x-1' 

                      : 'text-stone-600 hover:bg-stone-100 hover:text-teal-700 font-medium'

                  }`}

                >

                  <div className={`${isActive ? 'text-teal-600' : 'text-stone-400'}`}>

                    {item.icon}

                  </div>

                  <span className="truncate flex-1 text-left">{item.name}</span>

                  {badgeCount > 0 && (

                    <span className="min-w-[20px] h-[20px] px-1.5 rounded-full bg-red-500 text-white text-[11px] font-black flex items-center justify-center shadow-xs">

                      {badgeCount > 99 ? '99+' : badgeCount}

                    </span>

                  )}

                </button>

              );

            })}

          </nav>

        </div>

        <div className={`shrink-0 pb-2 ${isSidebarCollapsed ? 'px-2' : 'px-6'}`}>
          <SupportMenu activeTab={activeTab} onSelect={setActiveTab} collapsed={isSidebarCollapsed} />
        </div>

        {/* Footer / User Profile */}

        {isSidebarCollapsed ? (

          <div className="py-2.5 px-2 border-t border-teal-50/80 flex flex-col items-center gap-2 flex-shrink-0">

            <div

              className="group relative cursor-pointer"

              onMouseEnter={(e) => {

                const rect = e.currentTarget.getBoundingClientRect();

                setHoveredTooltip({

                  text: currentUser?.fullName || 'Nông Dân',

                  subtext: 'Nông dân',

                  top: rect.top + rect.height / 2,

                });

              }}

              onMouseLeave={() => setHoveredTooltip(null)}

            >

              {currentUser?.avatarUrl ? (

                <img

                  src={currentUser.avatarUrl}

                  alt="Avatar"

                  className="w-9 h-9 rounded-full object-cover shadow-sm border border-white ring-2 ring-teal-100 group-hover:ring-teal-400 transition-all"

                />

              ) : (

                <div className="w-9 h-9 rounded-full bg-teal-100 text-teal-700 flex items-center justify-center font-bold text-xs shadow-sm border border-white ring-2 ring-teal-100 group-hover:ring-teal-400 transition-all">

                  {currentUser?.fullName ? getInitials(currentUser.fullName) : 'ND'}

                </div>

              )}

            </div>



            <button

              onClick={handleLogout}

              onMouseEnter={(e) => {

                const rect = e.currentTarget.getBoundingClientRect();

                setHoveredTooltip({

                  text: 'Đăng xuất',

                  top: rect.top + rect.height / 2,

                  isDanger: true,

                });

              }}

              onMouseLeave={() => setHoveredTooltip(null)}

              title="Đăng xuất"

              className="group relative flex items-center justify-center w-9 h-9 rounded-xl text-stone-400 hover:text-red-600 hover:bg-red-50 transition-all duration-200 cursor-pointer"

            >

              <LogOut className="w-4.5 h-4.5 group-hover:scale-110 transition-transform" />

            </button>

          </div>

        ) : (

          <div className="p-6 border-t border-teal-50 flex-shrink-0 bg-white">

            <div className="bg-teal-50/50 rounded-2xl p-4 border border-teal-100 flex items-center gap-3 mb-4">

              {currentUser?.avatarUrl ? (

                <img 

                  src={currentUser.avatarUrl} 

                  alt="Avatar" 

                  className="w-10 h-10 rounded-full object-cover shadow-sm border border-teal-200"

                />

              ) : (

                <div className="w-10 h-10 rounded-full bg-teal-100 text-teal-700 flex items-center justify-center font-bold">

                  {currentUser?.fullName ? getInitials(currentUser.fullName) : 'ND'}

                </div>

              )}

              <div className="flex-1 min-w-0">

                <p className="text-sm font-bold text-teal-900 truncate" title={currentUser?.fullName || 'Nông Dân'}>

                  {currentUser?.fullName || 'Nông Dân'}

                </p>

                <p className="text-xs font-semibold text-teal-600/80 truncate">

                  Nông dân

                </p>

              </div>

            </div>

            <button 

              onClick={handleLogout}

              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-bold text-stone-500 hover:text-red-600 hover:bg-red-50 rounded-xl transition-colors border border-transparent hover:border-red-100 cursor-pointer"

            >

              <LogOut className="w-4 h-4" /> Đăng xuất

            </button>

          </div>

        )}



        {/* Floating Tooltip Anchor for Collapsed Mode */}

        {isSidebarCollapsed && hoveredTooltip && (

          <div

            style={{ top: `${hoveredTooltip.top}px` }}

            className={`fixed left-[98px] -translate-y-1/2 px-3.5 py-2 rounded-xl shadow-[0_8px_30px_rgba(0,0,0,0.25)] text-white z-[9999] pointer-events-none transition-all duration-150 animate-in fade-in zoom-in-95 flex items-center whitespace-nowrap ${

              hoveredTooltip.isDanger

                ? 'bg-rose-600 border border-rose-500/50'

                : 'bg-slate-900/95 backdrop-blur-md border border-slate-700/60'

            }`}

          >

            <div className="flex flex-col">

              <span className="font-semibold text-[13px] tracking-wide text-white leading-tight">

                {hoveredTooltip.text}

              </span>

              {hoveredTooltip.subtext && (

                <span className="text-[11px] text-slate-300 font-normal mt-0.5">

                  {hoveredTooltip.subtext}

                </span>

              )}

            </div>

          </div>

        )}

      </aside>



      {/* Main Content */}

      <main className="flex-1 flex flex-col min-w-0 overflow-hidden relative">

        <header className="h-20 bg-white/80 backdrop-blur-md border-b border-teal-100 flex items-center justify-between px-8 z-30 sticky top-0">

          <div className="flex items-center gap-3">

            <h1 className="text-2xl font-extrabold text-teal-900 tracking-tight">{activeTab}</h1>

          </div>

          

          <div className="flex items-center gap-6">

            <div className="relative hidden md:block">

              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />

              <input 

                type="text" 

                placeholder="Tìm kiếm..." 

                className="pl-10 pr-4 py-2 bg-stone-100 border-transparent rounded-full text-sm focus:bg-white focus:border-teal-300 focus:ring-2 focus:ring-teal-200 outline-none transition-all w-64 text-stone-700 placeholder-stone-400 font-medium"

              />

            </div>

            <WorkspaceSwitcher />

            <NotificationDropdown 

              themeColor="teal" 

              canNavigateTo={canNavigateTo}

              onNavigateTab={(tab, config) => {
                if (!canNavigateTo(tab)) return;

                if (tab === 'Môi trường nước') {

                  if (config) setEnvConfig(config);

                  setActiveTab('Môi trường nước');

                } else if (tab === 'Báo cáo sự cố' || tab === 'Sự cố trang trại' || tab === 'Sự cố') {

                  setActiveTab('Báo cáo sự cố');

                } else if (tab === 'Quản Lý Kho') {
                  setActiveTab('Kho thức ăn');
                } else if (tab === 'Sức khỏe tôm' || tab === 'Sự cố & Điều trị') {

                  setHealthConfig({

                    farmId: config?.farmId,

                    pondId: config?.pondId,

                    subTab: tab === 'Sự cố & Điều trị' ? 'incident' : undefined,

                  });

                  setActiveTab('Sức khỏe tôm');

                } else if (tab === 'Theo dõi tăng trưởng') {

                  if (config) {

                    setGrowthConfig({ farmId: config.farmId, pondId: config.pondId });

                    setGrowthSubTab('Theo dõi kích cỡ');

                  }

                  setActiveTab('Theo dõi tăng trưởng');

                } else if (tab === 'Hỗ trợ') {
                  setSettingsTabRequest({ tab: 'support', key: Date.now() });
                  setActiveTab('Cài đặt');
                } else {

                  setActiveTab(tab);

                }

              }} 

            />

          </div>

        </header>



        <div className="flex-1 p-8 overflow-y-auto relative">

          {/* Subtle Background Elements */}

          <div className="absolute top-0 right-0 w-[600px] h-[600px] bg-teal-400/5 rounded-full blur-[120px] pointer-events-none"></div>

          <div className="absolute bottom-0 left-0 w-[400px] h-[400px] bg-emerald-400/5 rounded-full blur-[100px] pointer-events-none"></div>



          {/* Dashboard luôn được giữ lại (chỉ ẩn khi mở chức năng khác) để không mất dữ liệu
              và không phải tải lại; dữ liệu chỉ cập nhật khi có thay đổi qua realtime. */}
          <div hidden={activeTab !== 'Dashboard'}>

            <FarmerDashboardHome

              canNavigateTo={canNavigateTo}

              onNavigateTab={(tab) => {
                if (!canNavigateTo(tab)) return;

                if (tab === 'Báo cáo sự cố' || tab === 'Sự cố & Điều trị') {

                  setActiveTab('Báo cáo sự cố');

                } else if (tab === 'Hỗ trợ') {
                  setSettingsTabRequest({ tab: 'support', key: Date.now() });
                  setActiveTab('Cài đặt');
                } else {

                  setActiveTab(tab);

                }

              }}

              currentUser={currentUser}

            />

          </div>



          <Suspense fallback={

            <div className="py-8">

              <LoadingMotion

                mode="card"

                title="Đang tải giao diện chức năng..."

                subtitle="Hệ thống đang chuẩn bị các mô-đun và đồng bộ dữ liệu..."

                color="teal"

              />

            </div>

          }>

          {isSupportTab(activeTab) ? (
            <SupportContent
              activeTab={activeTab}
              role="FARMER"
              onSelect={setActiveTab}
              onNavigate={(tab) => { if (canNavigateTo(tab)) setActiveTab(tab); }}
            />
          ) : activeTab === 'Cài đặt' ? (

             <AccountSettings
               initialTab={settingsTabRequest.tab}
               tabRequestKey={settingsTabRequest.key}
             />

          ) : activeTab === 'Kho thức ăn' ? (

             <InventoryManagement />

          ) : activeTab === 'Báo cáo sự cố' ? (

             <div className="w-full max-w-7xl mx-auto">

               <FarmIncidentDashboard role="FARMER" />

             </div>

          ) : activeTab === 'Môi trường nước' ? (

             <EnvironmentDashboard 

               viewOnly={true} 

               initialFarmId={envConfig?.farmId}

               initialPondId={envConfig?.pondId}

             />

          ) : activeTab === 'Quản lý Ao của tôi' ? (

             <PondCropDashboard variant="farmer" onNavigateToGrowth={handleNavigateToGrowth} />

          ) : activeTab === 'Sức khỏe tôm' ? (

             <ShrimpHealthDashboard 

               viewOnly={true} 

               initialFarmId={healthConfig?.farmId}

               initialPondId={healthConfig?.pondId}

               initialSubTab={healthConfig?.subTab}

               role="FARMER"

             />

          ) : activeTab === 'Theo dõi tăng trưởng' ? (

             <div className="w-full h-full flex flex-col justify-start overflow-y-auto">

               {growthSubTab === 'Theo dõi kích cỡ' ? (

                 <ShrimpSizeDashboard 

                   viewOnly={true} 

                   onNavigateTab={(tab) => setGrowthSubTab(tab)}

                   initialFarmId={growthConfig?.farmId}

                   initialPondId={growthConfig?.pondId}

                   onSelectFarm={(farmId) => {

                      if (farmId) localStorage.setItem('growth_active_farm_id', farmId);

                      setGrowthConfig(prev => ({ ...prev, farmId }));

                    }}

                    onSelectPond={(pondId) => {

                      if (pondId) localStorage.setItem('growth_active_pond_id', pondId);

                      setGrowthConfig(prev => ({ ...prev, pondId }));

                    }}

                 />

               ) : growthSubTab === 'Sinh khối ao' ? (

                 <BiomassDashboard 

                   viewOnly={true}

                   onNavigateTab={(tab) => setGrowthSubTab(tab)}

                   initialFarmId={growthConfig?.farmId}

                   initialPondId={growthConfig?.pondId}

                   onSelectFarm={(farmId) => {

                      if (farmId) localStorage.setItem('growth_active_farm_id', farmId);

                      setGrowthConfig(prev => ({ ...prev, farmId }));

                    }}

                    onSelectPond={(pondId) => {

                      if (pondId) localStorage.setItem('growth_active_pond_id', pondId);

                      setGrowthConfig(prev => ({ ...prev, pondId }));

                    }}

                 />

               ) : growthSubTab === 'Theo dõi tỷ lệ sống' ? (

                 <SurvivalRateDashboard 

                   viewOnly={true} 

                   onNavigateTab={(tab) => setGrowthSubTab(tab)}

                   initialFarmId={growthConfig?.farmId}

                   initialPondId={growthConfig?.pondId}

                   initialCropId={growthConfig?.cropId}

                   onSelectFarm={(farmId) => {

                      if (farmId) localStorage.setItem('growth_active_farm_id', farmId);

                      setGrowthConfig(prev => ({ ...prev, farmId }));

                    }}

                    onSelectPond={(pondId) => {

                      if (pondId) localStorage.setItem('growth_active_pond_id', pondId);

                      setGrowthConfig(prev => ({ ...prev, pondId }));

                    }}

                   onSelectCrop={(cropId) => setGrowthConfig(prev => ({ ...prev, cropId }))}

                 />

               ) : (

                 <FcrDashboard 

                   onNavigateTab={(tab) => setGrowthSubTab(tab)}

                   initialFarmId={growthConfig?.farmId}

                   initialPondId={growthConfig?.pondId}

                   onSelectFarm={(farmId) => {

                      if (farmId) localStorage.setItem('growth_active_farm_id', farmId);

                      setGrowthConfig(prev => ({ ...prev, farmId }));

                    }}

                    onSelectPond={(pondId) => {

                      if (pondId) localStorage.setItem('growth_active_pond_id', pondId);

                      setGrowthConfig(prev => ({ ...prev, pondId }));

                    }}

                 />

               )}

             </div>

          ) : activeTab === 'Nhật ký cho ăn' ? (

             <FeedingLogDashboard />

          ) : activeTab === 'Nhóm Chat' ? (

             <div className="w-full max-w-7xl mx-auto">
               <FarmChatGroupView />
             </div>

          ) : activeTab !== 'Dashboard' ? (

            <div className="h-full flex items-center justify-center">

              <div className="text-center p-12 bg-white border border-teal-100 rounded-3xl shadow-sm max-w-lg">

                <div className="w-24 h-24 bg-teal-50 rounded-full flex items-center justify-center mx-auto mb-6">

                  {activeTab === 'Quản lý Ao của tôi' && <Waves className="w-12 h-12 text-teal-500" />}

                  {activeTab === 'Nhật ký cho ăn' && <ClipboardList className="w-12 h-12 text-teal-500" />}

                </div>

                <h2 className="text-2xl font-black text-teal-900 mb-3">{activeTab}</h2>

                <p className="text-stone-500 text-lg">

                  Tính năng này dành riêng cho Nông dân đang được xây dựng (Frontend mock). 

                  Giao diện và API sẽ được cập nhật trong giai đoạn sau.

                </p>

                <button onClick={() => setActiveTab('Dashboard')} className="mt-8 px-6 py-3 bg-teal-600 text-white font-bold rounded-xl hover:bg-teal-700 transition-colors shadow-lg shadow-teal-600/20">

                  Quay lại Tổng quan

                </button>

              </div>

            </div>

          ) : null}

          </Suspense>

        </div>

      </main>

    </div>

  );

}

