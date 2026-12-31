import type { SchoolDataSource } from '@shared/types';

/** Données fournies par `window.pronoteAPI` : pont Electron sur PC, pont navigateur sur le Web. */
export const bridgeSource: SchoolDataSource = {
  getOfflineSnapshot: () => window.pronoteAPI.data.getOfflineSnapshot(),
  restoreSession: () => window.pronoteAPI.auth.restoreSession(),
  reconnect: () => window.pronoteAPI.auth.reconnect(),
  logout: () => window.pronoteAPI.auth.logout(),
  getMessagingDisabled: () => window.pronoteAPI.data.getMessagingDisabled(),
  getTimetable: (dateISO) => window.pronoteAPI.data.getTimetable(dateISO),
  getHomework: (fromISO, toISO) => window.pronoteAPI.data.getHomework(fromISO, toISO),
  setHomeworkDone: (id, done) => window.pronoteAPI.data.setHomeworkDone(id, done),
  getGrades: (periodId) => window.pronoteAPI.data.getGrades(periodId),
  getAttendance: (periodId) => window.pronoteAPI.data.getAttendance(periodId),
  getNews: () => window.pronoteAPI.data.getNews(),
  markNewsRead: (id) => window.pronoteAPI.data.markNewsRead(id),
  getDiscussions: () => window.pronoteAPI.data.getDiscussions(),
  getMenus: (dateISO) => window.pronoteAPI.data.getMenus(dateISO),
};
