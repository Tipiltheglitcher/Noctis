import { registerPlugin } from '@capacitor/core';
import type {
  AccentTheme,
  BackgroundTheme,
  CardStyle,
  CourseCardStyle,
  DensityStyle,
  FontScale,
  NavTab,
  ShapeStyle,
} from '@shared/types';

export type * from '@shared/types';

export type MobileTab = NavTab;
export type StartupTab = Extract<MobileTab, 'dashboard' | 'timetable' | 'homework' | 'grades'>;

export interface MobileSettings {
  accent: AccentTheme;
  customAccentHex?: string;
  background?: BackgroundTheme;
  glowEnabled?: boolean;
  shape?: ShapeStyle;
  cardStyle?: CardStyle;
  density?: DensityStyle;
  fontScale?: FontScale;
  defaultTab?: StartupTab;
  courseCardStyle?: CourseCardStyle;
  showBreaks?: boolean;
  dashboardWidgets?: {
    showKpis: boolean;
    showTimetable: boolean;
    showHomework: boolean;
  };
}

export interface MobileUpdateInfo {
  updateAvailable: boolean;
  currentVersion: string;
  latestVersion: string;
  releaseNotes?: string;
  apkUrl?: string;
  apkSize?: number;
  releaseUrl: string;
  error?: string;
}

export interface EntLoginNativeResult {
  url: string;
  username: string;
  token: string;
  deviceUUID: string;
}

export interface EntLoginPluginInterface {
  startLogin(options: {
    mode: 'lyceeconnecte-educonnect' | 'lyceeconnecte-direct' | 'url';
    url?: string;
    schoolName?: string;
  }): Promise<EntLoginNativeResult>;
}

export const EntLogin = registerPlugin<EntLoginPluginInterface>('EntLogin');

declare global {
  const __NOCTIS_VERSION__: string;
}
