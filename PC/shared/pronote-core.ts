/**
 * Cœur PRONOTE de Noctis, partagé par les applications PC, Android et Web.
 *
 * Chaque plateforme fournit un `PronoteHost` (réseau + stockage) ; tout le reste (sessions,
 * identifiants stables, cache hors ligne, conversions) vit ici, une seule fois.
 */
import {
  AccountKind,
  AttachmentKind,
  BadCredentialsError,
  DoubleAuthMode,
  GradeKind,
  ResourceContentCategory,
  SecurityError,
  TabLocation,
  assignmentStatus,
  assignmentsFromIntervals,
  cleanURL,
  clearPresenceInterval,
  createSessionHandle,
  discussionMessages,
  discussionSendMessage,
  discussions,
  finishLoginManually,
  frequency,
  gradesOverview,
  instance,
  loginCredentials,
  loginQrCode,
  loginToken,
  menus,
  news,
  newsInformationAcknowledge,
  newsQuestionLocalMutate,
  newsRead,
  newsSurveySend,
  notebook,
  parseTimetable,
  presence,
  resource,
  resourceAssignments,
  securityCheckPIN,
  securitySave,
  securitySource,
  timetableFromWeek,
  translateToWeekNumber,
  type Assignment,
  type Attachment,
  type Discussion,
  type Food,
  type GradeValue,
  type Meal,
  type NewsInformation,
  type NewsQuestion,
  type NewsSurvey,
  type Period,
  type RefreshInformation,
  type SessionHandle,
} from '@blockshub/pawnote-lts';
import type { Fetcher } from '@literate.ink/utilities';
import { addDays, defaultHomeworkRange, getMondayOfWeek, getWeekKey, toDateKey } from './dates';
import {
  OFFLINE_MESSAGE,
  PronoteError,
  SESSION_EXPIRED_MESSAGE,
  describeError,
  isNetworkError,
  isSessionLost,
} from './errors';
import { parsePronoteUrl, searchSchools } from './school-search';
import { createIdAllocator, dayFromStableId, hashKey } from './stable-id';
import { plainTextToHtml } from './text';
import type {
  AttachmentDTO,
  AttendanceDTO,
  AuthResult,
  DiscussionSummaryDTO,
  DiscussionThreadDTO,
  GradeValueDTO,
  GradesOverviewDTO,
  HomeworkDTO,
  LessonDetailsDTO,
  MealDTO,
  MenuDayDTO,
  MenuFoodDTO,
  NewsItemDTO,
  NewsQuestionDTO,
  OfflineCacheSnapshot,
  PeriodDTO,
  SchoolDataSource,
  SchoolSearchResult,
  StudentProfile,
  SubjectAverageDTO,
  TimetableItemDTO,
  TimetableResponse,
} from './types';

export interface SavedAuthData {
  url: string;
  username: string;
  token: string;
  deviceUUID: string;
  kind: number;
  navigatorIdentifier?: string;
}

/** Ce que chaque plateforme doit fournir. */
export interface PronoteHost {
  /** Transport HTTP, avec un délai maximal (une requête ne doit jamais rester bloquée). */
  fetcher: Fetcher;
  fetchJson: <T>(url: string) => Promise<T | null>;
  /** Photo de profil en `data:` (facultatif). */
  fetchImage?: (url: string) => Promise<string | undefined>;
  /** Nom de l'appareil enregistré côté PRONOTE (30 caractères maximum). */
  deviceName: string;
  randomUUID: () => string;
  /** `false` seulement si l'appareil est certain d'être hors ligne. */
  isOnline: () => boolean;
  /** Web : un seul onglet à la fois peut se reconnecter, le jeton enregistré étant à usage unique. */
  exclusive?: <T>(task: () => Promise<T>) => Promise<T>;

  loadSession: () => Promise<SavedAuthData | null>;
  saveSession: (auth: SavedAuthData) => Promise<void>;
  clearSession: () => Promise<void>;
  loadCache: () => Promise<OfflineCacheSnapshot | null>;
  saveCache: (snapshot: OfflineCacheSnapshot) => Promise<void>;
  clearCache: () => Promise<void>;
}

export interface QrLoginPayload {
  qr: { jeton: string; login: string; url: string };
  pin: string;
}

export interface SurveyAnswer {
  questionId: string;
  selectedAnswers?: number[];
  textInputAnswer?: string;
}

/** Champs ajoutés par `pawnote-patch.mjs`. */
type NewsRaw = (NewsInformation | NewsSurvey) & {
  __needsDetail?: boolean;
  __fetchDetail?: () => Promise<NewsInformation | NewsSurvey>;
};
type WithMessagingFlag<T> = T & { messagerieDesactivee?: boolean };
type MessageRaw = { content: string; isHTML?: boolean };

interface PendingSecurity {
  session: SessionHandle;
  error: SecurityError;
  deviceUUID: string;
  isDemo: boolean;
  epoch: number;
}

/** Correspondance identifiant stable → objet PRONOTE, valable pour UNE session. */
class SessionRefs {
  public readonly homework = new Map<string, string>();
  /** Identifiant PRONOTE → stable : un même devoir vu par deux pages garde le même identifiant. */
  public readonly homeworkIds = new Map<string, string>();
  public readonly resources = new Map<string, string>();
  public news = new Map<string, NewsRaw>();
  public discussions = new Map<string, Discussion>();

  public constructor(public readonly epoch: number) {}
}

const DEMO_URL = 'https://demo.index-education.net/pronote';
const PRESENCE_INTERVAL_MS = 2 * 60 * 1000;
const CACHE_WRITE_DELAY_MS = 400;
const CACHED_WEEKS = 5;
const CACHED_NEWS = 150;
/** `NewsQuestionKind` de PRONOTE : 1 = texte libre, 2 = choix unique, 3 = choix multiple. */
const TEXT_QUESTION = 1;
const CHOICE_QUESTIONS = new Set<number>([2, 3]);

const GRADE_LABELS: Record<number, string> = {
  [GradeKind.Error]: 'Err.',
  [GradeKind.Absent]: 'Abs',
  [GradeKind.Exempted]: 'Disp',
  [GradeKind.NotGraded]: 'N.Not',
  [GradeKind.Unfit]: 'Inap',
  [GradeKind.Unreturned]: 'N.Rdu',
  [GradeKind.AbsentZero]: 'Abs (0)',
  [GradeKind.UnreturnedZero]: 'N.Rdu (0)',
  [GradeKind.Congratulations]: 'Félic.',
};

const CONTENT_LABELS: Record<number, string> = {
  [ResourceContentCategory.LESSON]: 'Cours',
  [ResourceContentCategory.CORRECTION]: 'Correction',
  [ResourceContentCategory.DST]: 'Devoir sur table',
  [ResourceContentCategory.ORAL_INTERROGATION]: 'Interrogation orale',
  [ResourceContentCategory.TD]: 'TD',
  [ResourceContentCategory.TP]: 'TP',
  [ResourceContentCategory.EVALUATION_COMPETENCES]: 'Évaluation',
  [ResourceContentCategory.EPI]: 'EPI',
  [ResourceContentCategory.AP]: 'AP',
  [ResourceContentCategory.VISIO]: 'Visio',
};

const byDateAsc = (a: string, b: string) => new Date(a).getTime() - new Date(b).getTime();
const byDateDesc = (a: string, b: string) => byDateAsc(b, a);

const gradePoints = (v?: GradeValue): number | undefined =>
  v?.kind === GradeKind.Grade && Number.isFinite(v.points) ? v.points : undefined;

const scaleOf = (...values: Array<GradeValue | undefined>): number => {
  for (const v of values) if (v && Number.isFinite(v.points) && v.points > 0) return v.points;
  return 20;
};

const isSameStudent = (a: StudentProfile, b: StudentProfile) =>
  a.instanceUrl === b.instanceUrl && a.name === b.name;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(undefined), ms);
    promise.then(resolve, () => resolve(undefined)).finally(() => clearTimeout(timer));
  });
}

function hasDetail(item: NewsItemDTO): boolean {
  return (
    Boolean(item.content.trim()) ||
    Boolean(item.questions?.some((q) => q.content.trim() || q.choices.length > 0))
  );
}

export class PronoteCore implements SchoolDataSource {
  private session: SessionHandle | null = null;
  private isDemo = false;
  private profile: StudentProfile | null = null;
  private pending: PendingSecurity | null = null;

  private auth: SavedAuthData | null = null;
  private authLoaded = false;
  /** Le jeton enregistré vient d'être refusé : il faut repasser par l'écran de connexion. */
  private expired = false;

  /** Une seule reconnexion à la fois : le jeton PRONOTE est à usage unique. */
  private renewing: Promise<AuthResult> | null = null;
  /** Change à chaque connexion manuelle ou déconnexion : invalide les réponses en retard. */
  private epoch = 0;
  private readonly refs = new WeakMap<SessionHandle, SessionRefs>();

  private cache: OfflineCacheSnapshot | null = null;
  private cacheLoaded = false;
  private cacheTimer: ReturnType<typeof setTimeout> | null = null;
  private cacheWrite: Promise<void> = Promise.resolve();

  private newsDisabled = false;
  private discussionsDisabled = false;

  public constructor(private readonly host: PronoteHost) {}

  /* ------------------------------------------------------------------ */
  /* Cache hors ligne                                                    */
  /* ------------------------------------------------------------------ */

  /** Dernières données connues, ou `null` s'il n'y a pas de compte enregistré. */
  public async getOfflineSnapshot(): Promise<OfflineCacheSnapshot | null> {
    if (this.isDemo || !(await this.loadAuth())) return null;
    return this.loadCache();
  }

  private async loadCache(): Promise<OfflineCacheSnapshot | null> {
    if (this.isDemo) return null;
    if (!this.cacheLoaded) {
      const loaded = await this.host.loadCache().catch(() => null);
      if (!this.cacheLoaded) {
        this.cache = loaded?.profile ? loaded : null;
        this.cacheLoaded = true;
      }
    }
    return this.cache;
  }

  /** @param synced `false` pour une modification locale : l'heure de synchro ne bouge pas. */
  private async persist(
    session: SessionHandle,
    mutate: (snapshot: OfflineCacheSnapshot) => void,
    synced = true
  ): Promise<void> {
    const isStale = () => this.isDemo || !this.profile || this.refsOf(session).epoch !== this.epoch;
    if (isStale()) return;
    const existing = await this.loadCache();
    if (isStale()) return;

    const profile = this.profile!;
    const snapshot: OfflineCacheSnapshot = {
      profile,
      lastSyncedAt:
        !synced && existing ? existing.lastSyncedAt : new Date().toISOString(),
      timetables: { ...existing?.timetables },
      homework: existing?.homework ?? [],
      grades: { ...existing?.grades },
      attendance: { ...existing?.attendance },
      news: existing?.news ?? [],
      discussions: existing?.discussions ?? [],
      menus: existing?.menus ?? [],
      menusWeek: existing?.menusWeek,
    };
    mutate(snapshot);
    this.pruneCache(snapshot);
    this.cache = snapshot;
    this.scheduleCacheWrite();
  }

  /** Garde les semaines les plus proches d'aujourd'hui et les seules périodes encore existantes. */
  private pruneCache(snapshot: OfflineCacheSnapshot): void {
    const today = getMondayOfWeek(new Date()).getTime();
    const weeks = Object.keys(snapshot.timetables).sort(
      (a, b) => Math.abs(new Date(a).getTime() - today) - Math.abs(new Date(b).getTime() - today)
    );
    for (const key of weeks.slice(CACHED_WEEKS)) delete snapshot.timetables[key];

    const prune = (entries: Record<string, unknown>, periods: PeriodDTO[]) => {
      const valid = new Set(periods.map((p) => p.id));
      for (const key of Object.keys(entries)) if (!valid.has(key)) delete entries[key];
    };
    prune(snapshot.grades, snapshot.profile.gradePeriods);
    prune(snapshot.attendance, snapshot.profile.attendancePeriods);
    snapshot.news = snapshot.news.slice(0, CACHED_NEWS);
  }

  private scheduleCacheWrite(): void {
    if (this.cacheTimer) clearTimeout(this.cacheTimer);
    this.cacheTimer = setTimeout(() => void this.flushCache(), CACHE_WRITE_DELAY_MS);
  }

  /** Écrit immédiatement le cache en attente (fermeture de l'app, passage en arrière-plan). */
  public flushCache(): Promise<void> {
    if (!this.cacheTimer) return this.cacheWrite;
    clearTimeout(this.cacheTimer);
    this.cacheTimer = null;
    const snapshot = this.cache;
    if (snapshot) {
      this.cacheWrite = this.cacheWrite
        .then(() => (this.cache ? this.host.saveCache(snapshot) : undefined))
        .catch((err) => console.warn('[pronote] cache non enregistré :', err));
    }
    return this.cacheWrite;
  }

  private async discardCache(): Promise<void> {
    if (this.cacheTimer) clearTimeout(this.cacheTimer);
    this.cacheTimer = null;
    this.cache = null;
    this.cacheLoaded = true;
    // Attendre l'écriture en cours, sinon elle recréerait le fichier après sa suppression
    await this.cacheWrite;
    await this.host.clearCache().catch(() => {});
  }

  /* ------------------------------------------------------------------ */
  /* Session                                                             */
  /* ------------------------------------------------------------------ */

  private async loadAuth(): Promise<SavedAuthData | null> {
    if (!this.authLoaded) {
      const saved = await this.host.loadSession().catch(() => null);
      if (!this.authLoaded) {
        const complete = saved?.url && saved.username && saved.token && saved.deviceUUID;
        this.auth = complete ? saved : null;
        this.authLoaded = true;
      }
    }
    return this.auth;
  }

  private refsOf(session: SessionHandle): SessionRefs {
    let refs = this.refs.get(session);
    if (!refs) {
      refs = new SessionRefs(this.epoch);
      this.refs.set(session, refs);
    }
    return refs;
  }

  private startPresence(session: SessionHandle): void {
    clearPresenceInterval(session);
    session.presence = setInterval(() => {
      presence(session).catch((err) => {
        // Session perdue pendant une veille : la prochaine demande se reconnectera directement
        if (isSessionLost(err)) this.dropSession(session);
      });
    }, PRESENCE_INTERVAL_MS);
  }

  /** Abandonne une session, sauf si une autre l'a déjà remplacée. */
  private dropSession(session: SessionHandle | null = this.session): void {
    if (!session) return;
    clearPresenceInterval(session);
    if (this.session === session) this.session = null;
  }

  private async establish(
    session: SessionHandle,
    refresh: RefreshInformation,
    deviceUUID: string,
    isDemo: boolean,
    epoch: number
  ): Promise<AuthResult> {
    if (epoch !== this.epoch) return { ok: false, error: 'Connexion annulée.' };

    this.dropSession();
    this.session = session;
    this.isDemo = isDemo;
    this.pending = null;
    this.expired = false;
    this.refs.set(session, new SessionRefs(epoch));
    this.startPresence(session);

    this.auth = isDemo
      ? null
      : {
          url: refresh.url,
          username: refresh.username,
          token: refresh.token,
          deviceUUID,
          kind: refresh.kind,
          navigatorIdentifier: refresh.navigatorIdentifier,
        };
    this.authLoaded = true;
    if (this.auth) {
      // Le jeton précédent vient d'être consommé : enregistrer le nouveau avant toute autre chose
      await this.host
        .saveSession(this.auth)
        .catch((err) => console.error('[pronote] session non enregistrée :', err));
    }

    const cachedProfile = (await this.loadCache())?.profile;
    const profile = await this.buildProfile(session, cachedProfile);
    if (epoch !== this.epoch) return { ok: false, error: 'Connexion annulée.' };
    if (!isDemo && cachedProfile && !isSameStudent(cachedProfile, profile)) {
      await this.discardCache();
    }
    this.profile = profile;
    void this.persist(session, () => {}, false);
    void this.refreshPicture(session, profile);
    return { ok: true, profile, offline: false, lastSyncedAt: new Date().toISOString() };
  }

  private async withSession<T>(run: (session: SessionHandle) => Promise<T>): Promise<T> {
    const session = await this.ensureSession();
    try {
      return await run(session);
    } catch (err) {
      if (!isSessionLost(err)) throw this.toPronoteError(err);
      this.dropSession(session);
    }
    try {
      return await run(await this.ensureSession());
    } catch (err) {
      throw this.toPronoteError(err);
    }
  }

  private toPronoteError(err: unknown): PronoteError {
    if (err instanceof PronoteError) return err;
    return new PronoteError(describeError(err), isNetworkError(err) ? 'offline' : 'unavailable');
  }

  private async ensureSession(): Promise<SessionHandle> {
    if (this.session) return this.session;
    const res = await this.renew();
    if (res.ok && this.session) return this.session;
    throw new PronoteError(
      res.error ?? SESSION_EXPIRED_MESSAGE,
      res.invalidCredentials ? 'expired' : res.challenge ? 'challenge' : 'offline'
    );
  }

  private renew(): Promise<AuthResult> {
    const { exclusive } = this.host;
    this.renewing ??= (exclusive ? exclusive(() => this.doRenew()) : this.doRenew()).finally(() => {
      this.renewing = null;
    });
    return this.renewing;
  }

  private async doRenew(): Promise<AuthResult> {
    if (this.isDemo) return this.openDemo(this.epoch);
    const auth = await this.loadAuth();
    if (!auth) {
      return { ok: false, invalidCredentials: this.expired, error: SESSION_EXPIRED_MESSAGE };
    }
    if (!this.host.isOnline()) return { ok: false, error: OFFLINE_MESSAGE };

    let res = await this.openWithToken(auth, this.epoch);
    if (res.invalidCredentials) {
      // Web : un autre onglet a pu utiliser le jeton entre-temps et enregistrer le suivant
      const latest = await this.host.loadSession().catch(() => null);
      if (latest && latest.username === auth.username && latest.token !== auth.token) {
        this.auth = latest;
        res = await this.openWithToken(latest, this.epoch);
      }
    }
    if (!res.invalidCredentials) return res;

    // Jeton explicitement refusé par PRONOTE : inutile de le garder
    this.auth = null;
    this.expired = true;
    await this.host.clearSession().catch(() => {});
    await this.discardCache();
    return { ...res, error: SESSION_EXPIRED_MESSAGE };
  }

  /** Au démarrage : reprend la session enregistrée, ou ouvre les données en cache sans réseau. */
  public async restoreSession(): Promise<AuthResult> {
    if (!(await this.loadAuth())) return { ok: false };
    const res = await this.reconnect();
    if (res.ok || res.invalidCredentials || res.challenge) return res;

    const cached = await this.loadCache();
    if (!cached) return res;
    this.profile ??= cached.profile;
    return {
      ok: true,
      profile: cached.profile,
      offline: true,
      lastSyncedAt: cached.lastSyncedAt,
      error: res.error,
    };
  }

  /** Immédiat si une session est active, sinon tente une reconnexion. */
  public async reconnect(): Promise<AuthResult> {
    if (this.session && this.profile) return { ok: true, profile: this.profile, offline: false };
    return this.renew();
  }

  public getProfile(): StudentProfile | null {
    return this.profile;
  }

  public async getMessagingDisabled(): Promise<boolean> {
    return this.newsDisabled || this.discussionsDisabled;
  }

  public async logout(): Promise<void> {
    const wasDemo = this.isDemo;
    this.epoch++;
    this.dropSession();
    this.profile = null;
    this.pending = null;
    this.isDemo = false;
    this.expired = false;
    this.newsDisabled = false;
    this.discussionsDisabled = false;
    if (wasDemo) {
      // Le mode démo n'écrit rien : ne pas effacer un vrai compte enregistré
      this.authLoaded = false;
      return;
    }
    this.auth = null;
    this.authLoaded = true;
    await this.host.clearSession().catch(() => {});
    await this.discardCache();
  }

  /* ------------------------------------------------------------------ */
  /* Connexion                                                           */
  /* ------------------------------------------------------------------ */

  private startManualLogin(): number {
    this.epoch++;
    this.pending = null;
    return this.epoch;
  }

  public async loginWithQR({ qr, pin }: QrLoginPayload): Promise<AuthResult> {
    const epoch = this.startManualLogin();
    const deviceUUID = this.host.randomUUID();
    const session = createSessionHandle(this.host.fetcher);
    try {
      const refresh = await loginQrCode(session, { qr, pin: pin.trim(), deviceUUID });
      return await this.establish(session, refresh, deviceUUID, false, epoch);
    } catch (err) {
      // Un mauvais PIN donne un déchiffrement illisible (URIError) plutôt qu'un refus explicite
      const wrongPin = err instanceof BadCredentialsError || err instanceof URIError;
      if (wrongPin) {
        return {
          ok: false,
          invalidCredentials: true,
          error:
            'Code PIN incorrect ou QR Code expiré (il est valable 10 minutes). Génère un nouveau QR Code sur PRONOTE et réessaie.',
        };
      }
      return this.handleLoginError(session, err, deviceUUID, false, epoch);
    }
  }

  /** Connexion avec le jeton récupéré par la fenêtre ENT. */
  public async loginWithToken(payload: {
    url: string;
    username: string;
    token: string;
    deviceUUID: string;
    kind?: number;
  }): Promise<AuthResult> {
    const epoch = this.startManualLogin();
    return this.openWithToken({ ...payload, kind: payload.kind ?? AccountKind.STUDENT }, epoch);
  }

  private async openWithToken(auth: SavedAuthData, epoch: number): Promise<AuthResult> {
    const session = createSessionHandle(this.host.fetcher);
    try {
      const refresh = await loginToken(session, {
        url: cleanURL(auth.url),
        kind: auth.kind as AccountKind,
        username: auth.username,
        token: auth.token,
        deviceUUID: auth.deviceUUID,
        navigatorIdentifier: auth.navigatorIdentifier,
      });
      return await this.establish(session, refresh, auth.deviceUUID, false, epoch);
    } catch (err) {
      return this.handleLoginError(session, err, auth.deviceUUID, false, epoch);
    }
  }

  public async loginWithCredentials(payload: {
    url: string;
    username: string;
    password: string;
  }): Promise<AuthResult> {
    const epoch = this.startManualLogin();
    const deviceUUID = this.host.randomUUID();
    const session = createSessionHandle(this.host.fetcher);
    const url = parsePronoteUrl(payload.url) ?? parsePronoteUrl(`https://${payload.url.trim()}`);
    if (!url) {
      return {
        ok: false,
        error:
          'Adresse PRONOTE invalide. Elle ressemble à https://0330000x.index-education.net/pronote.',
      };
    }
    try {
      const refresh = await loginCredentials(session, {
        url,
        kind: AccountKind.STUDENT,
        username: payload.username.trim(),
        password: payload.password,
        deviceUUID,
      });
      return await this.establish(session, refresh, deviceUUID, false, epoch);
    } catch (err) {
      const res = await this.handleLoginError(session, err, deviceUUID, false, epoch);
      if (!res.invalidCredentials) return res;
      const info = await instance(url, this.host.fetcher).catch(() => null);
      return {
        ...res,
        error: info?.casURL
          ? 'Identifiants refusés. Ton établissement passe par un ENT : utilise plutôt la connexion ENT ou le QR Code.'
          : 'Identifiant ou mot de passe incorrect.',
      };
    }
  }

  public async loginDemo(): Promise<AuthResult> {
    return this.openDemo(this.startManualLogin());
  }

  private async openDemo(epoch: number): Promise<AuthResult> {
    const deviceUUID = this.host.randomUUID();
    const session = createSessionHandle(this.host.fetcher);
    try {
      const refresh = await loginCredentials(session, {
        url: DEMO_URL,
        kind: AccountKind.STUDENT,
        username: 'demonstration',
        password: 'pronotevs',
        deviceUUID,
      });
      return await this.establish(session, refresh, deviceUUID, true, epoch);
    } catch (err) {
      return this.handleLoginError(session, err, deviceUUID, true, epoch);
    }
  }

  private async handleLoginError(
    session: SessionHandle,
    err: unknown,
    deviceUUID: string,
    isDemo: boolean,
    epoch: number
  ): Promise<AuthResult> {
    if (!(err instanceof SecurityError)) {
      return {
        ok: false,
        invalidCredentials: err instanceof BadCredentialsError,
        error: describeError(err),
      };
    }

    const handle = err.handle;
    if (handle.shouldCustomPassword || handle.shouldCustomDoubleAuth) {
      return {
        ok: false,
        error: `PRONOTE te demande d'abord de ${
          handle.shouldCustomPassword
            ? 'choisir un nouveau mot de passe'
            : 'choisir une méthode de sécurisation de ton compte'
        }. Connecte-toi une fois sur le site PRONOTE de ton établissement, puis reviens dans Noctis.`,
      };
    }

    const pending: PendingSecurity = { session, error: err, deviceUUID, isDemo, epoch };
    if (handle.shouldEnterSource && !handle.shouldEnterPIN) {
      // Simple enregistrement de l'appareil : pas besoin de déranger l'élève
      try {
        return await this.finishSecurity(pending, this.host.deviceName);
      } catch (e) {
        return { ok: false, error: describeError(e) };
      }
    }

    this.pending = pending;
    return {
      ok: false,
      challenge: {
        required: true,
        shouldEnterPIN: handle.shouldEnterPIN,
        shouldEnterSource: true,
        shouldCustomPassword: false,
        message: 'Ton compte PRONOTE est protégé par un code PIN de double authentification.',
      },
    };
  }

  private async finishSecurity(
    { session, error, deviceUUID, isDemo, epoch }: PendingSecurity,
    deviceName: string,
    pin?: string
  ): Promise<AuthResult> {
    const { handle } = error;
    await securitySource(session, deviceName);
    // Le nom d'appareil accompagne aussi le PIN : sans lui, PRONOTE redemandait le code à chaque lancement
    await securitySave(session, handle, {
      pin,
      deviceName,
      mode: pin ? undefined : DoubleAuthMode.MGDA_NotificationSeulement,
    });
    const { authentication, identity, initialUsername } = handle.context;
    const refresh = await finishLoginManually(session, authentication, identity, initialUsername);
    return this.establish(session, refresh, deviceUUID, isDemo, epoch);
  }

  public async completeSecurityChallenge(payload: {
    pin?: string;
    deviceName?: string;
  }): Promise<AuthResult> {
    const pending = this.pending;
    if (!pending) return { ok: false, error: 'Aucune vérification en cours. Recommence la connexion.' };
    const deviceName = (payload.deviceName?.trim() || this.host.deviceName).slice(0, 30);
    const pin = payload.pin?.trim();
    try {
      if (pending.error.handle.shouldEnterPIN) {
        if (!pin || pin.length < 4) {
          return { ok: false, error: 'Saisis ton code PIN PRONOTE à 4 chiffres.' };
        }
        if (!(await securityCheckPIN(pending.session, pin))) {
          return { ok: false, error: 'Code PIN incorrect.' };
        }
      }
      return await this.finishSecurity(pending, deviceName, pin);
    } catch (err) {
      return { ok: false, error: `Échec de la validation : ${describeError(err)}` };
    }
  }

  public searchSchools(query: string): Promise<SchoolSearchResult[]> {
    return searchSchools(query, this.host);
  }

  /* ------------------------------------------------------------------ */
  /* Profil et périodes                                                  */
  /* ------------------------------------------------------------------ */

  private async buildProfile(
    session: SessionHandle,
    cached: StudentProfile | undefined
  ): Promise<StudentProfile> {
    const student = session.userResource;
    const { tabs, canReadDiscussions } = session.user.authorizations;
    const has = (tab: TabLocation) => tabs.includes(tab);
    const name = student.name || session.user.name;
    const previous = cached?.instanceUrl === session.information.url && cached.name === name ? cached : undefined;

    let profilePicture = previous?.profilePicture;
    if (!profilePicture && student.profilePicture?.url && this.host.fetchImage) {
      profilePicture = await withTimeout(this.host.fetchImage(student.profilePicture.url), 2500);
    }

    return {
      name,
      firstName: this.extractFirstName(name),
      className: student.className || 'Élève',
      establishmentName: student.establishmentName || 'Établissement',
      profilePicture,
      instanceUrl: session.information.url,
      isDemo: this.isDemo,
      availableTabs: {
        timetable: has(TabLocation.Timetable),
        homework: has(TabLocation.Assignments),
        grades: has(TabLocation.Grades),
        attendance: has(TabLocation.Notebook),
        news: has(TabLocation.News),
        discussions: has(TabLocation.Discussions) && canReadDiscussions,
        menus: has(TabLocation.Menus),
      },
      gradePeriods: this.mapPeriods(session, TabLocation.Grades),
      attendancePeriods: this.mapPeriods(session, TabLocation.Notebook),
      holidays: (session.instance.holidays ?? []).map((h) => ({
        name: h.name,
        startDate: h.startDate.toISOString(),
        endDate: h.endDate.toISOString(),
      })),
    };
  }

  /** La photo en cache s'affiche tout de suite ; si elle a changé, la nouvelle servira ensuite. */
  private async refreshPicture(session: SessionHandle, profile: StudentProfile): Promise<void> {
    const url = session.userResource.profilePicture?.url;
    if (!url || !this.host.fetchImage || !profile.profilePicture) return;
    const fresh = await this.host.fetchImage(url).catch(() => undefined);
    if (!fresh || fresh === profile.profilePicture || this.profile !== profile) return;
    this.profile = { ...profile, profilePicture: fresh };
    void this.persist(session, () => {}, false);
  }

  /** PRONOTE écrit « DUPONT Lucas » : le prénom est le premier mot qui n'est pas en capitales. */
  private extractFirstName(fullName: string): string {
    const parts = fullName.trim().split(/\s+/).filter(Boolean);
    if (parts.length <= 1) return parts[0] ?? 'Élève';
    return parts.find((p) => p.length > 1 && p !== p.toUpperCase()) ?? parts[parts.length - 1];
  }

  private periodsOf(session: SessionHandle, tab: TabLocation): Period[] {
    const own = session.userResource.tabs.get(tab)?.periods;
    return own?.length ? own : session.instance.periods ?? [];
  }

  private periodId(p: Period): string {
    return `p:${hashKey(p.kind, p.name, toDateKey(p.startDate), toDateKey(p.endDate))}`;
  }

  private defaultPeriod(session: SessionHandle, tab: TabLocation): Period | undefined {
    const preferred = session.userResource.tabs.get(tab)?.defaultPeriod;
    if (preferred) return preferred;
    const now = Date.now();
    const list = this.periodsOf(session, tab);
    return (
      list.find((p) => p.startDate.getTime() <= now && now <= addDays(p.endDate, 1).getTime()) ??
      list[0]
    );
  }

  private mapPeriods(session: SessionHandle, tab: TabLocation): PeriodDTO[] {
    const preferred = this.defaultPeriod(session, tab);
    return this.periodsOf(session, tab).map((p) => ({
      id: this.periodId(p),
      name: p.name,
      startDate: p.startDate.toISOString(),
      endDate: p.endDate.toISOString(),
      isDefault: p.id === preferred?.id,
    }));
  }

  private findPeriod(session: SessionHandle, tab: TabLocation, id?: string): Period | undefined {
    const match = id && this.periodsOf(session, tab).find((p) => this.periodId(p) === id);
    return match || this.defaultPeriod(session, tab);
  }

  private mapAttachment = (att: Attachment): AttachmentDTO => ({
    id: att.id,
    name: att.name || att.url,
    url: att.url,
    kind: att.kind === AttachmentKind.Link ? 'link' : 'file',
  });

  /* ------------------------------------------------------------------ */
  /* Emploi du temps                                                     */
  /* ------------------------------------------------------------------ */

  public getTimetable(dateISO: string): Promise<TimetableResponse> {
    const monday = getMondayOfWeek(new Date(dateISO));
    return this.withSession((session) => this.loadWeek(session, monday));
  }

  private async loadWeek(session: SessionHandle, monday: Date): Promise<TimetableResponse> {
    const sunday = addDays(monday, 6);
    sunday.setHours(23, 59, 59, 999);
    const weekNumber = translateToWeekNumber(monday, session.instance.firstMonday);
    // Hors de l'année scolaire, PRONOTE n'a rien : ne pas afficher la semaine 1 à la place
    const inSchoolYear = weekNumber >= 1 && monday <= session.instance.lastDate;

    const items: TimetableItemDTO[] = [];
    if (inSchoolYear) {
      const raw = await timetableFromWeek(session, weekNumber);
      parseTimetable(session, raw, {
        withSuperposedCanceledClasses: false,
        withCanceledClasses: true,
        withPlannedClasses: true,
      });
      const { resources } = this.refsOf(session);
      const allocate = createIdAllocator();
      const allocateResource = createIdAllocator();

      for (const cls of raw.classes) {
        const startDate = cls.startDate.toISOString();
        const endDate = cls.endDate.toISOString();
        const day = toDateKey(cls.startDate);
        const id = (title: string, extra = '') =>
          allocate(`l:${day}:${hashKey(cls.is, title, startDate, endDate, extra)}`);
        const common = {
          startDate,
          endDate,
          backgroundColor: cls.backgroundColor,
          notes: cls.notes,
          exempted: false,
          canceled: false,
          test: false,
          groups: [] as string[],
          virtualClassrooms: [] as string[],
        };

        if (cls.is === 'lesson') {
          const subject = cls.subject?.name ?? '';
          const teachers = [...(cls.teacherNames ?? []), ...(cls.personalNames ?? [])];
          let lessonResourceID: string | undefined;
          if (cls.lessonResourceID) {
            lessonResourceID = allocateResource(
              `res:${day}:${hashKey(subject, startDate, endDate, teachers.join())}`
            );
            resources.set(lessonResourceID, cls.lessonResourceID);
          }
          items.push({
            ...common,
            id: id(subject, `${teachers.join()}|${(cls.groupNames ?? []).join()}`),
            kind: 'lesson',
            title: subject || cls.status || 'Cours',
            teachers,
            classrooms: cls.classrooms ?? [],
            groups: cls.groupNames ?? [],
            status: cls.status,
            canceled: cls.canceled,
            exempted: cls.exempted,
            test: cls.test,
            virtualClassrooms: cls.virtualClassrooms ?? [],
            lessonResourceID,
          });
        } else if (cls.is === 'activity') {
          const title = cls.title || 'Activité';
          items.push({
            ...common,
            id: id(title),
            kind: 'activity',
            title,
            teachers: cls.attendants ?? [],
            classrooms: cls.resourceValue ? [cls.resourceValue] : [],
          });
        } else {
          const title = cls.title || 'Retenue';
          items.push({
            ...common,
            id: id(title),
            kind: 'detention',
            title,
            backgroundColor: cls.backgroundColor || '#ef4444',
            teachers: [...(cls.teacherNames ?? []), ...(cls.personalNames ?? [])],
            classrooms: cls.classrooms ?? [],
            status: 'Retenue',
          });
        }
      }
      items.sort((a, b) => byDateAsc(a.startDate, b.startDate));
    }

    const week: TimetableResponse = {
      weekNumber: Math.max(0, weekNumber),
      weekFrequency: inSchoolYear ? frequency(session, weekNumber)?.label : undefined,
      startDate: monday.toISOString(),
      endDate: sunday.toISOString(),
      items,
    };
    void this.persist(session, (snap) => {
      snap.timetables[getWeekKey(monday)] = week;
    });
    return week;
  }

  /** Contenu d'une séance. `null` si le professeur n'a rien publié ; une erreur si le chargement échoue. */
  public async getLessonDetails(resourceId: string): Promise<LessonDetailsDTO | null> {
    if (!resourceId) return null;
    return this.withSession(async (session) => {
      const { resources } = this.refsOf(session);
      if (!resources.has(resourceId)) {
        const day = dayFromStableId(resourceId);
        if (day) await this.loadWeek(session, getMondayOfWeek(day));
      }
      const rawId = resources.get(resourceId);
      if (!rawId) return null;

      const res = await resource(session, rawId);
      const assignments = res.haveAssignment
        ? await resourceAssignments(session, rawId)
            .then((list) => this.mapAssignments(session, list))
            .catch((err) => {
              if (isSessionLost(err)) throw err;
              return [];
            })
        : [];

      return {
        id: resourceId,
        subject: res.subject.name,
        teachers: res.teachers ?? [],
        groups: res.groups ?? [],
        haveAssignment: res.haveAssignment,
        contents: (res.contents ?? []).map((c) => ({
          id: c.id,
          title: c.title,
          description: c.description,
          categoryLabel: c.categoryText || CONTENT_LABELS[c.category],
          themes: (c.themes ?? []).map((t) => t.name),
          files: (c.files ?? []).map(this.mapAttachment),
        })),
        assignments,
      };
    });
  }

  /* ------------------------------------------------------------------ */
  /* Devoirs                                                             */
  /* ------------------------------------------------------------------ */

  private mapAssignments(session: SessionHandle, list: Assignment[]): HomeworkDTO[] {
    const { homework, homeworkIds } = this.refsOf(session);
    const allocate = createIdAllocator();
    return list
      .map((a): HomeworkDTO => {
        const deadline = a.deadline.toISOString();
        const base = `hw:${toDateKey(a.deadline)}:${hashKey(a.subject.name, a.description, deadline)}`;
        const id = homeworkIds.get(a.id) ?? allocate(base);
        homeworkIds.set(a.id, id);
        homework.set(id, a.id);
        return {
          id,
          subject: a.subject.name,
          description: a.description ?? '',
          backgroundColor: a.backgroundColor,
          done: Boolean(a.done),
          deadline,
          difficulty: a.difficulty,
          lengthMinutes: a.length || undefined,
          themes: (a.themes ?? []).map((t) => t.name),
          attachments: (a.attachments ?? []).map(this.mapAttachment),
          returnKind: a.return?.kind ?? 0,
        };
      })
      .sort((a, b) => byDateAsc(a.deadline, b.deadline));
  }

  public getHomework(fromISO?: string, toISO?: string): Promise<HomeworkDTO[]> {
    const fallback = defaultHomeworkRange();
    const from = fromISO ? new Date(fromISO) : fallback.from;
    const to = toISO ? new Date(toISO) : fallback.to;
    return this.withSession(async (session) => {
      const homework = this.mapAssignments(session, await assignmentsFromIntervals(session, from, to));
      void this.persist(session, (snap) => {
        snap.homework = homework;
      });
      return homework;
    });
  }

  public setHomeworkDone(id: string, done: boolean): Promise<boolean> {
    return this.withSession(async (session) => {
      const { homework } = this.refsOf(session);
      const day = dayFromStableId(id);
      if (!homework.has(id) && day) {
        // Identifiant issu d'une session précédente : retrouver le devoir dans la session actuelle
        this.mapAssignments(
          session,
          await assignmentsFromIntervals(session, addDays(day, -1), addDays(day, 2))
        );
      }
      const rawId = homework.get(id);
      if (!rawId) {
        throw new PronoteError("Ce devoir n'existe plus sur PRONOTE. Actualise la liste.", 'not-found');
      }
      await assignmentStatus(session, rawId, done);
      void this.persist(session, (snap) => {
        snap.homework = snap.homework.map((h) => (h.id === id ? { ...h, done } : h));
      }, false);
      return true;
    });
  }

  /* ------------------------------------------------------------------ */
  /* Notes et vie scolaire                                               */
  /* ------------------------------------------------------------------ */

  private formatGradeValue(value: GradeValue): GradeValueDTO {
    const points = Number.isFinite(value.points) ? value.points : 0;
    const label =
      value.kind === GradeKind.Grade
        ? points.toFixed(2).replace(/\.00$/, '').replace('.', ',')
        : GRADE_LABELS[value.kind] ?? String(points);
    return { kind: value.kind, points, label };
  }

  public getGrades(periodId?: string): Promise<GradesOverviewDTO> {
    return this.withSession(async (session) => {
      const period = this.findPeriod(session, TabLocation.Grades, periodId);
      if (!period) return { periodId: '', periodName: 'Période', subjectsAverages: [], grades: [] };
      const data = await gradesOverview(session, period);

      const subjectIds = new Map<string, string>();
      const allocateSubject = createIdAllocator();
      const subjectId = (subject: { id: string; name: string }) => {
        let id = subjectIds.get(subject.id);
        if (!id) {
          id = allocateSubject(`s:${hashKey(subject.name)}`);
          subjectIds.set(subject.id, id);
        }
        return id;
      };

      const subjectsAverages: SubjectAverageDTO[] = data.subjectsAverages.map((s) => ({
        subject: s.subject.name,
        subjectId: subjectId(s.subject),
        student: gradePoints(s.student),
        classAverage: gradePoints(s.class_average),
        max: gradePoints(s.max),
        min: gradePoints(s.min),
        outOf: scaleOf(s.outOf, s.defaultOutOf),
        backgroundColor: s.backgroundColor,
      }));

      const allocateGrade = createIdAllocator();
      const grades = data.grades
        .map((g) => {
          const value = this.formatGradeValue(g.value);
          const outOf = scaleOf(g.outOf, g.defaultOutOf);
          const date = g.date.toISOString();
          if (!subjectIds.has(g.subject.id)) {
            // Matière sans moyenne publiée : la lister quand même, sinon ses notes seraient invisibles
            subjectsAverages.push({
              subject: g.subject.name,
              subjectId: subjectId(g.subject),
              outOf: 20,
              backgroundColor: '',
            });
          }
          return {
            id: allocateGrade(
              `g:${toDateKey(g.date)}:${hashKey(g.subject.name, value.label, outOf, g.coefficient, g.comment)}`
            ),
            subject: g.subject.name,
            subjectId: subjectId(g.subject),
            value,
            outOf,
            date,
            average: gradePoints(g.average),
            max: gradePoints(g.max),
            min: gradePoints(g.min),
            coefficient: g.coefficient,
            comment: g.comment || '',
            commentaireSurNote: g.commentaireSurNote || undefined,
            isBonus: Boolean(g.isBonus),
            isOptional: Boolean(g.isOptional),
            isOutOf20: Boolean(g.isOutOf20),
            subjectFile: g.subjectFile ? this.mapAttachment(g.subjectFile) : undefined,
            correctionFile: g.correctionFile ? this.mapAttachment(g.correctionFile) : undefined,
          };
        })
        .sort((a, b) => byDateDesc(a.date, b.date));

      const overview: GradesOverviewDTO = {
        periodId: this.periodId(period),
        periodName: period.name,
        overallAverage: gradePoints(data.overallAverage),
        classAverage: gradePoints(data.classAverage),
        subjectsAverages,
        grades,
      };
      void this.persist(session, (snap) => {
        snap.grades[overview.periodId] = overview;
      });
      return overview;
    });
  }

  public getAttendance(periodId?: string): Promise<AttendanceDTO> {
    return this.withSession(async (session) => {
      const period = this.findPeriod(session, TabLocation.Notebook, periodId);
      const attendance: AttendanceDTO = {
        periodId: period ? this.periodId(period) : '',
        periodName: period?.name ?? 'Période',
        absences: [],
        delays: [],
        punishments: [],
        observations: [],
      };
      if (!period) return attendance;

      const data = await notebook(session, period);
      attendance.absences = data.absences
        .map((a) => ({
          id: a.id,
          startDate: a.startDate.toISOString(),
          endDate: a.endDate.toISOString(),
          justified: a.justified,
          daysMissed: a.daysMissed,
          hoursMissed: a.hoursMissed || 0,
          minutesMissed: a.minutesMissed || 0,
          reason: a.reason || undefined,
          administrativelyFixed: a.administrativelyFixed,
        }))
        .sort((a, b) => byDateDesc(a.startDate, b.startDate));
      attendance.delays = data.delays
        .map((d) => ({
          id: d.id,
          date: d.date.toISOString(),
          minutes: d.minutes || 0,
          justified: d.justified,
          reason: d.reason || undefined,
          justification: d.justification || undefined,
        }))
        .sort((a, b) => byDateDesc(a.date, b.date));
      attendance.punishments = data.punishments
        .map((p) => ({
          id: p.id,
          title: p.title,
          reasons: p.reasons ?? [],
          dateGiven: p.dateGiven.toISOString(),
          durationMinutes: p.durationMinutes || 0,
          giver: p.giver,
          workToDo: p.workToDo,
          circumstances: p.circumstances,
          exclusion: p.exclusion,
        }))
        .sort((a, b) => byDateDesc(a.dateGiven, b.dateGiven));
      attendance.observations = data.observations
        .map((o) => ({
          id: o.id,
          date: o.date.toISOString(),
          name: o.name,
          kind: o.kind,
          subject: o.subject?.name,
          reason: o.reason || undefined,
        }))
        .sort((a, b) => byDateDesc(a.date, b.date));

      void this.persist(session, (snap) => {
        snap.attendance[attendance.periodId] = attendance;
      });
      return attendance;
    });
  }

  /* ------------------------------------------------------------------ */
  /* Informations et sondages                                            */
  /* ------------------------------------------------------------------ */

  private mapQuestion(newsId: string, q: NewsQuestion, index: number): NewsQuestionDTO {
    return {
      id: `${newsId}:q${index}`,
      position: q.position,
      kind: q.kind,
      title: q.title || q.fullTitle || '',
      fullTitle: q.fullTitle || q.title || '',
      content: q.content || '',
      attachments: (q.attachments ?? []).map(this.mapAttachment),
      choices: (q.choices ?? []).map((c) => ({
        value: c.value,
        position: c.position,
        isTextInput: c.isTextInput,
      })),
      shouldAnswer: q.shouldAnswer,
      answered: q.answered,
      maximumChoices: q.maximumChoices,
      shouldRespectMaximumChoices: q.shouldRespectMaximumChoices,
      maximumLength: q.maximumLength,
      selectedAnswers: q.selectedAnswers,
      textInputAnswer: q.textInputAnswer,
    };
  }

  private mapNews(id: string, item: NewsRaw): NewsItemDTO {
    const common = {
      id,
      author: item.author || 'Établissement',
      creationDate: item.creationDate.toISOString(),
      startDate: item.startDate?.toISOString(),
      endDate: item.endDate?.toISOString(),
      read: item.read,
      needsDetail: Boolean(item.__needsDetail),
    };
    if (item.is === 'information') {
      return {
        ...common,
        is: 'information',
        title: item.title || 'Information',
        category: item.category?.name || 'Information',
        content: item.content || '',
        attachments: (item.attachments ?? []).map(this.mapAttachment),
        needToAcknowledge: item.needToAcknowledge,
        acknowledged: item.acknowledged,
      };
    }
    const questions = item.questions ?? [];
    return {
      ...common,
      is: 'survey',
      title: item.title || 'Sondage',
      category: item.category?.name || 'Sondage',
      content: '',
      attachments: questions.flatMap((q) => (q.attachments ?? []).map(this.mapAttachment)),
      isAnonymous: item.isAnonymous,
      questions: questions.map((q, index) => this.mapQuestion(id, q, index)),
    };
  }

  private async loadNews(session: SessionHandle): Promise<NewsItemDTO[]> {
    const data = (await news(session)) as WithMessagingFlag<Awaited<ReturnType<typeof news>>>;
    this.newsDisabled = Boolean(data.messagerieDesactivee);

    const refs = this.refsOf(session);
    const detailed = new Map(
      [...refs.news.values()].filter((n) => !n.__needsDetail).map((n) => [n.id, n])
    );
    const cached = new Map((await this.loadCache())?.news.map((n) => [n.id, n]) ?? []);
    const allocate = createIdAllocator();
    const next = new Map<string, NewsRaw>();

    const items = (data.items as NewsRaw[]).map((fresh): NewsItemDTO => {
      const id = allocate(
        `n:${hashKey(fresh.is, fresh.title, fresh.author, fresh.creationDate.toISOString())}`
      );
      // La liste ne contient qu'un résumé : garder le détail déjà chargé pendant cette session
      const known = fresh.__needsDetail ? detailed.get(fresh.id) : undefined;
      if (known) known.read = known.read || fresh.read;
      const raw = known ?? fresh;
      next.set(id, raw);

      const dto = this.mapNews(id, raw);
      const previous = dto.needsDetail ? cached.get(id) : undefined;
      if (!previous || !hasDetail(previous)) return dto;
      // Texte d'une session précédente : lisible tout de suite, rechargé à l'ouverture
      // (ses pièces jointes, liées à l'ancienne session, ne s'ouvriraient plus)
      return {
        ...dto,
        content: previous.content,
        questions: previous.questions,
        needToAcknowledge: previous.needToAcknowledge,
        acknowledged: previous.acknowledged,
      };
    });
    refs.news = next;
    items.sort((a, b) => byDateDesc(a.creationDate, b.creationDate));

    // Droit à la déconnexion : PRONOTE masque la liste, on garde la dernière connue
    if (items.length === 0 && this.newsDisabled && cached.size > 0) return [...cached.values()];

    void this.persist(session, (snap) => {
      snap.news = items;
    });
    return items;
  }

  public getNews(): Promise<NewsItemDTO[]> {
    return this.withSession(async (session) =>
      session.user.authorizations.tabs.includes(TabLocation.News) ? this.loadNews(session) : []
    );
  }

  /** Retrouve une information par son identifiant stable, avec son contenu complet. */
  private async requireNews(session: SessionHandle, id: string): Promise<NewsRaw> {
    const refs = this.refsOf(session);
    if (!refs.news.has(id)) await this.loadNews(session);
    const raw = refs.news.get(id);
    if (!raw) {
      throw new PronoteError("Cette information n'est plus disponible sur PRONOTE.", 'not-found');
    }
    if (!raw.__needsDetail || !raw.__fetchDetail) return raw;
    const full = (await raw.__fetchDetail()) as NewsRaw;
    full.read = full.read || raw.read;
    refs.news.set(id, full);
    return full;
  }

  private rememberNews(session: SessionHandle, id: string, raw: NewsRaw): NewsItemDTO {
    const dto = this.mapNews(id, raw);
    void this.persist(session, (snap) => {
      snap.news = snap.news.map((n) => (n.id === id ? dto : n));
    }, false);
    return dto;
  }

  public async getNewsDetail(id: string): Promise<NewsItemDTO | null> {
    try {
      return await this.withSession(async (session) =>
        this.rememberNews(session, id, await this.requireNews(session, id))
      );
    } catch (err) {
      const cached = (await this.loadCache())?.news.find((n) => n.id === id);
      if (cached && hasDetail(cached)) return cached;
      throw err;
    }
  }

  public markNewsRead(id: string): Promise<boolean> {
    return this.withSession(async (session) => {
      const refs = this.refsOf(session);
      if (!refs.news.has(id)) await this.loadNews(session);
      const raw = refs.news.get(id);
      if (!raw) return false;
      await newsRead(session, raw, true);
      return true;
    });
  }

  /** Applique une réponse, et l'annule localement si PRONOTE ne l'a pas reçue. */
  private async submitAnswers(questions: NewsQuestion[], send: () => Promise<void>): Promise<void> {
    const before = questions.map((q) => ({
      selectedAnswers: q.selectedAnswers,
      textInputAnswer: q.textInputAnswer,
      answered: q.answered,
      answerDate: q.answerDate,
    }));
    try {
      await send();
    } catch (err) {
      questions.forEach((q, i) => Object.assign(q, before[i]));
      throw err;
    }
  }

  public acknowledgeNews(id: string): Promise<boolean> {
    return this.withSession(async (session) => {
      const raw = await this.requireNews(session, id);
      if (raw.is !== 'information') return false;
      await this.submitAnswers([raw.question], () => newsInformationAcknowledge(session, raw, true));
      this.rememberNews(session, id, raw);
      return true;
    });
  }

  public answerSurvey(id: string, answers: SurveyAnswer[]): Promise<boolean> {
    return this.withSession(async (session) => {
      const raw = await this.requireNews(session, id);
      if (raw.is !== 'survey') return false;
      await this.submitAnswers(raw.questions, async () => {
        for (const answer of answers) {
          const question = raw.questions.find((_, i) => `${id}:q${i}` === answer.questionId);
          if (!question) continue;
          // Les blocs de texte (autres `kind`) n'attendent pas de réponse
          if (question.kind === TEXT_QUESTION) {
            const text = answer.textInputAnswer?.trim();
            if (text) newsQuestionLocalMutate(question, text);
          } else if (CHOICE_QUESTIONS.has(question.kind) && answer.selectedAnswers?.length) {
            newsQuestionLocalMutate(question, answer.selectedAnswers, answer.textInputAnswer);
          }
        }
        await newsSurveySend(session, raw, true);
      });
      this.rememberNews(session, id, raw);
      return true;
    });
  }

  /* ------------------------------------------------------------------ */
  /* Discussions                                                         */
  /* ------------------------------------------------------------------ */

  private async loadDiscussions(session: SessionHandle): Promise<DiscussionSummaryDTO[]> {
    const data = (await discussions(session)) as WithMessagingFlag<
      Awaited<ReturnType<typeof discussions>>
    >;
    this.discussionsDisabled = Boolean(data.messagerieDesactivee);

    const keyOf = (d: Discussion) => hashKey(d.subject, d.creator || d.recipientName);
    const occurrences = new Map<string, number>();
    for (const d of data.items) occurrences.set(keyOf(d), (occurrences.get(keyOf(d)) ?? 0) + 1);

    const next = new Map<string, Discussion>();
    const items = data.items.map((d): DiscussionSummaryDTO => {
      // Deux fils au même objet et au même auteur : l'identifiant ne vaut alors que pour cette session.
      // Mieux vaut « discussion introuvable » qu'une réponse envoyée dans le mauvais fil.
      const key = keyOf(d);
      const id = occurrences.get(key) === 1 ? `d:${key}` : `d:${key}:${hashKey(d.participantsMessageID)}`;
      next.set(id, d);
      return {
        id,
        subject: d.subject || '(Sans objet)',
        creator: d.creator || d.recipientName || 'Inconnu',
        recipientName: d.recipientName,
        date: d.date.toISOString(),
        numberOfMessages: d.numberOfMessages,
        numberOfMessagesUnread: d.numberOfMessagesUnread,
        closed: d.closed,
      };
    });
    this.refsOf(session).discussions = next;
    items.sort((a, b) => byDateDesc(a.date, b.date));

    if (items.length === 0 && this.discussionsDisabled) {
      const cached = (await this.loadCache())?.discussions;
      if (cached?.length) return cached;
    }
    void this.persist(session, (snap) => {
      snap.discussions = items;
    });
    return items;
  }

  public getDiscussions(): Promise<DiscussionSummaryDTO[]> {
    return this.withSession(async (session) =>
      session.user.authorizations.canReadDiscussions ? this.loadDiscussions(session) : []
    );
  }

  private async openDiscussion(
    session: SessionHandle,
    id: string,
    markAsRead: boolean
  ): Promise<Discussion> {
    const refs = this.refsOf(session);
    if (!refs.discussions.has(id)) await this.loadDiscussions(session);
    const discussion = refs.discussions.get(id);
    if (!discussion) {
      throw new PronoteError(
        "Cette discussion n'est plus disponible. Actualise la liste et rouvre-la.",
        'not-found'
      );
    }
    await discussionMessages(session, discussion, markAsRead);
    return discussion;
  }

  public getDiscussionMessages(id: string): Promise<DiscussionThreadDTO> {
    return this.withSession(async (session) => {
      const discussion = await this.openDiscussion(session, id, true);
      const thread = discussion.messages!;
      void this.persist(session, (snap) => {
        snap.discussions = snap.discussions.map((d) =>
          d.id === id ? { ...d, numberOfMessagesUnread: 0 } : d
        );
      }, false);
      return {
        id,
        canReply:
          !discussion.closed &&
          thread.sendAction !== undefined &&
          session.user.authorizations.canDiscuss,
        messages: [...thread.sents]
          .sort((a, b) => a.creationDate.getTime() - b.creationDate.getTime())
          .map((m) => ({
            id: m.id,
            content: (m as MessageRaw).isHTML ? m.content : plainTextToHtml(m.content),
            creationDate: m.creationDate.toISOString(),
            authorName: m.author ? m.author.name : session.userResource.name || 'Moi',
            isSelf: !m.author,
            files: (m.files ?? []).map(this.mapAttachment),
          })),
      };
    });
  }

  public async sendDiscussionReply(id: string, content: string, retry = true): Promise<boolean> {
    const text = content.trim();
    if (!text) return false;
    const ownMessages = (d: Discussion) => d.messages?.sents.filter((m) => !m.author).length ?? 0;

    // Recharger le fil d'abord : ranime une session expirée et fournit le bon point de réponse.
    // L'envoi lui-même n'est jamais rejoué automatiquement, pour ne pas poster deux fois.
    const { session, discussion } = await this.withSession(async (s) => ({
      session: s,
      discussion: await this.openDiscussion(s, id, false),
    }));
    if (discussion.messages?.sendAction === undefined) {
      throw new PronoteError("Tu ne peux pas répondre dans cette discussion.", 'unavailable');
    }

    const before = ownMessages(discussion);
    const isHtml = session.user.authorizations.hasAdvancedDiscussionEditor;
    try {
      await discussionSendMessage(session, discussion, isHtml ? plainTextToHtml(text) : text, false);
      return true;
    } catch (err) {
      // La bibliothèque recharge le fil après l'envoi : une coupure à cet instant n'est pas un échec
      const delivered = await this.withSession((s) => this.openDiscussion(s, id, false)).then(
        (d) => ownMessages(d) > before,
        () => null
      );
      if (delivered) return true;
      if (delivered === false) {
        // Non reçu, c'est vérifié : on peut le renvoyer sans risque de doublon
        if (retry && isSessionLost(err)) return this.sendDiscussionReply(id, content, false);
        throw this.toPronoteError(err);
      }
      throw new PronoteError(
        "L'envoi n'a pas pu être confirmé. Vérifie la conversation avant de renvoyer ton message.",
        'offline'
      );
    }
  }

  /* ------------------------------------------------------------------ */
  /* Cantine                                                             */
  /* ------------------------------------------------------------------ */

  private mapMeal(meal?: Meal): MealDTO | undefined {
    if (!meal) return undefined;
    const dishes = (list?: ReadonlyArray<Food>): MenuFoodDTO[] =>
      (list ?? []).map((f) => ({
        name: f.name,
        allergens: f.allergens.map((a) => ({ name: a.name, color: a.color })),
        labels: f.labels.map((l) => ({ name: l.name, color: l.color })),
      }));
    return {
      entry: dishes(meal.entry),
      main: dishes(meal.main),
      side: dishes(meal.side),
      fromage: dishes(meal.fromage),
      dessert: dishes(meal.dessert),
      drink: dishes(meal.drink),
    };
  }

  public getMenus(dateISO?: string): Promise<MenuDayDTO[]> {
    const monday = getMondayOfWeek(dateISO ? new Date(dateISO) : new Date());
    const weekKey = getWeekKey(monday);
    return this.withSession(async (session) => {
      if (!session.user.authorizations.tabs.includes(TabLocation.Menus)) return [];
      // PRONOTE renvoie 7 jours à partir de la date demandée, pas la semaine qui la contient
      const week = await menus(session, monday);
      const days = week.days
        .filter((day) => getWeekKey(day.date) === weekKey)
        .map((day) => ({
          date: day.date.toISOString(),
          lunch: this.mapMeal(day.lunch),
          dinner: this.mapMeal(day.dinner),
        }))
        .sort((a, b) => byDateAsc(a.date, b.date));

      // Ne garder hors ligne que la semaine utile (celle en cours, ou la suivante le week-end)
      const now = new Date();
      if (weekKey === getWeekKey(now) || weekKey === getWeekKey(addDays(now, 2))) {
        void this.persist(session, (snap) => {
          snap.menus = days;
          snap.menusWeek = weekKey;
        });
      }
      return days;
    });
  }
}
