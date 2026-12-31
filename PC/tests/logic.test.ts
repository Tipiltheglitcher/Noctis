import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getMondayOfWeek, getWeekKey, toDateKey } from '../shared/dates';
import { parsePronoteUrl } from '../shared/school-search';
import { createIdAllocator, dayFromStableId, hashKey, isStableId } from '../shared/stable-id';
import { plainTextToHtml } from '../shared/text';
import type { GradeDTO, GradesOverviewDTO, TimetableItemDTO } from '../shared/types';
import { isNewerVersion } from '../shared/version';
import {
  computeDayBreaks,
  evaluateDayAutoAdvance,
  getNextSchoolDay,
  getPrevSchoolDay,
  getSchoolWeekDays,
} from '../src/utils/schoolTime';
import { simulateAverages } from '../src/utils/simulator';

// Lundi 4 janvier 2027
const day = (offset: number, hour = 0, minute = 0) => new Date(2027, 0, 4 + offset, hour, minute);
const lesson = (offset: number, from: number, to: number, canceled = false): TimetableItemDTO => ({
  id: `l:${offset}-${from}`, kind: 'lesson', title: 'Maths', teachers: [], classrooms: [], groups: [],
  startDate: day(offset, from).toISOString(), endDate: day(offset, to).toISOString(),
  canceled, exempted: false, test: false, virtualClassrooms: [],
});

test('semaine : clé du lundi, y compris le dimanche et au changement d’année', () => {
  assert.equal(getWeekKey(day(6)), '2027-01-04');
  assert.equal(getWeekKey(new Date(2027, 0, 1)), '2026-12-28');
  assert.equal(toDateKey(getMondayOfWeek(day(3, 23, 59))), '2027-01-04');
});

test('le samedi n’apparaît que s’il y a cours', () => {
  assert.equal(getSchoolWeekDays(day(0), [lesson(0, 8, 9)]).length, 5);
  assert.equal(getSchoolWeekDays(day(0), [lesson(5, 8, 9)]).length, 6);
  assert.equal(toDateKey(getNextSchoolDay(day(4))), '2027-01-11');
  assert.equal(toDateKey(getNextSchoolDay(day(4), [lesson(5, 8, 9)])), '2027-01-09');
  assert.equal(toDateKey(getPrevSchoolDay(day(7))), '2027-01-08');
});

test('passage automatique au jour de cours suivant', () => {
  const friday = [lesson(4, 8, 12)];
  assert.equal(evaluateDayAutoAdvance(friday, day(4, 10)).shouldAdvance, false);
  assert.equal(toDateKey(evaluateDayAutoAdvance(friday, day(4, 12)).targetDate), '2027-01-11');
  assert.equal(evaluateDayAutoAdvance([], day(5, 10)).label, 'Week-end · Affichage de lundi');
  // Cours le samedi matin : on reste sur samedi tant qu'il n'est pas terminé
  assert.equal(evaluateDayAutoAdvance([lesson(5, 8, 12)], day(5, 10)).shouldAdvance, false);
  assert.equal(toDateKey(evaluateDayAutoAdvance([lesson(5, 8, 12)], day(5, 13)).targetDate), '2027-01-11');
});

test('pause déjeuner reconnue, cours annulés ignorés', () => {
  const breaks = computeDayBreaks([lesson(0, 8, 12), lesson(0, 12, 13, true), lesson(0, 13, 15)]);
  assert.deepEqual(breaks.map((b) => [b.kind, b.durationMinutes]), [['lunch', 60]]);
});

test('identifiants stables', () => {
  assert.equal(hashKey('a', 'b'), hashKey('a', 'b'));
  assert.notEqual(hashKey('a', 'b'), hashKey('ab', ''));
  const allocate = createIdAllocator();
  assert.deepEqual([allocate('x'), allocate('x'), allocate('y')], ['x', 'x~2', 'y']);
  assert.equal(toDateKey(dayFromStableId('hw:2027-01-04:abc~2')!), '2027-01-04');
  assert.equal(dayFromStableId('38#lEnrr'), null);
  assert.equal(isStableId('38#lEnrr', 'g'), false);
});

test('adresse PRONOTE : avec ou sans https, page ou racine', () => {
  const expected = 'https://0330021u.index-education.net/pronote';
  for (const input of [expected, `${expected}/eleve.html?x=1`, '0330021u.index-education.net/pronote/', '0330021u.index-education.net']) {
    assert.equal(parsePronoteUrl(input), expected, input);
  }
  assert.equal(parsePronoteUrl('Lycée Montaigne'), null);
  assert.equal(parsePronoteUrl('33000'), null);
});

test('texte brut et versions', () => {
  assert.equal(plainTextToHtml('1 < 2 & "ok"\nfin'), '1 &lt; 2 &amp; &quot;ok&quot;<br/>fin');
  assert.equal(isNewerVersion('v1.10.0', '1.9.9'), true);
  assert.equal(isNewerVersion('1.4.0', '1.4.0'), false);
  assert.equal(isNewerVersion('1.3.9', '1.4.0'), false);
});

const grade = (points: number, patch: Partial<GradeDTO> = {}): GradeDTO => ({
  id: `g:${points}`, subject: 'Maths', subjectId: 's1', value: { kind: 0, points, label: String(points) },
  outOf: 20, date: '', coefficient: 1, comment: '', isBonus: false, isOptional: false, isOutOf20: false, ...patch,
});
const overview = (student: number | undefined, grades: GradeDTO[], overall?: number): GradesOverviewDTO => ({
  periodId: 'p', periodName: 'T1', overallAverage: overall, grades,
  subjectsAverages: [
    { subject: 'Maths', subjectId: 's1', student, outOf: 20, backgroundColor: '' },
    { subject: 'SVT', subjectId: 's2', student: 12, outOf: 20, backgroundColor: '' },
  ],
});
const sim = (value: number, outOf = 20, coefficient = 1, subjectId = 's1') => ({
  id: 'x', subject: '', subjectId, value, outOf, coefficient,
});

test('simulateur : une note s’ajoute à la moyenne exacte', () => {
  const { subjects, overall } = simulateAverages(overview(12, [grade(10), grade(14)], 12), [sim(18)]);
  assert.equal(subjects[0].simulatedAverage, 14);
  assert.equal(overall, 13);
});

test('simulateur : « Abs (0) » et notes sur 10 ont leur vrai poids', () => {
  const zero = grade(0, { value: { kind: 6, points: 0, label: 'Abs (0)' } });
  assert.equal(simulateAverages(overview(7, [grade(14), zero], 7), [sim(16)]).subjects[0].simulatedAverage, 10);
  const onTen = grade(5, { outOf: 10 });
  assert.equal(simulateAverages(overview(10, [onTen], 10), [sim(16)]).subjects[0].simulatedAverage, 14);
});

test('simulateur : matière sans note et valeurs absurdes', () => {
  const { subjects, overall } = simulateAverages(overview(undefined, [], 12), [sim(18)]);
  assert.equal(subjects[0].simulatedAverage, 18);
  assert.equal(overall, 15);
  assert.equal(simulateAverages(overview(12, [grade(12)], 12), [sim(5, 0)]).subjects[0].simulatedAverage, 12);
  assert.equal(simulateAverages(null, []).overall, undefined);
});
