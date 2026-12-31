import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { markdownToText } from '@shared/text';
import { isNewerVersion } from '@shared/version';
import type { MobileUpdateInfo } from '@/types';
import { fetchJson } from './fetcher';

const REPOSITORY = 'Tipiltheglitcher/Noctis';
const LATEST_RELEASE_API = `https://api.github.com/repos/${REPOSITORY}/releases/latest`;
const RELEASES_PAGE = `https://github.com/${REPOSITORY}/releases`;

interface GitHubRelease {
  tag_name?: string;
  body?: string;
  html_url?: string;
  assets?: Array<{ name: string; size: number; browser_download_url: string }>;
}

export const APP_VERSION = __NOCTIS_VERSION__;

export async function checkMobileUpdate(): Promise<MobileUpdateInfo> {
  const upToDate: MobileUpdateInfo = {
    updateAvailable: false,
    currentVersion: APP_VERSION,
    latestVersion: APP_VERSION,
    releaseUrl: RELEASES_PAGE,
  };
  try {
    const { status, data } = await fetchJson<GitHubRelease>(LATEST_RELEASE_API, {
      Accept: 'application/vnd.github+json',
      'User-Agent': `Noctis-Android/${APP_VERSION}`,
    });
    if (status === 404) return upToDate;
    if (!data) {
      const limited = status === 403 || status === 429;
      return {
        ...upToDate,
        error: limited
          ? 'trop de vérifications depuis ce réseau, réessaie plus tard'
          : `GitHub a répondu ${status}`,
      };
    }
    const latestVersion = (data.tag_name || APP_VERSION).replace(/^v/i, '');
    const apk = data.assets?.find((a) => /\.apk$/i.test(a.name));
    return {
      updateAvailable: isNewerVersion(latestVersion, APP_VERSION),
      currentVersion: APP_VERSION,
      latestVersion,
      releaseNotes: markdownToText(data.body ?? ''),
      apkUrl: apk?.browser_download_url,
      apkSize: apk?.size,
      releaseUrl: data.html_url || RELEASES_PAGE,
    };
  } catch {
    return { ...upToDate, error: 'connexion à GitHub impossible' };
  }
}

/** Ouvre un lien hors de l'app. Les professeurs écrivent souvent « www.exemple.fr » sans https. */
export async function openExternalUrl(rawUrl: string): Promise<void> {
  const url = /^www\./i.test(rawUrl) ? `https://${rawUrl}` : rawUrl;
  if (!/^https?:\/\//i.test(url)) return;
  if (Capacitor.isNativePlatform()) await Browser.open({ url });
  else window.open(url, '_blank', 'noopener,noreferrer');
}
