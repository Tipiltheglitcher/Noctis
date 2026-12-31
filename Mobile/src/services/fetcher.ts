import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { Fetcher } from '@literate.ink/utilities';

/** Sans ces limites, Android attend indéfiniment : l'app restait bloquée sur l'écran de démarrage. */
const TIMEOUTS = { connectTimeout: 12_000, readTimeout: 25_000 };

function toPlainHeaders(headers?: Record<string, string> | Headers): Record<string, string> {
  return headers instanceof Headers ? Object.fromEntries(headers.entries()) : { ...headers };
}

/** Transport HTTP de la bibliothèque PRONOTE : natif sur Android, `fetch` dans l'aperçu navigateur. */
export const mobileFetcher: Fetcher = async (req) => {
  const method = req.method ?? 'GET';
  const headers = toPlainHeaders(req.headers);

  if (!Capacitor.isNativePlatform()) {
    const res = await fetch(req.url.toString(), {
      method,
      headers,
      body: method === 'POST' ? req.content : undefined,
      redirect: req.redirect ?? 'follow',
      signal: AbortSignal.timeout(TIMEOUTS.readTimeout),
    });
    return { status: res.status, content: await res.text(), headers: res.headers };
  }

  const res = await CapacitorHttp.request({
    url: req.url.toString(),
    method,
    headers,
    data: req.content,
    responseType: 'text',
    disableRedirects: req.redirect === 'manual',
    ...TIMEOUTS,
  });
  const lowerHeaders = new Map(
    Object.entries(res.headers ?? {}).map(([name, value]) => [name.toLowerCase(), String(value)])
  );
  return {
    status: res.status,
    content: typeof res.data === 'string' ? res.data : res.data == null ? '' : JSON.stringify(res.data),
    headers: { get: (name: string) => lowerHeaders.get(name.toLowerCase()) ?? null },
  };
};

export async function fetchJson<T>(
  url: string,
  headers: Record<string, string> = {}
): Promise<{ status: number; data: T | null }> {
  if (!Capacitor.isNativePlatform()) {
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUTS.readTimeout) });
    return { status: res.status, data: res.ok ? ((await res.json()) as T) : null };
  }
  const { status, data } = await CapacitorHttp.get({ url, headers, ...TIMEOUTS });
  if (status < 200 || status >= 300) return { status, data: null };
  return { status, data: (typeof data === 'string' ? JSON.parse(data) : data) as T };
}
