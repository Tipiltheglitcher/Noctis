import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { getMondayOfWeek, getWeekKey } from '../shared/dates';
import { PronoteCore, type PronoteHost, type SavedAuthData } from '../shared/pronote-core';
import type { OfflineCacheSnapshot } from '../shared/types';
import { at, resetServer, server } from './fake-pawnote';

function createDevice() {
  const disk = {
    session: null as SavedAuthData | null,
    cache: null as OfflineCacheSnapshot | null,
    online: true,
    cacheDelay: 0,
  };
  const host: PronoteHost = {
    fetcher: async () => ({ status: 200, content: '', headers: {} }),
    fetchJson: async () => null,
    deviceName: 'Test',
    randomUUID: () => 'uuid',
    isOnline: () => disk.online,
    loadSession: async () => disk.session,
    saveSession: async (auth) => void (disk.session = auth),
    clearSession: async () => void (disk.session = null),
    loadCache: async () => structuredClone(disk.cache),
    saveCache: async (snapshot) => {
      const copy = structuredClone(snapshot);
      await new Promise((r) => setTimeout(r, disk.cacheDelay));
      disk.cache = copy;
    },
    clearCache: async () => void (disk.cache = null),
  };
  return { disk, host, open: () => new PronoteCore(host) };
}

const CREDENTIALS = { url: 'https://lycee.example/pronote', username: 'lucas', password: 'ok' };
const settle = () => new Promise((r) => setTimeout(r, 20));
const callsTo = (name: string) => server.calls.filter((c) => c.name === name);

let device: ReturnType<typeof createDevice>;
let app: PronoteCore;
const opened: PronoteCore[] = [];

/** Ferme l'app puis la rouvre avec ce qui a été enregistré sur le disque. */
async function restart(): Promise<PronoteCore> {
  await settle();
  await app.flushCache();
  app = device.open();
  opened.push(app);
  return app;
}

beforeEach(async () => {
  resetServer();
  device = createDevice();
  app = device.open();
  opened.push(app);
  assert.equal((await app.loginWithCredentials(CREDENTIALS)).ok, true);
});

afterEach(async () => {
  for (const core of opened.splice(0)) await core.logout();
});

test('session expirée : une seule reconnexion pour plusieurs demandes simultanées', async () => {
  server.expired.add(server.sessions);
  const results = await Promise.all([app.getHomework(), app.getGrades(), app.getNews(), app.getDiscussions()]);
  assert.equal(server.logins, 1, 'le jeton à usage unique ne doit servir qu’une fois');
  assert.deepEqual(results.map((r) => Boolean(r)), [true, true, true, true]);
  assert.equal(results[0].length, 2);
});

test('les identifiants restent les mêmes d’une session à l’autre', async () => {
  const read = async () => ({
    homework: (await app.getHomework()).map((h) => h.id),
    grades: (await app.getGrades()).grades.map((g) => g.id),
    news: (await app.getNews()).map((n) => n.id),
    discussions: (await app.getDiscussions()).map((d) => d.id),
    lessons: (await app.getTimetable(new Date().toISOString())).items.map((l) => l.id),
    periods: app.getProfile()!.gradePeriods.map((p) => p.id),
  });
  const before = await read();
  await restart();
  await app.restoreSession();
  assert.deepEqual(await read(), before);
});

test('cocher un devoir affiché depuis une session précédente vise le bon devoir', async () => {
  const [, svt] = await app.getHomework();
  await restart();
  await app.restoreSession();
  assert.equal(await app.setHomeworkDone(svt.id, true), true);
  assert.deepEqual(server.homework.map((h) => h.done), [false, true]);
});

test('hors ligne au démarrage : données en cache, puis reconnexion sans se redemander le mot de passe', async () => {
  await app.getHomework();
  await restart();
  server.offline = true;
  const offline = await app.restoreSession();
  assert.equal(offline.ok && offline.offline, true);
  assert.equal((await app.getOfflineSnapshot())?.homework.length, 2);
  await assert.rejects(app.getHomework(), /Impossible de joindre PRONOTE/);
  server.offline = false;
  const online = await app.reconnect();
  assert.equal(online.ok, true);
  assert.notEqual(online.offline, true);
});

test('jeton refusé : session et cache effacés, et la cause reste connue', async () => {
  await app.getHomework();
  await restart();
  server.token = 'revoqué';
  const res = await app.restoreSession();
  assert.equal(res.invalidCredentials, true);
  assert.match(res.error!, /expiré/);
  assert.equal(device.disk.session, null);
  assert.equal(device.disk.cache, null);
  assert.equal((await app.reconnect()).invalidCredentials, true);
});

test('Web : deux onglets partagent le même jeton à usage unique', async () => {
  let queue: Promise<unknown> = Promise.resolve();
  device.host.exclusive = (task) => {
    const turn = queue.then(task);
    queue = turn.catch(() => {});
    return turn;
  };
  const first = await restart();
  const second = device.open();
  opened.push(second);
  const [a, b] = await Promise.all([first.restoreSession(), second.restoreSession()]);
  assert.deepEqual([a.ok, b.ok], [true, true]);

  // Le second onglet a renouvelé le jeton : le premier doit reprendre celui qui est enregistré
  server.expired.add(server.sessions - 1);
  assert.equal((await first.getHomework()).length, 2);
  assert.ok(device.disk.session, 'la session enregistrée ne doit pas être effacée');
});

test('une erreur réseau n’est plus présentée comme une liste vide', async () => {
  server.offline = true;
  await assert.rejects(app.getNews(), /Impossible de joindre PRONOTE/);
  await assert.rejects(app.getDiscussions(), /Impossible de joindre PRONOTE/);
  await assert.rejects(app.getMenus(), /Impossible de joindre PRONOTE/);
});

test('déconnexion pendant l’écriture du cache : rien ne reste sur le disque', async () => {
  device.disk.cacheDelay = 30;
  await app.getHomework();
  await settle();
  void app.flushCache();
  await app.logout();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(device.disk.cache, null);
  assert.equal(device.disk.session, null);
});

test('un autre élève qui se connecte ne voit jamais le cache du précédent', async () => {
  await app.getHomework();
  await settle();
  server.student = 'MARTIN Chloé';
  await app.loginWithCredentials(CREDENTIALS);
  const snapshot = await app.getOfflineSnapshot();
  assert.equal(snapshot?.homework.length ?? 0, 0);
});

test('le mode démo ne touche ni au cache ni au compte enregistré', async () => {
  await app.getHomework();
  await settle();
  await app.flushCache();
  const saved = structuredClone(device.disk);
  await app.loginDemo();
  assert.equal(await app.getOfflineSnapshot(), null);
  await app.getHomework();
  await app.logout();
  assert.deepEqual(device.disk.session, saved.session);
  assert.equal(device.disk.cache?.homework.length, 2);
});

test('répondre deux fois dans un fil, même après un rafraîchissement de la liste', async () => {
  const [first] = await app.getDiscussions();
  await app.getDiscussionMessages(first.id);
  assert.equal(await app.sendDiscussionReply(first.id, 'Merci'), true);
  await app.getDiscussions();
  assert.equal(await app.sendDiscussionReply(first.id, 'À demain'), true);
  assert.deepEqual(server.threads[0].sent, ['Merci', 'À demain']);
});

test('coupure juste après l’envoi : le message n’est ni perdu ni envoyé deux fois', async () => {
  const [first] = await app.getDiscussions();
  server.failOnce.afterSend = new TypeError('fetch failed');
  assert.equal(await app.sendDiscussionReply(first.id, 'Merci'), true);
  assert.deepEqual(server.threads[0].sent, ['Merci']);
});

test('envoi refusé : l’erreur remonte et rien n’est envoyé', async () => {
  const [first] = await app.getDiscussions();
  server.failOnce.send = new TypeError('fetch failed');
  await assert.rejects(app.sendDiscussionReply(first.id, 'Merci'));
  assert.deepEqual(server.threads[0].sent, []);
});

test('éditeur avancé : les caractères spéciaux et retours à la ligne sont conservés', async () => {
  server.advancedEditor = true;
  await app.loginWithCredentials(CREDENTIALS);
  const [first] = await app.getDiscussions();
  await app.sendDiscussionReply(first.id, 'si x < 3\nalors & ok');
  assert.equal(server.threads[0].sent[0], 'si x &lt; 3<br/>alors &amp; ok');
  const thread = await app.getDiscussionMessages(first.id);
  assert.equal(thread.messages[0].content, 'Bonjour<br/>1 &lt; 2');
});

test('fils homonymes : après reconnexion, jamais de réponse dans le mauvais fil', async () => {
  server.threads[1] = { ...server.threads[1], subject: 'Absence', creator: 'M. Martin' };
  const [, second] = await app.getDiscussions();
  server.threads.reverse();
  server.expired.add(server.sessions);
  await assert.rejects(app.sendDiscussionReply(second.id, 'Perso'), /n'est plus disponible/);
  assert.deepEqual(server.threads.flatMap((t) => t.sent), []);
});

test('accuser réception après un rafraîchissement est vraiment transmis', async () => {
  const info = (await app.getNews()).find((n) => n.is === 'information')!;
  assert.equal((await app.getNewsDetail(info.id))?.content, 'Mardi 18h');
  await app.getNews();
  assert.equal(await app.acknowledgeNews(info.id), true);
  assert.equal(callsTo('acknowledge').length, 1);
  const after = (await app.getNews()).find((n) => n.id === info.id)!;
  assert.equal(after.acknowledged, true);
  assert.equal(after.content, 'Mardi 18h', 'le texte ne disparaît pas au rafraîchissement');
});

test('accusé de réception non transmis : il n’est pas affiché comme fait', async () => {
  const info = (await app.getNews()).find((n) => n.is === 'information')!;
  server.failOnce.acknowledge = new TypeError('fetch failed');
  await assert.rejects(app.acknowledgeNews(info.id));
  assert.equal((await app.getNewsDetail(info.id))?.acknowledged, false);
});

test('répondre à un sondage après un rafraîchissement envoie bien la réponse', async () => {
  const poll = (await app.getNews()).find((n) => n.is === 'survey')!;
  const detail = await app.getNewsDetail(poll.id);
  await app.getNews();
  await app.answerSurvey(poll.id, [{ questionId: detail!.questions![0].id, selectedAnswers: [1] }]);
  assert.deepEqual(callsTo('survey')[0].args[0], [[1]]);
});

test('un message impossible à charger signale une erreur au lieu de s’afficher vide', async () => {
  const [info] = await app.getNews();
  server.failOnce.newsDetail = new TypeError('fetch failed');
  await assert.rejects(app.getNewsDetail(info.id), /Impossible de joindre PRONOTE/);
});

test('parcourir des semaines lointaines ne chasse pas la semaine en cours du cache', async () => {
  for (const offset of [0, 7, 14, 21, 28, 35, 42, 49]) await app.getTimetable(at(offset).toISOString());
  await settle();
  const weeks = Object.keys((await app.getOfflineSnapshot())!.timetables);
  assert.equal(weeks.length, 5);
  assert.ok(weeks.includes(getWeekKey(new Date())));
});

test('hors année scolaire : semaine vide, pas la semaine 1', async () => {
  const before = await app.getTimetable(at(-400).toISOString());
  assert.deepEqual(before.items, []);
  assert.equal(getWeekKey(new Date(before.startDate)), getWeekKey(getMondayOfWeek(at(-400))));
  assert.equal(callsTo('timetable').length, 0);
});

test('cantine : du lundi au vendredi de la semaine affichée, quel que soit le jour demandé', async () => {
  const monday = getMondayOfWeek(new Date());
  for (let offset = 0; offset < 7; offset++) {
    const day = new Date(monday);
    day.setDate(day.getDate() + offset);
    const menus = await app.getMenus(day.toISOString());
    assert.equal(menus.length, 5);
    assert.ok(menus.every((m) => getWeekKey(new Date(m.date)) === getWeekKey(monday)));
  }
});

test('contenu d’une séance ouvert après reconnexion', async () => {
  const lesson = (await app.getTimetable(new Date().toISOString())).items[0];
  await restart();
  await app.restoreSession();
  assert.equal((await app.getLessonDetails(lesson.lessonResourceID!))?.subject, 'Maths');
});

test('notes : matière sans moyenne listée, absence sans valeur numérique', async () => {
  const { subjectsAverages, grades, periodName } = await app.getGrades();
  assert.equal(periodName, 'Trimestre 2', 'période en cours par défaut');
  assert.deepEqual(subjectsAverages.map((s) => s.subject), ['Maths', 'EPS']);
  assert.deepEqual(grades.map((g) => g.value.label), ['Abs', '14']);
  assert.equal(grades[0].value.points, 0);
});

test('double authentification : le PIN enregistre aussi l’appareil', async () => {
  await restart();
  server.security = { shouldEnterPIN: true, shouldEnterSource: false, context: {} };
  const res = await app.restoreSession();
  assert.equal(res.challenge?.shouldEnterPIN, true);
  assert.equal((await app.completeSecurityChallenge({ pin: '9999' })).error, 'Code PIN incorrect.');
  assert.equal((await app.completeSecurityChallenge({ pin: '1234', deviceName: 'PC salon' })).ok, true);
  assert.equal(callsTo('securitySave')[0].args[0].deviceName, 'PC salon');
});

test('identifiants refusés : le message oriente vers l’ENT', async () => {
  const res = await app.loginWithCredentials({ ...CREDENTIALS, password: 'faux' });
  assert.equal(res.ok, false);
  assert.match(res.error!, /ENT/);
});
