import { DateTime } from 'luxon';

export const BACKFILL_WINDOW_DAYS = 7;
export const LONGEST_STREAK_UNLOCK = 7;

/** Convert a UTC instant (or now) into YYYY-MM-DD in the user's IANA timezone. */
export function getLocalDayString(timezone: string, inputDate: string | Date | null = null): string {
  const instant = inputDate ? DateTime.fromJSDate(new Date(inputDate)) : DateTime.now();
  return instant.setZone(timezone).toISODate() || '';
}

export function isFutureDate(targetLocalDateStr: string, timezone: string): boolean {
  return targetLocalDateStr > getLocalDayString(timezone);
}

export function shiftLocalDay(isoDate: string, days: number): string {
  return DateTime.fromISO(isoDate).plus({ days }).toISODate() || '';
}

export function daysBetween(fromIso: string, toIso: string): number {
  return DateTime.fromISO(toIso).diff(DateTime.fromISO(fromIso), 'days').days;
}

/**
 * Consecutive local-day streaks. currentStreak ends today, or yesterday if today
 * is not logged — the frontend never decides whether a streak is still alive.
 */
export function computeConsecutiveStreaks(completedDates: string[], todayStr: string): {
  currentStreak: number;
  longestStreak: number;
} {
  const uniqueSorted = [...new Set(completedDates.filter(Boolean))].sort();
  let longestStreak = 0;
  let runningStreak = 0;
  let previousDate: DateTime | null = null;

  for (const dateStr of uniqueSorted) {
    const currentDate = DateTime.fromISO(dateStr);
    if (!previousDate) {
      runningStreak = 1;
    } else {
      const diff = currentDate.diff(previousDate, 'days').days;
      runningStreak = diff === 1 ? runningStreak + 1 : 1;
    }
    if (runningStreak > longestStreak) longestStreak = runningStreak;
    previousDate = currentDate;
  }

  const dateSet = new Set(uniqueSorted);
  const yesterdayStr = shiftLocalDay(todayStr, -1);
  let cursor: string | null = dateSet.has(todayStr)
    ? todayStr
    : dateSet.has(yesterdayStr)
      ? yesterdayStr
      : null;

  let currentStreak = 0;
  while (cursor && dateSet.has(cursor)) {
    currentStreak += 1;
    cursor = shiftLocalDay(cursor, -1);
  }

  return { currentStreak, longestStreak };
}

export function displayLongestStreak(longestStreak: number): number {
  return longestStreak >= LONGEST_STREAK_UNLOCK ? longestStreak : 0;
}

export type HabitForAccountStreak = {
  createdLocalDate: string;
  completedDates: string[];
};

export function habitsActiveOn(habits: HabitForAccountStreak[], localDate: string): HabitForAccountStreak[] {
  return habits.filter((habit) => habit.createdLocalDate && habit.createdLocalDate <= localDate);
}

export function isPerfectLocalDay(habits: HabitForAccountStreak[], localDate: string): boolean {
  const active = habitsActiveOn(habits, localDate);
  if (active.length === 0) return false;
  return active.every((habit) => habit.completedDates.includes(localDate));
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

export function collectPerfectDays(habits: HabitForAccountStreak[], todayStr: string): string[] {
  const starts = habits.map((h) => h.createdLocalDate).filter(Boolean).sort();
  if (starts.length === 0) return [];
  return listLocalDatesInclusive(starts[0]!, todayStr).filter((day) => isPerfectLocalDay(habits, day));
}

export function findMissFlags(habits: HabitForAccountStreak[], todayStr: string): {
  hasOpenMiss: boolean;
  hasExpiredMiss: boolean;
} {
  const starts = habits.map((h) => h.createdLocalDate).filter(Boolean).sort();
  if (starts.length === 0) return { hasOpenMiss: false, hasExpiredMiss: false };

  const yesterday = shiftLocalDay(todayStr, -1);
  const graceStart = shiftLocalDay(todayStr, -BACKFILL_WINDOW_DAYS);
  let hasOpenMiss = false;
  let hasExpiredMiss = false;

  for (const day of listLocalDatesInclusive(starts[0]!, yesterday)) {
    if (isPerfectLocalDay(habits, day)) continue;
    if (habitsActiveOn(habits, day).length === 0) continue;
    if (day >= graceStart) hasOpenMiss = true;
    else hasExpiredMiss = true;
  }

  return { hasOpenMiss, hasExpiredMiss };
}

function latestExpiredMiss(habits: HabitForAccountStreak[], todayStr: string): string | null {
  const starts = habits.map((h) => h.createdLocalDate).filter(Boolean).sort();
  if (starts.length === 0) return null;

  const yesterday = shiftLocalDay(todayStr, -1);
  const graceStart = shiftLocalDay(todayStr, -BACKFILL_WINDOW_DAYS);
  let latest: string | null = null;

  for (const day of listLocalDatesInclusive(starts[0]!, yesterday)) {
    if (day >= graceStart || isPerfectLocalDay(habits, day)) continue;
    if (habitsActiveOn(habits, day).length > 0) latest = day;
  }

  return latest;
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

export function computeAccountStreaks(habits: HabitForAccountStreak[], todayStr: string): AccountStreakResult {
  const perfectDays = collectPerfectDays(habits, todayStr);
  const resetDay = latestExpiredMiss(habits, todayStr);
  const activePerfectDays = resetDay
    ? perfectDays.filter((day) => day > resetDay)
    : perfectDays;
  const { currentStreak } = computeConsecutiveStreaks(activePerfectDays, todayStr);
  const { longestStreak } = computeConsecutiveStreaks(perfectDays, todayStr);
  const { hasOpenMiss, hasExpiredMiss } = findMissFlags(habits, todayStr);
  const displayedLongestStreak = displayLongestStreak(longestStreak);
  const longestUnlocked = longestStreak >= LONGEST_STREAK_UNLOCK;

  let mood: 'ok' | 'upset' = 'ok';
  let message: string | null = null;

  if (hasExpiredMiss) {
    mood = 'upset';
    message = longestUnlocked
      ? 'A missed habit passed its 7-day backfill window, so current progress reset to 0. Your longest streak milestone remains saved. Start a new run today.'
      : 'A missed habit passed its 7-day backfill window, so current progress reset to 0. Start a new run and reach 7 consistent days to unlock your longest streak.';
  }

  return {
    currentStreak,
    longestStreak,
    displayedLongestStreak,
    longestUnlocked,
    hasOpenMiss,
    hasExpiredMiss,
    mood,
    message
  };
}
