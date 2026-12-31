/** Petits utilitaires de dates (heure locale), sans dépendance au DOM : partagés cœur + interfaces. */

export function startOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

export function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/** `AAAA-MM-JJ` en heure locale. */
export function toDateKey(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

export function getMondayOfWeek(date: Date): Date {
  const d = startOfDay(date);
  const day = d.getDay();
  return addDays(d, day === 0 ? -6 : 1 - day);
}

/** Clé d'une semaine : la date de son lundi. */
export function getWeekKey(date: Date): string {
  return toDateKey(getMondayOfWeek(date));
}

/** Fenêtre de devoirs chargée par défaut : de 3 jours en arrière à 4 semaines en avant. */
export function defaultHomeworkRange(now = new Date()): { from: Date; to: Date } {
  const to = addDays(now, 28);
  to.setHours(23, 59, 59, 999);
  return { from: startOfDay(addDays(now, -3)), to };
}
