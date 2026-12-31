import { net } from 'electron';
import type { Fetcher } from '@literate.ink/utilities';

const REQUEST_TIMEOUT_MS = 25_000;

/**
 * Requête via la pile réseau de Chromium plutôt que celle de Node : elle respecte le proxy et les
 * certificats de Windows (réseaux de lycée), et n'attend jamais indéfiniment.
 */
export function netFetch(url: string, init: RequestInit = {}): Promise<Response> {
  return net.fetch(url, {
    credentials: 'omit',
    cache: 'no-store',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    ...init,
  });
}

/** Transport HTTP utilisé par la bibliothèque PRONOTE. */
export const netFetcher: Fetcher = async (req) => {
  const method = req.method ?? 'GET';
  const res = await netFetch(req.url.toString(), {
    method,
    headers: req.headers,
    body: method === 'POST' ? req.content : undefined,
    redirect: req.redirect ?? 'follow',
  });
  return { status: res.status, content: await res.text(), headers: res.headers };
};

export async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const res = await netFetch(url);
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

export async function fetchImage(url: string): Promise<string | undefined> {
  const res = await netFetch(url);
  const type = res.headers.get('content-type') ?? 'image/jpeg';
  if (!res.ok || !type.startsWith('image/')) return undefined;
  return `data:${type};base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`;
}
