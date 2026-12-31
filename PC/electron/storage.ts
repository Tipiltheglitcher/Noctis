import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { SavedAuthData } from '../shared/pronote-core';
import { DEFAULT_APP_SETTINGS, mergeSettings } from '../shared/settings';
import type { AppSettings, OfflineCacheSnapshot } from '../shared/types';

const SETTINGS_WRITE_DELAY_MS = 300;

const filePath = (name: string) => path.join(app.getPath('userData'), name);
const sessionPath = () => filePath('noctis-session.dat');
const settingsPath = () => filePath('noctis-settings.json');
const cachePath = () => filePath('noctis-cache.json');

/** Enveloppe commune : contenu chiffré par Windows (DPAPI) quand c'est possible. */
interface SealedFile {
  encrypted: boolean;
  data: string;
}

function seal(payload: string): string {
  const encrypted = safeStorage.isEncryptionAvailable();
  const data = encrypted ? safeStorage.encryptString(payload) : Buffer.from(payload, 'utf8');
  return JSON.stringify({ encrypted, data: data.toString('base64') } satisfies SealedFile);
}

function unseal({ encrypted, data }: SealedFile): string {
  const buffer = Buffer.from(data, 'base64');
  return encrypted ? safeStorage.decryptString(buffer) : buffer.toString('utf8');
}

/** Écrit à côté puis renomme : une coupure ne laisse jamais un fichier à moitié écrit. */
function writeFileAtomicSync(target: string, content: string): void {
  const temp = `${target}.tmp`;
  fs.writeFileSync(temp, content, 'utf8');
  fs.renameSync(temp, target);
}

/* ---------------- Session ---------------- */

export function saveAuthSession(data: SavedAuthData): void {
  writeFileAtomicSync(sessionPath(), seal(JSON.stringify(data)));
}

export function loadAuthSession(): SavedAuthData | null {
  try {
    return JSON.parse(unseal(JSON.parse(fs.readFileSync(sessionPath(), 'utf8')))) as SavedAuthData;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error('[storage] session illisible :', err);
    }
    return null;
  }
}

export function clearAuthSession(): void {
  fs.rmSync(sessionPath(), { force: true });
}

/* ---------------- Réglages ---------------- */

let settings: AppSettings | null = null;
let settingsTimer: ReturnType<typeof setTimeout> | null = null;

export function loadSettings(): AppSettings {
  if (!settings) {
    let stored: Partial<AppSettings> = {};
    try {
      stored = JSON.parse(fs.readFileSync(settingsPath(), 'utf8')) as Partial<AppSettings>;
    } catch {
      // premier lancement ou fichier illisible : réglages par défaut
    }
    settings = mergeSettings(DEFAULT_APP_SETTINGS, stored);
  }
  return settings;
}

/** Appliqué immédiatement, écrit après une courte pause (glisser dans le sélecteur de couleur…). */
export function saveSettings(partial: Partial<AppSettings>): AppSettings {
  settings = mergeSettings(loadSettings(), partial);
  if (settingsTimer) clearTimeout(settingsTimer);
  settingsTimer = setTimeout(flushSettings, SETTINGS_WRITE_DELAY_MS);
  return settings;
}

export function flushSettings(): void {
  if (!settingsTimer) return;
  clearTimeout(settingsTimer);
  settingsTimer = null;
  try {
    writeFileAtomicSync(settingsPath(), JSON.stringify(settings, null, 2));
  } catch (err) {
    console.error('[storage] réglages non enregistrés :', err);
  }
}

/* ---------------- Cache hors ligne ---------------- */

export async function loadOfflineCache(): Promise<OfflineCacheSnapshot | null> {
  try {
    const raw = JSON.parse(await fs.promises.readFile(cachePath(), 'utf8')) as
      | SealedFile
      | OfflineCacheSnapshot;
    // Avant la v1.4.0, le cache (notes, messages…) était écrit en clair : il sera chiffré à la prochaine synchro
    return 'data' in raw ? (JSON.parse(unseal(raw)) as OfflineCacheSnapshot) : raw;
  } catch {
    return null;
  }
}

export async function saveOfflineCache(snapshot: OfflineCacheSnapshot): Promise<void> {
  const temp = `${cachePath()}.tmp`;
  await fs.promises.writeFile(temp, seal(JSON.stringify(snapshot)), 'utf8');
  await fs.promises.rename(temp, cachePath());
}

export async function clearOfflineCache(): Promise<void> {
  await fs.promises.rm(cachePath(), { force: true });
}
