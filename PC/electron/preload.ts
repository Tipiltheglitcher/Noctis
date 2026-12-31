import { contextBridge, ipcRenderer } from 'electron';
import type { AppSettings, PronoteAPI, UpdateProgressDTO } from '../shared/types';

/** Electron préfixe les erreurs par « Error invoking remote method … » : ne garder que le message utile. */
function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  return ipcRenderer.invoke(channel, ...args).catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(message.replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, ''));
  });
}

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const api: PronoteAPI = {
  window: {
    minimize: () => invoke('window:minimize'),
    toggleMaximize: () => invoke('window:toggleMaximize'),
    close: () => invoke('window:close'),
    isMaximized: () => invoke('window:isMaximized'),
    onMaximizedChange: (cb) => subscribe<boolean>('window:maximized-changed', cb),
  },
  auth: {
    restoreSession: () => invoke('auth:restore'),
    reconnect: () => invoke('auth:reconnect'),
    loginQR: (payload) => invoke('auth:loginQR', payload),
    loginENT: (options) => invoke('auth:loginENT', options),
    cancelENT: () => invoke('auth:cancelENT'),
    loginCredentials: (payload) => invoke('auth:loginCredentials', payload),
    loginDemo: () => invoke('auth:loginDemo'),
    completeSecurityChallenge: (payload) => invoke('auth:completeSecurity', payload),
    logout: () => invoke('auth:logout'),
    searchSchools: (query) => invoke('auth:searchSchools', query),
    onEntStatus: (cb) => subscribe<string>('auth:ent-status', cb),
  },
  data: {
    getProfile: () => invoke('data:getProfile'),
    getOfflineSnapshot: () => invoke('data:getOfflineSnapshot'),
    getMessagingDisabled: () => invoke('data:getMessagingDisabled'),
    getTimetable: (dateISO) => invoke('data:getTimetable', dateISO),
    getLessonDetails: (resourceId) => invoke('data:getLessonDetails', resourceId),
    getHomework: (fromISO, toISO) => invoke('data:getHomework', fromISO, toISO),
    setHomeworkDone: (assignmentId, done) =>
      invoke('data:setHomeworkDone', assignmentId, done),
    getGrades: (periodId) => invoke('data:getGrades', periodId),
    getAttendance: (periodId) => invoke('data:getAttendance', periodId),
    getNews: () => invoke('data:getNews'),
    getNewsDetail: (newsId) => invoke('data:getNewsDetail', newsId),
    markNewsRead: (newsId) => invoke('data:markNewsRead', newsId),
    acknowledgeNews: (newsId) => invoke('data:acknowledgeNews', newsId),
    answerSurvey: (newsId, answers) => invoke('data:answerSurvey', newsId, answers),
    getDiscussions: () => invoke('data:getDiscussions'),
    getDiscussionMessages: (discussionId) =>
      invoke('data:getDiscussionMessages', discussionId),
    sendDiscussionMessage: (discussionId, content) =>
      invoke('data:sendDiscussionMessage', discussionId, content),
    getMenus: (dateISO) => invoke('data:getMenus', dateISO),
  },
  system: {
    openExternal: (url) => invoke('system:openExternal', url),
    getSettings: () => invoke('system:getSettings'),
    saveSettings: (settings: Partial<AppSettings>) =>
      invoke('system:saveSettings', settings),
    notify: (title, body) => invoke('system:notify', title, body),
  },
  updater: {
    getVersion: () => invoke('updater:getVersion'),
    checkForUpdates: () => invoke('updater:check'),
    downloadAndInstall: () => invoke('updater:downloadAndInstall'),
    onDownloadProgress: (cb) => subscribe<UpdateProgressDTO>('updater:progress', cb),
  },
};

contextBridge.exposeInMainWorld('pronoteAPI', api);
