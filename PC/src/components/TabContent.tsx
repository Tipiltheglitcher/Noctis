import React, { lazy, Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import type { AppSettings, NavTab, StudentProfile } from '@shared/types';
import type { SchoolData } from '@/hooks/useSchoolData';
import { DashboardView } from '@/views/DashboardView';
import { HomeworkView } from '@/views/HomeworkView';
import { TimetableView } from '@/views/TimetableView';

const loadGradesView = () => import('@/views/GradesView');
const loadAttendanceView = () => import('@/views/AttendanceView');
const loadMessagesView = () => import('@/views/MessagesView');
const loadMenusView = () => import('@/views/MenusView');
const loadSettingsView = () => import('@/views/SettingsView');

const GradesView = lazy(() => loadGradesView().then((m) => ({ default: m.GradesView })));
const AttendanceView = lazy(() => loadAttendanceView().then((m) => ({ default: m.AttendanceView })));
const MessagesView = lazy(() => loadMessagesView().then((m) => ({ default: m.MessagesView })));
const MenusView = lazy(() => loadMenusView().then((m) => ({ default: m.MenusView })));
const SettingsView = lazy(() => loadSettingsView().then((m) => ({ default: m.SettingsView })));

/** Précharge les vues secondaires : changer d'onglet est ensuite immédiat. */
export function preloadViews(): void {
  for (const load of [loadGradesView, loadMessagesView, loadAttendanceView, loadMenusView, loadSettingsView]) {
    load().catch(() => {});
  }
}

interface TabContentProps {
  tab: NavTab;
  profile: StudentProfile;
  school: SchoolData;
  settings: AppSettings;
  /** Remplace le réglage de l'élève (jour par jour sur un petit écran). */
  timetableView?: AppSettings['defaultTimetableView'];
  onNavigate: (tab: NavTab) => void;
  /** Ce qui diffère entre l'application PC et Noctis Web. */
  settingsPage: Omit<React.ComponentProps<typeof SettingsView>, 'profile' | 'settings' | 'onLogout'>;
}

/** Contenu de l'onglet ouvert : le même sur PC et sur le Web. */
export const TabContent: React.FC<TabContentProps> = (props) => (
  <Suspense
    fallback={
      <div className="h-full flex items-center justify-center text-xs text-zinc-500 gap-2">
        <Loader2 className="w-4 h-4 text-accent animate-spin" />
        <span>Chargement…</span>
      </div>
    }
  >
    {renderTab(props)}
  </Suspense>
);

function renderTab({
  tab,
  profile,
  school,
  settings,
  timetableView = settings.defaultTimetableView,
  onNavigate,
  settingsPage,
}: TabContentProps): React.ReactElement {
  const { refreshing } = school;
  switch (tab) {
    case 'dashboard':
      return (
        <DashboardView
          profile={profile}
          timetableItems={school.homeItems}
          homework={school.homework}
          grades={school.homeGrades}
          news={school.news}
          loading={refreshing}
          isOffline={school.isOffline}
          layout={settings.dashboardLayout}
          widgets={settings.dashboardWidgets}
          showBreaks={settings.showBreaks !== false}
          onNavigate={onNavigate}
          onToggleHomework={school.toggleHomework}
        />
      );
    case 'timetable':
      return (
        <TimetableView
          timetable={school.timetable.data}
          error={school.timetable.error}
          homework={school.homework}
          selectedDate={school.timetableDate}
          loading={school.timetable.loading || (refreshing && !school.timetable.data)}
          autoAdvanceNote={school.autoAdvanceNote}
          defaultViewMode={timetableView}
          courseCardStyle={settings.courseCardStyle}
          showBreaks={settings.showBreaks !== false}
          onChangeDate={school.selectTimetableDate}
          onToggleHomework={school.toggleHomework}
        />
      );
    case 'homework':
      return (
        <HomeworkView
          homework={school.homework}
          error={school.homeworkError}
          loading={refreshing}
          holidays={profile.holidays}
          onToggleDone={school.toggleHomework}
          onRetry={school.refresh}
        />
      );
    case 'grades':
      return (
        <GradesView
          grades={school.grades.data}
          error={school.grades.error}
          periods={profile.gradePeriods}
          selectedPeriodId={school.gradePeriodId}
          loading={school.grades.loading || (refreshing && !school.grades.data)}
          holidays={profile.holidays}
          onSelectPeriod={school.selectGradePeriod}
        />
      );
    case 'attendance':
      return (
        <AttendanceView
          attendance={school.attendance.data}
          error={school.attendance.error}
          periods={profile.attendancePeriods}
          selectedPeriodId={school.attendancePeriodId}
          loading={school.attendance.loading || (refreshing && !school.attendance.data)}
          onSelectPeriod={school.selectAttendancePeriod}
        />
      );
    case 'messages':
      return (
        <MessagesView
          news={school.news}
          discussions={school.discussions}
          loading={refreshing}
          holidays={profile.holidays}
          onMarkNewsRead={school.markNewsRead}
          onNewsUpdated={school.updateNewsItem}
          onDiscussionRead={school.markDiscussionRead}
          onRefreshMessages={school.refreshMessages}
        />
      );
    case 'menus':
      return (
        <MenusView
          menus={school.menus.data}
          error={school.menus.error}
          selectedDate={school.menusDate}
          loading={school.menus.loading || (refreshing && !school.menus.data)}
          onChangeDate={school.selectMenusDate}
        />
      );
    case 'settings':
      return (
        <SettingsView
          profile={profile}
          settings={settings}
          onLogout={school.signOut}
          {...settingsPage}
        />
      );
  }
}
