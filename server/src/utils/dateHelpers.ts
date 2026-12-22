//Contains the streak algorithms.
import { DateTime } from 'luxon';

export const BACKFILL_WINDOW_DAYS = 7;
export const LONGEST_STREAK_UNLOCK = 7;
/** Rest days ("streak freezes") each user can take per calendar month. */
export const REST_DAYS_PER_MONTH = 2;

/** Convert a UTC instant (or now) into YYYY-MM-DD in the user's IANA timezone. */
export function getLocalDayString(timezone: string, inputDate: string | Date | null = null): string {
  const instant = inputDate ? DateTime.fromJSDate(new Date(inputDate)) : DateTime.now();
  return instant.setZone(timezone).toISODate() || '';
}

/**
2026-03-10T14:30Z - UTC
        +
Asia/Kolkata - User's timezone
        ↓
2026-03-10 - User's local day calendar
 */

export function isFutureDate(targetLocalDateStr: string, timezone: string): boolean {
  return targetLocalDateStr > getLocalDayString(timezone);
}

export function shiftLocalDay(isoDate: string, days: number): string {
  return DateTime.fromISO(isoDate).plus({ days }).toISODate() || '';
}

export function daysBetween(fromIso: string, toIso: string): number {
  return DateTime.fromISO(toIso).diff(DateTime.fromISO(fromIso), 'days').days;
}

/** 1 = Monday … 7 = Sunday (ISO weekday, same as Luxon). */
export function weekdayOf(isoDate: string): number {
  return DateTime.fromISO(isoDate).weekday;
}

export function listLocalDatesInclusive(fromIso: string, toIso: string): string[] {
  if (!fromIso || !toIso || fromIso > toIso) return [];
  const dates: string[] = [];
  let cursor = fromIso;
  while (cursor <= toIso) {
    dates.push(cursor);
    cursor = shiftLocalDay(cursor, 1);
  }
  return dates;
}

/* ------------------------------------------------------------------ */
/*  Schedules and pauses                                               */
/* ------------------------------------------------------------------ */

/**
 * A habit's schedule is a list of changes: "from this day on, it is due on these weekdays".
 * Keeping the history means editing a schedule only affects the future — old days are judged
 * by the schedule that was active back then, so a past streak never breaks retroactively.
 * days = [] means every day. Habits created before schedules existed have no entries → daily.
 */
export type ScheduleEntry = { from: string; days: number[] };
/** A pause covers from ≤ day < to. to = '' means "still paused". */
export type PauseRange = { from: string; to: string };

export type HabitForAccountStreak = {
  createdLocalDate: string;
  completedDates: string[];
  schedule?: ScheduleEntry[];
  pausedRanges?: PauseRange[];
};

export function scheduleDaysOn(habit: HabitForAccountStreak, day: string): number[] {
  let days: number[] = [];
  for (const entry of habit.schedule || []) {
    if (entry.from <= day) days = entry.days || [];
  }
  return days;
}

export function isPausedOn(habit: HabitForAccountStreak, day: string): boolean {
  return (habit.pausedRanges || []).some((r) => r.from <= day && (!r.to || day < r.to));
}

/** Is this habit something the user is expected to do on this local day? */
export function isHabitDueOn(habit: HabitForAccountStreak, day: string): boolean {
  if (!habit.createdLocalDate || habit.createdLocalDate > day) return false;
  if (isPausedOn(habit, day)) return false;
  const days = scheduleDaysOn(habit, day);
  return days.length === 0 || days.includes(weekdayOf(day));
}

/* ------------------------------------------------------------------ */
/*  Day status → streaks                                               */
/* ------------------------------------------------------------------ */

/**
 * done    → every habit due that day was completed (counts toward the streak)
 * missed  → something due was not completed (breaks the streak; today = "still pending")
 * neutral → nothing was due, or it was a rest day (skipped: neither breaks nor counts)
 */
export type DayStatus = 'done' | 'missed' | 'neutral';

type Prepared = { habit: HabitForAccountStreak; done: Set<string> };

function prepare(habits: HabitForAccountStreak[]): Prepared[] {
  return habits.map((habit) => ({ habit, done: new Set(habit.completedDates.filter(Boolean)) }));
}

function accountDayStatus(prepared: Prepared[], day: string, restDays: Set<string>): DayStatus {
  const due = prepared.filter((p) => isHabitDueOn(p.habit, day));
  if (due.length > 0 && due.every((p) => p.done.has(day))) return 'done';
  if (due.length === 0 || restDays.has(day)) return 'neutral';
  return 'missed';
}

function habitDayStatus(p: Prepared, day: string, restDays: Set<string>): DayStatus {
  if (p.done.has(day)) return 'done';            // doing it on an off day still counts
  if (!isHabitDueOn(p.habit, day) || restDays.has(day)) return 'neutral';
  return 'missed';
}

/**
 * Walk the calendar from `firstDay` to today.
 * current: today counts only once it is done (an unfinished today is "pending", not a miss);
 *          going back, done days add 1, neutral days are skipped, the first missed day stops it.
 * longest: the best run anywhere, using the same rules.
 */
function streaksFromStatus(firstDay: string, todayStr: string, statusOf: (day: string) => DayStatus) {
  const days = listLocalDatesInclusive(firstDay, todayStr);
  const status = days.map(statusOf);

  let longestStreak = 0;
  let run = 0;
  status.forEach((s, i) => {
    if (s === 'done') run += 1;
    else if (s === 'missed' && i < days.length - 1) run = 0; // a pending today doesn't end a run
    if (run > longestStreak) longestStreak = run;
  });

  let currentStreak = 0;
  for (let i = days.length - 1; i >= 0; i -= 1) {
    const s = status[i];
    if (s === 'done') currentStreak += 1;
    else if (s === 'missed') {
      if (i === days.length - 1) continue; // today is still in progress
      break;
    }
  }
  return { currentStreak, longestStreak };
}

/** Plain consecutive-days streak (kept for simple callers and tests). */
export function computeConsecutiveStreaks(completedDates: string[], todayStr: string) {
  const sorted = [...new Set(completedDates.filter(Boolean))].sort();
  if (sorted.length === 0) return { currentStreak: 0, longestStreak: 0 };
  const done = new Set(sorted);
  return streaksFromStatus(sorted[0]!, todayStr, (d) => (done.has(d) ? 'done' : 'missed'));
}

/** Per-habit streak + 30-day completion rate, respecting its schedule, pauses and rest days. */
export function computeHabitStats(habit: HabitForAccountStreak, todayStr: string, restDayList: string[] = []) {
  const p = prepare([habit])[0]!;
  const restDays = new Set(restDayList);
  const firstDay = [habit.createdLocalDate, ...p.done].filter(Boolean).sort()[0];
  if (!firstDay) return { currentStreak: 0, longestStreak: 0, completionRate: 0 };
  const { currentStreak, longestStreak } = streaksFromStatus(firstDay, todayStr, (d) => habitDayStatus(p, d, restDays));

  // Completion rate over the last 30 local days: completed due-days / due-days.
  // Today only counts once it's done, so the rate doesn't dip every morning.
  const windowStart = shiftLocalDay(todayStr, -29);
  let due = 0;
  let completed = 0;
  for (const day of listLocalDatesInclusive(windowStart, todayStr)) {
    if (!isHabitDueOn(habit, day) || (restDays.has(day) && !p.done.has(day))) continue;
    if (day === todayStr && !p.done.has(day)) continue;
    due += 1;
    if (p.done.has(day)) completed += 1;
  }
  const completionRate = due > 0 ? Math.round((completed / due) * 100) : 0;
  return { currentStreak, longestStreak, completionRate };
}

export function displayLongestStreak(longestStreak: number): number {
  return longestStreak >= LONGEST_STREAK_UNLOCK ? longestStreak : 0;
}

function firstTrackedDay(habits: HabitForAccountStreak[]): string | null {
  return habits.map((h) => h.createdLocalDate).filter(Boolean).sort()[0] || null;
}

export type AccountStreakResult = {
  currentStreak: number;
  longestStreak: number;
  displayedLongestStreak: number;
  longestUnlocked: boolean;
  hasOpenMiss: boolean;
  hasExpiredMiss: boolean;
  mood: 'ok' | 'upset';
  message: string | null;
};

export function computeAccountStreaks(habits: HabitForAccountStreak[], todayStr: string, restDayList: string[] = []): AccountStreakResult {
  const prepared = prepare(habits);
  const restDays = new Set(restDayList);
  const firstDay = firstTrackedDay(habits);
  const statusOf = (day: string) => accountDayStatus(prepared, day, restDays);

  const { currentStreak, longestStreak } = firstDay
    ? streaksFromStatus(firstDay, todayStr, statusOf)
    : { currentStreak: 0, longestStreak: 0 };

  // Missed days before today: inside the backfill window they can still be fixed ("open"),
  // older ones are permanent ("expired").
  let hasOpenMiss = false;
  let hasExpiredMiss = false;
  if (firstDay) {
    const graceStart = shiftLocalDay(todayStr, -BACKFILL_WINDOW_DAYS);
    for (const day of listLocalDatesInclusive(firstDay, shiftLocalDay(todayStr, -1))) {
      if (statusOf(day) !== 'missed') continue;
      if (day >= graceStart) hasOpenMiss = true;
      else hasExpiredMiss = true;
    }
  }

  const displayedLongestStreak = displayLongestStreak(longestStreak);
  const longestUnlocked = longestStreak >= LONGEST_STREAK_UNLOCK;

  let mood: 'ok' | 'upset' = 'ok';
  let message: string | null = null;

  // Only warn while the reset is still "live" (no new run yet). Previously any expired miss, however
  // old, kept this warning on screen forever — even during a fresh 20-day streak.
  if (hasExpiredMiss && currentStreak === 0) {
    mood = 'upset';
    message = longestUnlocked
      ? 'A missed habit passed its 7-day backfill window, so current progress reset to 0. Your longest streak milestone remains saved. Start a new run today.'
      : 'A missed habit passed its 7-day backfill window, so current progress reset to 0. Start a new run and reach 7 consistent days to unlock your longest streak.';
  }

  return { currentStreak, longestStreak, displayedLongestStreak, longestUnlocked, hasOpenMiss, hasExpiredMiss, mood, message };
}

/** Days in the backfill window (before today) that are still missed — candidates for backfill or a rest day. */
export function listOpenMissDays(habits: HabitForAccountStreak[], todayStr: string, restDayList: string[] = []): string[] {
  const prepared = prepare(habits);
  const restDays = new Set(restDayList);
  const from = shiftLocalDay(todayStr, -BACKFILL_WINDOW_DAYS);
  return listLocalDatesInclusive(from, shiftLocalDay(todayStr, -1)).filter((d) => accountDayStatus(prepared, d, restDays) === 'missed');
}

/* ------------------------------------------------------------------ */
/*  Streak-risk detection (drives the rare "about to lose it" emails)  */
/* ------------------------------------------------------------------ */

/** Only streaks at least this long are worth an email. Smaller ones are not "very sensitive". */
export const STREAK_ALERT_MIN = 3;

export type StreakRisk =
  | { type: 'ends-tonight'; streak: number; pendingHabits: number }
  | { type: 'backfill-expires-tonight'; missedDay: string };

/**
 * Decide whether the user is about to lose a streak *today*. Returns null when nothing is at risk.
 *
 * 1. ends-tonight: the current streak is >= STREAK_ALERT_MIN and habits due today are unfinished
 *    (and today isn't a rest day). If today stays incomplete, the streak shows 0 tomorrow.
 * 2. backfill-expires-tonight: a missed day is exactly 7 days old, so today is the last day it can
 *    be backfilled (or turned into a rest day). After midnight the miss becomes permanent.
 *    Only sent when the user was active in the last 3 days, so inactive users are not emailed every day.
 */
export function findStreakRisk(habits: HabitForAccountStreak[], todayStr: string, restDayList: string[] = []): StreakRisk | null {
  const prepared = prepare(habits);
  const restDays = new Set(restDayList);

  const { currentStreak } = computeAccountStreaks(habits, todayStr, restDayList);
  if (currentStreak >= STREAK_ALERT_MIN && accountDayStatus(prepared, todayStr, restDays) === 'missed') {
    const pendingHabits = prepared.filter((p) => isHabitDueOn(p.habit, todayStr) && !p.done.has(todayStr)).length;
    return { type: 'ends-tonight', streak: currentStreak, pendingHabits };
  }

  const lastChanceDay = shiftLocalDay(todayStr, -BACKFILL_WINDOW_DAYS);
  const recentlyActive = habits.some((h) => h.completedDates.some((d) => d >= shiftLocalDay(todayStr, -2)));
  if (recentlyActive && accountDayStatus(prepared, lastChanceDay, restDays) === 'missed') {
    return { type: 'backfill-expires-tonight', missedDay: lastChanceDay };
  }

  return null;
}
