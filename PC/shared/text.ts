/** Conversions de texte, sans dépendance au DOM. */

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Texte brut → HTML. Sans cette étape, un message PRONOTE « a < b » perdait sa fin et les retours
 * à la ligne disparaissaient, à l'affichage comme à l'envoi.
 */
export function plainTextToHtml(text: string): string {
  return escapeHtml(text).replace(/\r\n?|\n/g, '<br/>');
}

/** Texte comparable : minuscules, sans accents ni ponctuation. */
export function normalizeForSearch(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Notes de version GitHub (Markdown) → texte simple : les « ## » et « ** » s'affichaient tels quels. */
export function markdownToText(markdown: string): string {
  return markdown
    .replace(/^#+\s*/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^[-*]\s+/gm, '• ')
    .trim();
}
