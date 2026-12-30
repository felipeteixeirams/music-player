import React, { useEffect } from 'react';
import { Home, Search, Library, Radio, Settings, Music2 } from 'lucide-react';
import type { AppTab } from './BottomNavBar';
import { focusCurrentMenuItem, isRemoteDevice } from '../utils/tvRemote';

interface SideNavBarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  onOpenSettings: () => void;
}

const TABS = [
  { id: 'home' as const, label: 'Início', icon: Home },
  { id: 'radio' as const, label: 'Rádio', icon: Radio },
  { id: 'library' as const, label: 'Biblioteca', icon: Library },
  { id: 'search' as const, label: 'Buscar', icon: Search }
];

/**
 * Left sidebar navigation shown on Smart TVs, monitors, and wide landscape tablets.
 * Sized for comfortable 10-foot TV legibility and spatial D-pad remote focus.
 */
export const SideNavBar: React.FC<SideNavBarProps> = ({ activeTab, onSelectTab, onOpenSettings }) => {
  // On a TV the app opens with the cursor on the current item (INV-TV-06): only there, a mouse or a finger gets none
  useEffect(() => {
    if (isRemoteDevice()) focusCurrentMenuItem({ onlyIfIdle: true });
  }, []);

  return (
    <aside data-side-menu className="w-60 xl:w-68 shrink-0 sticky top-0 h-dvh border-r border-separator bg-elevated/60 flex flex-col justify-between p-4 select-none z-30">
      <div className="space-y-6">
        {/* Brand wordmark */}
        <div className="flex items-center gap-2.5 px-3 pt-2">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-white">
            <Music2 className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="text-[20px] font-bold tracking-tight text-label whitespace-nowrap">
            AuraStream
          </span>
        </div>

        {/* Primary navigation */}
        <nav aria-label="Navegação Principal" className="flex flex-col gap-1.5">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => onSelectTab(tab.id)}
                aria-current={isActive ? 'page' : undefined}
                aria-label={tab.label}
                className={`flex items-center gap-3.5 min-h-[48px] px-3.5 rounded-card text-left text-[16px] transition-colors active:scale-[0.98] ${
                  isActive
                    ? 'bg-accent text-white font-semibold'
                    : 'text-label-secondary hover:text-label hover:bg-fill-tertiary'
                }`}
              >
                <Icon className={`w-5 h-5 shrink-0 ${isActive ? 'fill-current' : ''}`} aria-hidden="true" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom settings trigger */}
      <div className="pt-4 border-t border-separator">
        <button
          onClick={onOpenSettings}
          aria-label="Abrir ajustes"
          className="flex w-full items-center gap-3.5 min-h-[48px] px-3.5 rounded-card text-left text-[15px] text-label-secondary hover:text-label hover:bg-fill-tertiary transition-colors active:scale-[0.98]"
        >
          <Settings className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span className="truncate">Ajustes</span>
        </button>
      </div>
    </aside>
  );
};
