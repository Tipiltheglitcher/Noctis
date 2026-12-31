import crypto from 'node:crypto';
import os from 'node:os';
import { net } from 'electron';
import { PronoteCore } from '../shared/pronote-core';
import { fetchImage, fetchJson, netFetcher } from './net';
import {
  clearAuthSession,
  clearOfflineCache,
  loadAuthSession,
  loadOfflineCache,
  saveAuthSession,
  saveOfflineCache,
} from './storage';

function getDeviceName(): string {
  const name = `Noctis (${os.hostname()})`;
  return name.length > 30 ? 'Noctis PC' : name;
}

/** Service PRONOTE du processus principal : le cœur partagé, branché sur Electron. */
export const pronoteService = new PronoteCore({
  fetcher: netFetcher,
  fetchJson,
  fetchImage,
  deviceName: getDeviceName(),
  randomUUID: () => crypto.randomUUID(),
  isOnline: () => net.isOnline(),
  loadSession: async () => loadAuthSession(),
  saveSession: async (auth) => saveAuthSession(auth),
  clearSession: async () => clearAuthSession(),
  loadCache: loadOfflineCache,
  saveCache: saveOfflineCache,
  clearCache: clearOfflineCache,
});
