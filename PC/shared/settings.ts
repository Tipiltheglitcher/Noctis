import type { AppSettings } from './types';

/** Réglages par défaut : une seule définition pour le processus principal et l'interface. */
export const DEFAULT_APP_SETTINGS: AppSettings = {
  accent: 'violet',
  customAccentHex: '#8B74FF',
  background: 'obsidian',
  glowEnabled: true,
  shape: 'rounded',
  cardStyle: 'solid',
  density: 'normal',
  fontScale: 'md',
  sidebarPosition: 'left',
  sidebarCompact: false,
  dashboardLayout: 'bento',
  dashboardWidgets: {
    showKpis: true,
    showTimetable: true,
    showHomework: true,
    showGrades: true,
    showNews: true,
  },
  defaultTimetableView: 'week',
  courseCardStyle: 'left',
  showBreaks: true,
  notificationsEnabled: true,
  refreshIntervalMinutes: 10,
};

/** Complète des réglages partiels (ancienne version, changement d'une seule option). */
export function mergeSettings(base: AppSettings, partial: Partial<AppSettings>): AppSettings {
  return {
    ...base,
    ...partial,
    dashboardWidgets: {
      ...DEFAULT_APP_SETTINGS.dashboardWidgets!,
      ...base.dashboardWidgets,
      ...partial.dashboardWidgets,
    },
  };
}
