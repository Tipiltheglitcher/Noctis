import type { GradeDTO, GradesOverviewDTO, SubjectAverageDTO } from '@shared/types';

export interface SimulatedGrade {
  id: string;
  subjectId: string;
  subject: string;
  value: number;
  outOf: number;
  coefficient: number;
}

export interface SimulatedSubject extends SubjectAverageDTO {
  grades: GradeDTO[];
  simulated: SimulatedGrade[];
  simulatedAverage?: number;
}

const GRADE = 0;
/** « Abs (0) » et « N.Rdu (0) » : comptées comme un vrai zéro dans la moyenne. */
const COUNTED_AS_ZERO = new Set([6, 7]);

const clamp = (value: number, max: number) => Math.max(0, Math.min(max, value));
const scaleOf = (subject: SubjectAverageDTO) => (subject.outOf > 0 ? subject.outOf : 20);
const toTwenty = (average: number, subject: SubjectAverageDTO) => (average / scaleOf(subject)) * 20;

/** Poids total des vraies notes, tel que PRONOTE le calcule. */
function realWeight(grades: GradeDTO[], averageOn20: number | undefined): number {
  let weight = 0;
  for (const g of grades) {
    const isZero = COUNTED_AS_ZERO.has(g.value.kind);
    if ((g.value.kind !== GRADE && !isZero) || g.outOf <= 0 || g.isBonus) continue;
    const on20 = isZero ? 0 : (g.value.points / g.outOf) * 20;
    // Une note facultative ne compte que si elle augmente la moyenne
    if (g.isOptional && averageOn20 !== undefined && on20 < averageOn20) continue;
    // Non ramenée sur 20, une note pèse en proportion de son barème
    weight += Math.max(0.01, (g.coefficient || 1) * (g.isOutOf20 ? 1 : g.outOf / 20));
  }
  return weight;
}

/**
 * Part de la moyenne exacte de PRONOTE et y ajoute les notes simulées : une note au-dessus de la
 * moyenne la fait toujours monter, même si PRONOTE applique des règles que l'on ne voit pas.
 */
function simulateSubject(
  subject: SubjectAverageDTO,
  grades: GradeDTO[],
  simulated: SimulatedGrade[]
): number | undefined {
  if (simulated.length === 0) return subject.student;
  const average = subject.student === undefined ? undefined : toTwenty(subject.student, subject);
  let weight = average === undefined ? 0 : realWeight(grades, average) || 1;
  let sum = (average ?? 0) * weight;
  for (const g of simulated) {
    if (g.outOf <= 0 || g.coefficient <= 0) continue;
    sum += (g.value / g.outOf) * 20 * g.coefficient;
    weight += g.coefficient;
  }
  if (weight === 0) return subject.student;
  const scale = scaleOf(subject);
  return clamp((sum / weight / 20) * scale, scale);
}

export function simulateAverages(
  overview: GradesOverviewDTO | null,
  simulatedGrades: SimulatedGrade[]
): { subjects: SimulatedSubject[]; overall: number | undefined } {
  const subjects = (overview?.subjectsAverages ?? []).map((subject): SimulatedSubject => {
    const grades = overview!.grades.filter((g) => g.subjectId === subject.subjectId);
    const simulated = simulatedGrades.filter((g) => g.subjectId === subject.subjectId);
    return {
      ...subject,
      grades,
      simulated,
      simulatedAverage: simulateSubject(subject, grades, simulated),
    };
  });

  const overall = overview?.overallAverage;
  if (simulatedGrades.length === 0) return { subjects, overall };

  const rated = subjects.filter((s) => s.simulatedAverage !== undefined);
  if (rated.length === 0) return { subjects, overall };
  const simulatedOn20 = (s: SimulatedSubject) => toTwenty(s.simulatedAverage!, s);

  if (overall === undefined) {
    const total = rated.reduce((sum, s) => sum + simulatedOn20(s), 0);
    return { subjects, overall: total / rated.length };
  }

  // Décale la moyenne générale de PRONOTE, puis y ajoute les matières qui n'avaient aucune note
  const existing = rated.filter((s) => s.student !== undefined);
  const added = rated.filter((s) => s.student === undefined);
  const count = Math.max(1, existing.length);
  const shift = existing.reduce((sum, s) => sum + simulatedOn20(s) - toTwenty(s.student!, s), 0);
  const total = overall * count + shift + added.reduce((sum, s) => sum + simulatedOn20(s), 0);
  return { subjects, overall: clamp(total / (count + added.length), 20) };
}
