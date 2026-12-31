import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  BookCheck,
  CalendarDays,
  Clock3,
  LayoutDashboard,
  MessageSquareText,
  MoreHorizontal,
  Settings,
  UtensilsCrossed,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { AppSettings, NavTab, StudentProfile } from '@shared/types';
import { BootScreen, OfflineBanner } from '@/components/AppStatus';
import { Sidebar } from '@/components/Sidebar';
import { preloadViews, TabContent } from '@/components/TabContent';
import { Toast } from '@/components/Toast';
import { useSchoolData } from '@/hooks/useSchoolData';
import { bridgeSource } from '@/utils/source';
import { visibleTabs } from '@/utils/tabs';
import { applyThemeToDocument } from '@/utils/theme';
import { WebLoginView } from './components/WebLoginView';
import { WebTopBar } from './components/WebTopBar';
import { loadWebSettings } from './webPronoteBridge';

declare const __NOCTIS_VERSION__: string;

const TABS: Record<NavTab, { label: string; icon: LucideIcon }> = {
  dashboard: { label: 'Accueil', icon: LayoutDashboard },
  timetable: { label: 'Cours', icon: CalendarDays },
  homework: { label: 'Devoirs', icon: BookCheck },
  grades: { label: 'Notes', icon: Award },
  attendance: { label: 'Vie scolaire', icon: Clock3 },
  messages: { label: 'Infos & Messages', icon: MessageSquareText },
  menus: { label: 'Cantine', icon: UtensilsCrossed },
  settings: { label: 'Paramètres', icon: Settings },
};

/** Onglets directement dans la barre du bas sur téléphone ; les autres sont sous « Plus ». */
const BOTTOM_TABS = 4;

const CountBadge: React.FC<{ count: number; className?: string }> = ({ count, className = '' }) =>
  count > 0 ? (
    <span
      className={`min-w-[16px] h-[16px] px-1 rounded-full bg-accent text-black text-[9.5px] font-extrabold leading-none flex items-center justify-center tabular-nums ${className}`}
    >
      {count > 99 ? '99+' : count}
    </span>
  ) : null;

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [moreOpen, setMoreOpen] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(loadWebSettings);
  const [isPhone] = useState(() => window.innerWidth < 768);
  const school = useSchoolData(bridgeSource, {
    refreshIntervalMinutes: settings.refreshIntervalMinutes,
  });
  const { profile, refreshing, signIn, signOut } = school;

  useEffect(() => {
    applyThemeToDocument(settings);
  }, [settings]);

  useEffect(() => {
    const timer = setTimeout(preloadViews, 1200);
    return () => clearTimeout(timer);
  }, []);

  const handleAuthenticated = useCallback(
    (next: StudentProfile) => {
      setActiveTab('dashboard');
      signIn(next);
    },
    [signIn]
  );

  const openTab = (tab: NavTab) => {
    setActiveTab(tab);
    setMoreOpen(false);
  };

  const tabs = profile ? visibleTabs(profile) : [];
  const bottomTabs = tabs.slice(0, BOTTOM_TABS);
  const moreTabs = tabs.slice(BOTTOM_TABS);
  const badges: Partial<Record<NavTab, number>> = {
    homework: school.undoneHomeworkCount,
    messages: school.unreadMessagesCount,
  };

  return (
    <div className="h-[100dvh] w-screen flex flex-col bg-[#060608] text-zinc-100 overflow-hidden">
      <WebTopBar
        profile={profile}
        refreshing={refreshing}
        onRefresh={profile ? school.refresh : undefined}
      />
      {profile && school.isOffline && <OfflineBanner school={school} />}

      {school.status === 'booting' ? (
        <BootScreen />
      ) : !profile ? (
        <WebLoginView notice={school.loginNotice} onAuthenticated={handleAuthenticated} />
      ) : (
        <div
          className={`flex-1 min-h-0 flex flex-col overflow-hidden ${
            settings.sidebarPosition === 'right' ? 'md:flex-row-reverse' : 'md:flex-row'
          }`}
        >
          <div className="hidden md:flex shrink-0">
            <Sidebar
              activeTab={activeTab}
              onSelectTab={setActiveTab}
              profile={profile}
              undoneHomeworkCount={school.undoneHomeworkCount}
              unreadMessagesCount={school.unreadMessagesCount}
              compact={Boolean(settings.sidebarCompact)}
              position={settings.sidebarPosition}
              onLogout={signOut}
            />
          </div>

          <main className="flex-1 min-w-0 min-h-0 overflow-y-auto obsidian-glow bg-[#07070A]">
            <TabContent
              tab={activeTab}
              profile={profile}
              school={school}
              settings={settings}
              timetableView={isPhone ? 'day' : undefined}
              onNavigate={setActiveTab}
              settingsPage={{
                appVersion: __NOCTIS_VERSION__,
                checkingUpdate: false,
                updateFeedback: null,
                onCheckUpdates: () => window.location.assign('./download.html'),
                onUpdateSettings: (partial) => {
                  setSettings((prev) => ({ ...prev, ...partial }));
                  void window.pronoteAPI.system.saveSettings(partial);
                },
              }}
            />
          </main>

          {/* Téléphone : barre du bas */}
          <nav
            style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
            className="md:hidden shrink-0 bg-[#09090D] border-t border-white/[0.06] flex px-2 pt-2"
          >
            {bottomTabs.map((tab) => {
              const { label, icon: Icon } = TABS[tab];
              return (
                <button
                  key={tab}
                  onClick={() => openTab(tab)}
                  className={`flex-1 flex flex-col items-center gap-1 py-0.5 text-[10.5px] font-medium ${
                    activeTab === tab ? 'text-accent' : 'text-zinc-500'
                  }`}
                >
                  <span className="relative">
                    <Icon className="w-5 h-5" />
                    <CountBadge
                      count={badges[tab] ?? 0}
                      className="absolute -top-2 -right-3.5 ring-2 ring-[#09090D]"
                    />
                  </span>
                  <span>{label}</span>
                </button>
              );
            })}
            <button
              onClick={() => setMoreOpen(true)}
              className={`flex-1 flex flex-col items-center gap-1 py-0.5 text-[10.5px] font-medium ${
                moreTabs.includes(activeTab) ? 'text-accent' : 'text-zinc-500'
              }`}
            >
              <span className="relative">
                <MoreHorizontal className="w-5 h-5" />
                <CountBadge
                  count={moreTabs.reduce((sum, tab) => sum + (badges[tab] ?? 0), 0)}
                  className="absolute -top-2 -right-3.5 ring-2 ring-[#09090D]"
                />
              </span>
              <span>Plus</span>
            </button>
          </nav>

          {moreOpen && (
            <div
              onClick={() => setMoreOpen(false)}
              className="md:hidden fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
                className="w-full rounded-t-3xl bg-[#101018] border-t border-white/10 p-5 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-white">Plus d'espaces</span>
                  <button onClick={() => setMoreOpen(false)} aria-label="Fermer" className="text-zinc-400">
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {moreTabs.map((tab) => {
                    const { label, icon: Icon } = TABS[tab];
                    return (
                      <button
                        key={tab}
                        onClick={() => openTab(tab)}
                        className="p-3.5 rounded-2xl bg-[#161622] border border-white/[0.06] flex items-center gap-2.5 text-left"
                      >
                        <Icon className="w-5 h-5 text-accent shrink-0" />
                        <span className="text-xs font-semibold text-white truncate flex-1">{label}</span>
                        <CountBadge count={badges[tab] ?? 0} className="shrink-0" />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      <Toast
        message={school.actionError}
        onDismiss={school.dismissActionError}
        className="bottom-20 md:bottom-6"
      />
    </div>
  );
}
