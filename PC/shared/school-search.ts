import { cleanURL, geolocation, instance } from '@blockshub/pawnote-lts';
import type { Fetcher } from '@literate.ink/utilities';
import { normalizeForSearch } from './text';
import type { SchoolSearchResult } from './types';

interface SchoolSearchIO {
  fetcher: Fetcher;
  fetchJson: <T>(url: string) => Promise<T | null>;
}

interface DirectoryRecord {
  identifiant_de_l_etablissement?: string;
  nom_commune?: string;
  latitude?: number;
  longitude?: number;
}

interface Coordinates {
  latitude: number;
  longitude: number;
}

const DIRECTORY_URL =
  'https://data.education.gouv.fr/api/explore/v2.1/catalog/datasets/fr-en-annuaire-education/records?';
const TYPE_FILTER = '(type_etablissement="Lycée" OR type_etablissement="Collège")';
const STOP_WORDS = new Set([
  'lycee', 'college', 'ecole', 'de', 'du', 'la', 'le', 'les', 'des', 'et',
]);
const MAX_AREAS = 8;
const MAX_RESULTS = 40;

/** Reconnaît une adresse PRONOTE collée ou tapée, avec ou sans `https://`. */
export function parsePronoteUrl(input: string): string | null {
  const raw = input.trim();
  const hasScheme = /^https?:\/\//i.test(raw);
  if (!hasScheme) {
    if (!/^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(raw)) return null;
    if (!/index-education\.net|\/pronote/i.test(raw)) return null;
  }
  try {
    const parsed = new URL(cleanURL(hasScheme ? raw : `https://${raw}`));
    if (/(^|\.)index-education\.net$/i.test(parsed.hostname) && parsed.pathname === '/') {
      parsed.pathname = '/pronote';
    }
    return parsed.href.replace(/\/$/, '');
  } catch {
    return null;
  }
}

/** L'annuaire PRONOTE contient quelques adresses mal saisies (espaces…) : ne pas perdre les suivantes. */
function toInstanceUrl(raw: string): string | null {
  try {
    return cleanURL(raw.replace(/\s+/g, ''));
  } catch {
    return null;
  }
}

async function findInDirectory(query: string, io: SchoolSearchIO): Promise<DirectoryRecord[]> {
  const safe = query.replace(/["'\\]/g, ' ').trim();
  const tokens = safe.split(/\s+/).filter((t) => t.length >= 2).slice(0, 5);
  if (tokens.length === 0) return [];
  const where = /^\d{5}$/.test(safe)
    ? `code_postal="${safe}"`
    : tokens
        .map((t) =>
          /^\d{2,5}$/.test(t)
            ? `code_postal LIKE "${t}*"`
            : `(search(nom_etablissement, "${t}") OR search(nom_commune, "${t}"))`
        )
        .join(' AND ');
  const params = new URLSearchParams({
    where: `${where} AND ${TYPE_FILTER}`,
    limit: '100',
    select: 'identifiant_de_l_etablissement,nom_commune,latitude,longitude',
  });
  const json = await io.fetchJson<{ results?: DirectoryRecord[] }>(`${DIRECTORY_URL}${params}`);
  return json?.results ?? [];
}

async function findMunicipality(query: string, io: SchoolSearchIO): Promise<Coordinates[]> {
  const json = await io.fetchJson<{
    features?: Array<{ geometry?: { coordinates?: [number, number] } }>;
  }>(
    `https://api-adresse.data.gouv.fr/search/?q=${encodeURIComponent(query)}&type=municipality&limit=3`
  );
  return (json?.features ?? []).flatMap((f) => {
    const c = f.geometry?.coordinates;
    return c ? [{ latitude: c[1], longitude: c[0] }] : [];
  });
}

/**
 * Regroupe les établissements par zones d'environ 10 km : PRONOTE renvoie tout ce qui entoure un
 * point, inutile de l'interroger pour chaque lycée d'une même ville.
 */
function toAreas(records: DirectoryRecord[]): Coordinates[] {
  const areas = new Map<string, Coordinates>();
  for (const { latitude, longitude } of records) {
    if (typeof latitude !== 'number' || typeof longitude !== 'number') continue;
    const key = `${latitude.toFixed(1)},${longitude.toFixed(1)}`;
    if (!areas.has(key)) areas.set(key, { latitude, longitude });
  }
  return [...areas.values()];
}

/** Recherche d'établissement : annuaire officiel de l'Éducation nationale + géolocalisation PRONOTE. */
export async function searchSchools(
  query: string,
  io: SchoolSearchIO
): Promise<SchoolSearchResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const direct = parsePronoteUrl(trimmed);
  if (direct) {
    const info = await instance(direct, io.fetcher).catch(() => null);
    return [{ name: info?.name || direct, url: direct, postalCode: '', distanceKm: 0 }];
  }

  const records = await findInDirectory(trimmed, io);
  const cityByUai = new Map<string, string>();
  for (const rec of records) {
    const uai = rec.identifiant_de_l_etablissement?.toLowerCase();
    if (uai) cityByUai.set(uai, normalizeForSearch(rec.nom_commune ?? ''));
  }

  let areas = toAreas(records);
  if (areas.length === 0) areas = await findMunicipality(trimmed, io);

  const byUrl = new Map<string, SchoolSearchResult>();
  await Promise.all(
    areas.slice(0, MAX_AREAS).map(async (position) => {
      const found = await geolocation(position, io.fetcher).catch(() => []);
      for (const item of found) {
        const url = toInstanceUrl(item.url);
        if (!url) continue;
        const distanceKm = Math.round(item.distance / 100) / 10;
        const known = byUrl.get(url);
        if (known) {
          known.distanceKm = Math.min(known.distanceKm, distanceKm);
          continue;
        }
        byUrl.set(url, {
          name: item.name,
          url,
          postalCode: Number.isNaN(item.postalCode) ? '' : String(item.postalCode).padStart(5, '0'),
          distanceKm,
        });
      }
    })
  );

  const isPostal = /^\d{5}$/.test(trimmed);
  const tokens = normalizeForSearch(trimmed)
    .split(' ')
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));

  const scored = [...byUrl.values()].map((school) => {
    const name = normalizeForSearch(school.name);
    const url = school.url.toLowerCase();
    let score = 0;

    const uai = url.match(/\d{7}[a-z]/)?.[0];
    const city = uai === undefined ? undefined : cityByUai.get(uai);
    if (city !== undefined) {
      score += 120;
      if (tokens.some((t) => city.includes(t))) score += 20;
    }
    if (isPostal && school.postalCode === trimmed) score += 60;

    let hits = 0;
    for (const t of tokens) {
      if (name.includes(t)) {
        hits++;
        score += 35;
      } else if (school.postalCode.startsWith(t)) {
        hits++;
        score += 20;
      }
    }
    if (tokens.length > 0 && hits === tokens.length) score += 50;
    return { school, score };
  });

  const best = scored.reduce((max, x) => Math.max(max, x.score), 0);
  const cutoff = best >= 120 ? 85 : best >= 35 ? 35 : 0;
  return scored
    .filter((x) => x.score >= cutoff)
    .sort((a, b) => b.score - a.score || a.school.distanceKm - b.school.distanceKm)
    .slice(0, MAX_RESULTS)
    .map((x) => x.school);
}
