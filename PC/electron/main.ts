import { app, BrowserWindow, ipcMain, Notification, session, shell } from 'electron';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { QrLoginPayload, SurveyAnswer } from '../shared/pronote-core';
import type { AppSettings } from '../shared/types';
import {
  EntLoginCanceledError,
  cancelEntLoginWindow,
  startEntLoginFlow,
  type EntLoginMode,
} from './ent-login';
import { pronoteService } from './pronote';
import { flushSettings, loadSettings, saveSettings } from './storage';
import { checkForGitHubUpdate, downloadAndRunInstaller } from './updater';

const isDev = !app.isPackaged;
const DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';
const INDEX_FILE = path.join(__dirname, '..', 'dist', 'index.html');
const APP_ICON = path.join(__dirname, '..', 'build', 'icon.ico');

let mainWindow: BrowserWindow | null = null;
/** Référence gardée jusqu'à la fermeture, sinon le clic sur la notification est perdu. */
const activeNotifications = new Set<Notification>();

function sendToRenderer(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

function focusMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

/** Ouvre un lien dans le navigateur. Les professeurs écrivent souvent « www.exemple.fr » sans https. */
async function openExternalLink(rawUrl: string): Promise<void> {
  const url = /^www\./i.test(rawUrl) ? `https://${rawUrl}` : rawUrl;
  if (/^(https?|mailto):/i.test(url)) await shell.openExternal(url);
}

function isAppUrl(url: string): boolean {
  const target = url.split(/[?#]/)[0];
  if (target === pathToFileURL(INDEX_FILE).href) return true;
  return isDev && url.startsWith(DEV_SERVER_URL);
}

function createMainWindow(): void {
  const win = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 1024,
    minHeight: 680,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#060608',
    icon: APP_ICON,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      v8CacheOptions: 'code',
    },
  });
  mainWindow = win;

  win.once('ready-to-show', () => win.show());
  win.on('maximize', () => sendToRenderer('window:maximized-changed', true));
  win.on('unmaximize', () => sendToRenderer('window:maximized-changed', false));
  win.on('closed', () => {
    cancelEntLoginWindow();
    mainWindow = null;
  });

  // Un lien cliqué dans un message ou un devoir s'ouvre dans le navigateur : sans ce garde-fou, le site
  // remplaçait toute l'application, sans barre d'adresse ni bouton retour.
  win.webContents.on('will-navigate', (event, url) => {
    if (isAppUrl(url)) return;
    event.preventDefault();
    openExternalLink(url).catch(() => {});
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternalLink(url).catch(() => {});
    return { action: 'deny' };
  });

  if (isDev) {
    win.loadURL(DEV_SERVER_URL).catch(() => win.loadFile(INDEX_FILE));
  } else {
    win.loadFile(INDEX_FILE);
  }
}

function showNotification(title: string, body: string): void {
  if (!loadSettings().notificationsEnabled || !Notification.isSupported()) return;
  const notification = new Notification({ title, body, icon: APP_ICON });
  activeNotifications.add(notification);
  notification.on('click', focusMainWindow);
  notification.on('close', () => activeNotifications.delete(notification));
  notification.show();
}

function registerIpcHandlers(): void {
  // Fenêtre
  ipcMain.handle('window:minimize', () => mainWindow?.minimize());
  ipcMain.handle('window:toggleMaximize', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
    return mainWindow.isMaximized();
  });
  ipcMain.handle('window:close', () => mainWindow?.close());
  ipcMain.handle('window:isMaximized', () => mainWindow?.isMaximized() ?? false);

  // Connexion
  ipcMain.handle('auth:restore', () => pronoteService.restoreSession());
  ipcMain.handle('auth:reconnect', () => pronoteService.reconnect());
  ipcMain.handle('auth:loginQR', (_e, payload: QrLoginPayload) =>
    pronoteService.loginWithQR(payload)
  );
  ipcMain.handle(
    'auth:loginENT',
    async (_e, options: { mode: EntLoginMode; url?: string; schoolName?: string }) => {
      try {
        const credentials = await startEntLoginFlow(mainWindow, options, (status) =>
          sendToRenderer('auth:ent-status', status)
        );
        focusMainWindow();
        return await pronoteService.loginWithToken(credentials);
      } catch (err) {
        if (err instanceof EntLoginCanceledError) return { ok: false, canceled: true };
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );
  ipcMain.handle('auth:cancelENT', () => cancelEntLoginWindow());
  ipcMain.handle(
    'auth:loginCredentials',
    (_e, payload: { url: string; username: string; password: string }) =>
      pronoteService.loginWithCredentials(payload)
  );
  ipcMain.handle('auth:loginDemo', () => pronoteService.loginDemo());
  ipcMain.handle('auth:completeSecurity', (_e, payload: { pin?: string; deviceName?: string }) =>
    pronoteService.completeSecurityChallenge(payload)
  );
  ipcMain.handle('auth:logout', () => pronoteService.logout());
  ipcMain.handle('auth:searchSchools', (_e, query: string) => pronoteService.searchSchools(query));

  // Données
  ipcMain.handle('data:getProfile', () => pronoteService.getProfile());
  ipcMain.handle('data:getOfflineSnapshot', () => pronoteService.getOfflineSnapshot());
  ipcMain.handle('data:getMessagingDisabled', () => pronoteService.getMessagingDisabled());
  ipcMain.handle('data:getTimetable', (_e, dateISO: string) => pronoteService.getTimetable(dateISO));
  ipcMain.handle('data:getLessonDetails', (_e, resourceId: string) =>
    pronoteService.getLessonDetails(resourceId)
  );
  ipcMain.handle('data:getHomework', (_e, fromISO: string, toISO: string) =>
    pronoteService.getHomework(fromISO, toISO)
  );
  ipcMain.handle('data:setHomeworkDone', (_e, id: string, done: boolean) =>
    pronoteService.setHomeworkDone(id, done)
  );
  ipcMain.handle('data:getGrades', (_e, periodId?: string) => pronoteService.getGrades(periodId));
  ipcMain.handle('data:getAttendance', (_e, periodId?: string) =>
    pronoteService.getAttendance(periodId)
  );
  ipcMain.handle('data:getNews', () => pronoteService.getNews());
  ipcMain.handle('data:getNewsDetail', (_e, newsId: string) =>
    pronoteService.getNewsDetail(newsId)
  );
  ipcMain.handle('data:markNewsRead', (_e, newsId: string) => pronoteService.markNewsRead(newsId));
  ipcMain.handle('data:acknowledgeNews', (_e, newsId: string) =>
    pronoteService.acknowledgeNews(newsId)
  );
  ipcMain.handle('data:answerSurvey', (_e, newsId: string, answers: SurveyAnswer[]) =>
    pronoteService.answerSurvey(newsId, answers)
  );
  ipcMain.handle('data:getDiscussions', () => pronoteService.getDiscussions());
  ipcMain.handle('data:getDiscussionMessages', (_e, id: string) =>
    pronoteService.getDiscussionMessages(id)
  );
  ipcMain.handle('data:sendDiscussionMessage', (_e, id: string, content: string) =>
    pronoteService.sendDiscussionReply(id, content)
  );
  ipcMain.handle('data:getMenus', (_e, dateISO?: string) => pronoteService.getMenus(dateISO));

  // Système
  ipcMain.handle('system:openExternal', (_e, url: string) => openExternalLink(url));
  ipcMain.handle('system:getSettings', () => loadSettings());
  ipcMain.handle('system:saveSettings', (_e, partial: Partial<AppSettings>) =>
    saveSettings(partial)
  );
  ipcMain.handle('system:notify', (_e, title: string, body: string) =>
    showNotification(title, body)
  );

  // Mises à jour (GitHub Releases)
  ipcMain.handle('updater:getVersion', () => app.getVersion());
  ipcMain.handle('updater:check', () => checkForGitHubUpdate());
  ipcMain.handle('updater:downloadAndInstall', () =>
    downloadAndRunInstaller((progress) => sendToRenderer('updater:progress', progress))
  );
}

// Une seule instance : une seconde consommerait le jeton PRONOTE à usage unique de la première
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId('com.noctis.desktop');
  app.on('second-instance', focusMainWindow);

  app.whenReady().then(() => {
    // Seule la webcam (lecture du QR Code) est utile à l'interface
    session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) =>
      callback(permission === 'media')
    );
    registerIpcHandlers();
    createMainWindow();
    app.on('activate', () => {
      if (!mainWindow) createMainWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  // Ne pas perdre les dernières données reçues juste avant la fermeture
  let flushed = false;
  app.on('before-quit', (event) => {
    flushSettings();
    if (flushed) return;
    event.preventDefault();
    flushed = true;
    pronoteService.flushCache().finally(() => app.quit());
  });
}
