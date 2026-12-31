import { app } from 'electron';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { markdownToText } from '../shared/text';
import type { UpdateInfoDTO, UpdateProgressDTO } from '../shared/types';
import { isNewerVersion } from '../shared/version';
import { netFetch } from './net';

const REPOSITORY = 'Tipiltheglitcher/Noctis';
const LATEST_RELEASE_API = `https://api.github.com/repos/${REPOSITORY}/releases/latest`;
const RELEASES_PAGE_URL = `https://github.com/${REPOSITORY}/releases`;
const TRUSTED_DOWNLOAD_PREFIX = `${RELEASES_PAGE_URL}/download/`;
const DOWNLOAD_TIMEOUT_MS = 15 * 60 * 1000;

interface GitHubReleaseAsset {
  name: string;
  size: number;
  browser_download_url: string;
  /** Empreinte calculée par GitHub : `sha256:…`. */
  digest?: string | null;
}

interface GitHubReleaseResponse {
  tag_name: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  assets?: GitHubReleaseAsset[];
}

/** Installeur trouvé par la dernière vérification : l'interface ne choisit jamais ce qui est exécuté. */
let pendingInstaller: GitHubReleaseAsset | null = null;

export async function checkForGitHubUpdate(): Promise<UpdateInfoDTO> {
  const currentVersion = app.getVersion();
  const upToDate: UpdateInfoDTO = {
    updateAvailable: false,
    currentVersion,
    latestVersion: currentVersion,
    releaseUrl: RELEASES_PAGE_URL,
  };
  try {
    const res = await netFetch(LATEST_RELEASE_API, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `Noctis-Desktop/${currentVersion}`,
      },
    });
    if (res.status === 404) return upToDate;
    if (res.status === 403 || res.status === 429) {
      return { ...upToDate, error: 'trop de vérifications depuis ce réseau, réessaie plus tard' };
    }
    if (!res.ok) return { ...upToDate, error: `GitHub a répondu ${res.status}` };

    const release = (await res.json()) as GitHubReleaseResponse;
    const latestVersion = (release.tag_name || currentVersion).replace(/^v/i, '');
    const installers = (release.assets ?? []).filter(
      (a) => /\.exe$/i.test(a.name) && a.browser_download_url.startsWith(TRUSTED_DOWNLOAD_PREFIX)
    );
    pendingInstaller = installers.find((a) => /setup/i.test(a.name)) ?? installers[0] ?? null;

    return {
      updateAvailable: isNewerVersion(latestVersion, currentVersion),
      currentVersion,
      latestVersion,
      releaseName: release.name || `Noctis v${latestVersion}`,
      releaseNotes: markdownToText(release.body ?? ''),
      publishedAt: release.published_at,
      downloadUrl: pendingInstaller?.browser_download_url,
      assetName: pendingInstaller?.name,
      assetSize: pendingInstaller?.size,
      releaseUrl: release.html_url || RELEASES_PAGE_URL,
    };
  } catch {
    return { ...upToDate, error: 'connexion à GitHub impossible' };
  }
}

async function download(
  asset: GitHubReleaseAsset,
  target: string,
  onProgress: (p: UpdateProgressDTO) => void
): Promise<void> {
  const res = await netFetch(asset.browser_download_url, {
    headers: { 'User-Agent': `Noctis-Desktop/${app.getVersion()}` },
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
  });
  if (!res.ok || !res.body) throw new Error(`Téléchargement refusé (HTTP ${res.status}).`);

  const hash = crypto.createHash('sha256');
  const file = await fs.promises.open(target, 'w');
  let downloadedBytes = 0;
  let lastPercent = -1;
  try {
    const reader = res.body.getReader();
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      hash.update(chunk.value);
      await file.write(chunk.value);
      downloadedBytes += chunk.value.byteLength;
      const percent = Math.min(100, Math.round((downloadedBytes / asset.size) * 100));
      if (percent !== lastPercent) {
        lastPercent = percent;
        onProgress({ percent, downloadedBytes, totalBytes: asset.size });
      }
    }
  } finally {
    await file.close();
  }

  // Un fichier tronqué ou modifié ne doit jamais être lancé
  if (downloadedBytes !== asset.size) throw new Error('Téléchargement incomplet. Réessaie.');
  const digest = `sha256:${hash.digest('hex')}`;
  if (asset.digest && asset.digest.toLowerCase() !== digest) {
    throw new Error("Le fichier téléchargé ne correspond pas à celui publié sur GitHub. Mise à jour annulée.");
  }
}

function launchInstaller(target: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(target, [], { detached: true, stdio: 'ignore' });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

export async function downloadAndRunInstaller(
  onProgress: (p: UpdateProgressDTO) => void
): Promise<{ ok: boolean; error?: string }> {
  const asset = pendingInstaller;
  if (!asset) return { ok: false, error: 'Aucune mise à jour à installer.' };
  const target = path.join(app.getPath('temp'), path.basename(asset.name));
  try {
    await download(asset, target, onProgress);
    await launchInstaller(target);
    // Laisser l'installeur remplacer les fichiers de Noctis
    setTimeout(() => app.quit(), 600);
    return { ok: true };
  } catch (err) {
    await fs.promises.rm(target, { force: true }).catch(() => {});
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Erreur lors du téléchargement.',
    };
  }
}
