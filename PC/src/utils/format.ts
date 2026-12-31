import DOMPurify from 'dompurify';
import { isSameDay, toDateKey } from '@shared/dates';

export { isSameDay, toDateKey };

export function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

export function formatDateShort(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}

export function formatDateFull(iso: string): string {
  const d = new Date(iso);
  const str = d.toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  return str.charAt(0).toUpperCase() + str.slice(1);
}

export function formatDateRelative(iso: string): string {
  const target = new Date(iso);
  const now = new Date();
  const startTarget = new Date(target.getFullYear(), target.getMonth(), target.getDate());
  const startNow = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round(
    (startTarget.getTime() - startNow.getTime()) / (1000 * 60 * 60 * 24)
  );

  if (diffDays === 0) return "Aujourd'hui";
  if (diffDays === 1) return 'Demain';
  if (diffDays === -1) return 'Hier';
  if (diffDays > 1 && diffDays <= 6) {
    const weekday = target.toLocaleDateString('fr-FR', { weekday: 'long' });
    return `${weekday.charAt(0).toUpperCase() + weekday.slice(1)} (${formatDateShort(iso)})`;
  }
  return formatDateFull(iso);
}

export function formatGradeNumber(val?: number | null): string {
  if (val === undefined || val === null || Number.isNaN(val)) return '—';
  return val.toFixed(2).replace(/\.00$/, '').replace('.', ',');
}

export function formatDurationMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}

/** « Salle 204 », mais « Labo 2 » ou « Salle de musique » tels quels. */
export function formatRooms(rooms: string[]): string {
  const label = rooms.join(', ');
  return /^[a-z]{0,2}[\s.-]?\d/i.test(label) ? `Salle ${label}` : label;
}

/** « 12,5 » : nombre saisi ou coefficient, à la française. */
export function formatDecimal(val: number): string {
  return String(val).replace('.', ',');
}

export function getGradeColorClass(pointsOn20: number): string {
  if (pointsOn20 >= 15) return 'text-emerald-400';
  if (pointsOn20 >= 12) return 'text-sky-400';
  if (pointsOn20 >= 10) return 'text-amber-300';
  return 'text-rose-400';
}

export function normalizeHexColor(hex?: string, fallback = '#8B74FF'): string {
  if (!hex) return fallback;
  const cleaned = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return fallback;
  let r = parseInt(cleaned.slice(0, 2), 16);
  let g = parseInt(cleaned.slice(2, 4), 16);
  let b = parseInt(cleaned.slice(4, 6), 16);

  // Ensure subject accents stay luminous & readable on deep black backgrounds
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  if (luminance < 0.36) {
    const boost = 0.48 - luminance;
    r = Math.min(255, Math.round(r + (255 - r) * boost * 1.4));
    g = Math.min(255, Math.round(g + (255 - g) * boost * 1.4));
    b = Math.min(255, Math.round(b + (255 - b) * boost * 1.4));
  }

  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b
    .toString(16)
    .padStart(2, '0')}`;
}

const ALLOWED_TAGS = [
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'sub', 'sup', 'ul', 'ol', 'li', 'a', 'span', 'div',
  'h1', 'h2', 'h3', 'h4', 'blockquote', 'hr', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
];

// Les liens s'ouvrent toujours à l'extérieur ; ceux qui ne mènent nulle part redeviennent du texte
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.nodeName !== 'A') return;
  const href = (node.getAttribute('href') ?? '').trim();
  const url = /^www\./i.test(href) ? `https://${href}` : href;
  if (/^(https?|mailto|tel):/i.test(url)) node.setAttribute('href', url);
  else node.removeAttribute('href');
  node.setAttribute('target', '_blank');
  node.setAttribute('rel', 'noopener noreferrer');
});

/** Mémorise les derniers résultats : les listes se redessinent souvent avec le même contenu. */
function memoize(compute: (input: string) => string, limit = 500): (input: string) => string {
  const cache = new Map<string, string>();
  return (input) => {
    const known = cache.get(input);
    if (known !== undefined) return known;
    const result = compute(input);
    if (cache.size >= limit) cache.delete(cache.keys().next().value!);
    cache.set(input, result);
    return result;
  };
}

const sanitize = memoize((html) =>
  DOMPurify.sanitize(html, { ALLOWED_TAGS, ALLOWED_ATTR: ['href', 'target', 'rel', 'colspan', 'rowspan'] })
);

export function sanitizeHtml(html: string): string {
  return html ? sanitize(html) : '';
}

const toText = memoize((html) => {
  const tmp = document.createElement('div');
  // Un espace entre les blocs, sinon « <p>Lire</p><p>Écrire</p> » devient « LireÉcrire »
  tmp.innerHTML = sanitizeHtml(html).replace(/<(br|\/p|\/div|\/li|\/h\d|\/t[dhr])\b/gi, ' <$1');
  return (tmp.textContent ?? '').replace(/\s+/g, ' ').trim();
});

/** Texte brut d'un contenu HTML (aperçus, recherche). */
export function htmlToText(html: string): string {
  return html ? toText(html) : '';
}

export function stripHtmlToPreview(html: string, maxLen = 140): string {
  const text = htmlToText(html);
  return text.length <= maxLen ? text : `${text.slice(0, maxLen).trim()}…`;
}

export function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour >= 18 || hour < 5) return 'Bonsoir';
  return 'Bonjour';
}
