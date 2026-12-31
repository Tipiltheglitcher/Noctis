/**
 * Relais CORS (Cloudflare Worker, code dans `cloudflare-worker/worker.js`) : un navigateur n'a pas
 * le droit de contacter directement les serveurs PRONOTE.
 */
export const RELAY_URL = 'https://noctis-relay.maathixsrs.workers.dev';
