/** `window.pronoteAPI` de Noctis Web : le cœur PRONOTE partagé, branché sur le relais et le navigateur. */
import { instance } from '@blockshub/pawnote-lts';
import type { Fetcher } from '@literate.ink/utilities';
import { PronoteError } from '@shared/errors';
import { PronoteCore, type SavedAuthData } from '@shared/pronote-core';
import { DEFAULT_APP_SETTINGS, mergeSettings } from '@shared/settings';
import type { AppSettings, PronoteAPI } from '@shared/types';
import { randomUUID } from '@shared/uuid';
import { RELAY_URL } from './config';

declare const __NOCTIS_VERSION__: string;

const SETTINGS_KEY = 'noctis_web_settings';
const SESSION_KEY = 'noctis_web_session_v1';
const REMEMBER_KEY = 'noctis_web_remember';
const TIMEOUT_MS = 25_000;

/* ---------------- Stockage : peut être bloqué (navigation privée), l'app continue alors sans ---------------- */

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Stockage indisponible
  }
}

export const getWebRememberMe = (): boolean => read<number>(REMEMBER_KEY) !== 0;

export function setWebRememberMe(remember: boolean): void {
  write(REMEMBER_KEY, remember ? 1 : 0);
  if (!remember) write(SESSION_KEY, null);
}

export const hasSavedWebSession = (): boolean => read(SESSION_KEY) !== null;

export const loadWebSettings = (): AppSettings =>
  mergeSettings(
    { ...DEFAULT_APP_SETTINGS, notificationsEnabled: false },
    read<Partial<AppSettings>>(SETTINGS_KEY) ?? {}
  );

/* ---------------- Réseau ---------------- */

/** Le relais signale ses propres refus en JSON : sans ça, PRONOTE semblait renvoyer du charabia. */
function relayError(status: number, content: string): PronoteError | null {
  if (status < 400 || !content.startsWith('{')) return null;
  try {
    const { error } = JSON.parse(content) as { error?: unknown };
    if (typeof error !== 'string') return null;
    return new PronoteError(error, status === 502 ? 'offline' : 'unavailable');
  } catch {
    return null;
  }
}

const relayFetcher: Fetcher = async (req) => {
  const sent = new Headers(req.headers);
  const headers: Record<string, string> = { 'X-Noctis-Target': req.url.toString() };
  const cookie = sent.get('cookie');
  if (cookie) headers['X-Noctis-Cookie'] = cookie;
  const contentType = sent.get('content-type');
  if (contentType) headers['Content-Type'] = contentType;

  const method = req.method ?? 'GET';
  const res = await fetch(RELAY_URL, {
    method,
    headers,
    body: method === 'POST' ? req.content : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const content = await res.text();
  const refused = relayError(res.status, content);
  if (refused) throw refused;

  return {
    status: res.status,
    content,
    headers: {
      // Un navigateur ne laisse jamais lire `Set-Cookie` : le relais le recopie sous un autre nom
      get: (name: string) =>
        res.headers.get(name.toLowerCase() === 'set-cookie' ? 'X-Noctis-Set-Cookie' : name),
    },
  };
};

async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

/* ---------------- API ---------------- */

const core = new PronoteCore({
  fetcher: relayFetcher,
  fetchJson,
  deviceName: 'Noctis Web',
  randomUUID,
  isOnline: () => navigator.onLine !== false,
  exclusive: <T,>(task: () => Promise<T>): Promise<T> =>
    navigator.locks
      ? (navigator.locks.request('noctis-web-session', task) as Promise<T>)
      : task(),
  loadSession: async () => read<SavedAuthData>(SESSION_KEY),
  saveSession: async (auth) => {
    if (getWebRememberMe()) write(SESSION_KEY, auth);
  },
  clearSession: async () => write(SESSION_KEY, null),
  // Ordinateur du CDI, téléphone prêté… : aucune donnée scolaire n'est gardée dans le navigateur
  loadCache: async () => null,
  saveCache: async () => {},
  clearCache: async () => {},
});

const nothing = async () => {};
const unsubscribe = () => () => {};

export function installWebPronoteBridge(): void {
  const api: PronoteAPI = {
    window: {
      minimize: nothing,
      toggleMaximize: async () => false,
      close: nothing,
      isMaximized: async () => false,
      onMaximizedChange: unsubscribe,
    },
    auth: {
      restoreSession: () => core.restoreSession(),
      reconnect: () => core.reconnect(),
      loginQR: (payload) => core.loginWithQR(payload),
      loginENT: async () => ({
        ok: false,
        error: 'La connexion ENT intégrée est réservée à Noctis PC et Android. Ici, utilise le QR Code.',
      }),
      cancelENT: nothing,
      loginCredentials: (payload) => core.loginWithCredentials(payload),
      loginDemo: () => core.loginDemo(),
      completeSecurityChallenge: (payload) => core.completeSecurityChallenge(payload),
      logout: () => core.logout(),
      searchSchools: (query) => core.searchSchools(query),
      onEntStatus: unsubscribe,
    },
    data: {
      getProfile: async () => core.getProfile(),
      getOfflineSnapshot: () => core.getOfflineSnapshot(),
      getMessagingDisabled: () => core.getMessagingDisabled(),
      getTimetable: (dateISO) => core.getTimetable(dateISO),
      getLessonDetails: (id) => core.getLessonDetails(id),
      getHomework: (from, to) => core.getHomework(from, to),
      setHomeworkDone: (id, done) => core.setHomeworkDone(id, done),
      getGrades: (periodId) => core.getGrades(periodId),
      getAttendance: (periodId) => core.getAttendance(periodId),
      getNews: () => core.getNews(),
      getNewsDetail: (id) => core.getNewsDetail(id),
      markNewsRead: (id) => core.markNewsRead(id),
      acknowledgeNews: (id) => core.acknowledgeNews(id),
      answerSurvey: (id, answers) => core.answerSurvey(id, answers),
      getDiscussions: () => core.getDiscussions(),
      getDiscussionMessages: (id) => core.getDiscussionMessages(id),
      sendDiscussionMessage: (id, content) => core.sendDiscussionReply(id, content),
      getMenus: (dateISO) => core.getMenus(dateISO),
    },
    system: {
      openExternal: async (url) => void window.open(url, '_blank', 'noopener,noreferrer'),
      getSettings: async () => loadWebSettings(),
      saveSettings: async (partial) => {
        const next = mergeSettings(loadWebSettings(), partial);
        write(SETTINGS_KEY, next);
        return next;
      },
      notify: nothing,
    },
    updater: {
      getVersion: async () => __NOCTIS_VERSION__,
      checkForUpdates: async () => ({
        updateAvailable: false,
        currentVersion: __NOCTIS_VERSION__,
        latestVersion: __NOCTIS_VERSION__,
        releaseUrl: 'https://github.com/Tipiltheglitcher/Noctis/releases',
      }),
      downloadAndInstall: async () => ({ ok: false, error: 'Noctis Web est toujours à jour.' }),
      onDownloadProgress: unsubscribe,
    },
  };
  window.pronoteAPI = api;
}

export interface WebSchool {
  name: string;
  url: string;
  /** Portail par lequel passent les élèves, si l'établissement en impose un. */
  casHost?: string;
}

export async function inspectWebSchool(url: string): Promise<WebSchool> {
  const info = await instance(url, relayFetcher);
  let casHost = info.casURL || undefined;
  try {
    if (casHost) casHost = new URL(casHost).hostname;
  } catch {
    // Adresse de portail inhabituelle : affichée telle quelle
  }
  return { name: info.name, url, casHost };
}
