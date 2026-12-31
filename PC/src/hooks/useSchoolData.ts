/**
 * État scolaire de l'application, partagé par PC, Web et Android : démarrage instantané depuis le
 * cache, synchronisation, mode hors ligne, navigation par semaine et période, notifications.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addDays, defaultHomeworkRange, getWeekKey, startOfDay, toDateKey } from '@shared/dates';
import { isStableId } from '@shared/stable-id';
import type {
  AttendanceDTO,
  AuthResult,
  DiscussionSummaryDTO,
  GradesOverviewDTO,
  HomeworkDTO,
  MenuDayDTO,
  NewsItemDTO,
  OfflineCacheSnapshot,
  PeriodDTO,
  SchoolDataSource,
  SecurityChallengeDTO,
  StudentProfile,
  TimetableItemDTO,
  TimetableResponse,
} from '@shared/types';
import { evaluateDayAutoAdvance, getInitialSchoolDate } from '../utils/schoolTime';

export interface LoginNotice {
  error?: string;
  challenge?: SecurityChallengeDTO;
}

interface Options {
  /** Actualisation automatique, en minutes (0 = jamais). */
  refreshIntervalMinutes: number;
  onNotify?: (title: string, body: string) => void;
}

type Keyed<T> = Record<string, T>;

const STALE_AFTER_MS = 5 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

const messageOf = (err: unknown): string =>
  err instanceof Error && err.message ? err.message : 'Une erreur est survenue. Réessaie.';

const defaultPeriodId = (periods: PeriodDTO[]): string =>
  (periods.find((p) => p.isDefault) ?? periods[0])?.id ?? '';

const keepPeriod = (id: string, periods: PeriodDTO[]): string =>
  periods.some((p) => p.id === id) ? id : defaultPeriodId(periods);

const without = <T>(record: Keyed<T>, key: string): Keyed<T> => {
  if (!(key in record)) return record;
  const { [key]: _removed, ...rest } = record;
  return rest;
};

/** Cours utiles à l'accueil : semaine en cours et suivante, quelle que soit la semaine consultée. */
function homeItemsOf(weeks: Keyed<TimetableResponse>, now: Date): TimetableItemDTO[] {
  return [now, addDays(now, 7)].flatMap((d) => weeks[getWeekKey(d)]?.items ?? []);
}

function hasRemainingLesson(weeks: Keyed<TimetableResponse>, now: Date): boolean {
  const items = weeks[getWeekKey(now)]?.items ?? [];
  return items.some((i) => !i.canceled && new Date(i.endDate).getTime() > now.getTime());
}

function describeLesson(item: TimetableItemDTO): string {
  const start = new Date(item.startDate);
  const day = start.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const time = start.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  return `${item.title}, ${day} à ${time}${item.status ? ` : ${item.status}` : ''}`;
}

export function useSchoolData(source: SchoolDataSource, options: Options) {
  const { refreshIntervalMinutes } = options;

  const [status, setStatus] = useState<'booting' | 'signed-out' | 'ready'>('booting');
  const [loginNotice, setLoginNotice] = useState<LoginNotice | null>(null);
  const [profile, setProfile] = useState<StudentProfile | null>(null);

  const [refreshing, setRefreshing] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [offlineReason, setOfflineReason] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [pending, setPending] = useState<Keyed<number>>({});
  const [errors, setErrors] = useState<Keyed<string>>({});
  const [actionError, setActionError] = useState<string | null>(null);

  // Données rangées par semaine ou par période : une réponse en retard ne peut pas écraser l'affichage
  const [weeks, setWeeks] = useState<Keyed<TimetableResponse>>({});
  const [gradesByPeriod, setGradesByPeriod] = useState<Keyed<GradesOverviewDTO>>({});
  const [attendanceByPeriod, setAttendanceByPeriod] = useState<Keyed<AttendanceDTO>>({});
  const [menusByWeek, setMenusByWeek] = useState<Keyed<MenuDayDTO[]>>({});
  const [homework, setHomework] = useState<HomeworkDTO[]>([]);
  const [news, setNews] = useState<NewsItemDTO[]>([]);
  const [discussions, setDiscussions] = useState<DiscussionSummaryDTO[]>([]);
  const [messagingDisabled, setMessagingDisabled] = useState(false);

  const [timetableDate, setTimetableDate] = useState(() => getInitialSchoolDate());
  const [autoAdvanceNote, setAutoAdvanceNote] = useState<string | null>(null);
  const [gradePeriodId, setGradePeriodId] = useState('');
  const [attendancePeriodId, setAttendancePeriodId] = useState('');
  const [menusDate, setMenusDate] = useState(() => getInitialSchoolDate());
  const [today, setToday] = useState(() => toDateKey(new Date()));

  /** Change à chaque compte : les réponses de l'ancien compte sont ignorées. */
  const epoch = useRef(0);
  const booted = useRef(false);
  const refreshTask = useRef<Promise<void> | null>(null);
  const lastAttempt = useRef(0);
  const lastFailure = useRef<string | undefined>(undefined);
  /** L'élève a choisi une date lui-même : ne plus la changer à sa place aujourd'hui. */
  const datePicked = useRef(false);
  const pendingToggles = useRef(new Map<string, boolean>());
  const readNews = useRef(new Set<string>());
  const seen = useRef({
    grades: null as Set<string> | null,
    canceled: new Set<string>(),
    weeks: new Set<string>(),
  });

  const live = useRef({ profile, weeks, timetableDate, gradePeriodId, attendancePeriodId, menusDate, isOffline, today });
  live.current = { profile, weeks, timetableDate, gradePeriodId, attendancePeriodId, menusDate, isOffline, today };
  const notifyRef = useRef(options.onNotify);
  notifyRef.current = options.onNotify;

  /* ---------------- Chargement générique ---------------- */

  /** @returns la valeur, ou `undefined` en cas d'échec (l'erreur est rangée sous `key`). */
  const load = useCallback(
    async <T>(
      key: string,
      request: () => Promise<T>,
      apply: (value: T) => void,
      spinner = false
    ): Promise<T | undefined> => {
      const at = epoch.current;
      const count = (delta: number) =>
        setPending((p) => ({ ...p, [key]: Math.max(0, (p[key] ?? 0) + delta) }));
      if (spinner) count(1);
      try {
        const value = await request();
        if (at !== epoch.current) return undefined;
        apply(value);
        setErrors((e) => without(e, key));
        return value;
      } catch (err) {
        lastFailure.current = messageOf(err);
        if (at === epoch.current) setErrors((e) => ({ ...e, [key]: messageOf(err) }));
        return undefined;
      } finally {
        if (spinner) count(-1);
      }
    },
    []
  );

  const loadWeek = useCallback(
    (date: Date, spinner = false) => {
      const key = getWeekKey(date);
      return load(
        `timetable:${key}`,
        () => source.getTimetable(date.toISOString()),
        (week) => {
          live.current.weeks = { ...live.current.weeks, [key]: week };
          setWeeks((prev) => ({ ...prev, [key]: week }));
        },
        spinner
      );
    },
    [load, source]
  );

  const loadGrades = useCallback(
    (periodId: string, spinner = false) =>
      load(
        `grades:${periodId}`,
        () => source.getGrades(periodId || undefined),
        (data) => setGradesByPeriod((prev) => ({ ...prev, [periodId]: data })),
        spinner
      ),
    [load, source]
  );

  const loadAttendance = useCallback(
    (periodId: string, spinner = false) =>
      load(
        `attendance:${periodId}`,
        () => source.getAttendance(periodId || undefined),
        (data) => setAttendanceByPeriod((prev) => ({ ...prev, [periodId]: data })),
        spinner
      ),
    [load, source]
  );

  const loadMenus = useCallback(
    (date: Date, spinner = false) => {
      const key = getWeekKey(date);
      return load(
        `menus:${key}`,
        () => source.getMenus(date.toISOString()),
        (days) => setMenusByWeek((prev) => ({ ...prev, [key]: days })),
        spinner
      );
    },
    [load, source]
  );

  const loadHomework = useCallback(() => {
    const { from, to } = defaultHomeworkRange();
    return load(
      'homework',
      () => source.getHomework(from.toISOString(), to.toISOString()),
      (list) =>
        // Une case cochée pendant le chargement ne doit pas se décocher toute seule
        setHomework(
          list.map((h) =>
            pendingToggles.current.has(h.id) ? { ...h, done: pendingToggles.current.get(h.id)! } : h
          )
        )
    );
  }, [load, source]);

  const loadNews = useCallback(
    () =>
      load(
        'news',
        () => source.getNews(),
        (list) => setNews(list.map((n) => (readNews.current.has(n.id) ? { ...n, read: true } : n)))
      ),
    [load, source]
  );

  const loadDiscussions = useCallback(
    () => load('discussions', () => source.getDiscussions(), setDiscussions),
    [load, source]
  );

  /* ---------------- Notifications ---------------- */

  const announceGrades = useCallback((data: GradesOverviewDTO) => {
    const known = seen.current.grades;
    const fresh = known ? data.grades.filter((g) => !known.has(g.id)) : [];
    seen.current.grades = new Set([...(known ?? []), ...data.grades.map((g) => g.id)]);
    if (fresh.length > 3) {
      const subjects = [...new Set(fresh.map((g) => g.subject))].join(', ');
      notifyRef.current?.(`${fresh.length} nouvelles notes`, subjects);
      return;
    }
    for (const g of fresh) {
      const score = g.value.kind === 0 ? `${g.value.label}/${g.outOf}` : g.value.label;
      notifyRef.current?.(`Nouvelle note en ${g.subject}`, g.comment ? `${score} · ${g.comment}` : score);
    }
  }, []);

  /** Uniquement pour la semaine en cours et la suivante, jamais pour une semaine simplement consultée. */
  const announceCanceled = useCallback((date: Date, week: TimetableResponse) => {
    const key = getWeekKey(date);
    const isKnownWeek = seen.current.weeks.has(key);
    seen.current.weeks.add(key);
    for (const item of week.items) {
      if (!item.canceled || seen.current.canceled.has(item.id)) continue;
      seen.current.canceled.add(item.id);
      if (isKnownWeek && new Date(item.endDate).getTime() > Date.now()) {
        notifyRef.current?.('Cours annulé', describeLesson(item));
      }
    }
  }, []);

  /* ---------------- Compte ---------------- */

  const adoptProfile = useCallback((next: StudentProfile) => {
    const ids = {
      gradePeriodId: keepPeriod(live.current.gradePeriodId, next.gradePeriods),
      attendancePeriodId: keepPeriod(live.current.attendancePeriodId, next.attendancePeriods),
    };
    Object.assign(live.current, ids, { profile: next });
    setProfile(next);
    setGradePeriodId(ids.gradePeriodId);
    setAttendancePeriodId(ids.attendancePeriodId);
  }, []);

  const resetData = useCallback(() => {
    epoch.current++;
    refreshTask.current = null;
    lastAttempt.current = 0;
    datePicked.current = false;
    pendingToggles.current.clear();
    readNews.current.clear();
    seen.current = { grades: null, canceled: new Set(), weeks: new Set() };
    live.current.weeks = {};
    setRefreshing(false);
    setIsOffline(false);
    setOfflineReason(null);
    setLastSyncedAt(null);
    setPending({});
    setErrors({});
    setActionError(null);
    setWeeks({});
    setGradesByPeriod({});
    setAttendanceByPeriod({});
    setMenusByWeek({});
    setHomework([]);
    setNews([]);
    setDiscussions([]);
    setMessagingDisabled(false);
    setTimetableDate(getInitialSchoolDate());
    setMenusDate(getInitialSchoolDate());
    setAutoAdvanceNote(null);
  }, []);

  const showLogin = useCallback(
    (notice: LoginNotice | null) => {
      resetData();
      setProfile(null);
      setLoginNotice(notice);
      setStatus('signed-out');
    },
    [resetData]
  );

  const goOffline = useCallback(
    (res: Pick<AuthResult, 'error' | 'invalidCredentials' | 'challenge'>) => {
      if (res.invalidCredentials || res.challenge) {
        showLogin({ error: res.challenge ? undefined : res.error, challenge: res.challenge });
        return;
      }
      setIsOffline(true);
      setOfflineReason(res.error ?? null);
    },
    [showLogin]
  );

  const applyAutoAdvance = useCallback((items: TimetableItemDTO[]) => {
    const now = new Date();
    const advance = evaluateDayAutoAdvance(items, now);
    if (!datePicked.current) {
      setTimetableDate((current) => {
        const target = advance.shouldAdvance ? advance.targetDate : startOfDay(now);
        return current.getTime() === target.getTime() ? current : target;
      });
      setAutoAdvanceNote(advance.label);
    }
  }, []);

  /* ---------------- Synchronisation ---------------- */

  const refreshTimetable = useCallback(async (): Promise<boolean> => {
    const now = new Date();
    const home = now.getDay() === 0 ? getInitialSchoolDate(now) : now;
    const loaded = new Set([getWeekKey(home)]);
    const current = await loadWeek(home);
    if (current) announceCanceled(home, current);
    let ok = current !== undefined;

    // Plus aucun cours cette semaine : l'accueil montre la suivante
    const nextWeek = addDays(now, 7);
    if (!hasRemainingLesson(live.current.weeks, now) && !loaded.has(getWeekKey(nextWeek))) {
      loaded.add(getWeekKey(nextWeek));
      const next = await loadWeek(nextWeek);
      if (next) announceCanceled(nextWeek, next);
      ok = ok || next !== undefined;
    }
    applyAutoAdvance(homeItemsOf(live.current.weeks, now));

    const shown = live.current.timetableDate;
    if (!loaded.has(getWeekKey(shown))) ok = (await loadWeek(shown)) !== undefined || ok;
    return ok;
  }, [announceCanceled, applyAutoAdvance, loadWeek]);

  const refreshGrades = useCallback(async (): Promise<boolean> => {
    const main = defaultPeriodId(live.current.profile?.gradePeriods ?? []);
    const data = await loadGrades(main);
    if (data) announceGrades(data);
    const shown = live.current.gradePeriodId;
    if (shown !== main) await loadGrades(shown);
    return data !== undefined;
  }, [announceGrades, loadGrades]);

  const runRefresh = useCallback(async (): Promise<void> => {
    const at = epoch.current;
    lastAttempt.current = Date.now();
    setRefreshing(true);
    try {
      const auth = await source
        .reconnect()
        .catch((err): AuthResult => ({ ok: false, error: messageOf(err) }));
      if (at !== epoch.current) return;
      if (!auth.ok) {
        goOffline(auth);
        return;
      }
      if (auth.profile) adoptProfile(auth.profile);

      const tabs = live.current.profile!.availableTabs;
      const succeeded = (value: unknown) => value !== undefined;
      // D'abord ce que montre l'accueil : PRONOTE traite les demandes une par une
      const results = await Promise.all([
        tabs.timetable && refreshTimetable(),
        tabs.homework && loadHomework().then(succeeded),
        tabs.grades && refreshGrades(),
      ]);
      results.push(
        ...(await Promise.all([
          tabs.news && loadNews().then(succeeded),
          tabs.discussions && loadDiscussions().then(succeeded),
          tabs.attendance && loadAttendance(live.current.attendancePeriodId).then(succeeded),
          tabs.menus && loadMenus(live.current.menusDate).then(succeeded),
        ]))
      );
      if (at !== epoch.current) return;

      const attempted = Object.values(tabs).filter(Boolean).length;
      if (attempted > 0 && !results.some(Boolean)) {
        // Tout a échoué : simple coupure, ou session refusée ? `reconnect` le sait.
        const again = await source.reconnect().catch(() => ({ ok: false }) as AuthResult);
        if (at === epoch.current) goOffline(again.ok ? { error: lastFailure.current } : again);
        return;
      }
      setIsOffline(false);
      setOfflineReason(null);
      setLastSyncedAt(new Date().toISOString());
      setMessagingDisabled(await source.getMessagingDisabled().catch(() => false));
    } finally {
      if (at === epoch.current) setRefreshing(false);
    }
  }, [
    adoptProfile, goOffline, loadAttendance, loadDiscussions, loadHomework, loadMenus, loadNews,
    refreshGrades, refreshTimetable, source,
  ]);

  /** Une seule synchronisation à la fois : un second appel attend la première. */
  const refresh = useCallback((): Promise<void> => {
    if (!refreshTask.current) {
      const task = runRefresh().finally(() => {
        if (refreshTask.current === task) refreshTask.current = null;
      });
      refreshTask.current = task;
    }
    return refreshTask.current;
  }, [runRefresh]);

  const hydrate = useCallback(
    (snapshot: OfflineCacheSnapshot) => {
      adoptProfile(snapshot.profile);
      live.current.weeks = snapshot.timetables ?? {};
      setWeeks(live.current.weeks);
      setGradesByPeriod(snapshot.grades ?? {});
      setAttendanceByPeriod(snapshot.attendance ?? {});
      setHomework(snapshot.homework ?? []);
      setNews(snapshot.news ?? []);
      setDiscussions(snapshot.discussions ?? []);
      setMenusByWeek(snapshot.menusWeek ? { [snapshot.menusWeek]: snapshot.menus } : {});
      setLastSyncedAt(snapshot.lastSyncedAt || null);

      // Point de départ des notifications (un cache d'avant la v1.4.0 n'est pas comparable)
      const grades = Object.values(snapshot.grades ?? {}).flatMap((o) => o.grades.map((g) => g.id));
      if (grades.length > 0 && grades.every((id) => isStableId(id, 'g'))) {
        seen.current.grades = new Set(grades);
      }
      for (const [key, week] of Object.entries(snapshot.timetables ?? {})) {
        if (!week.items.every((i) => isStableId(i.id, 'l'))) continue;
        seen.current.weeks.add(key);
        for (const i of week.items) if (i.canceled) seen.current.canceled.add(i.id);
      }
      applyAutoAdvance(homeItemsOf(live.current.weeks, new Date()));
    },
    [adoptProfile, applyAutoAdvance]
  );

  // Démarrage : afficher tout de suite les dernières données, se connecter en arrière-plan
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    void (async () => {
      const at = epoch.current;
      const snapshot = await source.getOfflineSnapshot().catch(() => null);
      if (at !== epoch.current) return;
      if (snapshot) {
        hydrate(snapshot);
        setRefreshing(true);
        setStatus('ready');
      }

      const res = await source
        .restoreSession()
        .catch((err): AuthResult => ({ ok: false, error: messageOf(err) }));
      if (at !== epoch.current) return;
      if (res.ok && res.profile) {
        adoptProfile(res.profile);
        setStatus('ready');
        if (!res.offline) return void refresh();
        setRefreshing(false);
        goOffline({ error: res.error });
      } else if (snapshot) {
        setRefreshing(false);
        goOffline(res);
      } else {
        showLogin(res.error || res.challenge ? { error: res.error, challenge: res.challenge } : null);
      }
    })();
  }, [adoptProfile, goOffline, hydrate, refresh, showLogin, source]);

  const signIn = useCallback(
    (next: StudentProfile) => {
      resetData();
      setLoginNotice(null);
      adoptProfile(next);
      setStatus('ready');
      void refresh();
    },
    [adoptProfile, refresh, resetData]
  );

  const signOut = useCallback(async () => {
    showLogin(null);
    await source.logout().catch(() => {});
  }, [showLogin, source]);

  /* ---------------- Actualisation automatique ---------------- */

  const ready = status === 'ready';

  useEffect(() => {
    if (!ready || refreshIntervalMinutes <= 0) return;
    const id = setInterval(() => {
      if (navigator.onLine !== false) void refresh();
    }, refreshIntervalMinutes * MINUTE_MS);
    return () => clearInterval(id);
  }, [ready, refresh, refreshIntervalMinutes]);

  useEffect(() => {
    if (!ready) return;
    const onOnline = () => void refresh();
    const onOffline = () => setIsOffline(true);
    // Retour au premier plan : les données peuvent dater de plusieurs heures
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || navigator.onLine === false) return;
      const stale = refreshIntervalMinutes > 0 && Date.now() - lastAttempt.current > STALE_AFTER_MS;
      if (stale || live.current.isOffline) void refresh();
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [ready, refresh, refreshIntervalMinutes]);

  // Chaque minute : fin des cours → jour suivant ; minuit → nouvelle journée
  useEffect(() => {
    if (!ready) return;
    const id = setInterval(() => {
      const now = new Date();
      const day = toDateKey(now);
      if (day !== live.current.today) {
        datePicked.current = false;
        setToday(day);
        setMenusDate(getInitialSchoolDate(now));
        if (refreshIntervalMinutes > 0) void refresh();
      }
      applyAutoAdvance(homeItemsOf(live.current.weeks, now));
      const nextWeek = addDays(now, 7);
      const missing = !live.current.weeks[getWeekKey(nextWeek)];
      if (missing && !live.current.isOffline && !hasRemainingLesson(live.current.weeks, now)) {
        void loadWeek(nextWeek);
      }
    }, MINUTE_MS);
    return () => clearInterval(id);
  }, [applyAutoAdvance, loadWeek, ready, refresh, refreshIntervalMinutes]);

  /* ---------------- Actions de l'élève ---------------- */

  const selectTimetableDate = useCallback(
    (date: Date) => {
      datePicked.current = true;
      setAutoAdvanceNote(null);
      const sameWeek = getWeekKey(date) === getWeekKey(live.current.timetableDate);
      setTimetableDate(date);
      const known = live.current.weeks[getWeekKey(date)];
      if (known && (sameWeek || live.current.isOffline)) return;
      void loadWeek(date, !known);
    },
    [loadWeek]
  );

  const selectGradePeriod = useCallback(
    (id: string) => {
      setGradePeriodId(id);
      void loadGrades(id, true);
    },
    [loadGrades]
  );

  const selectAttendancePeriod = useCallback(
    (id: string) => {
      setAttendancePeriodId(id);
      void loadAttendance(id, true);
    },
    [loadAttendance]
  );

  const selectMenusDate = useCallback(
    (date: Date) => {
      setMenusDate(date);
      void loadMenus(date, true);
    },
    [loadMenus]
  );

  const toggleHomework = useCallback(
    async (id: string, done: boolean) => {
      if (live.current.isOffline) {
        setActionError('Tu es hors ligne : impossible de cocher un devoir pour le moment.');
        return;
      }
      const at = epoch.current;
      const apply = (value: boolean) =>
        setHomework((prev) => prev.map((h) => (h.id === id ? { ...h, done: value } : h)));
      pendingToggles.current.set(id, done);
      apply(done);
      try {
        await source.setHomeworkDone(id, done);
      } catch (err) {
        if (at !== epoch.current) return;
        apply(!done);
        setActionError(messageOf(err));
      } finally {
        pendingToggles.current.delete(id);
      }
    },
    [source]
  );

  const markNewsRead = useCallback(
    (id: string) => {
      readNews.current.add(id);
      setNews((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
      source.markNewsRead(id).catch(() => {});
    },
    [source]
  );

  const updateNewsItem = useCallback((updated: NewsItemDTO) => {
    const read = updated.read || readNews.current.has(updated.id);
    setNews((prev) => prev.map((n) => (n.id === updated.id ? { ...updated, read } : n)));
  }, []);

  const markDiscussionRead = useCallback((id: string) => {
    setDiscussions((prev) => prev.map((d) => (d.id === id ? { ...d, numberOfMessagesUnread: 0 } : d)));
  }, []);

  const refreshMessages = useCallback(async () => {
    const tabs = live.current.profile?.availableTabs;
    await Promise.all([tabs?.news && loadNews(), tabs?.discussions && loadDiscussions()]);
  }, [loadDiscussions, loadNews]);

  const dismissActionError = useCallback(() => setActionError(null), []);

  /* ---------------- Vues dérivées ---------------- */

  const homeItems = useMemo(() => homeItemsOf(weeks, new Date()), [weeks, today]);
  const undoneHomeworkCount = useMemo(() => {
    const start = startOfDay(new Date()).getTime();
    return homework.filter((h) => !h.done && new Date(h.deadline).getTime() >= start).length;
  }, [homework, today]);
  const unreadNewsCount = useMemo(() => news.filter((n) => !n.read).length, [news]);
  const unreadMessagesCount = useMemo(
    () => unreadNewsCount + discussions.reduce((sum, d) => sum + d.numberOfMessagesUnread, 0),
    [discussions, unreadNewsCount]
  );

  const weekKey = getWeekKey(timetableDate);
  const menusKey = getWeekKey(menusDate);
  const section = <T,>(key: string, data: T | undefined) => ({
    data: data ?? null,
    loading: (pending[key] ?? 0) > 0,
    error: data === undefined ? errors[key] ?? null : null,
  });

  return {
    status,
    loginNotice,
    profile,
    signIn,
    signOut,

    refresh,
    refreshing,
    isOffline,
    offlineReason,
    lastSyncedAt,
    actionError,
    dismissActionError,

    homeItems,
    homeGrades: gradesByPeriod[defaultPeriodId(profile?.gradePeriods ?? [])] ?? null,

    timetableDate,
    timetable: section(`timetable:${weekKey}`, weeks[weekKey]),
    autoAdvanceNote,
    selectTimetableDate,

    homework,
    homeworkError: homework.length === 0 ? errors.homework ?? null : null,
    undoneHomeworkCount,
    toggleHomework,

    gradePeriodId,
    grades: section(`grades:${gradePeriodId}`, gradesByPeriod[gradePeriodId]),
    selectGradePeriod,

    attendancePeriodId,
    attendance: section(`attendance:${attendancePeriodId}`, attendanceByPeriod[attendancePeriodId]),
    selectAttendancePeriod,

    news,
    discussions,
    messagingDisabled,
    unreadNewsCount,
    unreadMessagesCount,
    markNewsRead,
    updateNewsItem,
    markDiscussionRead,
    refreshMessages,

    menusDate,
    menus: section(`menus:${menusKey}`, menusByWeek[menusKey]),
    selectMenusDate,
  };
}

export type SchoolData = ReturnType<typeof useSchoolData>;
