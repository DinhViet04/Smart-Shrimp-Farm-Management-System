import { useState, useEffect, useCallback } from 'react';
import { ClipboardList, History, Stethoscope } from 'lucide-react';
import CreateShrimpHealth from './CreateShrimpHealth';
import ShrimpHealthList from './ShrimpHealthList';
import ShrimpTreatmentList from './ShrimpTreatmentList';
import type { StoredUser } from '../../types/user';

/** 'incident' giữ lại cho tương thích cũ (trang Nông dân "Sự cố & Điều trị") -> mở tab Điều trị */
export type ShrimpHealthSubTab = 'record' | 'treatment' | 'incident' | 'history';

type ViewTab = 'record' | 'treatment' | 'history';

const toViewTab = (tab?: ShrimpHealthSubTab): ViewTab | undefined =>
  tab === 'incident' ? 'treatment' : tab;

interface ShrimpHealthDashboardProps {
  viewOnly?: boolean;
  initialFarmId?: string;
  initialPondId?: string;
  initialSubTab?: ShrimpHealthSubTab;
  initialIncidentSubTab?: 'board' | 'history';
  role?: 'ADMIN' | 'FARM_MANAGER' | 'TECHNICIAN' | 'FARMER';
}

export default function ShrimpHealthDashboard({
  viewOnly = false,
  initialFarmId,
  initialPondId,
  initialSubTab,
  role,
}: ShrimpHealthDashboardProps) {
  const [currentUser, setCurrentUser] = useState<StoredUser | null>(() => {
    try {
      const userStr = localStorage.getItem('user');
      return userStr ? JSON.parse(userStr) : null;
    } catch {
      return null;
    }
  });

  const userRole = role || currentUser?.role || (viewOnly ? 'FARMER' : 'TECHNICIAN');
  const canRecord = !viewOnly && userRole !== 'FARMER' && userRole !== 'FARM_MANAGER' && userRole !== 'ADMIN';

  const [subTab, setSubTab] = useState<ViewTab>(() => {
    const requested = toViewTab(initialSubTab);
    if (requested === 'treatment' || requested === 'history') return requested;
    if (!canRecord) return 'history';
    if (initialPondId && !initialSubTab) return 'history';
    return 'record';
  });
  // Ca điều trị cần mở ngay (sau khi Kỹ thuật viên ghi nhận bất thường)
  const [openCaseId, setOpenCaseId] = useState<string | null>(null);

  useEffect(() => {
    const requested = toViewTab(initialSubTab);
    if (requested === 'treatment' || requested === 'history') {
      setSubTab(requested);
    } else if (!canRecord) {
      setSubTab('history');
    } else if (requested === 'record') {
      setSubTab('record');
    }
  }, [initialSubTab, canRecord]);

  useEffect(() => {
    if (initialPondId && !initialSubTab) {
      setSubTab('history');
    }
  }, [initialPondId, initialSubTab]);

  useEffect(() => {
    const userStr = localStorage.getItem('user');
    if (userStr) {
      try {
        const parsed = JSON.parse(userStr);
        setCurrentUser(parsed);
      } catch {
        /* ignore */
      }
    }
  }, []);

  const handleNavigateToHistory = () => {
    setSubTab('history');
  };

  const handleNavigateToTreatment = (caseId?: string | null) => {
    setOpenCaseId(caseId ?? null);
    setSubTab('treatment');
  };

  const clearOpenCase = useCallback(() => setOpenCaseId(null), []);

  const isFarmer = userRole === 'FARMER';
  const activeTabClass = isFarmer
    ? 'border-teal-600 text-teal-600'
    : userRole === 'FARM_MANAGER' || userRole === 'ADMIN'
    ? 'border-blue-600 text-blue-600'
    : 'border-indigo-600 text-indigo-600';

  return (
    <div className="w-full max-w-7xl mx-auto space-y-6">
      {/* ── Sub Navigation Tabs (tab Kiểm tra chỉ hiện khi có quyền ghi) ── */}
      <div className="flex border-b border-slate-200 gap-6 overflow-x-auto">
        {canRecord && (
          <button
            onClick={() => setSubTab('record')}
            className={`pb-3.5 text-sm font-bold flex items-center gap-2 transition-all outline-none border-b-2 whitespace-nowrap cursor-pointer ${
              subTab === 'record'
                ? activeTabClass
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <ClipboardList className="w-4 h-4" />
            Kiểm tra sức khỏe
          </button>
        )}

        <button
          onClick={() => setSubTab('treatment')}
          className={`pb-3.5 text-sm font-bold flex items-center gap-2 transition-all outline-none border-b-2 whitespace-nowrap cursor-pointer ${
            subTab === 'treatment'
              ? activeTabClass
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Stethoscope className="w-4 h-4" />
          Quá trình điều trị
        </button>

        <button
          onClick={() => setSubTab('history')}
          className={`pb-3.5 text-sm font-bold flex items-center gap-2 transition-all outline-none border-b-2 whitespace-nowrap cursor-pointer ${
            subTab === 'history'
              ? activeTabClass
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <History className="w-4 h-4" />
          Nhật ký kiểm tra định kỳ
        </button>
      </div>

      {/* ── Active Component View ─────────────────────────────────────────── */}
      <div className="animate-in fade-in duration-300">
        {subTab === 'record' && canRecord ? (
          <CreateShrimpHealth
            onNavigateToHistory={handleNavigateToHistory}
            onNavigateToTreatment={handleNavigateToTreatment}
            isFarmer={isFarmer}
          />
        ) : subTab === 'treatment' ? (
          <ShrimpTreatmentList
            role={userRole}
            initialCaseId={openCaseId}
            onCaseOpened={clearOpenCase}
          />
        ) : (
          <ShrimpHealthList
            initialFarmId={initialFarmId}
            initialPondId={initialPondId}
          />
        )}
      </div>
    </div>
  );
}
