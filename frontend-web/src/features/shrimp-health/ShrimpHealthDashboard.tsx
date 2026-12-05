import { useState, useEffect } from 'react';
import { ClipboardList, History } from 'lucide-react';
import CreateShrimpHealth from './CreateShrimpHealth';
import ShrimpHealthList from './ShrimpHealthList';
import type { StoredUser } from '../../types/user';

export type ShrimpHealthSubTab = 'record' | 'incident' | 'history';

interface ShrimpHealthDashboardProps {
  viewOnly?: boolean;
  initialFarmId?: string;
  initialPondId?: string;
  initialSubTab?: ShrimpHealthSubTab;
  initialIncidentSubTab?: 'board' | 'history';
  role?: 'ADMIN' | 'FARM_MANAGER' | 'TECHNICIAN' | 'FARMER';
  onOpenIncidentTab?: () => void;
}

export default function ShrimpHealthDashboard({
  viewOnly = false,
  initialFarmId,
  initialPondId,
  initialSubTab,
  role,
  onOpenIncidentTab,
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

  const [subTab, setSubTab] = useState<'record' | 'history'>(() => {
    if (!canRecord) return 'history';
    if (initialSubTab === 'history') return 'history';
    if (initialPondId && !initialSubTab) return 'history';
    return 'record';
  });

  useEffect(() => {
    if (!canRecord) {
      setSubTab('history');
    } else if (initialSubTab === 'record' || initialSubTab === 'history') {
      setSubTab(initialSubTab);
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

  const handleNavigateToIncident = () => {
    if (onOpenIncidentTab) {
      onOpenIncidentTab();
    } else {
      setSubTab('history');
    }
  };

  const handleNavigateToHistory = () => {
    setSubTab('history');
  };

  const isFarmer = userRole === 'FARMER';
  const activeTabClass = isFarmer
    ? 'border-teal-600 text-teal-600'
    : userRole === 'FARM_MANAGER' || userRole === 'ADMIN'
    ? 'border-blue-600 text-blue-600'
    : 'border-indigo-600 text-indigo-600';

  return (
    <div className="w-full max-w-7xl mx-auto space-y-6">
      {/* ── Sub Navigation Tabs (Chỉ hiện khi có quyền ghi kiểm tra định kỳ) ── */}
      {canRecord && (
        <div className="flex border-b border-slate-200 gap-6 overflow-x-auto">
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
      )}

      {/* ── Active Component View ─────────────────────────────────────────── */}
      <div className="animate-in fade-in duration-300">
        {subTab === 'record' && canRecord ? (
          <CreateShrimpHealth
            onNavigateToIncident={handleNavigateToIncident}
            onNavigateToHistory={handleNavigateToHistory}
            isFarmer={isFarmer}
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
