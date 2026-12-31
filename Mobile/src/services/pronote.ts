import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { PronoteCore, type SavedAuthData } from '@shared/pronote-core';
import { randomUUID } from '@shared/uuid';
import type { MobileSettings, OfflineCacheSnapshot } from '@/types';
import { DEFAULT_MOBILE_SETTINGS } from '@/utils/theme';
import { fetchJson, mobileFetcher } from './fetcher';

const SESSION_KEY = 'noctis_mobile_session_v1';
const SETTINGS_KEY = 'noctis_mobile_settings_v1';
const CACHE_KEY = 'noctis_mobile_cache_v1';

async function read<T>(key: string): Promise<T | null> {
  try {
    const { value } = await Preferences.get({ key });
    return value ? (JSON.parse(value) as T) : null;
  } catch {
    return null;
  }
}
const write = (key: string, value: unknown) =>
  Preferences.set({ key, value: JSON.stringify(value) });

/** Service PRONOTE d'Android : le cœur partagé, branché sur Capacitor. */
export const mobilePronote = new PronoteCore({
  fetcher: mobileFetcher,
  fetchJson: async <T,>(url: string) =>
    fetchJson<T>(url).then(
      (res) => res.data,
      () => null
    ),
  deviceName: 'Noctis Android',
  randomUUID,
  isOnline: () => navigator.onLine !== false,
  loadSession: () => read<SavedAuthData>(SESSION_KEY),
  saveSession: (auth) => write(SESSION_KEY, auth),
  clearSession: () => Preferences.remove({ key: SESSION_KEY }),
  loadCache: () => read<OfflineCacheSnapshot>(CACHE_KEY),
  saveCache: (snapshot) => write(CACHE_KEY, snapshot),
  clearCache: () => Preferences.remove({ key: CACHE_KEY }),
});

// Android peut fermer une app en arrière-plan sans prévenir : enregistrer dès qu'on la quitte
if (Capacitor.isNativePlatform()) {
  void App.addListener('pause', () => void mobilePronote.flushCache());
}

export async function loadMobileSettings(): Promise<MobileSettings> {
  const saved = await read<Partial<MobileSettings>>(SETTINGS_KEY);
  return {
    ...DEFAULT_MOBILE_SETTINGS,
    ...saved,
    dashboardWidgets: { ...DEFAULT_MOBILE_SETTINGS.dashboardWidgets!, ...saved?.dashboardWidgets },
  };
}

export async function saveMobileSettings(settings: MobileSettings): Promise<void> {
  await write(SETTINGS_KEY, settings);
}
