import {
  AccessDeniedError,
  AccountDisabledError,
  AuthenticateError,
  BadCredentialsError,
  BusyPageError,
  PageUnavailableError,
  RateLimitedError,
  ServerSideError,
  SessionExpiredError,
  SuspendedIPError,
} from '@blockshub/pawnote-lts';

export type PronoteErrorCode = 'offline' | 'expired' | 'challenge' | 'not-found' | 'unavailable';

export class PronoteError extends Error {
  public constructor(
    message: string,
    public readonly code: PronoteErrorCode
  ) {
    super(message);
    this.name = 'PronoteError';
  }
}

export const OFFLINE_MESSAGE =
  'Impossible de joindre PRONOTE. Vérifie ta connexion internet et réessaie.';
export const SESSION_EXPIRED_MESSAGE =
  'Ta session PRONOTE a expiré. Reconnecte-toi pour continuer.';

export function isNetworkError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === 'AbortError' || err.name === 'TimeoutError') return true;
  return /fetch failed|failed to fetch|networkerror|load failed|net::err|econn|enotfound|etimedout|eai_again|unable to resolve host|failed to connect|timed? ?out|socket|network is unreachable|ssl/i.test(
    err.message
  );
}

/** La session n'est plus valable côté serveur : il faut se reconnecter puis rejouer la requête. */
export function isSessionLost(err: unknown): boolean {
  return err instanceof SessionExpiredError || err instanceof PageUnavailableError;
}

/** Message lisible par un élève (la bibliothèque renvoie des erreurs techniques en anglais). */
export function describeError(err: unknown): string {
  if (err instanceof PronoteError) return err.message;
  if (err instanceof BadCredentialsError) return 'Identifiants incorrects.';
  if (err instanceof SessionExpiredError) return SESSION_EXPIRED_MESSAGE;
  if (err instanceof SuspendedIPError) {
    return 'PRONOTE a temporairement bloqué ta connexion (trop de tentatives). Réessaie dans quelques minutes.';
  }
  if (err instanceof RateLimitedError) {
    return 'Trop de requêtes envoyées à PRONOTE. Patiente quelques minutes avant de réessayer.';
  }
  if (err instanceof BusyPageError) {
    return 'PRONOTE est momentanément indisponible. Réessaie un peu plus tard.';
  }
  if (err instanceof PageUnavailableError) {
    return "Page PRONOTE introuvable. Vérifie l'adresse de ton établissement ou réessaie plus tard.";
  }
  if (err instanceof AccountDisabledError) {
    return 'Ce compte PRONOTE est désactivé. Contacte ton établissement.';
  }
  if (err instanceof AccessDeniedError) return 'Accès refusé par PRONOTE pour ce compte.';
  if (err instanceof AuthenticateError || err instanceof ServerSideError) {
    return err.message || 'PRONOTE a refusé la demande.';
  }
  if (isNetworkError(err)) return OFFLINE_MESSAGE;
  const detail = err instanceof Error ? err.message : String(err ?? '');
  return detail ? `Erreur inattendue : ${detail}` : 'Erreur inattendue. Réessaie dans un instant.';
}
