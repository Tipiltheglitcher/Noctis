import type { AccentTheme, BackgroundTheme, MobileSettings } from '@/types';

export {
  applyThemeToDocument as applyMobileThemeToDocument,
  resolveAccentHex as resolveMobileAccentHex,
} from '../../../PC/src/utils/theme';

export const MOBILE_ACCENT_PRESETS: Array<{ id: Exclude<AccentTheme, 'custom'>; label: string; hex: string }> = [
  { id: 'violet', label: 'Violet', hex: '#8B74FF' },
  { id: 'emerald', label: 'Émeraude', hex: '#10B981' },
  { id: 'cyan', label: 'Cyan', hex: '#22D3EE' },
  { id: 'rose', label: 'Rose', hex: '#F43F5E' },
  { id: 'amber', label: 'Ambre', hex: '#F59E0B' },
  { id: 'blue', label: 'Bleu', hex: '#3B82F6' },
  { id: 'indigo', label: 'Indigo', hex: '#6366F1' },
  { id: 'mono', label: 'Blanc', hex: '#F4F4F5' },
];

/** Couleur de la barre d'état Android : celle de l'en-tête (`--noctis-chrome` dans index.css). */
export const STATUS_BAR_COLORS: Record<BackgroundTheme, string> = {
  obsidian: '#09090D',
  amoled: '#020203',
  midnight: '#0A1020',
  graphite: '#15161C',
  aurora: '#10091E',
};

export const DEFAULT_MOBILE_SETTINGS: MobileSettings = {
  accent: 'violet',
  customAccentHex: '#8B74FF',
  background: 'obsidian',
  glowEnabled: true,
  shape: 'rounded',
  cardStyle: 'solid',
  density: 'normal',
  fontScale: 'md',
  defaultTab: 'dashboard',
  courseCardStyle: 'left',
  showBreaks: true,
  dashboardWidgets: {
    showKpis: true,
    showTimetable: true,
    showHomework: true,
  },
};
