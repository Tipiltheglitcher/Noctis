/**
 * Identifiants stables.
 *
 * PRONOTE régénère TOUS ses identifiants à chaque session : un devoir, une note ou une période n'a
 * jamais deux fois le même `id`. S'en servir côté interface provoquait de fausses « nouvelles notes »
 * à chaque reconnexion et des actions envoyées sur des éléments périmés.
 *
 * On dérive donc un identifiant du contenu ; le cœur garde la correspondance avec l'identifiant
 * PRONOTE de la session en cours.
 */

/** cyrb53 : hachage 53 bits rapide, non cryptographique. */
export function hashKey(...parts: Array<string | number | boolean | null | undefined>): string {
  const input = parts.map((p) => (p === null || p === undefined ? '' : String(p))).join('\u001f');
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export type StableKind = 'hw' | 'g' | 's' | 'l' | 'res' | 'n' | 'd' | 'p';

/** `true` si l'identifiant vient de cette version (et non d'un cache créé avant la v1.4.0). */
export function isStableId(id: string, kind: StableKind): boolean {
  return id.startsWith(`${kind}:`);
}

/** Distribue des identifiants uniques dans une liste : le 2ᵉ élément strictement identique reçoit `~2`. */
export function createIdAllocator(): (base: string) => string {
  const seen = new Map<string, number>();
  return (base) => {
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}~${n}`;
  };
}

/** Extrait la date `AAAA-MM-JJ` portée par les identifiants de devoirs et de séances. */
export function dayFromStableId(id: string): Date | null {
  const m = id.match(/^[a-z]+:(\d{4})-(\d{2})-(\d{2}):/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}
