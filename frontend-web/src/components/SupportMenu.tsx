import { useId, useState } from 'react';
import { BookOpen, ChevronDown, Info, Rocket } from 'lucide-react';
import { GUIDE_TAB, UPDATES_TAB, isSupportTab, type SupportTab } from './supportNavigation';

const supportItems = [
  { tab: GUIDE_TAB, icon: BookOpen },
  { tab: UPDATES_TAB, icon: Rocket },
] as const;

interface SupportMenuProps {
  activeTab: string;
  onSelect: (tab: SupportTab) => void;
  collapsed: boolean;
  expandedOnMobile?: boolean;
  showGuide?: boolean;
}

export default function SupportMenu({
  activeTab,
  onSelect,
  collapsed,
  expandedOnMobile = false,
  showGuide = true,
}: SupportMenuProps) {
  const groupId = useId();
  const [expanded, setExpanded] = useState(true);
  const compact = collapsed && !expandedOnMobile;
  const labelClass = compact ? 'sr-only' : collapsed ? 'lg:sr-only' : '';
  const rowClass = compact
    ? 'mx-auto h-10 w-10 justify-center'
    : collapsed
      ? 'w-full gap-3 px-3 py-2.5 lg:mx-auto lg:h-10 lg:w-10 lg:justify-center lg:p-0'
      : 'w-full gap-3 px-3 py-2.5';

  return (
    <div className="w-full border-t border-slate-200/80 pt-2">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={groupId}
        title={collapsed ? 'Trung tâm hỗ trợ' : undefined}
        onClick={() => setExpanded(!expanded)}
        className={`flex items-center rounded-xl text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${rowClass} ${
          isSupportTab(activeTab) ? 'bg-blue-50 text-blue-800' : 'text-slate-700 hover:bg-slate-100'
        }`}
      >
        <Info aria-hidden="true" className="h-5 w-5 shrink-0" />
        <span className={`flex-1 text-left ${labelClass}`}>Trung tâm hỗ trợ</span>
        {!compact && (
          <ChevronDown aria-hidden="true" className={`h-4 w-4 shrink-0 transition-transform ${expanded ? '' : '-rotate-90'} ${collapsed ? 'lg:hidden' : ''}`} />
        )}
      </button>
      <ul id={groupId} hidden={!expanded} className={`mt-1 space-y-1 ${compact ? '' : collapsed ? 'ml-4 border-l border-blue-100 pl-2 lg:ml-0 lg:border-0 lg:pl-0' : 'ml-4 border-l border-blue-100 pl-2'}`}>
        {supportItems.filter(({ tab }) => showGuide || tab !== GUIDE_TAB).map(({ tab, icon: Icon }) => (
          <li key={tab}>
            <button
              type="button"
              aria-current={activeTab === tab ? 'page' : undefined}
              title={collapsed ? tab : undefined}
              onClick={() => onSelect(tab)}
              className={`flex items-center rounded-xl text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${rowClass} ${
                activeTab === tab ? 'bg-blue-700 text-white' : 'text-slate-600 hover:bg-blue-50 hover:text-blue-800'
              }`}
            >
              <Icon aria-hidden="true" className="h-[18px] w-[18px] shrink-0" />
              <span className={`text-left ${labelClass}`}>{tab}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
