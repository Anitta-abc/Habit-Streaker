// Small, framework-free helpers for dates, names and API errors.
import axios from 'axios';

/** Calendar parts of `date` as seen in the given IANA timezone. */
export function localParts(timezone: string, date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  }).formatToParts(date);
  const grab = (type: string) => parts.find((p) => p.type === type)?.value || '';
  const year = Number(grab('year'));
  const month = Number(grab('month'));
  const day = Number(grab('day'));
  return {
    year,
    month,
    day,
    iso: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    time: `${grab('hour')}:${grab('minute')} ${grab('dayPeriod')}`
  };
}

export function monthName(year: number, month: number, style: 'long' | 'short' = 'long') {
  return new Date(Date.UTC(year, month - 1, 1, 12)).toLocaleString('en-US', { month: style, timeZone: 'UTC' });
}

export function greetingFor(timezone: string, date = new Date()) {
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: timezone, hour: 'numeric', hourCycle: 'h23' }).format(date));
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/** Monday-first grid of ISO dates (null = padding cell) for a month. */
export function monthCells(year: number, month: number) {
  const first = new Date(Date.UTC(year, month - 1, 1, 12));
  const startPad = (first.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: Array<string | null> = Array.from({ length: startPad }, () => null);
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push(`${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

/** Add whole days to a YYYY-MM-DD string without any timezone drift. */
export function shiftIso(iso: string, days: number) {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function weekdayLetter(iso: string) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'narrow', timeZone: 'UTC' });
}

export function initials(name: string) {
  return name.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?';
}

export function prettyDate(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function apiErrorMessage(error: unknown, fallback: string): string {
  if (!axios.isAxiosError(error)) return fallback;
  if (!error.response) return 'Cannot reach the server. Is the backend running?';
  const data: unknown = error.response.data;
  if (typeof data === 'object' && data !== null && 'message' in data && typeof data.message === 'string') {
    return data.message;
  }
  return fallback;
}

export function detectTimezone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata'; } catch { return 'Asia/Kolkata'; }
}

/** Every IANA timezone the browser knows, plus any extra ones passed in (so a saved value always shows). */
export function timezoneOptions(...extra: string[]): string[] {
  let zones: string[];
  try { zones = Intl.supportedValuesOf('timeZone'); } catch { zones = []; }
  if (zones.length === 0) zones = ['Asia/Kolkata', 'America/New_York', 'Europe/London', 'Asia/Tokyo', 'UTC'];
  return [...new Set([...extra.filter(Boolean), ...zones])].sort();
}

/* ---------- Calendar reminders (Google link + .ics file for Apple / Outlook) ---------- */
const REMINDER_TITLE = '✅ Check in your habits';
const reminderDetails = (appUrl: string) => `Open Bluestreak and tick off today's habits: ${appUrl}`;

function compact(isoDate: string, time: string) {
  return `${isoDate.replace(/-/g, '')}T${time.replace(':', '')}00`;
}

function addMinutes(time: string, minutes: number) {
  const [h, m] = time.split(':').map(Number);
  const total = ((h || 0) * 60 + (m || 0) + minutes) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** Opens Google Calendar with a daily repeating 10-minute event already filled in. */
export function googleCalendarUrl(startDate: string, time: string, timezone: string, appUrl: string) {
  const end = addMinutes(time, 10);
  const endDate = end < time ? shiftIso(startDate, 1) : startDate;
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: REMINDER_TITLE,
    details: reminderDetails(appUrl),
    dates: `${compact(startDate, time)}/${compact(endDate, end)}`,
    ctz: timezone,
    recur: 'RRULE:FREQ=DAILY'
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function icsText(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

/** Downloads an .ics file (Apple Calendar, Outlook, etc.) with a daily event and a pop-up alarm. */
export function downloadReminderIcs(startDate: string, time: string, appUrl: string, uid: string) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  // "Floating" local time (no timezone): the reminder fires at this clock time on the user's device.
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Bluestreak//Daily Reminder//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${uid}@habittracker`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${compact(startDate, time)}`,
    'DURATION:PT10M',
    'RRULE:FREQ=DAILY',
    `SUMMARY:${icsText(REMINDER_TITLE)}`,
    `DESCRIPTION:${icsText(reminderDetails(appUrl))}`,
    `URL:${appUrl}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:Time to check in your habits',
    'TRIGGER:-PT0M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR'
  ];
  const blob = new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/calendar;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'bluestreak-daily-reminder.ics';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/* ---------- CSV export ---------- */
function csvCell(value: unknown): string {
  let text = String(value ?? '');
  // Stop spreadsheet apps from running a cell as a formula (e.g. a habit named "=SUM(...)").
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Downloads rows as a UTF-8 CSV file that opens cleanly in Excel, Numbers and Google Sheets. */
export function downloadCsv(filename: string, header: string[], rows: unknown[][]) {
  const text = [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob(['\uFEFF' + text + '\r\n'], { type: 'text/csv;charset=utf-8' }); // BOM → Excel reads emoji/accents
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
