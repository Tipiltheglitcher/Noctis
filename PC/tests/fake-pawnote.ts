/**
 * Faux PRONOTE pour les tests. Il reproduit ce qui rend le vrai délicat :
 *  - le jeton de connexion est à usage unique ;
 *  - tous les identifiants changent à chaque session ;
 *  - la liste des informations ne contient qu'un résumé, sans le détail ;
 *  - une discussion rafraîchie a perdu ses messages déjà chargés.
 */
import { getMondayOfWeek } from '../shared/dates';

const named = (name: string, message = name) =>
  class extends Error {
    public constructor(msg = message) {
      super(msg);
      this.name = name;
    }
  };

export const AccessDeniedError = named('AccessDeniedError');
export const AccountDisabledError = named('AccountDisabledError');
export const AuthenticateError = named('AuthenticateError');
export const BadCredentialsError = named('BadCredentialsError');
export const BusyPageError = named('BusyPageError');
export const PageUnavailableError = named('PageUnavailableError');
export const RateLimitedError = named('RateLimitedError');
export const ServerSideError = named('ServerSideError');
export const SessionExpiredError = named('SessionExpiredError');
export const SuspendedIPError = named('SuspendedIPError');
export class SecurityError extends Error {
  public constructor(public handle: Record<string, unknown>) {
    super('security');
  }
}

export const AccountKind = { STUDENT: 6 };
export const AttachmentKind = { Link: 0, File: 1 };
export const DoubleAuthMode = { MGDA_NotificationSeulement: 2 };
export const GradeKind = {
  Error: -1, Grade: 0, Absent: 1, Exempted: 2, NotGraded: 3, Unfit: 4,
  Unreturned: 5, AbsentZero: 6, UnreturnedZero: 7, Congratulations: 8,
};
export const ResourceContentCategory = {
  LESSON: 0, CORRECTION: 1, DST: 2, ORAL_INTERROGATION: 3, TD: 4, TP: 5,
  EVALUATION_COMPETENCES: 6, EPI: 7, AP: 8, VISIO: 9,
};
export const TabLocation = {
  Timetable: 16, Assignments: 88, Grades: 198, Notebook: 19, News: 8, Discussions: 131, Menus: 10,
};

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

export const at = (days: number, hour = 8): Date => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return d;
};

const initialState = () => ({
  sessions: 0,
  logins: 0,
  token: 'token-0',
  offline: false,
  expired: new Set<number>(),
  security: null as null | Record<string, unknown>,
  calls: [] as Array<{ name: string; args: Any[] }>,
  failOnce: {} as Record<string, Error>,
  advancedEditor: false,
  canceledWeeks: [] as number[],
  extraLessons: [] as Array<{ week: number; title: string; start: string; end: string; canceled: boolean }>,
  extraGrades: [] as string[],
  student: 'DUPONT Lucas',
  homework: [
    { key: 'maths', subject: 'Maths', description: 'Ex 1', deadline: at(1), done: false },
    { key: 'svt', subject: 'SVT', description: 'Lire', deadline: at(3), done: false },
  ],
  threads: [
    { key: 'a', subject: 'Absence', creator: 'M. Martin', sent: [] as string[] },
    { key: 'b', subject: 'Sortie', creator: 'Mme Roy', sent: [] as string[] },
  ],
  news: [
    { key: 'info', is: 'information', title: 'Réunion', body: 'Mardi 18h', acknowledged: false },
    { key: 'poll', is: 'survey', title: 'Voyage', body: 'Qui vient ?', acknowledged: false },
  ],
});
/** Un test peut fixer l'état de départ (serveur « resté allumé » pendant un rechargement de page). */
const seed = (globalThis as { __fakePronoteSeed?: Partial<ReturnType<typeof initialState>> }).__fakePronoteSeed;
export let server = { ...initialState(), ...seed };
// Accès depuis un test de bout en bout (application Electron complète)
Object.defineProperty(globalThis, '__fakePronote', { configurable: true, get: () => server });
export const resetServer = () => {
  server = initialState();
};

const tick = () => new Promise((r) => setTimeout(r, 5));
const raw = (session: Any, key: string) => `${key}#${session.sid}`;

async function request(session: Any, name: string, ...args: Any[]): Promise<void> {
  await tick();
  if (server.offline) throw new TypeError('fetch failed');
  if (server.expired.has(session.sid)) throw new SessionExpiredError();
  const failure = server.failOnce[name];
  if (failure) {
    delete server.failOnce[name];
    throw failure;
  }
  server.calls.push({ name, args });
}

function open(session: Any): Any {
  session.sid = ++server.sessions;
  const period = (name: string, from: number, to: number) => ({
    id: raw(session, name), kind: 1, name, startDate: at(from), endDate: at(to),
  });
  session.information = { url: 'https://lycee.example/pronote' };
  session.instance = {
    firstMonday: getMondayOfWeek(at(-120)), lastDate: at(180), weekFrequencies: new Map(), holidays: [],
    periods: [period('Trimestre 1', -120, -31), period('Trimestre 2', -30, 60)],
  };
  session.user = {
    name: server.student,
    authorizations: {
      tabs: Object.values(TabLocation), canReadDiscussions: true, canDiscuss: true,
      hasAdvancedDiscussionEditor: server.advancedEditor,
    },
  };
  session.userResource = {
    name: server.student, className: 'TG2', establishmentName: 'Lycée', tabs: new Map(),
  };
  return {
    url: session.information.url, username: 'lucas', token: server.token, kind: 6,
    navigatorIdentifier: 'nav',
  };
}

export const createSessionHandle = (fetcher: unknown): Any => ({ fetcher, presence: null, sid: 0 });
export const clearPresenceInterval = (s: Any) => {
  if (s.presence) clearInterval(s.presence);
  s.presence = null;
};
export const presence = (s: Any) => request(s, 'presence');
/** Même comportement que la vraie bibliothèque : ni paramètres, ni page `.html`, ni barre finale. */
export const cleanURL = (url: string) => {
  const { origin, pathname } = new URL(url);
  return `${origin}${pathname.replace(/\/[^/]*\.html$/, '')}`.replace(/\/$/, '');
};

export async function loginToken(session: Any, auth: Any): Promise<Any> {
  server.logins++;
  await tick();
  if (server.offline) throw new TypeError('fetch failed');
  if (auth.token !== server.token) throw new BadCredentialsError();
  if (server.security) throw new SecurityError(server.security);
  server.token = `token-${server.logins}`;
  return open(session);
}
export async function loginCredentials(session: Any, auth: Any): Promise<Any> {
  await tick();
  if (auth.password === 'faux') throw new BadCredentialsError();
  return open(session);
}
export const loginQrCode = loginCredentials;
export const instance = async () => ({ name: 'Lycée', casURL: 'https://ent.example' });
export const geolocation = async () => [];
export const finishLoginManually = async (session: Any) => open(session);
export const securityCheckPIN = async (_s: Any, pin: string) => pin === '1234';
export const securitySource = async () => false;
export const securitySave = async (_s: Any, _h: Any, options: Any) => {
  server.calls.push({ name: 'securitySave', args: [options] });
};

const assignments = (session: Any) =>
  server.homework.map((h) => ({
    id: raw(session, h.key), subject: { name: h.subject }, description: h.description,
    backgroundColor: '#fff', done: h.done, deadline: h.deadline, attachments: [], themes: [],
    difficulty: 0, length: 0, return: { kind: 0 },
  }));
export async function assignmentsFromIntervals(session: Any, from: Date, to: Date) {
  await request(session, 'homework');
  return assignments(session).filter((h) => from <= h.deadline && h.deadline <= to);
}
export async function assignmentStatus(session: Any, id: string, done: boolean) {
  await request(session, 'assignmentStatus', id, done);
  const item = server.homework.find((h) => raw(session, h.key) === id);
  if (!item) throw new Error(`devoir inconnu : ${id}`);
  item.done = done;
}

export async function gradesOverview(session: Any, period: Any) {
  await request(session, 'grades', period.name);
  const value = (points: number) => ({ kind: 0, points });
  const subject = { id: raw(session, 'maths'), name: 'Maths' };
  return {
    overallAverage: value(14), classAverage: value(12),
    subjectsAverages: [{ subject, student: value(14), outOf: value(20), backgroundColor: '#fff' }],
    grades: [
      { id: raw(session, 'g1'), subject, value: value(14), outOf: value(20), date: at(-3), coefficient: 1, comment: 'DS' },
      ...server.extraGrades.map((comment) => ({
        id: raw(session, comment), subject, value: value(16), outOf: value(20), date: at(0), coefficient: 1, comment,
      })),
      { id: raw(session, 'g2'), subject: { id: raw(session, 'eps'), name: 'EPS' }, value: { kind: 1, points: NaN }, outOf: value(20), date: at(-2), coefficient: 1, comment: '' },
    ],
  };
}
export async function notebook(session: Any) {
  await request(session, 'notebook');
  return { absences: [], delays: [], punishments: [], observations: [] };
}
export async function menus(session: Any, date: Date) {
  await request(session, 'menus');
  // Comme le vrai : 7 jours à partir de la date demandée (sans menu le week-end)
  const days = Array.from({ length: 7 }, (_, i) => {
    const day = new Date(date);
    day.setDate(day.getDate() + i);
    return { date: day };
  });
  return { days: days.filter((d) => d.date.getDay() % 6 !== 0) };
}

export const translateToWeekNumber = (date: Date, first: Date) =>
  1 + Math.floor((date.getTime() - first.getTime()) / (7 * 864e5));
export const frequency = () => ({ label: 'Semaine A' });
export const parseTimetable = () => {};
export async function timetableFromWeek(session: Any, week: number): Promise<Any> {
  await request(session, 'timetable', week);
  const startDate = new Date(session.instance.firstMonday);
  startDate.setDate(startDate.getDate() + (week - 1) * 7 + 1);
  startDate.setHours(8);
  const endDate = new Date(startDate.getTime() + 3_600_000);
  return {
    classes: [{
      is: 'lesson', id: raw(session, `l${week}`), startDate, endDate, subject: { name: 'Maths' },
      teacherNames: ['M. Martin'], personalNames: [], groupNames: [], classrooms: ['B1'],
      virtualClassrooms: [], canceled: server.canceledWeeks.includes(week), exempted: false, test: false,
      lessonResourceID: raw(session, `res${week}`),
    }, ...(server.extraLessons ?? []).filter((l) => l.week === week).map((l) => ({
      is: 'lesson', id: raw(session, l.title), startDate: new Date(l.start), endDate: new Date(l.end),
      subject: { name: l.title }, teacherNames: [], personalNames: [], groupNames: [], classrooms: [],
      virtualClassrooms: [], canceled: l.canceled, exempted: false, test: false, lessonResourceID: undefined,
    }))],
  };
}
export async function resource(session: Any, id: string) {
  await request(session, 'resource', id);
  if (!id.endsWith(`#${session.sid}`)) throw new Error('séance inconnue');
  return { subject: { name: 'Maths' }, contents: [], haveAssignment: false };
}
export const resourceAssignments = async (session: Any) => assignments(session);

function newsItem(session: Any, n: Any, full: boolean): Any {
  const question: Any = {
    id: raw(session, 'q'), kind: n.is === 'survey' ? 2 : 0, position: 0, title: '', fullTitle: '',
    content: full ? n.body : '', attachments: [], shouldAnswer: full, answered: full && n.acknowledged,
    choices: full && n.is === 'survey' ? [{ value: 'Moi', position: 1, isTextInput: false }] : [],
  };
  const item: Any = {
    id: raw(session, n.key), is: n.is, title: n.title, author: 'Proviseur', category: { name: 'Vie' },
    creationDate: at(-1), startDate: at(-1), endDate: at(5), read: false,
    __needsDetail: !full,
    __fetchDetail: async () => {
      await request(session, 'newsDetail', n.key);
      return newsItem(session, n, true);
    },
  };
  if (n.is === 'survey') return { ...item, questions: full ? [question] : [], isAnonymous: false };
  return Object.defineProperties({ ...item, question }, {
    content: { get: () => question.content, enumerable: true },
    attachments: { get: () => [], enumerable: true },
    acknowledged: { get: () => question.answered, enumerable: true },
    needToAcknowledge: { get: () => question.shouldAnswer, enumerable: true },
  });
}
export async function news(session: Any) {
  await request(session, 'news');
  return { items: server.news.map((n) => newsItem(session, n, false)) };
}
export async function newsRead(session: Any, item: Any) {
  await request(session, 'newsRead', item.title);
  item.read = true;
}
export const newsQuestionLocalMutate = (q: Any, answers: Any) => {
  if (typeof answers === 'string') q.textInputAnswer = answers;
  else q.selectedAnswers = answers;
  q.answered = true;
};
export async function newsInformationAcknowledge(session: Any, item: Any) {
  if (!item.needToAcknowledge || item.acknowledged) return newsRead(session, item);
  newsQuestionLocalMutate(item.question, '');
  await request(session, 'acknowledge', item.title);
}
export async function newsSurveySend(session: Any, item: Any) {
  await request(session, 'survey', item.questions.map((q: Any) => q.selectedAnswers));
}

export async function discussions(session: Any) {
  await request(session, 'discussions');
  return {
    items: server.threads.map((t) => ({
      key: t.key, participantsMessageID: raw(session, t.key), subject: t.subject, creator: t.creator,
      date: at(-1), numberOfMessages: 1 + t.sent.length, numberOfMessagesUnread: 1, closed: false,
    })),
  };
}
export async function discussionMessages(session: Any, d: Any): Promise<void> {
  await request(session, 'messages', d.key);
  const thread = server.threads.find((t) => t.key === d.key)!;
  const message = (id: string, content: string, author?: Any) => ({
    id, content, author, creationDate: at(0), files: [], isHTML: false,
  });
  d.messages = {
    sendAction: 0,
    sents: [message('m0', 'Bonjour\n1 < 2', { name: thread.creator }), ...thread.sent.map((c, i) => message(`s${i}`, c))],
  };
}
export async function discussionSendMessage(session: Any, d: Any, content: string) {
  if (!d.messages) throw new Error('DiscussionMessagesMissingError');
  await request(session, 'send', d.key, content);
  server.threads.find((t) => t.key === d.key)!.sent.push(content);
  await request(session, 'afterSend');
}
