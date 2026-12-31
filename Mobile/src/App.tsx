import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Award,
  BookCheck,
  CalendarDays,
  Clock3,
  LayoutDashboard,
  Loader2,
  MessageSquareText,
  MoreHorizontal,
  RefreshCw,
  Settings,
  UtensilsCrossed,
  WifiOff,
  X,
} from 'lucide-react';
import { StatusBar, Style } from '@capacitor/status-bar';
import { Capacitor } from '@capacitor/core';
import { useSchoolData } from '../../PC/src/hooks/useSchoolData';
import { Toast } from '../../PC/src/components/Toast';
import type { MobileSettings, MobileTab, MobileUpdateInfo, StudentProfile } from './types';
import { loadMobileSettings, mobilePronote, saveMobileSettings } from './services/pronote';
import { checkMobileUpdate } from './services/updater';
import { useBackHandler } from './utils/backButton';
import { formatLastSync } from './utils/schoolTime';
import { applyMobileThemeToDocument, DEFAULT_MOBILE_SETTINGS, STATUS_BAR_COLORS } from './utils/theme';
import { MobileLogin } from './components/MobileLogin';
import { MobileMessages } from './components/MobileMessages';
import { MobileUpdateSheet } from './components/MobileUpdateSheet';
import {
  MobileAttendance,
  MobileDashboard,
  MobileGrades,
  MobileHomework,
  MobileMenus,
  MobileSettingsView,
  MobileTimetable,
} from './components/MobileViews';

type TabItem = {
  id: MobileTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  isAvailable: (tabs: StudentProfile['availableTabs']) => boolean;
};

const MAIN_TABS: TabItem[] = [
  { id: 'dashboard', label: 'Accueil', icon: LayoutDashboard, isAvailable: () => true },
  { id: 'timetable', label: 'Cours', icon: CalendarDays, isAvailable: (t) => t.timetable },
  { id: 'homework', label: 'Devoirs', icon: BookCheck, isAvailable: (t) => t.homework },
  { id: 'grades', label: 'Notes', icon: Award, isAvailable: (t) => t.grades },
];

const MORE_TABS: TabItem[] = [
  { id: 'messages', label: 'Infos & Messages', icon: MessageSquareText, isAvailable: (t) => t.news || t.discussions },
  { id: 'menus', label: 'Cantine (Midi/Soir)', icon: UtensilsCrossed, isAvailable: (t) => t.menus },
  { id: 'attendance', label: 'Vie scolaire', icon: Clock3, isAvailable: (t) => t.attendance },
  { id: 'settings', label: 'Paramètres', icon: Settings, isAvailable: () => true },
];

const REFRESH_INTERVAL_MINUTES = 10;

export default function App() {
  const school = useSchoolData(mobilePronote, { refreshIntervalMinutes: REFRESH_INTERVAL_MINUTES });
  const { profile, refresh, refreshing, isOffline, unreadMessagesCount, signIn, signOut } = school;

  const [tab, setTab] = useState<MobileTab>('dashboard');
  const [moreOpen, setMoreOpen] = useState(false);
  const [settings, setSettings] = useState<MobileSettings>(DEFAULT_MOBILE_SETTINGS);
  const [updateInfo, setUpdateInfo] = useState<MobileUpdateInfo | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateFeedback, setUpdateFeedback] = useState<{ text: string; isError: boolean } | null>(null);

  useBackHandler(Boolean(profile) && tab !== 'dashboard', () => setTab('dashboard'));
  useBackHandler(moreOpen, () => setMoreOpen(false));

  useEffect(() => {
    applyMobileThemeToDocument(settings);
    if (Capacitor.isNativePlatform()) {
      StatusBar.setBackgroundColor({
        color: STATUS_BAR_COLORS[settings.background ?? 'obsidian'],
      }).catch(() => {});
    }
  }, [settings]);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
    loadMobileSettings().then(
      (loaded) => {
        setSettings(loaded);
        setTab(loaded.defaultTab ?? 'dashboard');
      },
      () => {}
    );
    checkMobileUpdate().then(
      (info) => info.updateAvailable && setUpdateInfo(info),
      () => {}
    );
  }, []);

  const handleAuthenticated = useCallback(
    (next: StudentProfile) => {
      setTab(settings.defaultTab ?? 'dashboard');
      signIn(next);
    },
    [settings.defaultTab, signIn]
  );

  const handleUpdateSettings = (partial: Partial<MobileSettings>) => {
    const next = { ...settings, ...partial };
    setSettings(next);
    saveMobileSettings(next).catch(() => {});
  };

  const handleManualUpdate = async () => {
    setCheckingUpdate(true);
    setUpdateFeedback(null);
    const info = await checkMobileUpdate();
    if (info.updateAvailable) setUpdateInfo(info);
    else if (info.error) setUpdateFeedback({ text: `Vérification impossible : ${info.error}.`, isError: true });
    else setUpdateFeedback({ text: `Noctis Android est à jour (v${info.currentVersion}).`, isError: false });
    setCheckingUpdate(false);
  };

  const openTab = (id: MobileTab) => {
    setMoreOpen(false);
    setTab(id);
  };

  if (school.status === 'booting') {
    return (
      <div className="h-full w-full flex flex-col items-center justify-center bg-[#060608] obsidian-glow gap-3">
        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-accent/90 to-accent/30 flex items-center justify-center shadow-glow">
          <span className="text-xl font-extrabold text-white">N</span>
        </div>
        <Loader2 className="w-4 h-4 text-accent animate-spin" />
      </div>
    );
  }

  const renderView = (student: StudentProfile) => {
    switch (tab) {
      case 'dashboard':
        return (
          <MobileDashboard
            profile={student}
            timetableItems={school.homeItems}
            homework={school.homework}
            undoneHomeworkCount={school.undoneHomeworkCount}
            grades={school.homeGrades}
            unreadMessagesCount={unreadMessagesCount}
            loading={refreshing}
            isOffline={isOffline}
            widgets={settings.dashboardWidgets}
            showBreaks={settings.showBreaks !== false}
            onNavigate={setTab}
            onToggleHomework={school.toggleHomework}
          />
        );
      case 'timetable':
        return (
          <MobileTimetable
            timetable={school.timetable.data}
            error={school.timetable.error}
            homework={school.homework}
            selectedDate={school.timetableDate}
            loading={school.timetable.loading || (refreshing && !school.timetable.data)}
            autoAdvanceNote={school.autoAdvanceNote}
            courseCardStyle={settings.courseCardStyle}
            showBreaks={settings.showBreaks !== false}
            onChangeDate={school.selectTimetableDate}
            onToggleHomework={school.toggleHomework}
          />
        );
      case 'homework':
        return (
          <MobileHomework
            homework={school.homework}
            error={school.homeworkError}
            loading={refreshing}
            holidays={student.holidays}
            onToggleDone={school.toggleHomework}
            onRetry={refresh}
          />
        );
      case 'grades':
        return (
          <MobileGrades
            grades={school.grades.data}
            error={school.grades.error}
            loading={school.grades.loading || (refreshing && !school.grades.data)}
            periods={student.gradePeriods}
            selectedPeriodId={school.gradePeriodId}
            holidays={student.holidays}
            onSelectPeriod={school.selectGradePeriod}
          />
        );
      case 'attendance':
        return (
          <MobileAttendance
            attendance={school.attendance.data}
            error={school.attendance.error}
            loading={school.attendance.loading || (refreshing && !school.attendance.data)}
            periods={student.attendancePeriods}
            selectedPeriodId={school.attendancePeriodId}
            onSelectPeriod={school.selectAttendancePeriod}
          />
        );
      case 'messages':
        return (
          <MobileMessages
            news={school.news}
            discussions={school.discussions}
            loading={refreshing}
            holidays={student.holidays}
            onMarkNewsRead={school.markNewsRead}
            onNewsUpdated={school.updateNewsItem}
            onDiscussionRead={school.markDiscussionRead}
            onRefreshMessages={school.refreshMessages}
          />
        );
      case 'menus':
        return (
          <MobileMenus
            menus={school.menus.data}
            error={school.menus.error}
            loading={school.menus.loading || (refreshing && !school.menus.data)}
            selectedDate={school.menusDate}
            onChangeDate={school.selectMenusDate}
          />
        );
      case 'settings':
        return (
          <MobileSettingsView
            profile={student}
            settings={settings}
            checkingUpdate={checkingUpdate}
            updateFeedback={updateFeedback}
            onUpdateSettings={handleUpdateSettings}
            onCheckUpdate={handleManualUpdate}
            onLogout={signOut}
          />
        );
    }
  };

  const mainTabs = profile ? MAIN_TABS.filter((t) => t.isAvailable(profile.availableTabs)) : [];
  const moreTabs = profile ? MORE_TABS.filter((t) => t.isAvailable(profile.availableTabs)) : [];
  const unreadLabel = unreadMessagesCount > 99 ? '99+' : unreadMessagesCount;

  return (
    <div className="h-full w-full flex flex-col bg-[#060608] text-zinc-100 overflow-hidden">
      {!profile ? (
        <MobileLogin notice={school.loginNotice} onAuthenticated={handleAuthenticated} />
      ) : (
        <>
          <header className="safe-top px-4 pb-2.5 bg-[#09090D] border-b border-white/[0.06] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-accent/90 to-accent/30 flex items-center justify-center font-extrabold text-xs text-white shrink-0">
                N
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-white leading-none flex items-center gap-1.5">
                  <span>Noctis</span>
                  {profile.isDemo && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold uppercase tracking-wider">
                      Démo
                    </span>
                  )}
                  {isOffline && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold uppercase tracking-wider">
                      Hors ligne
                    </span>
                  )}
                </div>
                <div className="text-[10.5px] text-zinc-500 truncate mt-0.5">
                  {profile.establishmentName}
                </div>
              </div>
            </div>

            <button
              onClick={refresh}
              disabled={refreshing}
              aria-label="Actualiser"
              className="p-2 rounded-xl bg-white/[0.05] text-zinc-300"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-accent' : ''}`} />
            </button>
          </header>

          {isOffline && (
            <div className="shrink-0 px-3.5 py-2 bg-amber-500/12 border-b border-amber-400/25 flex items-center justify-between gap-2 text-[11.5px] text-amber-200">
              <div className="flex items-start gap-2 min-w-0">
                <WifiOff className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                <div className="min-w-0 leading-snug">
                  {school.lastSyncedAt
                    ? `Données du ${formatLastSync(school.lastSyncedAt)}.`
                    : 'Données non à jour.'}{' '}
                  {school.offlineReason}
                </div>
              </div>
              <button
                onClick={refresh}
                disabled={refreshing}
                className="px-2.5 py-1 rounded-lg bg-amber-400/20 border border-amber-400/35 text-amber-100 text-[11px] font-semibold shrink-0 disabled:opacity-50"
              >
                {refreshing ? '…' : 'Réessayer'}
              </button>
            </div>
          )}

          {/* `key` : chaque onglet s'ouvre en haut de page */}
          <main key={tab} className="flex-1 overflow-y-auto obsidian-glow bg-[#07070A]">
            {renderView(profile)}
          </main>

          <nav
            className="safe-bottom bg-[#09090D] border-t border-white/[0.06] grid px-2 pt-2 shrink-0"
            style={{ gridTemplateColumns: `repeat(${mainTabs.length + 1}, minmax(0, 1fr))` }}
          >
            {mainTabs.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                onClick={() => openTab(id)}
                className={`flex flex-col items-center gap-1 py-1 text-[10.5px] font-medium ${
                  tab === id ? 'text-accent' : 'text-zinc-500'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span>{label}</span>
              </button>
            ))}
            <button
              onClick={() => setMoreOpen(true)}
              className={`flex flex-col items-center gap-1 py-1 text-[10.5px] font-medium ${
                moreTabs.some((t) => t.id === tab) ? 'text-accent' : 'text-zinc-500'
              }`}
            >
              <div className="relative">
                <MoreHorizontal className="w-5 h-5" />
                {unreadMessagesCount > 0 && (
                  <span className="absolute -top-2 -right-3.5 min-w-[16px] h-[16px] px-1 rounded-full bg-accent text-black text-[9.5px] font-extrabold leading-none flex items-center justify-center tabular-nums shadow-glow ring-2 ring-[#09090D]">
                    {unreadLabel}
                  </span>
                )}
              </div>
              <span>Plus</span>
            </button>
          </nav>

          {moreOpen &&
            createPortal(
              <div
                onClick={() => setMoreOpen(false)}
                className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-sm flex items-end"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="w-full rounded-t-3xl bg-[#101018] border-t border-white/10 p-5 space-y-3 safe-bottom"
                >
                  <div className="flex items-center justify-between pb-1">
                    <span className="text-sm font-bold text-white">Plus d'espaces</span>
                    <button
                      onClick={() => setMoreOpen(false)}
                      aria-label="Fermer"
                      className="text-zinc-400"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {moreTabs.map(({ id, label, icon: Icon }) => (
                      <button
                        key={id}
                        onClick={() => openTab(id)}
                        className="relative p-3.5 rounded-2xl bg-[#161622] border border-white/[0.06] flex items-center gap-2.5 text-left"
                      >
                        <Icon className="w-5 h-5 text-accent shrink-0" />
                        <span className="text-xs font-semibold text-white truncate flex-1">{label}</span>
                        {id === 'messages' && unreadMessagesCount > 0 && (
                          <span className="min-w-[20px] h-[20px] px-1.5 rounded-full bg-accent text-black text-[10.5px] font-extrabold flex items-center justify-center tabular-nums shadow-glow shrink-0">
                            {unreadLabel}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              </div>,
              document.body
            )}
        </>
      )}

      <Toast message={school.actionError} onDismiss={school.dismissActionError} className="bottom-24" />
      {updateInfo && <MobileUpdateSheet update={updateInfo} onDismiss={() => setUpdateInfo(null)} />}
    </div>
  );
}
