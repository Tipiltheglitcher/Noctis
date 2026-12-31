import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  MapPin,
  User,
  Users,
  CheckCircle2,
  Circle,
  Paperclip,
  ExternalLink,
  Clock,
  BookOpen,
  X,
  Loader2,
  Sun,
  Moon,
  Calculator,
  Plus,
  Trash2,
  Video,
  Check,
  Palette,
  RefreshCw,
  LogOut,
  DownloadCloud,
  Sparkles,
  AlertCircle,
  UtensilsCrossed,
  Coffee,
  LayoutGrid,
  Layers,
  RotateCcw,
  Sliders,
  Type,
  CalendarDays,
  Eye,
  EyeOff,
  Info,
  Pipette,
} from 'lucide-react';
import type {
  AttendanceDTO,
  BackgroundTheme,
  CardStyle,
  CourseCardStyle,
  DensityStyle,
  FontScale,
  GradesOverviewDTO,
  HolidayDTO,
  HomeworkDTO,
  LessonDetailsDTO,
  AbsenceDTO,
  AttachmentDTO,
  MealDTO,
  MenuDayDTO,
  MobileSettings,
  MobileTab,
  PeriodDTO,
  ShapeStyle,
  StudentProfile,
  TimetableItemDTO,
  TimetableResponse,
} from '@/types';
import {
  DEFAULT_MOBILE_SETTINGS,
  MOBILE_ACCENT_PRESETS,
  resolveMobileAccentHex,
} from '@/utils/theme';
import { mobilePronote } from '@/services/pronote';
import { APP_VERSION, openExternalUrl } from '@/services/updater';
import { useBackHandler } from '@/utils/backButton';
import { LoadError } from '../../../PC/src/components/Toast';
import { simulateAverages, type SimulatedGrade } from '../../../PC/src/utils/simulator';
import {
  formatDateFull,
  formatDateRelative,
  formatDateShort,
  formatDecimal,
  formatDurationMinutes,
  formatGradeNumber,
  formatRooms,
  formatTime,
  getGradeColorClass,
  isSameDay,
  normalizeHexColor,
  sanitizeHtml,
  stripHtmlToPreview,
  toDateKey,
} from '@/utils/format';
import {
  computeDayBreaks,
  evaluateDayAutoAdvance,
  getInitialSchoolDate,
  getLessonTemporalState,
  getMondayOfWeek,
  getRightToDisconnectInfo,
  getSchoolWeekDays,
  splitPastDays,
  startOfDay,
  toSchoolDay,
} from '@/utils/schoolTime';

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(139, 116, 255, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
    return `rgba(139, 116, 255, ${alpha})`;
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const NO_ITEMS: TimetableItemDTO[] = [];

const Attachment: React.FC<{ file: AttachmentDTO; label?: string }> = ({ file, label }) => {
  const Icon = file.kind === 'link' ? ExternalLink : Paperclip;
  return (
    <button
      type="button"
      onClick={() => openExternalUrl(file.url)}
      className="max-w-full px-2.5 py-1 rounded-lg bg-white/[0.06] text-[11px] text-zinc-200 inline-flex items-center gap-1"
    >
      <Icon className="w-3 h-3 text-accent shrink-0" />
      <span className="truncate">{label ?? file.name}</span>
    </button>
  );
};

const Tag: React.FC<{ className?: string; children: React.ReactNode }> = ({
  className = 'bg-white/[0.06] text-zinc-300',
  children,
}) => (
  <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold inline-flex items-center gap-1 ${className}`}>
    {children}
  </span>
);

const MOBILE_RTD_DISMISS_KEY = 'noctis_mobile_rtd_dismissed';

function readMobileRtdDismissed(): string | null {
  try {
    return sessionStorage.getItem(MOBILE_RTD_DISMISS_KEY);
  } catch {
    return null;
  }
}

function writeMobileRtdDismissed(key: string): void {
  try {
    sessionStorage.setItem(MOBILE_RTD_DISMISS_KEY, key);
  } catch {
    // ignore
  }
}

export const MobileRightToDisconnectNote: React.FC<{
  holidays?: HolidayDTO[];
}> = ({ holidays }) => {
  const [now, setNow] = useState(() => new Date());
  const [expanded, setExpanded] = useState(false);
  const [dismissedKey, setDismissedKey] = useState<string | null>(() => readMobileRtdDismissed());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);

  const info = getRightToDisconnectInfo(now, holidays);
  if (!info.active || dismissedKey === info.windowKey) return null;

  const handleDismiss = () => {
    writeMobileRtdDismissed(info.windowKey);
    setDismissedKey(info.windowKey);
  };

  return (
    <div className="rounded-2xl bg-sky-500/[0.09] border border-sky-400/25 p-3 text-sky-100/90 space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <div className="w-6 h-6 rounded-lg bg-sky-500/20 border border-sky-400/30 flex items-center justify-center text-sky-300 shrink-0 mt-0.5">
            <Info className="w-3.5 h-3.5" />
          </div>
          <p className="text-[11.5px] leading-relaxed text-sky-100/90">
            Tu es actuellement dans une plage horaire où{' '}
            <strong className="font-semibold text-white">
              certaines informations sont masquées
            </strong>{' '}
            afin de respecter le{' '}
            <strong className="font-semibold text-white">droit à la déconnexion</strong>.
          </p>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          className="p-1 rounded-lg text-sky-300/75 active:bg-sky-400/15 shrink-0"
          aria-label="Fermer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {expanded && (
        <ul className="pl-6 pr-1 space-y-1.5 text-[11px] text-sky-100/80 list-disc leading-relaxed">
          <li>
            Les <strong className="text-white font-semibold">nouvelles notes</strong> seront
            visibles à partir de <strong className="text-white font-semibold">7h</strong>, 1 jour
            après leur publication.
          </li>
          <li>
            <strong className="text-white font-semibold">Aucun nouveau travail à faire</strong> ne
            sera publié de <strong className="text-white font-semibold">20h à 7h</strong>.
          </li>
          <li>
            Les{' '}
            <strong className="text-white font-semibold">
              nouveaux messages, informations et sondages
            </strong>{' '}
            ne seront pas publiés :
            <ul className="pl-3 mt-1 space-y-0.5 list-none text-sky-100/75">
              <li>
                - entre <strong className="text-white font-semibold">20h</strong> et{' '}
                <strong className="text-white font-semibold">7h</strong> du{' '}
                <strong className="text-white font-semibold">lundi au vendredi</strong>
              </li>
              <li>
                - les <strong className="text-white font-semibold">samedi</strong> et{' '}
                <strong className="text-white font-semibold">dimanche</strong>
              </li>
              <li>
                - les <strong className="text-white font-semibold">jours fériés</strong>
              </li>
              <li>
                - pendant les{' '}
                <strong className="text-white font-semibold">vacances scolaires</strong>
                {info.holidayName ? ` (${info.holidayName})` : ''}
              </li>
            </ul>
          </li>
        </ul>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="px-2.5 py-1 rounded-full bg-sky-500/15 border border-sky-400/35 text-[10.5px] font-semibold text-sky-200 inline-flex items-center gap-1.5"
        >
          {expanded ? (
            <>
              <EyeOff className="w-3 h-3" />
              <span>Voir moins</span>
            </>
          ) : (
            <>
              <Eye className="w-3 h-3" />
              <span>Voir plus</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};

/* ================= IN-APP CUSTOM BOTTOM SHEET SELECTOR ================= */
interface MobileSelectOption {
  value: string;
  label: string;
  subtitle?: string;
  colorDot?: string;
}

const MobileSelectSheet: React.FC<{
  title: string;
  value: string;
  options: MobileSelectOption[];
  placeholder?: string;
  fullWidth?: boolean;
  onChange: (value: string) => void;
}> = ({ title, value, options, placeholder = 'Sélectionner…', fullWidth = false, onChange }) => {
  const [open, setOpen] = useState(false);
  useBackHandler(open, () => setOpen(false));
  const selected = options.find((o) => o.value === value) ?? options[0];

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`${
          fullWidth ? 'w-full justify-between px-3 py-2.5' : 'max-w-[170px] px-3 py-1.5'
        } rounded-xl bg-[#0F0F16] border border-white/[0.1] text-xs font-medium text-white inline-flex items-center gap-2 active:scale-[0.98] transition-all`}
      >
        <span className="inline-flex items-center gap-2 min-w-0">
          {selected?.colorDot && (
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: selected.colorDot }}
            />
          )}
          <span className="truncate">{selected?.label || placeholder}</span>
        </span>
        <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
      </button>

      {open &&
        createPortal(
          <div
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-end justify-center"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg max-h-[75vh] rounded-t-3xl bg-[#101018] border-t border-white/[0.12] flex flex-col overflow-hidden safe-bottom shadow-2xl"
            >
              <div className="w-10 h-1 rounded-full bg-white/15 mx-auto mt-2.5 shrink-0" />
              <div className="px-4 py-3 border-b border-white/[0.06] flex items-center justify-between gap-2 shrink-0">
                <span className="text-sm font-bold text-white">{title}</span>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="p-1.5 rounded-lg text-zinc-400 active:bg-white/[0.06]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
                {options.map((opt) => {
                  const isActive = opt.value === (selected?.value ?? value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        onChange(opt.value);
                        setOpen(false);
                      }}
                      className={`w-full px-3.5 py-3 rounded-2xl border text-left flex items-center justify-between gap-3 transition-all ${
                        isActive
                          ? 'bg-accent/15 border-accent/45 text-white'
                          : 'bg-[#151520] border-white/[0.05] text-zinc-300 active:bg-[#1B1B29]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {opt.colorDot && (
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: opt.colorDot }}
                          />
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate">{opt.label}</div>
                          {opt.subtitle && (
                            <div className="text-[10.5px] text-zinc-400 truncate mt-0.5">
                              {opt.subtitle}
                            </div>
                          )}
                        </div>
                      </div>
                      {isActive && (
                        <span className="w-5 h-5 rounded-full bg-accent text-black flex items-center justify-center shrink-0">
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

/* ================= DASHBOARD ================= */
export const MobileDashboard: React.FC<{
  profile: StudentProfile;
  timetableItems: TimetableItemDTO[];
  homework: HomeworkDTO[];
  undoneHomeworkCount: number;
  grades: GradesOverviewDTO | null;
  unreadMessagesCount: number;
  loading: boolean;
  isOffline: boolean;
  widgets?: {
    showKpis: boolean;
    showTimetable: boolean;
    showHomework: boolean;
  };
  showBreaks?: boolean;
  onNavigate: (tab: MobileTab) => void;
  onToggleHomework: (id: string, done: boolean) => void;
}> = ({
  profile,
  timetableItems,
  homework,
  undoneHomeworkCount,
  grades,
  unreadMessagesCount,
  loading,
  isOffline,
  widgets,
  showBreaks = true,
  onNavigate,
  onToggleHomework,
}) => {
  const showKpis = widgets?.showKpis !== false;
  const showTimetable = widgets?.showTimetable !== false;
  const showHomework = widgets?.showHomework !== false;
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  // Journée affichée : aujourd'hui, ou la prochaine journée de cours une fois celle-ci terminée
  const displayDay = useMemo(() => {
    const itemsOn = (day: Date) =>
      timetableItems
        .filter((i) => isSameDay(new Date(i.startDate), day))
        .sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime());

    const adv = evaluateDayAutoAdvance(timetableItems, now);
    let day = adv.targetDate;
    let items = itemsOn(day);
    if (items.length === 0) {
      const next = timetableItems
        .map((i) => new Date(i.startDate))
        .filter((d) => d.getTime() > now.getTime())
        .sort((a, b) => a.getTime() - b.getTime())[0];
      if (next) {
        day = next;
        items = itemsOn(next);
      }
    }
    return {
      title: isSameDay(day, now)
        ? "Cours aujourd'hui"
        : `Cours · ${formatDateRelative(day.toISOString())}`,
      subtitle: adv.label,
      items,
    };
  }, [timetableItems, now]);

  const displayTimeline = useMemo(() => {
    const breaks = showBreaks ? computeDayBreaks(displayDay.items) : [];
    type Row =
      | { kind: 'lesson'; sortKey: number; item: TimetableItemDTO }
      | { kind: 'break'; sortKey: number; brk: (typeof breaks)[number] };
    const rows: Row[] = [
      ...displayDay.items.map((item) => ({
        kind: 'lesson' as const,
        sortKey: new Date(item.startDate).getTime(),
        item,
      })),
      ...breaks.map((brk) => ({
        kind: 'break' as const,
        sortKey: brk.startDate.getTime(),
        brk,
      })),
    ];
    return rows.sort((a, b) => a.sortKey - b.sortKey);
  }, [displayDay.items, showBreaks]);

  const nextLesson = useMemo(() => {
    const active = timetableItems.filter((c) => !c.canceled);
    const current = active.find(
      (c) =>
        now.getTime() >= new Date(c.startDate).getTime() &&
        now.getTime() < new Date(c.endDate).getTime()
    );
    if (current) {
      const t = getLessonTemporalState(current, now);
      return {
        isLive: true,
        label: `En cours · ${t.minsLeft} min restantes`,
        progress: t.progressPct,
        item: current,
      };
    }
    const upcoming = active.find((c) => new Date(c.startDate).getTime() > now.getTime());
    return upcoming
      ? {
          isLive: false,
          label: `Prochain · ${formatDateRelative(upcoming.startDate)} ${formatTime(
            upcoming.startDate
          )}`,
          progress: 0,
          item: upcoming,
        }
      : null;
  }, [timetableItems, now]);

  const urgentHw = useMemo(() => {
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    return homework
      .filter((h) => !h.done && new Date(h.deadline).getTime() >= startToday)
      .slice(0, 4);
  }, [homework, now]);

  return (
    <div className="p-4 space-y-4">
      <div>
        <div className="text-[11px] font-semibold uppercase tracking-wider text-accent">
          {formatDateFull(now.toISOString())}
        </div>
        <h1 className="text-xl font-bold text-white mt-0.5">Salut, {profile.firstName}</h1>
      </div>

      {/* Droit à la déconnexion banner (uniquement 20h-7h, week-ends, fériés & vacances) */}
      <MobileRightToDisconnectNote holidays={profile.holidays} />

      {/* Live Next Class */}
      {nextLesson && (
        <button
          onClick={() => onNavigate('timetable')}
          className={`w-full p-3.5 rounded-2xl border flex items-center gap-3 text-left ${
            nextLesson.isLive
              ? 'bg-accent/[0.11] border-accent/45 shadow-glow'
              : 'bg-[#111119] border-white/[0.08]'
          }`}
        >
          <div
            className="w-1.5 h-12 rounded-full shrink-0"
            style={{ backgroundColor: normalizeHexColor(nextLesson.item.backgroundColor) }}
          />
          <div className="min-w-0 flex-1">
            <div
              className={`text-[10.5px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                nextLesson.isLive ? 'text-emerald-300' : 'text-accent'
              }`}
            >
              {nextLesson.isLive && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              )}
              {nextLesson.label}
            </div>
            <div className="text-sm font-bold text-white truncate">{nextLesson.item.title}</div>
            <div className="text-xs text-zinc-400 truncate">
              {formatRooms(nextLesson.item.classrooms) || 'Salle non précisée'}
              {nextLesson.item.teachers[0] ? ` · ${nextLesson.item.teachers[0]}` : ''}
            </div>
            {nextLesson.isLive && (
              <div className="w-full h-1 rounded-full bg-black/40 mt-2 overflow-hidden">
                <div
                  className="h-full rounded-full bg-emerald-400"
                  style={{ width: `${nextLesson.progress}%` }}
                />
              </div>
            )}
          </div>
        </button>
      )}

      {/* KPI Row */}
      {showKpis && (
      <div className="grid grid-cols-3 gap-2.5">
        <button
          onClick={() => onNavigate('grades')}
          className="p-3 rounded-2xl bg-[#0F0F16] border border-white/[0.06] text-left"
        >
          <div className="text-[10.5px] text-zinc-400">Moyenne</div>
          <div
            className={`text-lg font-extrabold mt-0.5 tabular-nums ${
              grades?.overallAverage !== undefined
                ? getGradeColorClass(grades.overallAverage)
                : 'text-white'
            }`}
          >
            {formatGradeNumber(grades?.overallAverage)}
          </div>
        </button>
        <button
          onClick={() => onNavigate('homework')}
          className="p-3 rounded-2xl bg-[#0F0F16] border border-white/[0.06] text-left"
        >
          <div className="text-[10.5px] text-zinc-400">Devoirs</div>
          <div className="text-lg font-extrabold text-white mt-0.5 tabular-nums">
            {undoneHomeworkCount}
          </div>
        </button>
        <button
          onClick={() => onNavigate('messages')}
          className={`p-3 rounded-2xl border text-left ${
            unreadMessagesCount > 0
              ? 'bg-accent/[0.08] border-accent/35'
              : 'bg-[#0F0F16] border-white/[0.06]'
          }`}
        >
          <div className="text-[10.5px] text-zinc-400">Non lus</div>
          <div
            className={`text-lg font-extrabold mt-0.5 tabular-nums ${
              unreadMessagesCount > 0 ? 'text-accent' : 'text-white'
            }`}
          >
            {unreadMessagesCount}
          </div>
        </button>
      </div>
      )}

      {/* Smart Day Classes (auto-advances to tomorrow / Monday once today ends!) */}
      {showTimetable && (
      <section className="rounded-2xl bg-[#0D0D13] border border-white/[0.06] p-4 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-white">{displayDay.title}</h2>
            {displayDay.subtitle && (
              <div className="text-[10.5px] text-emerald-300/85 mt-0.5">{displayDay.subtitle}</div>
            )}
          </div>
          <button onClick={() => onNavigate('timetable')} className="text-xs text-accent shrink-0">
            Semaine
          </button>
        </div>
        {displayDay.items.length === 0 ? (
          <p className="text-xs text-zinc-500 py-3 text-center">
            {loading
              ? 'Chargement…'
              : isOffline
              ? 'Emploi du temps indisponible hors ligne.'
              : 'Aucun cours prévu.'}
          </p>
        ) : (
          displayTimeline.map((row) => {
            if (row.kind === 'break') {
              const isLunch = row.brk.kind === 'lunch';
              return (
                <div
                  key={row.brk.id}
                  className={`px-3 py-2 rounded-xl border border-dashed flex items-center justify-between text-[11px] ${
                    isLunch
                      ? 'bg-amber-500/[0.08] border-amber-400/30 text-amber-300'
                      : 'bg-white/[0.02] border-white/[0.08] text-zinc-400'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    {isLunch ? (
                      <UtensilsCrossed className="w-3.5 h-3.5" />
                    ) : (
                      <Coffee className="w-3 h-3" />
                    )}
                    {isLunch ? 'Pause déjeuner' : 'Pause'}
                  </span>
                  <span className="tabular-nums opacity-85">
                    {formatTime(row.brk.startDate.toISOString())} –{' '}
                    {formatTime(row.brk.endDate.toISOString())}
                  </span>
                </div>
              );
            }

            const c = row.item;
            const color = normalizeHexColor(c.backgroundColor);
            const temporal = getLessonTemporalState(c, now);
            const isCurrent = temporal.state === 'current';
            const isPast = temporal.state === 'past';

            return (
              <div
                key={c.id}
                className={`p-2.5 rounded-xl border flex items-center gap-3 ${
                  c.canceled
                    ? 'bg-rose-500/[0.05] border-rose-500/20 opacity-70'
                    : isCurrent
                    ? 'bg-accent/[0.13] border-accent/50'
                    : isPast
                    ? 'bg-[#0F0F14]/70 border-white/[0.04] opacity-55'
                    : 'bg-[#14141D] border-white/[0.06]'
                }`}
              >
                <div className="text-[11px] w-11 text-right tabular-nums shrink-0 leading-tight">
                  <div className={`font-bold ${isPast ? 'text-zinc-500' : 'text-zinc-100'}`}>
                    {formatTime(c.startDate)}
                  </div>
                  <div className="text-[10px] text-zinc-500">{formatTime(c.endDate)}</div>
                </div>
                <div
                  className="w-1 h-8 rounded-full shrink-0"
                  style={{
                    backgroundColor: c.canceled ? '#f43f5e' : isPast ? '#52525b' : color,
                  }}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <div
                      className={`text-xs font-semibold truncate ${
                        c.canceled
                          ? 'line-through text-zinc-500'
                          : isPast
                          ? 'text-zinc-400'
                          : 'text-white'
                      }`}
                    >
                      {c.title}
                    </div>
                    {isCurrent && (
                      <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[9px] font-bold shrink-0">
                        EN COURS
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-zinc-400 truncate">
                    {c.canceled
                      ? c.status || 'Annulé'
                      : [formatRooms(c.classrooms), c.status].filter(Boolean).join(' · ')}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </section>
      )}

      {/* Homework */}
      {showHomework && (
      <section className="rounded-2xl bg-[#0D0D13] border border-white/[0.06] p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-white">Devoirs à faire</h2>
          <button onClick={() => onNavigate('homework')} className="text-xs text-accent">
            Tout voir
          </button>
        </div>
        {urgentHw.length === 0 ? (
          <p className="text-xs text-zinc-500 py-3 text-center">
            {loading && homework.length === 0 ? 'Chargement…' : 'Tout est à jour !'}
          </p>
        ) : (
          urgentHw.map((hw) => (
            <div
              key={hw.id}
              className="p-2.5 rounded-xl bg-[#14141D] border border-white/[0.05] flex items-start gap-2.5"
            >
              <button onClick={() => onToggleHomework(hw.id, !hw.done)} className="mt-0.5 text-zinc-400">
                {hw.done ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <Circle className="w-4 h-4" />}
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex justify-between gap-2 text-xs">
                  <span className="font-semibold text-white truncate">{hw.subject}</span>
                  <span className="text-[10.5px] text-zinc-500 shrink-0">
                    {formatDateRelative(hw.deadline)}
                  </span>
                </div>
                <p className="text-[11.5px] text-zinc-400 line-clamp-2 mt-0.5">
                  {stripHtmlToPreview(hw.description, 120)}
                </p>
              </div>
            </div>
          ))
        )}
      </section>
      )}
    </div>
  );
};

/* ================= TIMETABLE + COURSE DETAIL BOTTOM SHEET (PRONOTE STYLE) ================= */
export const MobileTimetable: React.FC<{
  timetable: TimetableResponse | null;
  error?: string | null;
  homework: HomeworkDTO[];
  selectedDate: Date;
  loading: boolean;
  autoAdvanceNote?: string | null;
  courseCardStyle?: CourseCardStyle;
  showBreaks?: boolean;
  onChangeDate: (d: Date) => void;
  onToggleHomework: (id: string, done: boolean) => void;
}> = ({
  timetable,
  error,
  homework,
  selectedDate,
  loading,
  autoAdvanceNote,
  courseCardStyle = 'left',
  showBreaks = true,
  onChangeDate,
  onToggleHomework,
}) => {
  const [now, setNow] = useState(() => new Date());
  const [selectedItem, setSelectedItem] = useState<TimetableItemDTO | null>(null);
  /** Contenu des séances déjà ouvertes ; `null` = rien de publié. */
  const [detailsCache, setDetailsCache] = useState<Record<string, LessonDetailsDTO | null>>({});
  const [detailsError, setDetailsError] = useState<string | null>(null);
  useBackHandler(selectedItem !== null, () => setSelectedItem(null));

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  const items = timetable?.items ?? NO_ITEMS;
  const effectiveDate = useMemo(() => toSchoolDay(selectedDate, items), [selectedDate, items]);
  const monday = useMemo(() => getMondayOfWeek(effectiveDate), [effectiveDate]);
  // Lundi → vendredi, plus le samedi uniquement s'il y a cours
  const weekDays = useMemo(() => getSchoolWeekDays(monday, items), [monday, items]);

  const dayItems = useMemo(
    () =>
      items
        .filter((item) => isSameDay(new Date(item.startDate), effectiveDate))
        .sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime()),
    [items, effectiveDate]
  );

  const timelineRows = useMemo(() => {
    const breaks = showBreaks ? computeDayBreaks(dayItems) : [];
    type Row =
      | { kind: 'lesson'; sortKey: number; item: TimetableItemDTO }
      | { kind: 'break'; sortKey: number; brk: (typeof breaks)[number] };
    const rows: Row[] = [
      ...dayItems.map((item) => ({
        kind: 'lesson' as const,
        sortKey: new Date(item.startDate).getTime(),
        item,
      })),
      ...breaks.map((brk) => ({
        kind: 'break' as const,
        sortKey: brk.startDate.getTime(),
        brk,
      })),
    ];
    return rows.sort((a, b) => a.sortKey - b.sortKey);
  }, [dayItems, showBreaks]);

  const openResourceId = selectedItem?.lessonResourceID;
  const loadingDetails =
    openResourceId !== undefined && !(openResourceId in detailsCache) && !detailsError;
  useEffect(() => {
    setDetailsError(null);
    if (!openResourceId || openResourceId in detailsCache) return;
    let active = true;
    mobilePronote.getLessonDetails(openResourceId).then(
      // Résultat gardé même si la fiche a été refermée entre-temps
      (res) => setDetailsCache((prev) => ({ ...prev, [openResourceId]: res })),
      (err) => active && setDetailsError(err instanceof Error ? err.message : 'Chargement impossible.')
    );
    return () => {
      active = false;
    };
  }, [openResourceId, detailsCache]);

  const details = openResourceId ? detailsCache[openResourceId] : null;
  /** Devoirs de la séance, puis ceux de la même matière à rendre ce jour-là. */
  const relatedHomework = useMemo(() => {
    if (!selectedItem) return [];
    const byId = new Map((details?.assignments ?? []).map((a) => [a.id, a]));
    const day = new Date(selectedItem.startDate);
    const subject = selectedItem.title.trim().toLowerCase();
    for (const h of homework) {
      const sameLesson =
        h.subject.trim().toLowerCase() === subject && isSameDay(new Date(h.deadline), day);
      if (sameLesson || byId.has(h.id)) byId.set(h.id, h);
    }
    return [...byId.values()];
  }, [selectedItem, details, homework]);

  const shiftWeek = (delta: number) => {
    const next = new Date(effectiveDate);
    next.setDate(next.getDate() + delta * 7);
    onChangeDate(next);
  };

  return (
    <div className="p-4 space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h1 className="text-lg font-bold text-white truncate">Emploi du temps</h1>
          {timetable?.weekFrequency && (
            <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-accent/15 text-accent shrink-0">
              {timetable.weekFrequency}
            </span>
          )}
          {loading && <Loader2 className="w-4 h-4 text-accent animate-spin shrink-0" />}
        </div>
        <div className="flex items-center gap-1 bg-[#0F0F16] border border-white/[0.07] rounded-xl p-1 shrink-0">
          <button onClick={() => shiftWeek(-1)} className="p-1 text-zinc-400">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={() => onChangeDate(getInitialSchoolDate(new Date()))}
            className="px-2 text-[11px] font-medium text-zinc-200"
          >
            Auj.
          </button>
          <button onClick={() => shiftWeek(1)} className="p-1 text-zinc-400">
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {autoAdvanceNote && (
        <div className="px-3 py-1.5 rounded-xl bg-emerald-500/12 border border-emerald-500/25 text-[11px] text-emerald-300 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            {autoAdvanceNote}
          </span>
          {weekDays.some((d) => isSameDay(d, now)) && !isSameDay(effectiveDate, now) && (
            <button
              onClick={() => onChangeDate(new Date())}
              className="underline underline-offset-2 font-semibold text-emerald-200 shrink-0"
            >
              Voir auj.
            </button>
          )}
        </div>
      )}

      <div
        className="grid gap-1.5"
        style={{ gridTemplateColumns: `repeat(${weekDays.length}, minmax(0, 1fr))` }}
      >
        {weekDays.map((d, idx) => {
          const active = isSameDay(d, effectiveDate);
          const isToday = isSameDay(d, now);
          const labels = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
          return (
            <button
              key={d.toISOString()}
              onClick={() => onChangeDate(d)}
              className={`py-2 rounded-xl border text-center transition-all relative ${
                active
                  ? 'bg-accent text-black border-accent font-bold shadow-glow'
                  : isToday
                  ? 'bg-accent/10 border-accent/35 text-accent font-semibold'
                  : 'bg-[#0E0E15] border-white/[0.06] text-zinc-400'
              }`}
            >
              <div className="text-[10.5px]">{labels[idx]}</div>
              <div className="text-xs font-bold mt-0.5 tabular-nums">{d.getDate()}</div>
            </button>
          );
        })}
      </div>

      {/* Selected Day Header */}
      <div className="flex items-center justify-between px-0.5 text-[11.5px] text-zinc-400">
        <span className="inline-block first-letter:uppercase font-semibold text-zinc-200">
          {formatDateFull(effectiveDate.toISOString())}
        </span>
        <span className="tabular-nums">
          {dayItems.filter((i) => !i.canceled).length} cours
        </span>
      </div>

      {/* PRONOTE-Style Vertical Timeline with Lunch Break + Active Highlight + Past Grayout */}
      <div className="space-y-2.5">
        {!timetable && error ? (
          <LoadError message={error} onRetry={() => onChangeDate(selectedDate)} />
        ) : dayItems.length === 0 ? (
          <div className="rounded-2xl bg-[#0D0D13] border border-white/[0.06] py-12 text-center text-xs text-zinc-500">
            {loading ? 'Chargement…' : 'Aucun cours ce jour.'}
          </div>
        ) : (
          timelineRows.map((row) => {
            if (row.kind === 'break') {
              const isLunch = row.brk.kind === 'lunch';
              const isPastBreak = now.getTime() >= row.brk.endDate.getTime();
              const isNowBreak =
                now.getTime() >= row.brk.startDate.getTime() &&
                now.getTime() < row.brk.endDate.getTime();

              return (
                <div
                  key={row.brk.id}
                  style={{
                    backgroundImage: isLunch
                      ? 'repeating-linear-gradient(-45deg, rgba(251,191,36,0.09) 0px, rgba(251,191,36,0.09) 6px, rgba(251,191,36,0.02) 6px, rgba(251,191,36,0.02) 12px)'
                      : 'repeating-linear-gradient(-45deg, rgba(255,255,255,0.03) 0px, rgba(255,255,255,0.03) 6px, transparent 6px, transparent 12px)',
                  }}
                  className={`rounded-2xl border border-dashed px-3.5 py-2.5 flex items-center gap-3 ${
                    isLunch
                      ? isNowBreak
                        ? 'border-amber-400/65 ring-1 ring-amber-400/30'
                        : isPastBreak
                        ? 'border-amber-400/20 opacity-55'
                        : 'border-amber-400/40'
                      : isPastBreak
                      ? 'border-white/[0.05] opacity-45'
                      : 'border-white/[0.1]'
                  }`}
                >
                  <div className="w-12 text-right shrink-0 tabular-nums leading-tight">
                    <div
                      className={`text-[11px] font-bold ${
                        isLunch ? 'text-amber-300' : 'text-zinc-400'
                      }`}
                    >
                      {formatTime(row.brk.startDate.toISOString())}
                    </div>
                    <div className="text-[10px] text-zinc-500">
                      {formatTime(row.brk.endDate.toISOString())}
                    </div>
                  </div>
                  <div
                    className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 ${
                      isLunch
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
                        : 'bg-white/[0.05] text-zinc-400'
                    }`}
                  >
                    {isLunch ? (
                      <UtensilsCrossed className="w-3.5 h-3.5" />
                    ) : (
                      <Coffee className="w-3.5 h-3.5" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-xs font-bold ${
                        isLunch ? 'text-amber-200' : 'text-zinc-300'
                      }`}
                    >
                      {isLunch ? 'Pause déjeuner' : 'Pause'}
                    </div>
                    <div className="text-[11px] text-zinc-400 tabular-nums">
                      Durée : {formatDurationMinutes(row.brk.durationMinutes)}
                    </div>
                  </div>
                </div>
              );
            }

            const item = row.item;
            const rawColor = normalizeHexColor(item.backgroundColor);
            const temporal = getLessonTemporalState(item, now);
            const isCurrent = temporal.state === 'current';
            const isPast = temporal.state === 'past';
            const durationMins = Math.max(
              15,
              Math.round(
                (new Date(item.endDate).getTime() - new Date(item.startDate).getTime()) / 60_000
              )
            );
            const barColor = item.canceled ? '#f43f5e' : isPast ? '#52525b' : rawColor;
            const customCardStyle: React.CSSProperties | undefined = isCurrent
              ? {
                  backgroundColor: hexToRgba(rawColor, 0.16),
                  borderColor: hexToRgba(rawColor, 0.6),
                  boxShadow: `0 0 22px -8px ${hexToRgba(rawColor, 0.7)}`,
                }
              : !item.canceled && !isPast && courseCardStyle === 'border'
              ? {
                  borderColor: hexToRgba(rawColor, 0.5),
                }
              : !item.canceled && !isPast && courseCardStyle === 'tinted'
              ? {
                  backgroundColor: hexToRgba(rawColor, 0.12),
                  borderColor: hexToRgba(rawColor, 0.35),
                }
              : undefined;

            return (
              <button
                key={item.id}
                onClick={() => setSelectedItem(item)}
                style={customCardStyle}
                className={`w-full p-3.5 rounded-2xl border text-left flex items-stretch gap-3 active:scale-[0.99] transition-all ${
                  item.canceled
                    ? 'bg-rose-500/[0.05] border-rose-500/20 opacity-75'
                    : isCurrent
                    ? 'ring-1 ring-white/15'
                    : isPast
                    ? 'bg-[#0E0E13]/80 border-white/[0.04] opacity-55'
                    : 'bg-[#11111A] border-white/[0.08]'
                }`}
              >
                {/* Crisp Start -> End Time Gutter */}
                <div className="w-12 flex flex-col justify-between items-end shrink-0 tabular-nums py-0.5">
                  <div
                    className={`text-xs font-semibold leading-none ${
                      isCurrent ? 'text-white' : isPast ? 'text-zinc-500' : 'text-zinc-100'
                    }`}
                  >
                    {formatTime(item.startDate)}
                  </div>
                  <div className="text-[9.5px] text-zinc-500 my-1">
                    {formatDurationMinutes(durationMins)}
                  </div>
                  <div
                    className={`text-[11px] font-medium leading-none ${
                      isPast ? 'text-zinc-600' : 'text-zinc-400'
                    }`}
                  >
                    {formatTime(item.endDate)}
                  </div>
                </div>

                {/* Subject Color Strip */}
                {courseCardStyle === 'left' || isCurrent || item.canceled ? (
                  <div
                    className="w-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: barColor }}
                  />
                ) : (
                  <div
                    className="w-1 rounded-full shrink-0 opacity-75"
                    style={{ backgroundColor: barColor }}
                  />
                )}

                {/* Course Content */}
                <div className="min-w-0 flex-1 flex flex-col justify-between gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`text-[14px] font-bold truncate ${
                          item.canceled
                            ? 'line-through text-zinc-400'
                            : isPast
                            ? 'text-zinc-400'
                            : 'text-white'
                        }`}
                      >
                        {item.title}
                      </span>
                      {item.lessonResourceID && !item.canceled && !isCurrent && (
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            isPast ? 'bg-zinc-600' : 'bg-accent'
                          }`}
                        />
                      )}
                      {item.test && (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold shrink-0 ${
                            isPast
                              ? 'bg-zinc-800 text-zinc-500'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          DS
                        </span>
                      )}
                    </div>

                    {isCurrent && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-400/20 text-emerald-300 border border-emerald-400/40 text-[9.5px] font-extrabold shrink-0 inline-flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        EN COURS
                      </span>
                    )}
                  </div>

                  <div className={`text-xs truncate ${isPast ? 'text-zinc-500' : 'text-zinc-300'}`}>
                    {item.canceled || item.status ? (
                      <span
                        className={
                          item.canceled
                            ? 'text-rose-300 font-semibold'
                            : isPast
                            ? 'text-zinc-500'
                            : 'text-amber-300 font-medium'
                        }
                      >
                        {item.status || 'Cours annulé'}
                        {item.classrooms.length > 0 ? ' · ' : ''}
                      </span>
                    ) : null}
                    {formatRooms(item.classrooms)}
                  </div>

                  {item.teachers[0] && (
                    <div className={`text-[11px] truncate ${isPast ? 'text-zinc-600' : 'text-zinc-400'}`}>
                      {item.teachers[0]}
                    </div>
                  )}

                  {isCurrent && (
                    <div className="pt-1 space-y-1">
                      <div className="w-full h-1.5 rounded-full bg-black/40 overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${temporal.progressPct}%`,
                            backgroundColor: rawColor,
                          }}
                        />
                      </div>
                      <div className="text-[10px] text-emerald-200/80 font-medium">
                        Encore {temporal.minsLeft} min
                      </div>
                    </div>
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Bottom Sheet Course Details (portaled to document.body so scrolling never offsets it) */}
      {selectedItem &&
        createPortal(
          <div
            onClick={() => setSelectedItem(null)}
            className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-sm flex items-end justify-center"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg max-h-[82vh] rounded-t-3xl bg-[#101018] border-t border-white/[0.12] flex flex-col overflow-hidden safe-bottom"
            >
            <div
              className="h-1.5 w-full"
              style={{
                backgroundColor: selectedItem.canceled
                  ? '#f43f5e'
                  : normalizeHexColor(selectedItem.backgroundColor),
              }}
            />
            <div className="p-4 border-b border-white/[0.06] flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-white">{selectedItem.title}</h2>
                <p className="text-xs text-zinc-400 mt-0.5 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-accent" />
                  {formatDateRelative(selectedItem.startDate)} · {formatTime(selectedItem.startDate)} – {formatTime(selectedItem.endDate)}
                </p>
              </div>
              <button onClick={() => setSelectedItem(null)} className="p-1.5 text-zinc-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              {(selectedItem.canceled || selectedItem.status) && (
                <div
                  className={`px-3 py-2 rounded-xl border font-semibold flex items-center gap-2 ${
                    selectedItem.canceled
                      ? 'bg-rose-500/15 border-rose-500/25 text-rose-200'
                      : 'bg-amber-500/12 border-amber-400/25 text-amber-200'
                  }`}
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {selectedItem.status || 'Cours annulé'}
                </div>
              )}
              {(selectedItem.test || selectedItem.exempted) && (
                <div className="flex gap-1.5">
                  {selectedItem.test && (
                    <Tag className="bg-amber-500/15 text-amber-300">Devoir surveillé</Tag>
                  )}
                  {selectedItem.exempted && <Tag className="bg-sky-500/15 text-sky-300">Dispensé</Tag>}
                </div>
              )}
              <div className="space-y-2 text-zinc-300">
                {selectedItem.teachers.length > 0 && (
                  <div className="flex items-center gap-2">
                    <User className="w-4 h-4 text-zinc-500" />
                    {selectedItem.teachers.join(', ')}
                  </div>
                )}
                {selectedItem.classrooms.length > 0 && (
                  <div className="flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-zinc-500" />
                    {formatRooms(selectedItem.classrooms)}
                  </div>
                )}
                {selectedItem.groups.length > 0 && (
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-zinc-500" />
                    {selectedItem.groups.join(', ')}
                  </div>
                )}
                {selectedItem.notes && (
                  <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                    {selectedItem.notes}
                  </div>
                )}
                {selectedItem.virtualClassrooms.map((url) => (
                  <button
                    key={url}
                    onClick={() => openExternalUrl(url)}
                    className="w-full px-3 py-2.5 rounded-xl bg-accent/15 border border-accent/30 text-accent font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Video className="w-4 h-4" /> Rejoindre la classe virtuelle
                  </button>
                ))}
              </div>

              {selectedItem.lessonResourceID && (
                <div className="pt-3 border-t border-white/[0.06] space-y-2.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-accent">
                    <BookOpen className="w-3.5 h-3.5" /> Contenu de la séance
                    {loadingDetails && <Loader2 className="w-3.5 h-3.5 animate-spin ml-1" />}
                  </div>
                  {details && details.contents.length > 0 ? (
                    details.contents.map((c) => (
                      <div key={c.id} className="p-3 rounded-xl bg-[#161622] border border-white/[0.06] space-y-1.5">
                        {c.categoryLabel && (
                          <span className="inline-block px-2 py-0.5 rounded bg-accent/15 text-accent text-[10px] font-semibold">
                            {c.categoryLabel}
                          </span>
                        )}
                        {c.title && <div className="font-semibold text-white">{c.title}</div>}
                        {c.description && (
                          <div
                            className="pronote-html"
                            dangerouslySetInnerHTML={{ __html: sanitizeHtml(c.description) }}
                          />
                        )}
                        {c.files.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {c.files.map((f) => (
                              <Attachment key={f.id} file={f} />
                            ))}
                          </div>
                        )}
                      </div>
                    ))
                  ) : detailsError ? (
                    <p className="text-amber-200/90">{detailsError}</p>
                  ) : !loadingDetails ? (
                    <p className="text-zinc-500">Aucun contenu renseigné pour ce cours.</p>
                  ) : null}
                </div>
              )}

              {relatedHomework.length > 0 && (
                <div className="space-y-2 pt-3 border-t border-white/[0.06]">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                    Travail à faire ({relatedHomework.length})
                  </div>
                  {relatedHomework.map((hw) => (
                    <div key={hw.id} className="p-2.5 rounded-xl bg-[#161622] flex items-start gap-2">
                      <button
                        onClick={() => onToggleHomework(hw.id, !hw.done)}
                        aria-label={hw.done ? 'Marquer non fait' : 'Marquer fait'}
                        className="mt-0.5 shrink-0"
                      >
                        {hw.done ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        ) : (
                          <Circle className="w-4 h-4 text-zinc-400" />
                        )}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="text-[10.5px] text-zinc-500">
                          Pour {formatDateRelative(hw.deadline)}
                        </div>
                        <div
                          className="pronote-html"
                          dangerouslySetInnerHTML={{ __html: sanitizeHtml(hw.description) }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>,
          document.body
        )}
    </div>
  );
};

/* ================= HOMEWORK ================= */
const DIFFICULTIES: Record<number, { label: string; className: string }> = {
  1: { label: 'Facile', className: 'bg-emerald-500/15 text-emerald-300' },
  2: { label: 'Moyen', className: 'bg-amber-500/15 text-amber-300' },
  3: { label: 'Difficile', className: 'bg-rose-500/15 text-rose-300' },
};

const RETURN_KINDS: Record<number, string> = {
  1: 'Rendu papier',
  2: 'À rendre sur PRONOTE',
  3: 'Kiosque',
  4: 'Enregistrement audio',
};

export const MobileHomework: React.FC<{
  homework: HomeworkDTO[];
  error?: string | null;
  loading: boolean;
  holidays?: HolidayDTO[];
  onToggleDone: (id: string, done: boolean) => void;
  onRetry: () => void;
}> = ({ homework, error, loading, holidays, onToggleDone, onRetry }) => {
  const [filter, setFilter] = useState<'todo' | 'done' | 'all'>('todo');
  const today = startOfDay(new Date()).getTime();
  const grouped = useMemo(() => {
    // « À faire » : ni coché, ni passé (même règle que le compteur de l'accueil)
    const filtered = homework.filter((h) =>
      filter === 'todo'
        ? !h.done && new Date(h.deadline).getTime() >= today
        : filter === 'done'
        ? h.done
        : true
    );
    const map = new Map<string, { deadline: string; items: HomeworkDTO[] }>();
    for (const h of filtered) {
      const k = toDateKey(h.deadline);
      if (!map.has(k)) map.set(k, { deadline: h.deadline, items: [] });
      map.get(k)!.items.push(h);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, v]) => v);
  }, [homework, filter, today]);

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold text-white">Devoirs</h1>
        <div className="p-1 rounded-xl bg-[#0D0D13] border border-white/[0.06] flex gap-1 text-[11px]">
          {(['todo', 'done', 'all'] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-2.5 py-1 rounded-lg font-semibold ${
                filter === f ? 'bg-accent text-black' : 'text-zinc-400'
              }`}
            >
              {f === 'todo' ? 'À faire' : f === 'done' ? 'Faits' : 'Tous'}
            </button>
          ))}
        </div>
      </div>

      <MobileRightToDisconnectNote holidays={holidays} />

      {error ? (
        <LoadError message={error} onRetry={onRetry} />
      ) : grouped.length === 0 ? (
        <div className="rounded-2xl bg-[#0D0D13] border border-white/[0.06] py-14 text-center text-xs text-zinc-500">
          {loading && homework.length === 0
            ? 'Chargement…'
            : filter === 'todo'
            ? 'Aucun devoir restant, beau travail !'
            : 'Aucun devoir dans cette catégorie.'}
        </div>
      ) : (
        grouped.map((g) => (
          <div key={g.deadline} className="space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-accent">
              Pour {formatDateRelative(g.deadline)}
            </div>
            {g.items.map((hw) => (
              <div
                key={hw.id}
                className={`p-3.5 rounded-2xl border space-y-2 ${
                  hw.done ? 'bg-[#0B0B10] border-white/[0.04] opacity-60' : 'bg-[#101018] border-white/[0.07]'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <button onClick={() => onToggleDone(hw.id, !hw.done)} className="mt-0.5 shrink-0">
                    {hw.done ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                    ) : (
                      <Circle className="w-5 h-5 text-zinc-500" />
                    )}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: normalizeHexColor(hw.backgroundColor) }}
                      />
                      <span className={`text-sm font-bold ${hw.done ? 'line-through text-zinc-400' : 'text-white'}`}>
                        {hw.subject}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1 mt-1.5 empty:hidden">
                      {RETURN_KINDS[hw.returnKind] && (
                        <Tag className="bg-accent/15 text-accent">{RETURN_KINDS[hw.returnKind]}</Tag>
                      )}
                      {DIFFICULTIES[hw.difficulty] && (
                        <Tag className={DIFFICULTIES[hw.difficulty].className}>
                          {DIFFICULTIES[hw.difficulty].label}
                        </Tag>
                      )}
                      {(hw.lengthMinutes ?? 0) > 0 && (
                        <Tag>
                          <Clock className="w-3 h-3" />
                          {formatDurationMinutes(hw.lengthMinutes!)}
                        </Tag>
                      )}
                    </div>
                    <div
                      className="pronote-html mt-1.5"
                      dangerouslySetInnerHTML={{ __html: sanitizeHtml(hw.description) }}
                    />
                    {hw.attachments.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {hw.attachments.map((att) => (
                          <Attachment key={att.id} file={att} />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ))
      )}
    </div>
  );
};

/* ================= GRADES + SIMULATOR ================= */
export const MobileGrades: React.FC<{
  grades: GradesOverviewDTO | null;
  error?: string | null;
  loading: boolean;
  periods: PeriodDTO[];
  selectedPeriodId: string;
  holidays?: HolidayDTO[];
  onSelectPeriod: (id: string) => void;
}> = ({ grades, error, loading, periods, selectedPeriodId, holidays, onSelectPeriod }) => {
  const [simOpen, setSimOpen] = useState(false);
  const [sims, setSims] = useState<SimulatedGrade[]>([]);
  const [simSub, setSimSub] = useState('');
  const [simVal, setSimVal] = useState('16');
  const [simOut, setSimOut] = useState('20');
  const [simCoef, setSimCoef] = useState('1');

  const computed = useMemo(() => simulateAverages(grades, sims), [grades, sims]);

  const overallDelta =
    sims.length > 0 &&
    computed.overall !== undefined &&
    grades?.overallAverage !== undefined
      ? computed.overall - grades.overallAverage
      : null;

  const parsedOut = (() => {
    const o = parseFloat(simOut.replace(',', '.'));
    return !Number.isNaN(o) && o > 0 ? o : 20;
  })();

  const parsedVal = (() => {
    const v = parseFloat(simVal.replace(',', '.'));
    return !Number.isNaN(v) ? Math.max(0, Math.min(parsedOut, v)) : 0;
  })();

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-lg font-bold text-white">Notes</h1>
        <div className="flex items-center gap-2">
          {periods.length > 0 && (
            <MobileSelectSheet
              title="Choisir la période"
              value={selectedPeriodId}
              options={periods.map((p) => ({
                value: p.id,
                label: p.name,
                subtitle:
                  p.startDate && p.endDate
                    ? `${formatDateShort(p.startDate)} – ${formatDateShort(p.endDate)}`
                    : undefined,
              }))}
              onChange={(val) => {
                setSims([]);
                onSelectPeriod(val);
              }}
            />
          )}
          <button
            onClick={() => setSimOpen((v) => !v)}
            className={`p-2 rounded-xl border ${
              simOpen || sims.length > 0
                ? 'bg-accent/20 border-accent/40 text-accent'
                : 'bg-[#0F0F16] border-white/[0.08] text-zinc-300'
            }`}
          >
            <Calculator className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Overall Card */}
      <MobileRightToDisconnectNote holidays={holidays} />

      <div className="p-4 rounded-2xl bg-[#0E0E15] border border-white/[0.07] flex items-center justify-between">
        <div>
          <div className="text-xs text-zinc-400">
            {sims.length > 0 ? 'Moyenne simulée' : 'Moyenne générale'}
          </div>
          <div className="flex items-baseline gap-1.5 mt-0.5 tabular-nums">
            <span
              className={`text-3xl font-extrabold ${
                computed.overall !== undefined ? getGradeColorClass(computed.overall) : 'text-white'
              }`}
            >
              {formatGradeNumber(computed.overall)}
            </span>
            <span className="text-sm text-zinc-500 font-normal">/20</span>
            {overallDelta !== null && (
              <span
                className={`ml-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${
                  overallDelta >= 0
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-rose-500/15 text-rose-300'
                }`}
              >
                {overallDelta >= 0 ? '+' : ''}
                {overallDelta.toFixed(2).replace('.', ',')}
              </span>
            )}
          </div>
        </div>
        <div className="text-right text-xs text-zinc-400">
          <div>Classe : {formatGradeNumber(grades?.classAverage)}/20</div>
          <div className="text-zinc-500 mt-0.5">{grades?.grades.length ?? 0} notes</div>
        </div>
      </div>

      {simOpen && (
        <div className="p-4 rounded-2xl bg-[#11111C] border border-accent/35 space-y-3.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-accent flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" /> Simulateur de moyenne
            </span>
            {sims.length > 0 && (
              <button
                type="button"
                onClick={() => setSims([])}
                className="text-[11px] font-semibold text-rose-400"
              >
                Tout effacer
              </button>
            )}
          </div>

          <MobileSelectSheet
            title="Choisir une matière"
            value={simSub || computed.subjects[0]?.subjectId || ''}
            fullWidth
            options={computed.subjects.map((s) => ({
              value: s.subjectId,
              label: s.subject,
              subtitle:
                s.simulatedAverage !== undefined
                  ? `Moyenne actuelle : ${formatGradeNumber(s.simulatedAverage)}/${formatDecimal(s.outOf)}`
                  : 'Aucune note pour le moment',
              colorDot: normalizeHexColor(s.backgroundColor),
            }))}
            onChange={(val) => setSimSub(val)}
          />

          {/* Quick Interactive Grade Slider */}
          <div className="space-y-1.5 px-0.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-zinc-400">Ajuster la note</span>
              <span className="font-bold text-white tabular-nums">
                {simVal || '0'} / {simOut || '20'}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={parsedOut}
              step={0.5}
              value={parsedVal}
              onChange={(e) => setSimVal(e.target.value.replace('.', ','))}
              className="w-full accent-[rgb(var(--accent-rgb))] h-2 rounded-lg cursor-pointer"
            />
          </div>

          {/* Explicit Labeled Decimal Inputs (Note / Sur / Coeff) */}
          <div className="grid grid-cols-3 gap-2">
            <label className="space-y-1">
              <span className="text-[10.5px] text-zinc-400 font-medium block">Note</span>
              <input
                type="text"
                inputMode="decimal"
                value={simVal}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setSimVal(e.target.value)}
                placeholder="16"
                className="w-full px-2.5 py-2.5 rounded-xl bg-[#09090F] border border-white/[0.12] focus:border-accent/60 focus:outline-none text-sm font-bold text-center text-white tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10.5px] text-zinc-400 font-medium block">Sur</span>
              <input
                type="text"
                inputMode="decimal"
                value={simOut}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setSimOut(e.target.value)}
                placeholder="20"
                className="w-full px-2.5 py-2.5 rounded-xl bg-[#09090F] border border-white/[0.12] focus:border-accent/60 focus:outline-none text-sm font-semibold text-center text-white tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10.5px] text-zinc-400 font-medium block">Coeff</span>
              <input
                type="text"
                inputMode="decimal"
                value={simCoef}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setSimCoef(e.target.value)}
                placeholder="1"
                className="w-full px-2.5 py-2.5 rounded-xl bg-[#09090F] border border-white/[0.12] focus:border-accent/60 focus:outline-none text-sm font-semibold text-center text-white tabular-nums"
              />
            </label>
          </div>

          <button
            type="button"
            onClick={() => {
              const sub =
                computed.subjects.find((s) => s.subjectId === simSub) || computed.subjects[0];
              const v = parseFloat(simVal.replace(',', '.'));
              const o = parseFloat(simOut.replace(',', '.'));
              const c = parseFloat(simCoef.replace(',', '.'));
              if (
                !sub ||
                Number.isNaN(v) ||
                Number.isNaN(o) ||
                Number.isNaN(c) ||
                o <= 0 ||
                c <= 0
              ) {
                return;
              }
              const clampedVal = Math.max(0, Math.min(o, v));
              setSims((p) => [
                ...p,
                {
                  id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  subjectId: sub.subjectId,
                  subject: sub.subject,
                  value: clampedVal,
                  outOf: o,
                  coefficient: c,
                },
              ]);
            }}
            className="w-full py-2.5 rounded-xl bg-accent text-black text-xs font-bold flex items-center justify-center gap-1.5 active:scale-[0.99] transition-transform"
          >
            <Plus className="w-4 h-4" /> Ajouter la note simulée
          </button>

          {sims.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {sims.map((s) => (
                <span
                  key={s.id}
                  className="px-2.5 py-1.5 rounded-xl bg-accent/15 border border-accent/25 text-[11px] text-white inline-flex items-center gap-1.5"
                >
                  <span className="truncate max-w-[140px]">{s.subject}</span>
                  <strong className="text-accent tabular-nums">
                    {formatDecimal(s.value)}/{formatDecimal(s.outOf)}
                  </strong>
                  {s.coefficient !== 1 && (
                    <span className="text-zinc-400 text-[10px]">(c.{formatDecimal(s.coefficient)})</span>
                  )}
                  <button
                    type="button"
                    onClick={() => setSims((p) => p.filter((x) => x.id !== s.id))}
                    className="ml-0.5"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Subjects */}
      {computed.subjects.length === 0 &&
        (error ? (
          <LoadError message={error} onRetry={() => onSelectPeriod(selectedPeriodId)} />
        ) : (
          <div className="rounded-2xl bg-[#0D0D13] border border-white/[0.06] py-14 text-center text-xs text-zinc-500">
            {loading ? 'Chargement des notes…' : 'Aucune note sur cette période.'}
          </div>
        ))}
      <div className="space-y-2.5">
        {computed.subjects.map((sa) => {
          const average = sa.simulatedAverage;
          const subjectDelta =
            sa.simulated.length > 0 && average !== undefined && sa.student !== undefined
              ? average - sa.student
              : null;
          return (
            <div key={sa.subjectId} className="rounded-2xl bg-[#0D0D14] border border-white/[0.06] overflow-hidden">
              <div className="px-4 py-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: normalizeHexColor(sa.backgroundColor) }}
                  />
                  <span className="text-sm font-semibold text-white truncate">{sa.subject}</span>
                </div>
                <div className="flex items-center gap-1.5 text-sm font-bold tabular-nums shrink-0">
                  {subjectDelta !== null && Math.abs(subjectDelta) >= 0.005 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                        subjectDelta >= 0
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-rose-500/15 text-rose-300'
                      }`}
                    >
                      {subjectDelta >= 0 ? '+' : ''}
                      {subjectDelta.toFixed(2).replace('.', ',')}
                    </span>
                  )}
                  <div>
                    <span
                      className={
                        average !== undefined
                          ? getGradeColorClass((average / sa.outOf) * 20)
                          : 'text-zinc-400'
                      }
                    >
                      {formatGradeNumber(average)}
                    </span>
                    <span className="text-xs text-zinc-500">/{formatDecimal(sa.outOf)}</span>
                  </div>
                </div>
              </div>
              {(sa.grades.length > 0 || sa.simulated.length > 0) && (
                <div className="border-t border-white/[0.05] divide-y divide-white/[0.04] bg-[#09090E]">
                  {sa.simulated.map((sg) => (
                    <div
                      key={sg.id}
                      className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs bg-accent/[0.06]"
                    >
                      <div className="flex items-center gap-1.5 min-w-0 text-accent font-medium">
                        <Sparkles className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">
                          Note simulée · Coeff {formatDecimal(sg.coefficient)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-bold text-accent tabular-nums">
                          {formatDecimal(sg.value)}/{formatDecimal(sg.outOf)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setSims((p) => p.filter((x) => x.id !== sg.id))}
                        >
                          <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                        </button>
                      </div>
                    </div>
                  ))}
                  {sa.grades.map((g) => (
                    <div key={g.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="text-zinc-200 truncate">{g.comment || 'Évaluation'}</div>
                        {g.commentaireSurNote && (
                          <div className="text-[11px] text-zinc-300 italic">« {g.commentaireSurNote} »</div>
                        )}
                        <div className="text-[10.5px] text-zinc-500">
                          {formatDateShort(g.date)} · Coeff {formatDecimal(g.coefficient)}
                          {g.average !== undefined ? ` · Classe ${formatGradeNumber(g.average)}` : ''}
                        </div>
                        <div className="flex flex-wrap gap-1 mt-1 empty:hidden">
                          {g.isBonus && <Tag className="bg-emerald-500/15 text-emerald-300">Bonus</Tag>}
                          {g.isOptional && <Tag className="bg-sky-500/15 text-sky-300">Facultatif</Tag>}
                          {g.subjectFile && <Attachment file={g.subjectFile} label="Sujet" />}
                          {g.correctionFile && <Attachment file={g.correctionFile} label="Corrigé" />}
                        </div>
                      </div>
                      <div className="font-bold tabular-nums shrink-0">
                        <span
                          className={
                            g.value.kind === 0
                              ? getGradeColorClass((g.value.points / (g.outOf || 20)) * 20)
                              : 'text-zinc-400'
                          }
                        >
                          {g.value.label}
                        </span>
                        {g.value.kind === 0 && <span className="text-[10.5px] text-zinc-500">/{g.outOf}</span>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

/* ================= ATTENDANCE ================= */
const AttendanceCard: React.FC<{
  title: string;
  detail: string;
  status?: { label: string; className: string };
  children?: React.ReactNode;
}> = ({ title, detail, status, children }) => (
  <div className="p-3.5 rounded-2xl bg-[#0E0E15] border border-white/[0.06] text-xs space-y-1">
    <div className="flex justify-between gap-2">
      <span className="font-semibold text-white">{title}</span>
      {status && <span className={`shrink-0 ${status.className}`}>{status.label}</span>}
    </div>
    <div className="text-zinc-400">{detail}</div>
    {children}
  </div>
);

function describeAbsence({ startDate, endDate }: AbsenceDTO): string {
  const from = new Date(startDate);
  const to = new Date(endDate);
  if (isSameDay(from, to)) {
    return `${formatDateShort(startDate)}, ${formatTime(startDate)} – ${formatTime(endDate)}`;
  }
  return `Du ${formatDateShort(startDate)} au ${formatDateShort(endDate)}`;
}

export const MobileAttendance: React.FC<{
  attendance: AttendanceDTO | null;
  error?: string | null;
  loading: boolean;
  periods: PeriodDTO[];
  selectedPeriodId: string;
  onSelectPeriod: (id: string) => void;
}> = ({ attendance, error, loading, periods, selectedPeriodId, onSelectPeriod }) => {
  const { absences = [], delays = [], punishments = [], observations = [] } = attendance ?? {};
  const counters = [
    { label: 'Absences', count: absences.length, className: 'text-rose-400' },
    { label: 'Retards', count: delays.length, className: 'text-amber-400' },
    { label: 'Punitions', count: punishments.length, className: 'text-orange-400' },
    { label: 'Observations', count: observations.length, className: 'text-sky-400' },
  ];

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-lg font-bold text-white">Vie scolaire</h1>
        {periods.length > 0 && (
          <MobileSelectSheet
            title="Choisir la période"
            value={selectedPeriodId}
            options={periods.map((p) => ({
              value: p.id,
              label: p.name,
              subtitle: `${formatDateShort(p.startDate)} – ${formatDateShort(p.endDate)}`,
            }))}
            onChange={onSelectPeriod}
          />
        )}
      </div>

      {!attendance ? (
        error ? (
          <LoadError message={error} onRetry={() => onSelectPeriod(selectedPeriodId)} />
        ) : (
          <div className="py-14 text-center text-xs text-zinc-500">
            {loading ? 'Chargement…' : 'Aucune donnée.'}
          </div>
        )
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            {counters.map((c) => (
              <div key={c.label} className="p-3.5 rounded-2xl bg-[#0E0E15] border border-white/[0.06]">
                <div className="text-zinc-400">{c.label}</div>
                <div className={`text-xl font-bold mt-1 ${c.className}`}>{c.count}</div>
              </div>
            ))}
          </div>

          {counters.every((c) => c.count === 0) && (
            <div className="rounded-2xl bg-[#0D0D13] border border-white/[0.06] py-12 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-emerald-500/70 mx-auto" />
              <p className="text-xs text-zinc-400">Rien à signaler sur cette période.</p>
            </div>
          )}

          {absences.map((a) => (
            <AttendanceCard
              key={a.id}
              title={describeAbsence(a)}
              detail={`${a.reason || 'Motif non renseigné'} · ${formatDurationMinutes(
                a.hoursMissed * 60 + a.minutesMissed
              )}`}
              status={
                a.justified
                  ? { label: 'Justifiée', className: 'text-emerald-400' }
                  : { label: 'Non justifiée', className: 'text-rose-400' }
              }
            />
          ))}
          {delays.map((d) => (
            <AttendanceCard
              key={d.id}
              title={`Retard · ${d.minutes} min`}
              detail={`${formatDateShort(d.date)} · ${d.reason || d.justification || 'Motif non renseigné'}`}
              status={
                d.justified
                  ? { label: 'Justifié', className: 'text-emerald-400' }
                  : { label: 'Non justifié', className: 'text-amber-400' }
              }
            />
          ))}
          {punishments.map((p) => (
            <AttendanceCard
              key={p.id}
              title={p.title}
              detail={[formatDateShort(p.dateGiven), `par ${p.giver}`, ...p.reasons].join(' · ')}
              status={
                p.durationMinutes > 0
                  ? { label: formatDurationMinutes(p.durationMinutes), className: 'text-orange-300' }
                  : undefined
              }
            >
              {p.workToDo && <div className="text-zinc-400">Travail : {p.workToDo}</div>}
              {p.circumstances && <div className="text-zinc-400">Circonstances : {p.circumstances}</div>}
            </AttendanceCard>
          ))}
          {observations.map((o) => (
            <AttendanceCard
              key={o.id}
              title={o.name}
              detail={[formatDateShort(o.date), o.subject, o.reason].filter(Boolean).join(' · ')}
            />
          ))}
        </>
      )}
    </div>
  );
};

/* ================= MENUS (MIDI vs SOIR INTERNAT) ================= */
const MobileMealCard: React.FC<{ kind: 'lunch' | 'dinner'; meal?: MealDTO }> = ({ kind, meal }) => {
  const isLunch = kind === 'lunch';
  const courses = meal
    ? [
        { label: 'Entrée', items: meal.entry },
        { label: 'Plat', items: meal.main },
        { label: 'Accompagnement', items: meal.side },
        { label: 'Fromage', items: meal.fromage },
        { label: 'Dessert', items: meal.dessert },
        { label: 'Boisson', items: meal.drink },
      ].filter((c) => c.items.length > 0)
    : [];
  return (
    <div
      className={`p-3.5 rounded-2xl border space-y-2.5 ${
        isLunch
          ? 'bg-amber-500/[0.05] border-amber-500/20'
          : 'bg-accent/[0.06] border-accent/25'
      }`}
    >
      <div className="flex items-center gap-2 text-xs font-bold text-white">
        {isLunch ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4 text-accent" />}
        <span>{isLunch ? 'Midi (Déjeuner)' : 'Soir · Internat (Dîner)'}</span>
      </div>
      {courses.length === 0 ? (
        <div className="text-xs text-zinc-500">Aucun menu renseigné.</div>
      ) : (
        courses.map((c) => (
          <div key={c.label} className="text-xs">
            <div className="text-[10px] uppercase text-zinc-500 font-semibold">{c.label}</div>
            {c.items.map((f, i) => (
              <div key={i} className="text-zinc-100">
                {f.name}
                <span className="flex flex-wrap gap-1 my-0.5 empty:hidden">
                  {f.labels.map((l) => (
                    <Tag key={l.name} className="bg-emerald-500/15 text-emerald-300">
                      {l.name}
                    </Tag>
                  ))}
                  {f.allergens.map((a) => (
                    <Tag key={a.name} className="bg-rose-500/12 text-rose-300">
                      {a.name}
                    </Tag>
                  ))}
                </span>
              </div>
            ))}
          </div>
        ))
      )}
    </div>
  );
};

export const MobileMenus: React.FC<{
  menus: MenuDayDTO[] | null;
  error?: string | null;
  loading: boolean;
  selectedDate: Date;
  onChangeDate: (d: Date) => void;
}> = ({ menus, error, loading, selectedDate, onChangeDate }) => {
  const [filter, setFilter] = useState<'both' | 'lunch' | 'dinner'>('both');
  const [showPast, setShowPast] = useState(false);
  const days = menus ?? [];
  const { past, upcoming } = splitPastDays(days);
  const hasDinner = days.some((d) => Boolean(d.dinner));

  const shift = (delta: number) => {
    const n = new Date(selectedDate);
    n.setDate(n.getDate() + delta * 7);
    onChangeDate(n);
  };

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold text-white">Cantine</h1>
        <div className="flex items-center gap-1 bg-[#0F0F16] border border-white/[0.07] rounded-xl p-1">
          <button onClick={() => shift(-1)} className="p-1 text-zinc-400">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={() => onChangeDate(getInitialSchoolDate())}
            className="px-2 text-[11px] font-medium text-zinc-200"
          >
            Sem. du {formatDateShort(getMondayOfWeek(selectedDate).toISOString())}
          </button>
          <button onClick={() => shift(1)} className="p-1 text-zinc-400">
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#0D0D13] border border-white/[0.06] text-xs">
        <button
          onClick={() => setFilter('both')}
          className={`py-1.5 rounded-lg font-semibold ${filter === 'both' ? 'bg-accent text-black' : 'text-zinc-400'}`}
        >
          Midi & Soir
        </button>
        <button
          onClick={() => setFilter('lunch')}
          className={`py-1.5 rounded-lg font-semibold ${filter === 'lunch' ? 'bg-amber-400 text-black' : 'text-zinc-400'}`}
        >
          Midi
        </button>
        <button
          onClick={() => setFilter('dinner')}
          className={`py-1.5 rounded-lg font-semibold ${filter === 'dinner' ? 'bg-accent text-black' : 'text-zinc-400'}`}
        >
          Soir (Internat)
        </button>
      </div>

      {!menus && error ? (
        <LoadError message={error} onRetry={() => onChangeDate(selectedDate)} />
      ) : days.length === 0 ? (
        <div className="py-14 text-center text-xs text-zinc-500">
          {loading ? 'Chargement…' : 'Aucun menu cette semaine.'}
        </div>
      ) : (
        <>
          {past.length > 0 && !showPast && (
            <button onClick={() => setShowPast(true)} className="text-[11.5px] font-medium text-zinc-400">
              Voir aussi le début de la semaine ({past.length} {past.length > 1 ? 'jours' : 'jour'})
            </button>
          )}
          {(showPast ? days : upcoming).map((day) => (
            <div key={day.date} className="space-y-2.5">
              <div className="text-xs font-bold text-zinc-300">
                {formatDateFull(day.date)}
                {isSameDay(new Date(day.date), new Date()) && (
                  <span className="ml-2 text-accent">Aujourd'hui</span>
                )}
              </div>
              {(filter === 'both' || filter === 'lunch') && (
                <MobileMealCard kind="lunch" meal={day.lunch} />
              )}
              {((filter === 'both' && hasDinner) || filter === 'dinner') && (
                <MobileMealCard kind="dinner" meal={day.dinner} />
              )}
            </div>
          ))}
        </>
      )}
    </div>
  );
};

/* ================= SETTINGS (STUDIO DE PERSONNALISATION) ================= */
export const MobileSettingsView: React.FC<{
  profile: StudentProfile;
  settings: MobileSettings;
  checkingUpdate: boolean;
  updateFeedback: { text: string; isError: boolean } | null;
  onUpdateSettings: (partial: Partial<MobileSettings>) => void;
  onCheckUpdate: () => void;
  onLogout: () => void;
}> = ({ profile, settings, checkingUpdate, updateFeedback, onUpdateSettings, onCheckUpdate, onLogout }) => {
  const activeHex = resolveMobileAccentHex(settings);
  const [hexInput, setHexInput] = useState(activeHex);
  useEffect(() => setHexInput(activeHex), [activeHex]);

  const backgrounds: Array<{ id: BackgroundTheme; label: string; swatch: string }> = [
    { id: 'obsidian', label: 'Obsidian', swatch: '#07070A' },
    { id: 'amoled', label: 'AMOLED', swatch: '#000000' },
    { id: 'midnight', label: 'Minuit', swatch: '#060A16' },
    { id: 'graphite', label: 'Graphite', swatch: '#14151B' },
    { id: 'aurora', label: 'Aurore', swatch: '#0B0714' },
  ];

  const shapes: Array<{ id: ShapeStyle; label: string; previewClass: string }> = [
    { id: 'sharp', label: 'Carré', previewClass: 'rounded-[3px]' },
    { id: 'balanced', label: 'Équilibré', previewClass: 'rounded-lg' },
    { id: 'rounded', label: 'Arrondi', previewClass: 'rounded-2xl' },
    { id: 'pill', label: 'Bulle', previewClass: 'rounded-full' },
  ];

  const cardStyles: Array<{ id: CardStyle; label: string; desc: string }> = [
    { id: 'solid', label: 'Mat', desc: 'Obsidian net' },
    { id: 'glass', label: 'Verre', desc: 'Translucide' },
    { id: 'outline', label: 'Néon', desc: 'Contour fin' },
  ];

  const densities: Array<{ id: DensityStyle; label: string }> = [
    { id: 'compact', label: 'Compact' },
    { id: 'normal', label: 'Normal' },
    { id: 'spacious', label: 'Aéré' },
  ];

  const fontScales: Array<{ id: FontScale; label: string }> = [
    { id: 'sm', label: 'Petit' },
    { id: 'md', label: 'Normal' },
    { id: 'lg', label: 'Grand' },
  ];

  const startupTabs: Array<{ id: NonNullable<MobileSettings['defaultTab']>; label: string }> = [
    { id: 'dashboard', label: 'Accueil' },
    { id: 'timetable', label: 'Cours' },
    { id: 'homework', label: 'Devoirs' },
    { id: 'grades', label: 'Notes' },
  ];

  const courseStyles: Array<{ id: CourseCardStyle; label: string }> = [
    { id: 'left', label: 'Barre' },
    { id: 'border', label: 'Contour' },
    { id: 'tinted', label: 'Teinté' },
  ];

  const widgets = settings.dashboardWidgets ?? DEFAULT_MOBILE_SETTINGS.dashboardWidgets!;

  const commitHex = (raw: string) => {
    setHexInput(raw);
    const cleaned = raw.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(cleaned)) {
      onUpdateSettings({ accent: 'custom', customAccentHex: cleaned.toUpperCase() });
    }
  };

  return (
    <div className="p-4 space-y-4 pb-8">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-white">Personnalisation</h1>
          <p className="text-[11px] text-zinc-400">Couleurs, formes et disposition sur mesure</p>
        </div>
        <button
          onClick={() => onUpdateSettings({ ...DEFAULT_MOBILE_SETTINGS })}
          className="px-2.5 py-1.5 rounded-xl bg-white/[0.05] border border-white/[0.08] text-[11px] text-zinc-300 font-medium inline-flex items-center gap-1.5 shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Réinitialiser
        </button>
      </div>

      {/* Live Preview Card */}
      <div className="p-4 rounded-2xl bg-[#0D0D14] border border-white/[0.08] space-y-2.5 relative overflow-hidden">
        <div className="flex items-center justify-between">
          <span className="text-[10.5px] font-semibold uppercase tracking-wider text-accent inline-flex items-center gap-1">
            <Eye className="w-3.5 h-3.5" /> Aperçu en direct
          </span>
          <span className="px-2 py-0.5 rounded-full bg-accent text-black text-[10px] font-bold">
            Noctis v{APP_VERSION}
          </span>
        </div>
        <div className="p-3 rounded-xl bg-[#13131D] border border-white/[0.07] flex items-center gap-3">
          <div className="w-1.5 h-9 rounded-full shrink-0 bg-accent" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-white truncate">Mathématiques</span>
              <span className="px-1.5 py-0.5 rounded-full bg-accent/20 text-accent text-[9.5px] font-bold">
                EN COURS
              </span>
            </div>
            <div className="text-[11px] text-zinc-400 mt-0.5">08:00 – 10:00 · Salle E 001</div>
          </div>
        </div>
      </div>

      {/* Accent Colors + Custom Picker */}
      <div className="p-4 rounded-2xl bg-[#0D0D14] border border-white/[0.06] space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-white">
            <Palette className="w-4 h-4 text-accent" /> Couleur d'accentuation
          </div>
          <span className="text-[11px] font-mono text-zinc-400">{activeHex.toUpperCase()}</span>
        </div>
        <div className="grid grid-cols-4 gap-2">
          {MOBILE_ACCENT_PRESETS.map((a) => (
            <button
              key={a.id}
              onClick={() => onUpdateSettings({ accent: a.id, customAccentHex: a.hex })}
              className={`p-2 rounded-xl border text-center transition-all ${
                settings.accent === a.id
                  ? 'border-accent bg-accent/10'
                  : 'border-white/[0.06] bg-[#12121A]'
              }`}
            >
              <span
                className="block w-5 h-5 rounded-full mx-auto mb-1 border border-white/20"
                style={{ backgroundColor: a.hex }}
              />
              <span className="text-[10px] text-zinc-200 block truncate">{a.label}</span>
            </button>
          ))}
        </div>

        {/* Custom Unlimited Color Picker */}
        <div className="pt-2 border-t border-white/[0.06] flex items-center gap-2.5">
          <label className="relative w-10 h-10 rounded-xl overflow-hidden border border-white/15 shrink-0 cursor-pointer flex items-center justify-center">
            <input
              type="color"
              value={/^#[0-9a-fA-F]{6}$/.test(activeHex) ? activeHex : '#8B74FF'}
              onChange={(e) => commitHex(e.target.value)}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
            <span className="w-full h-full block" style={{ backgroundColor: activeHex }} />
            <Pipette className="w-4 h-4 text-black/80 absolute pointer-events-none drop-shadow" />
          </label>
          <div className="flex-1 min-w-0">
            <div className="text-[11px] font-semibold text-white">Couleur personnalisée</div>
            <div className="text-[10px] text-zinc-500">Palette libre ou code HEX</div>
          </div>
          <input
            type="text"
            value={hexInput}
            onChange={(e) => commitHex(e.target.value)}
            maxLength={7}
            placeholder="#8B74FF"
            className="w-24 px-2.5 py-1.5 rounded-xl bg-[#09090F] border border-white/[0.1] text-xs font-mono text-white text-center uppercase"
          />
        </div>
      </div>

      {/* Background Theme + Ambient Glow */}
      <div className="p-4 rounded-2xl bg-[#0D0D14] border border-white/[0.06] space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-white">
          <Layers className="w-4 h-4 text-accent" /> Fond & Ambiance
        </div>
        <div className="grid grid-cols-5 gap-1.5">
          {backgrounds.map((bg) => {
            const active = (settings.background || 'obsidian') === bg.id;
            return (
              <button
                key={bg.id}
                onClick={() => onUpdateSettings({ background: bg.id })}
                className={`p-2 rounded-xl border text-center ${
                  active ? 'border-accent bg-accent/10' : 'border-white/[0.06] bg-[#12121A]'
                }`}
              >
                <span
                  className="block w-6 h-6 rounded-lg mx-auto mb-1 border border-white/15"
                  style={{ backgroundColor: bg.swatch }}
                />
                <span className="text-[9.5px] text-zinc-200 block truncate">{bg.label}</span>
              </button>
            );
          })}
        </div>
        <button
          onClick={() => onUpdateSettings({ glowEnabled: settings.glowEnabled === false })}
          className="w-full pt-2 border-t border-white/[0.06] flex items-center justify-between text-left"
        >
          <div>
            <div className="text-xs font-medium text-white">Halo lumineux d'ambiance</div>
            <div className="text-[10.5px] text-zinc-500">Reflet discret de ta couleur en haut</div>
          </div>
          <span
            className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center ${
              settings.glowEnabled !== false ? 'bg-accent justify-end' : 'bg-zinc-700 justify-start'
            }`}
          >
            <span className="w-5 h-5 rounded-full bg-white shadow" />
          </span>
        </button>
      </div>

      {/* Shapes & Card Surface */}
      <div className="p-4 rounded-2xl bg-[#0D0D14] border border-white/[0.06] space-y-3.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-white">
          <Sliders className="w-4 h-4 text-accent" /> Formes & Style des cartes
        </div>
        <div className="grid grid-cols-4 gap-2">
          {shapes.map((sh) => {
            const active = (settings.shape || 'rounded') === sh.id;
            return (
              <button
                key={sh.id}
                onClick={() => onUpdateSettings({ shape: sh.id })}
                className={`p-2.5 rounded-xl border text-center ${
                  active ? 'border-accent bg-accent/10' : 'border-white/[0.06] bg-[#12121A]'
                }`}
              >
                <span
                  className={`block w-8 h-5 mx-auto mb-1.5 border-2 ${sh.previewClass} ${
                    active ? 'border-accent bg-accent/25' : 'border-zinc-500 bg-white/[0.04]'
                  }`}
                />
                <span className="text-[10px] text-zinc-200">{sh.label}</span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-3 gap-2">
          {cardStyles.map((cs) => {
            const active = (settings.cardStyle || 'solid') === cs.id;
            return (
              <button
                key={cs.id}
                onClick={() => onUpdateSettings({ cardStyle: cs.id })}
                className={`p-2.5 rounded-xl border text-left ${
                  active ? 'border-accent bg-accent/10' : 'border-white/[0.06] bg-[#12121A]'
                }`}
              >
                <div className="text-xs font-semibold text-white">{cs.label}</div>
                <div className="text-[10px] text-zinc-400">{cs.desc}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Density & Typography */}
      <div className="p-4 rounded-2xl bg-[#0D0D14] border border-white/[0.06] space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-white">
          <Type className="w-4 h-4 text-accent" /> Densité & Taille du texte
        </div>
        <div className="space-y-2">
          <div className="text-[10.5px] text-zinc-400">Espacement</div>
          <div className="grid grid-cols-3 gap-1.5">
            {densities.map((d) => (
              <button
                key={d.id}
                onClick={() => onUpdateSettings({ density: d.id })}
                className={`py-2 rounded-xl border text-xs font-semibold ${
                  (settings.density || 'normal') === d.id
                    ? 'bg-accent text-black border-accent'
                    : 'bg-[#12121A] border-white/[0.06] text-zinc-300'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-2">
          <div className="text-[10.5px] text-zinc-400">Taille du texte</div>
          <div className="grid grid-cols-3 gap-1.5">
            {fontScales.map((fs) => (
              <button
                key={fs.id}
                onClick={() => onUpdateSettings({ fontScale: fs.id })}
                className={`py-2 rounded-xl border text-xs font-semibold ${
                  (settings.fontScale || 'md') === fs.id
                    ? 'bg-accent text-black border-accent'
                    : 'bg-[#12121A] border-white/[0.06] text-zinc-300'
                }`}
              >
                {fs.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Layout, Startup Tab & Timetable Customization */}
      <div className="p-4 rounded-2xl bg-[#0D0D14] border border-white/[0.06] space-y-3.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-white">
          <LayoutGrid className="w-4 h-4 text-accent" /> Disposition & Accueil
        </div>

        <div className="space-y-2">
          <div className="text-[10.5px] text-zinc-400">Onglet au démarrage</div>
          <div className="grid grid-cols-4 gap-1.5">
            {startupTabs.map((t) => (
              <button
                key={t.id}
                onClick={() => onUpdateSettings({ defaultTab: t.id })}
                className={`py-2 rounded-xl border text-[11px] font-semibold ${
                  (settings.defaultTab || 'dashboard') === t.id
                    ? 'bg-accent text-black border-accent'
                    : 'bg-[#12121A] border-white/[0.06] text-zinc-300'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2 pt-1 border-t border-white/[0.06]">
          <div className="text-[10.5px] text-zinc-400">Blocs affichés sur l'accueil</div>
          {(
            [
              { key: 'showKpis', label: 'Indicateurs (Moyenne / Devoirs / Infos)' },
              { key: 'showTimetable', label: 'Cours du jour / lendemain' },
              { key: 'showHomework', label: 'Devoirs à faire' },
            ] as const
          ).map((w) => {
            const on = widgets[w.key] !== false;
            return (
              <button
                key={w.key}
                onClick={() =>
                  onUpdateSettings({
                    dashboardWidgets: {
                      ...widgets,
                      [w.key]: !on,
                    },
                  })
                }
                className="w-full py-1.5 flex items-center justify-between text-left"
              >
                <span className="text-xs text-zinc-200">{w.label}</span>
                <span
                  className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
                    on ? 'bg-accent justify-end' : 'bg-zinc-700 justify-start'
                  }`}
                >
                  <span className="w-4 h-4 rounded-full bg-white shadow" />
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Timetable Card Style & Breaks */}
      <div className="p-4 rounded-2xl bg-[#0D0D14] border border-white/[0.06] space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-white">
          <CalendarDays className="w-4 h-4 text-accent" /> Emploi du temps
        </div>
        <div className="space-y-2">
          <div className="text-[10.5px] text-zinc-400">Style des cartes de cours</div>
          <div className="grid grid-cols-3 gap-1.5">
            {courseStyles.map((cs) => (
              <button
                key={cs.id}
                onClick={() => onUpdateSettings({ courseCardStyle: cs.id })}
                className={`py-2 rounded-xl border text-xs font-semibold ${
                  (settings.courseCardStyle || 'left') === cs.id
                    ? 'bg-accent text-black border-accent'
                    : 'bg-[#12121A] border-white/[0.06] text-zinc-300'
                }`}
              >
                {cs.label}
              </button>
            ))}
          </div>
        </div>
        <button
          onClick={() => onUpdateSettings({ showBreaks: settings.showBreaks === false })}
          className="w-full pt-2 border-t border-white/[0.06] flex items-center justify-between text-left"
        >
          <div>
            <div className="text-xs font-medium text-white">Afficher les pauses</div>
            <div className="text-[10.5px] text-zinc-500">Pause déjeuner & créneaux libres</div>
          </div>
          <span
            className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center ${
              settings.showBreaks !== false ? 'bg-accent justify-end' : 'bg-zinc-700 justify-start'
            }`}
          >
            <span className="w-5 h-5 rounded-full bg-white shadow" />
          </span>
        </button>
      </div>

      {/* App Version & Updater */}
      <div className="p-4 rounded-2xl bg-[#0D0D14] border border-white/[0.06] space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-white">
            <DownloadCloud className="w-4 h-4 text-accent" /> Noctis Android v{APP_VERSION}
          </div>
          <button
            onClick={onCheckUpdate}
            disabled={checkingUpdate}
            className="px-3 py-1.5 rounded-xl bg-accent/15 text-accent text-xs font-semibold inline-flex items-center gap-1"
          >
            {checkingUpdate ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            Vérifier
          </button>
        </div>
        {updateFeedback && (
          <div className={`text-xs ${updateFeedback.isError ? 'text-amber-300' : 'text-emerald-300'}`}>
            {updateFeedback.text}
          </div>
        )}
      </div>

      {/* Account */}
      <div className="p-4 rounded-2xl bg-[#0D0D14] border border-white/[0.06] space-y-3">
        <div className="text-xs text-white font-semibold">{profile.name} · {profile.className}</div>
        <div className="text-[11px] text-zinc-400">{profile.establishmentName}</div>
        <button
          onClick={onLogout}
          className="w-full py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-bold flex items-center justify-center gap-2"
        >
          <LogOut className="w-4 h-4" /> Se déconnecter
        </button>
      </div>
    </div>
  );
};
