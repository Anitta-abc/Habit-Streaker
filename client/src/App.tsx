import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, SubmitEvent } from 'react';
import axios from 'axios';
import './App.css';
import { Brand } from './Logo';
import { ScheduleSelect, TimeSlotSelect } from './HabitControls';
import { HABIT_ICONS, QUOTES, STARTER_HABITS, SUGGESTIONS, SUGGEST_CATEGORIES, TIME_SLOTS, scheduleLabel } from './data';
import type { SuggestCategory, Suggestion, TimeSlot } from './data';
import {
  apiErrorMessage, detectTimezone, greetingFor, initials, localParts, monthCells, monthName,
  prettyDate, shiftIso, timezoneOptions, weekdayLetter, googleCalendarUrl, downloadReminderIcs, downloadCsv
} from './utils';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const api = axios.create({ baseURL: API });
const BACKFILL_DAYS = 7;
const HISTORY_PAGE_SIZE = 10;

type Tab = 'dashboard' | 'history' | 'suggestions' | 'profile';
type ToastType = 'ok' | 'err';

interface User {
  id: string;
  name: string;
  email: string;
  timezone: string;
  avatarUrl?: string;
  reminderTime?: string;
  emailAlerts?: boolean;
  restDays?: string[];
  restDaysPerMonth?: number;
  createdAt?: string;
}

interface Habit {
  _id: string;
  name: string;
  description?: string;
  currentStreak?: number;
  longestStreak?: number;
  completionRate?: number;
  completedDates?: string[];
  createdAt?: string;
  createdAtLocal?: string;
  iconEmoji?: string;
  scheduleDays?: number[];   // [] = every day
  dueDays?: string[];        // last 14 days on which it was due
  dueToday?: boolean;
  paused?: boolean;
  pausedSince?: string | null;
  timeOfDay?: TimeSlot;
  order?: number;
}

interface RestInfo {
  days: string[];
  limit: number;
  usedThisMonth: number;
  today: boolean;
  openMissDays: string[];
}

type CalendarTone = 'full' | 'partial' | 'missed' | 'rest' | 'off';

interface AccountStreaks {
  currentStreak: number;
  longestStreak: number;
  displayedLongestStreak: number;
  longestUnlocked: boolean;
  hasOpenMiss: boolean;
  hasExpiredMiss: boolean;
  mood: 'ok' | 'upset';
  message: string | null;
}

interface HistoryRow {
  date: string;
  habit: string;
  habitId: string;
  status: 'On Time' | 'Backfilled' | 'Missed' | 'Rest day';
  loggedOn: string | null;
}

/* ---------- Tiny inline icon set (no extra dependency) ---------- */
const ICONS: Record<string, ReactNode> = {
  home: <path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  sparkle: <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z" />,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6" /></>,
  logout: <path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H3" />,
  moon: <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  edit: <path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />,
  trash: <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />,
  left: <path d="M15 18l-6-6 6-6" />,
  right: <path d="M9 18l6-6-6-6" />,
  plus: <path d="M12 5v14M5 12h14" />,
  undo: <path d="M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3" />,
  flame: <path d="M12 22c4 0 7-3 7-7 0-3-2-6-4-8 0 2-1 4-3 4 0-3-1-6-4-9 0 4-3 6-3 11 0 5 3 9 7 9z" />,
  trophy: <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3" />,
  target: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>,
  chart: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></>,
  eye: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  eyeOff: <path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 3.9M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7a9.8 9.8 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2" />,
  camera: <><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></>,
  pause: <path d="M9 5v14M15 5v14" />,
  play: <path d="M7 4.5v15l12-7.5z" />,
  grip: <><circle cx="9" cy="6" r="1" /><circle cx="15" cy="6" r="1" /><circle cx="9" cy="12" r="1" /><circle cx="15" cy="12" r="1" /><circle cx="9" cy="18" r="1" /><circle cx="15" cy="18" r="1" /></>,
  up: <path d="M6 15l6-6 6 6" />,
  down: <path d="M6 9l6 6 6-6" />,
  snow: <path d="M12 2v20M4.2 6.5l15.6 11M4.2 17.5l15.6-11M9.5 3.5L12 6l2.5-2.5M9.5 20.5L12 18l2.5 2.5" />,
  download: <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />,
  repeat: <path d="M17 2l3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4" />,
  sort: <path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4" />
};

function Icon({ name, size = 18 }: { name: keyof typeof ICONS; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

function PasswordInput({ value, onChange, label, autoComplete }: { value: string; onChange: (v: string) => void; label: string; autoComplete: string }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="password-wrap">
      <input type={visible ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} minLength={6} required />
      <button className="password-toggle" type="button" aria-label={visible ? `Hide ${label}` : `Show ${label}`} onClick={() => setVisible((v) => !v)}>
        <Icon name={visible ? 'eyeOff' : 'eye'} size={17} />
      </button>
    </div>
  );
}

function ProgressRing({ done, total }: { done: number; total: number }) {
  const pct = total ? done / total : 0;
  const r = 42;
  const circumference = 2 * Math.PI * r;
  return (
    <div className="ring" role="img" aria-label={`${done} of ${total} habits done today`}>
      <svg viewBox="0 0 100 100">
        <circle className="ring-track" cx="50" cy="50" r={r} />
        <circle className="ring-fill" cx="50" cy="50" r={r} strokeDasharray={circumference} strokeDashoffset={circumference * (1 - pct)} />
      </svg>
      <div className="ring-label">
        <strong>{done}/{total}</strong>
        <small>today</small>
      </div>
    </div>
  );
}

const NAV: Array<{ id: Tab; label: string; short: string; icon: keyof typeof ICONS }> = [
  { id: 'dashboard', label: "Today's Dashboard", short: 'Today', icon: 'home' },
  { id: 'history', label: 'History & Backfill', short: 'History', icon: 'clock' },
  { id: 'suggestions', label: 'Healthy Suggestions', short: 'Ideas', icon: 'sparkle' },
  { id: 'profile', label: 'Profile', short: 'Profile', icon: 'user' }
];

export default function App() {
  /* ---------- session ---------- */
  const [user, setUser] = useState<User | null>(() => {
    try { return JSON.parse(localStorage.getItem('habit-tracker-user') || 'null') as User | null; } catch { return null; }
  });
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('habit-tracker-token'));
  const [isDarkTheme, setIsDarkTheme] = useState(() => localStorage.getItem('habit-tracker-theme') === 'dark');
  const [activeTab, setActiveTab] = useState<Tab>('dashboard');
  const [clock, setClock] = useState(() => new Date());

  /* ---------- auth form ---------- */
  const [isLoggingIn, setIsLoggingIn] = useState(true);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [userTimezone, setUserTimezone] = useState(detectTimezone);

  /* ---------- habit data ---------- */
  const [habits, setHabits] = useState<Habit[]>([]);
  const [habitsLoaded, setHabitsLoaded] = useState(false);
  const [accountStreaks, setAccountStreaks] = useState<AccountStreaks | null>(null);
  const [totalCheckIns, setTotalCheckIns] = useState(0);
  const [localToday, setLocalToday] = useState('');
  const [calendarTones, setCalendarTones] = useState<Record<string, CalendarTone>>({});
  const [restInfo, setRestInfo] = useState<RestInfo | null>(null);
  const [busyHabitId, setBusyHabitId] = useState<string | null>(null);

  /* ---------- dashboard UI ---------- */
  const [habitName, setHabitName] = useState('');
  const [habitDesc, setHabitDesc] = useState('');
  const [habitIcon, setHabitIcon] = useState('');
  const [habitDays, setHabitDays] = useState<number[]>([]);
  const [habitSlot, setHabitSlot] = useState<TimeSlot>('anytime');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editIcon, setEditIcon] = useState('');
  const [editDays, setEditDays] = useState<number[]>([]);
  const [editSlot, setEditSlot] = useState<TimeSlot>('anytime');
  const [reorderDraft, setReorderDraft] = useState<Array<{ id: string; timeOfDay: TimeSlot }> | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [savingOrder, setSavingOrder] = useState(false);
  const [showPaused, setShowPaused] = useState(false);
  const [restDialogDate, setRestDialogDate] = useState<string | null>(null);
  const [restBusy, setRestBusy] = useState(false);
  const [guideOpen, setGuideOpen] = useState(() => localStorage.getItem('habit-tracker-hide-guide') !== '1');
  const [savingEdit, setSavingEdit] = useState(false);
  const [habitToDelete, setHabitToDelete] = useState<Habit | null>(null);
  const [activeStreakTip, setActiveStreakTip] = useState<'current' | 'longest' | null>(null);
  const [calendarOffset, setCalendarOffset] = useState(0);
  const [addingName, setAddingName] = useState<string | null>(null);

  /* ---------- history ---------- */
  const [historyRows, setHistoryRows] = useState<HistoryRow[]>([]);
  const [historyHabit, setHistoryHabit] = useState('all');
  const [historyStatus, setHistoryStatus] = useState<'all' | HistoryRow['status']>('all');
  const [historyPage, setHistoryPage] = useState(1);
  const [backfillHabitId, setBackfillHabitId] = useState('');
  const [backfillDate, setBackfillDate] = useState('');

  /* ---------- suggestions / profile ---------- */
  const [suggestCategory, setSuggestCategory] = useState<SuggestCategory>('All');
  const [profileName, setProfileName] = useState('');
  const [profileEmail, setProfileEmail] = useState('');
  const [profileTimezone, setProfileTimezone] = useState('');
  const [currPassword, setCurrPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [reminderDraft, setReminderDraft] = useState('');
  const [reminderTipHidden, setReminderTipHidden] = useState(() => localStorage.getItem('habit-tracker-hide-reminder-tip') === '1');
  const [sendingTest, setSendingTest] = useState(false);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  /* ---------- toast ---------- */
  const [toast, setToast] = useState<{ text: string; type: ToastType; id: number } | null>(null);
  const notify = useCallback((text: string, type: ToastType = 'ok') => setToast({ text, type, id: Date.now() }), []);

  const headers = useMemo((): Record<string, string> => (token ? { Authorization: `Bearer ${token}` } : {}), [token]);

  /* ---------- effects ---------- */
  useEffect(() => {
    const id = window.setInterval(() => setClock(new Date()), 30000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3800);
    return () => window.clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    localStorage.setItem('habit-tracker-theme', isDarkTheme ? 'dark' : 'light');
    document.documentElement.classList.toggle('dark-theme', isDarkTheme);
  }, [isDarkTheme]);

  useEffect(() => {
    if (user && token) {
      localStorage.setItem('habit-tracker-user', JSON.stringify(user));
      localStorage.setItem('habit-tracker-token', token);
    } else {
      localStorage.removeItem('habit-tracker-user');
      localStorage.removeItem('habit-tracker-token');
    }
  }, [user, token]);

  useEffect(() => {
    if (!user) return;
    setProfileName(user.name);
    setProfileEmail(user.email);
    setProfileTimezone(user.timezone);
    setReminderDraft(user.reminderTime || '08:00');
  }, [user]);

  // Expired or invalid token anywhere → back to sign-in with a clear message (previously the app just
  // showed "Could not load habits" forever while still looking signed in).
  useEffect(() => {
    const id = api.interceptors.response.use(undefined, (error: unknown) => {
      if (axios.isAxiosError(error) && error.response?.status === 401 && !String(error.config?.url || '').startsWith('/auth')) {
        setUser(null);
        setToken(null);
        setAuthNotice('Your session expired. Please sign in again.');
      }
      return Promise.reject(error);
    });
    return () => api.interceptors.response.eject(id);
  }, []);

  // Escape closes any open dialog.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setHabitToDelete(null);
      setDeleteAccountOpen(false);
      setEditingId(null);
      setActiveStreakTip(null);
      setRestDialogDate(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const syncHabitState = useCallback(async (userId: string, authHeaders: Record<string, string>) => {
    const res = await api.get(`/habits/${userId}`, { headers: authHeaders });
    setHabits(res.data.habits || []);
    setAccountStreaks(res.data.accountStreaks || null);
    setTotalCheckIns(res.data.totalCheckIns || 0);
    setLocalToday(res.data.localToday || '');
    setCalendarTones(res.data.calendar || {});
    setRestInfo(res.data.restDays || null);
    setHabitsLoaded(true);
  }, []);

  const loadHistory = useCallback(async (userId: string, authHeaders: Record<string, string>) => {
    const res = await api.get(`/history/${userId}`, { headers: authHeaders });
    setHistoryRows(res.data || []);
  }, []);

  const userId = user?.id;

  // Validate a saved session once on load and refresh the profile from the server.
  useEffect(() => {
    if (!token) return;
    api.get('/me', { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => setUser(res.data.user))
      .catch(() => undefined);
  }, [token]);

  useEffect(() => {
    if (!userId || !token) return;
    syncHabitState(userId, headers).catch((err) => notify(apiErrorMessage(err, 'Could not load habits.'), 'err'));
  }, [userId, token, headers, syncHabitState, notify]);

  useEffect(() => {
    if (!userId || !token || activeTab !== 'history') return;
    loadHistory(userId, headers).catch((err) => notify(apiErrorMessage(err, 'Could not load history.'), 'err'));
  }, [userId, token, headers, activeTab, habits, loadHistory, notify]);

  useEffect(() => { setHistoryPage(1); }, [historyHabit, historyStatus]);

  /* ---------- actions ---------- */
  const signOut = () => {
    setUser(null);
    setToken(null);
    setHabits([]);
    setHabitsLoaded(false);
    setAccountStreaks(null);
    setRestInfo(null);
    setCalendarTones({});
    setReorderDraft(null);
    setHistoryRows([]);
    setActiveTab('dashboard');
    setPassword('');
  };

  const handleAuth = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    setAuthError('');
    setAuthNotice('');
    setAuthBusy(true);
    try {
      const res = isLoggingIn
        ? await api.post('/auth/login', { email, password })
        : await api.post('/auth/register', { name, email, password, timezone: userTimezone });
      setToken(res.data.token);
      setUser(res.data.user);
      setPassword('');
      notify(isLoggingIn ? `Welcome back, ${res.data.user.name.split(' ')[0]}!` : 'Account created — let’s build your first habit.');
    } catch (err) {
      setAuthError(apiErrorMessage(err, isLoggingIn ? 'Invalid credentials.' : 'Registration failed.'));
    } finally {
      setAuthBusy(false);
    }
  };

  const refresh = async () => {
    if (!userId) return;
    await syncHabitState(userId, headers);
  };

  const createHabit = async (targetName: string, targetDesc: string, emoji = '', isSuggestion = false, scheduleDays: number[] = [], timeOfDay: TimeSlot = 'anytime') => {
    if (!userId) return false;
    setAddingName(targetName);
    try {
      await api.post('/habits', { name: targetName, description: targetDesc, userId, isHealthySuggestion: isSuggestion, iconEmoji: emoji, scheduleDays, timeOfDay }, { headers });
      await refresh();
      notify(`“${targetName}” added. It counts from today.`);
      return true;
    } catch (err) {
      notify(apiErrorMessage(err, 'Could not add that habit.'), 'err');
      return false;
    } finally {
      setAddingName(null);
    }
  };

  const handleManualCreate = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!habitName.trim()) return;
    const ok = await createHabit(habitName.trim(), habitDesc.trim(), habitIcon, false, habitDays, habitSlot);
    if (ok) { setHabitName(''); setHabitDesc(''); setHabitIcon(''); setHabitDays([]); setHabitSlot('anytime'); }
  };

  const checkIn = async (habitId: string, customDate?: string) => {
    if (!userId || busyHabitId) return;
    setBusyHabitId(habitId);
    try {
      const res = await api.post('/habits/checkin', { habitId, userId, customDate: customDate || null }, { headers });
      notify(customDate ? res.data.message : 'Nice! Checked in for today. 🎉');
      await refresh();
      return true;
    } catch (err) {
      notify(apiErrorMessage(err, 'Could not save that check-in.'), 'err');
      return false;
    } finally {
      setBusyHabitId(null);
    }
  };

  const undoCheckIn = async (habitId: string, date: string) => {
    if (busyHabitId) return;
    setBusyHabitId(habitId);
    try {
      const res = await api.delete(`/habits/${habitId}/checkins/${date}`, { headers });
      notify(res.data.message);
      await refresh();
    } catch (err) {
      notify(apiErrorMessage(err, 'Could not undo that check-in.'), 'err');
    } finally {
      setBusyHabitId(null);
    }
  };

  const startEdit = (habit: Habit) => {
    setEditingId(habit._id);
    setEditName(habit.name);
    setEditDesc(habit.description || '');
    setEditIcon(habit.iconEmoji || '');
    setEditDays(habit.scheduleDays || []);
    setEditSlot(habit.timeOfDay || 'anytime');
  };

  const saveEdit = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editingId) return;
    if (!editName.trim()) { notify('Habit name is required.', 'err'); return; }
    setSavingEdit(true);
    try {
      const before = habits.find((h) => h._id === editingId);
      const scheduleChanged = (before?.scheduleDays || []).join() !== editDays.join();
      await api.put(`/habits/${editingId}`, { name: editName.trim(), description: editDesc.trim(), iconEmoji: editIcon, scheduleDays: editDays, timeOfDay: editSlot }, { headers });
      setEditingId(null);
      notify(scheduleChanged ? 'Habit updated. The new schedule starts today — past days keep the old one.' : 'Habit updated.');
      await refresh();
    } catch (err) {
      notify(apiErrorMessage(err, 'Could not update that habit.'), 'err');
    } finally {
      setSavingEdit(false);
    }
  };

  const confirmDeleteHabit = async () => {
    if (!habitToDelete) return;
    const target = habitToDelete;
    setBusyHabitId(target._id);
    try {
      const res = await api.delete(`/habits/${target._id}`, { headers });
      setHabitToDelete(null);
      if (backfillHabitId === target._id) setBackfillHabitId('');
      if (historyHabit === target._id) setHistoryHabit('all');
      notify(res.data.message);
      await refresh();
    } catch (err) {
      notify(apiErrorMessage(err, 'Could not delete that habit.'), 'err');
    } finally {
      setBusyHabitId(null);
    }
  };

  const setPaused = async (habit: Habit, pause: boolean) => {
    if (busyHabitId) return;
    setBusyHabitId(habit._id);
    try {
      const res = await api.post(`/habits/${habit._id}/${pause ? 'pause' : 'resume'}`, {}, { headers });
      notify(res.data.message);
      if (editingId === habit._id) setEditingId(null);
      await refresh();
    } catch (err) {
      notify(apiErrorMessage(err, pause ? 'Could not pause that habit.' : 'Could not resume that habit.'), 'err');
    } finally {
      setBusyHabitId(null);
    }
  };

  /* ----- reorder mode: a local draft, saved in one request when the user taps Done ----- */
  const startReorder = () => {
    setEditingId(null);
    setReorderDraft(habits.filter((h) => !h.paused).map((h) => ({ id: h._id, timeOfDay: h.timeOfDay || 'anytime' })));
  };

  /** Move `id` to sit before `beforeId` (or to the end of `slot` when beforeId is null) and adopt that slot. */
  const moveInDraft = (id: string, beforeId: string | null, slot: TimeSlot) => {
    setReorderDraft((draft) => {
      if (!draft || id === beforeId) return draft;
      const item = draft.find((d) => d.id === id);
      if (!item) return draft;
      const rest = draft.filter((d) => d.id !== id);
      const moved = { ...item, timeOfDay: slot };
      if (beforeId) {
        const at = rest.findIndex((d) => d.id === beforeId);
        rest.splice(at < 0 ? rest.length : at, 0, moved);
      } else {
        const lastInSlot = rest.map((d) => d.timeOfDay).lastIndexOf(slot);
        rest.splice(lastInSlot + 1, 0, moved);
      }
      return rest;
    });
  };

  /** ↑ / ↓ buttons (touch and keyboard friendly): swap with the neighbour in the same section. */
  const nudgeInDraft = (id: string, direction: -1 | 1) => {
    setReorderDraft((draft) => {
      if (!draft) return draft;
      const index = draft.findIndex((d) => d.id === id);
      const slot = draft[index]?.timeOfDay;
      let j = index + direction;
      while (j >= 0 && j < draft.length && draft[j]!.timeOfDay !== slot) j += direction;
      if (index < 0 || j < 0 || j >= draft.length) return draft;
      const next = [...draft];
      [next[index], next[j]] = [next[j]!, next[index]!];
      return next;
    });
  };

  const saveOrder = async () => {
    if (!reorderDraft) return;
    if (reorderDraft.length === 0) { setReorderDraft(null); return; }
    setSavingOrder(true);
    try {
      await api.post('/habits/reorder', { items: reorderDraft }, { headers });
      setReorderDraft(null);
      notify('New order saved.');
      await refresh();
    } catch (err) {
      notify(apiErrorMessage(err, 'Could not save the new order.'), 'err');
    } finally {
      setSavingOrder(false);
    }
  };

  /* ----- rest days ----- */
  const restLeftInMonth = (iso: string) => {
    if (!restInfo) return 0;
    const used = restInfo.days.filter((d) => d.slice(0, 7) === iso.slice(0, 7)).length;
    return Math.max(0, restInfo.limit - used);
  };

  const takeRestDay = async (date: string) => {
    if (restBusy) return;
    setRestBusy(true);
    try {
      const res = await api.post('/rest-days', { localDate: date }, { headers });
      if (res.data.user) setUser(res.data.user);
      setRestDialogDate(null);
      notify(res.data.message);
      await refresh();
    } catch (err) {
      notify(apiErrorMessage(err, 'Could not save the rest day.'), 'err');
    } finally {
      setRestBusy(false);
    }
  };

  const removeRestDay = async (date: string) => {
    if (restBusy) return;
    setRestBusy(true);
    try {
      const res = await api.delete(`/rest-days/${date}`, { headers });
      if (res.data.user) setUser(res.data.user);
      notify(res.data.message);
      await refresh();
    } catch (err) {
      notify(apiErrorMessage(err, 'Could not remove the rest day.'), 'err');
    } finally {
      setRestBusy(false);
    }
  };

  /* ----- CSV export ----- */
  const exportCsv = async (rows?: HistoryRow[]) => {
    if (!userId) return;
    try {
      const data: HistoryRow[] = rows ?? (await api.get(`/history/${userId}`, { headers })).data;
      if (!data.length) { notify('There is no history to export yet.', 'err'); return; }
      downloadCsv(
        `bluestreak-history-${localToday || 'export'}.csv`,
        ['Date', 'Weekday', 'Habit', 'Status', 'Logged on'],
        data.map((r) => [r.date, new Date(`${r.date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }), r.habit, r.status, r.loggedOn || ''])
      );
      notify(`Exported ${data.length} row${data.length === 1 ? '' : 's'} to CSV.`);
    } catch (err) {
      notify(apiErrorMessage(err, 'Could not export your history.'), 'err');
    }
  };

  const submitBackfill = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!backfillHabitId || !backfillDate) return;
    const ok = await checkIn(backfillHabitId, backfillDate);
    if (ok) setBackfillDate('');
  };

  const saveProfile = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!userId) return;
    try {
      const res = await api.put(`/users/${userId}`, { name: profileName, email: profileEmail, timezone: profileTimezone }, { headers });
      setUser(res.data.user);
      notify('Profile saved. Past check-ins keep their original local dates.');
    } catch (err) {
      notify(apiErrorMessage(err, 'Could not save profile.'), 'err');
    }
  };

  const savePassword = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!userId) return;
    if (newPassword !== confirmPassword) { notify('New password and confirmation do not match.', 'err'); return; }
    try {
      await api.put(`/users/${userId}/password`, { currentPassword: currPassword, newPassword }, { headers });
      setCurrPassword(''); setNewPassword(''); setConfirmPassword('');
      notify('Password updated.');
    } catch (err) {
      notify(apiErrorMessage(err, 'Could not update password.'), 'err');
    }
  };

  const onPickAvatar = (file: File | undefined) => {
    if (!file || !userId) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { notify('Please choose a PNG, JPEG or WebP image.', 'err'); return; }
    if (file.size > 700_000) { notify('Please choose an image under 700 KB.', 'err'); return; }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await api.put(`/users/${userId}/avatar`, { avatarUrl: String(reader.result) }, { headers });
        setUser(res.data.user);
        notify('Profile photo updated.');
      } catch (err) {
        notify(apiErrorMessage(err, 'Could not update photo.'), 'err');
      }
    };
    reader.readAsDataURL(file);
  };

  const savePreferences = async (prefs: { reminderTime?: string; emailAlerts?: boolean }, message?: string) => {
    if (!userId) return;
    try {
      const res = await api.put(`/users/${userId}/preferences`, prefs, { headers });
      setUser(res.data.user);
      if (message) notify(message);
    } catch (err) {
      notify(apiErrorMessage(err, 'Could not save reminder settings.'), 'err');
    }
  };

  // Calendar buttons: open/download first (so pop-up blockers allow it), then remember the time.
  const addReminderToCalendar = (kind: 'google' | 'ics', startDate: string) => {
    if (!user || !reminderDraft) return;
    const appUrl = window.location.origin;
    if (kind === 'google') {
      window.open(googleCalendarUrl(startDate, reminderDraft, user.timezone, appUrl), '_blank', 'noopener');
    } else {
      downloadReminderIcs(startDate, reminderDraft, appUrl, `daily-${user.id}`);
    }
    void savePreferences({ reminderTime: reminderDraft }, kind === 'google'
      ? 'Google Calendar opened — press Save there to finish.'
      : 'Reminder file downloaded — open it to add it to your calendar.');
  };

  const sendTestAlert = async () => {
    if (!userId) return;
    setSendingTest(true);
    try {
      const res = await api.post(`/users/${userId}/test-alert`, {}, { headers });
      notify(res.data.message);
    } catch (err) {
      notify(apiErrorMessage(err, 'Could not send the test email.'), 'err');
    } finally {
      setSendingTest(false);
    }
  };

  const hideReminderTip = () => {
    localStorage.setItem('habit-tracker-hide-reminder-tip', '1');
    setReminderTipHidden(true);
  };

  const handleDeleteAccount = async () => {
    if (!userId || isDeletingAccount) return;
    setIsDeletingAccount(true);
    try {
      await api.delete(`/users/${userId}`, { headers });
      setDeleteAccountOpen(false);
      signOut();
      setAuthNotice('Your account and all its data were deleted.');
    } catch (err) {
      notify(apiErrorMessage(err, 'Could not delete the account.'), 'err');
    } finally {
      setIsDeletingAccount(false);
    }
  };

  /* ---------- derived values ---------- */
  const ownedNames = useMemo(() => new Set(habits.map((h) => h.name.toLowerCase())), [habits]);
  const allTimezones = useMemo(() => timezoneOptions(userTimezone, user?.timezone || '', profileTimezone), [userTimezone, user?.timezone, profileTimezone]);

  const toastEl = toast && (
    <div key={toast.id} className={`toast ${toast.type}`} role="status" aria-live="polite">
      <Icon name={toast.type === 'ok' ? 'check' : 'info'} />
      <span>{toast.text}</span>
      <button type="button" aria-label="Dismiss" onClick={() => setToast(null)}>×</button>
    </div>
  );

  /* =================================================================== */
  /*  Signed-out: auth screen                                             */
  /* =================================================================== */
  if (!user || !token) {
    return (
      <div className="auth-page">
        <section className="auth-hero">
          <Brand light />
          <div className="auth-hero-copy">
            <h1>Build better habits, one calm day at a time.</h1>
            <p>Track daily check-ins, protect your streaks with a 7-day backfill window, and see your progress on your own local calendar.</p>
            <ul className="auth-points">
              <li><Icon name="check" /> Timezone-aware streaks</li>
              <li><Icon name="check" /> Backfill missed days</li>
              <li><Icon name="check" /> Healthy habit ideas to start fast</li>
            </ul>
          </div>
          <div className="auth-hero-card" aria-hidden="true">
            <div className="mini-stat"><Icon name="flame" /> <strong>12</strong> day streak</div>
            <div className="mini-week">{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i} className={i < 5 ? 'on' : ''}>{d}</span>)}</div>
          </div>
        </section>

        <section className="auth-panel">
          <form className="auth-card" onSubmit={handleAuth}>
            <Brand className="mobile-only" />
            <h2>{isLoggingIn ? 'Welcome back' : 'Create your account'}</h2>
            <p className="muted">{isLoggingIn ? 'Sign in to continue your streak.' : 'It takes less than a minute.'}</p>
            {authNotice && <div className="banner ok">{authNotice}</div>}
            {authError && <div className="banner err">{authError}</div>}
            {!isLoggingIn && (
              <label className="field"><span>Full name</span>
                <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={60} required />
              </label>
            )}
            <label className="field"><span>Email address</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
            </label>
            <label className="field"><span>Password</span>
              <PasswordInput value={password} onChange={setPassword} label="password" autoComplete={isLoggingIn ? 'current-password' : 'new-password'} />
              {!isLoggingIn && <small className="hint">At least 6 characters.</small>}
            </label>
            {!isLoggingIn && (
              <label className="field"><span>Timezone</span>
                <select value={userTimezone} onChange={(e) => setUserTimezone(e.target.value)}>
                  {allTimezones.map((tz) => <option key={tz} value={tz}>{tz.replace(/_/g, ' ')}</option>)}
                </select>
                <small className="hint">Detected automatically. Your streaks follow this calendar.</small>
              </label>
            )}
            <button className="btn btn-primary btn-block" type="submit" disabled={authBusy}>
              {authBusy ? 'Please wait…' : isLoggingIn ? 'Sign in' : 'Create account'}
            </button>
            <p className="switch-auth">
              {isLoggingIn ? 'New here?' : 'Already registered?'}{' '}
              <button type="button" className="link-btn" onClick={() => { setIsLoggingIn((v) => !v); setAuthError(''); setAuthNotice(''); }}>
                {isLoggingIn ? 'Create an account' : 'Sign in'}
              </button>
            </p>
            <button type="button" className="theme-chip" onClick={() => setIsDarkTheme((v) => !v)}>
              <Icon name={isDarkTheme ? 'sun' : 'moon'} size={15} /> {isDarkTheme ? 'Light' : 'Dark'} mode
            </button>
          </form>
        </section>
        {toastEl}
      </div>
    );
  }

  /* =================================================================== */
  /*  Signed-in                                                           */
  /* =================================================================== */
  const tz = user.timezone;
  const now = localParts(tz, clock);
  const todayStr = localToday || now.iso;
  const yesterdayStr = shiftIso(todayStr, -1);
  const backfillMin = shiftIso(todayStr, -BACKFILL_DAYS);
  const currentStreak = accountStreaks?.currentStreak ?? 0;
  const longestDisplay = accountStreaks?.displayedLongestStreak ?? 0;
  const longestRaw = accountStreaks?.longestStreak ?? 0;
  // Paused habits live in their own section; "today" only counts habits that are due today.
  const activeHabits = habits.filter((h) => !h.paused);
  const pausedHabits = habits.filter((h) => h.paused);
  const dueTodayHabits = activeHabits.filter((h) => h.dueToday !== false);
  const doneToday = dueTodayHabits.filter((h) => h.completedDates?.includes(todayStr)).length;
  const dueCount = dueTodayHabits.length;
  const isRestToday = Boolean(restInfo?.today);
  const restLeftToday = restLeftInMonth(todayStr);
  const restCandidates = [...(isRestToday || doneToday === dueCount ? [] : [todayStr]), ...[...(restInfo?.openMissDays || [])].reverse()];
  const slotsInUse = activeHabits.some((h) => (h.timeOfDay || 'anytime') !== 'anytime');
  const quote = QUOTES[now.day % QUOTES.length];
  const firstName = user.name.split(' ')[0];
  const last7 = Array.from({ length: 7 }, (_, i) => shiftIso(todayStr, i - 6));

  const calBase = new Date(Date.UTC(now.year, now.month - 1 + calendarOffset, 1, 12));
  const calYear = calBase.getUTCFullYear();
  const calMonth = calBase.getUTCMonth() + 1;
  const cells = monthCells(calYear, calMonth);

  // The server works out each day's colour (it knows every schedule, pause and rest day).
  const dayTone = (iso: string | null) => (iso && iso <= todayStr ? calendarTones[iso] || '' : '');

  const selectedBackfillHabit = habits.find((h) => h._id === backfillHabitId);
  const backfillMinForHabit = selectedBackfillHabit?.createdAtLocal && selectedBackfillHabit.createdAtLocal > backfillMin
    ? selectedBackfillHabit.createdAtLocal
    : backfillMin;
  const backfillImpossible = Boolean(selectedBackfillHabit) && backfillMinForHabit > yesterdayStr;

  const filteredHistory = historyRows.filter((row) => (historyHabit === 'all' || row.habitId === historyHabit) && (historyStatus === 'all' || row.status === historyStatus));
  const pageCount = Math.max(1, Math.ceil(filteredHistory.length / HISTORY_PAGE_SIZE));
  const safePage = Math.min(historyPage, pageCount);
  const pageRows = filteredHistory.slice((safePage - 1) * HISTORY_PAGE_SIZE, safePage * HISTORY_PAGE_SIZE);
  const historyCounts = {
    'On Time': historyRows.filter((r) => r.status === 'On Time').length,
    Backfilled: historyRows.filter((r) => r.status === 'Backfilled').length,
    Missed: historyRows.filter((r) => r.status === 'Missed').length,
    'Rest day': historyRows.filter((r) => r.status === 'Rest day').length
  };
  const memberSince = user.createdAt
    ? new Date(user.createdAt).toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric', timeZone: tz })
    : '—';
  const filteredSuggestions = SUGGESTIONS.filter((s) => suggestCategory === 'All' || s.category === suggestCategory);
  const startersLeft = STARTER_HABITS.filter((s) => !ownedNames.has(s.name.toLowerCase()));

  const renderAddButton = (item: Suggestion, isSuggestion: boolean) => {
    const added = ownedNames.has(item.name.toLowerCase());
    return (
      <button
        className={`btn btn-sm ${added ? 'btn-added' : 'btn-soft'}`}
        type="button"
        disabled={added || addingName !== null}
        onClick={() => createHabit(item.name, item.desc, item.emoji, isSuggestion)}
      >
        {added ? <><Icon name="check" size={15} /> Added</> : addingName === item.name ? 'Adding…' : <><Icon name="plus" size={15} /> Add habit</>}
      </button>
    );
  };

  const restDaySet = new Set(restInfo?.days || []);
  const iconFor = (habit: Habit) => habit.iconEmoji || HABIT_ICONS[Math.max(0, habits.indexOf(habit)) % HABIT_ICONS.length];

  const renderHabitCard = (habit: Habit) => {
    const done = Boolean(habit.completedDates?.includes(todayStr));
    const offToday = habit.dueToday === false && !done;
    const busy = busyHabitId === habit._id;
    if (editingId === habit._id) {
      return (
        <form className="habit-card editing" key={habit._id} onSubmit={saveEdit}>
          <div className="edit-grid">
            <label className="field"><span>Name</span><input value={editName} onChange={(e) => setEditName(e.target.value)} maxLength={80} autoFocus required /></label>
            <label className="field"><span>Description</span><input value={editDesc} onChange={(e) => setEditDesc(e.target.value)} maxLength={240} placeholder="Optional" /></label>
            <div className="field"><span>Repeat</span><ScheduleSelect value={editDays} onChange={setEditDays} /></div>
            <label className="field"><span>Time of day</span><TimeSlotSelect value={editSlot} onChange={setEditSlot} /></label>
            <div className="field full"><span>Icon</span>
              <div className="icon-picker">
                {HABIT_ICONS.map((em) => <button key={em} type="button" className={editIcon === em ? 'selected' : ''} onClick={() => setEditIcon(em)} aria-label={`Use ${em} icon`}>{em}</button>)}
              </div>
            </div>
          </div>
          <div className="edit-actions">
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => setEditingId(null)} disabled={savingEdit}>Cancel</button>
            <button className="btn btn-primary btn-sm" type="submit" disabled={savingEdit}>{savingEdit ? 'Saving…' : 'Save changes'}</button>
          </div>
        </form>
      );
    }
    return (
      <article className={`habit-card ${done ? 'done' : ''} ${offToday ? 'off' : ''}`} key={habit._id}>
        <div className="habit-icon">{iconFor(habit)}</div>
        <div className="habit-body">
          <div className="habit-title">
            <h3>{habit.name}</h3>
            <div className="habit-tools">
              <button className="icon-btn" type="button" aria-label={`Edit ${habit.name}`} title="Edit" onClick={() => startEdit(habit)}><Icon name="edit" size={16} /></button>
              <button className="icon-btn" type="button" aria-label={`Pause ${habit.name}`} title="Pause (keeps history)" disabled={busy} onClick={() => setPaused(habit, true)}><Icon name="pause" size={16} /></button>
              <button className="icon-btn danger" type="button" aria-label={`Delete ${habit.name}`} title="Delete" onClick={() => setHabitToDelete(habit)}><Icon name="trash" size={16} /></button>
            </div>
          </div>
          {habit.description && <p className="habit-desc">{habit.description}</p>}
          <div className="habit-meta">
            <span className="chip-stat"><Icon name="flame" size={14} /> {habit.currentStreak || 0}-day streak</span>
            <span className="chip-stat"><Icon name="chart" size={14} /> {habit.completionRate ?? 0}% last 30 days</span>
            {(habit.scheduleDays?.length || 0) > 0 && <span className="chip-stat subtle"><Icon name="repeat" size={13} /> {scheduleLabel(habit.scheduleDays)}</span>}
            {habit.createdAtLocal && <span className="chip-stat subtle">Since {prettyDate(habit.createdAtLocal)}</span>}
          </div>
          <div className="week-dots" aria-label="Last 7 days">
            {last7.map((d) => {
              const before = habit.createdAtLocal ? d < habit.createdAtLocal : false;
              const hit = habit.completedDates?.includes(d);
              const due = habit.dueDays ? habit.dueDays.includes(d) : true;
              const rest = restDaySet.has(d);
              const [cls, label] = before ? ['na', 'not tracked']
                : hit ? ['hit', 'done']
                  : !due ? ['off', 'not scheduled']
                    : rest ? ['rest', 'rest day']
                      : d === todayStr ? ['pending', 'pending'] : ['miss', 'missed'];
              return <span key={d} className={cls} title={`${prettyDate(d)}: ${label}`}>{weekdayLetter(d)}</span>;
            })}
          </div>
        </div>
        <div className="habit-action">
          {done ? (
            <>
              <span className="done-badge"><Icon name="check" size={16} /> Done</span>
              {!isRestToday && <button className="link-btn small" type="button" disabled={busy} onClick={() => undoCheckIn(habit._id, todayStr)}><Icon name="undo" size={13} /> Undo</button>}
            </>
          ) : offToday ? (
            <>
              <span className="off-badge">Not scheduled today</span>
              {!isRestToday && <button className="link-btn small" type="button" disabled={busy} onClick={() => checkIn(habit._id)}>Do it anyway</button>}
            </>
          ) : isRestToday ? (
            <span className="rest-badge" title="Check-ins are off on a rest day"><Icon name="snow" size={15} /> Resting today</span>
          ) : (
            <button className="btn btn-primary check-btn" type="button" disabled={busy} onClick={() => checkIn(habit._id)}>
              <Icon name="check" size={16} /> {busy ? 'Saving…' : 'Check in'}
            </button>
          )}
        </div>
      </article>
    );
  };

  // Group the dashboard by time of day only once the user actually uses it; otherwise keep one simple list.
  const habitGroups = slotsInUse
    ? TIME_SLOTS.map((slot) => ({ slot, items: activeHabits.filter((h) => (h.timeOfDay || 'anytime') === slot.id) })).filter((g) => g.items.length > 0)
    : [{ slot: null, items: activeHabits }];

  const renderReorder = (draft: Array<{ id: string; timeOfDay: TimeSlot }>) => (
    <div className="reorder-panel">
      <div className="note info compact">
        <Icon name="sort" size={16} />
        <p><b>Arrange your day.</b> Drag a habit (or use the ↑ ↓ arrows) to change its order. To move it to another part of the day, drop it in that section or pick a time from its menu. Tap <b>Save order</b> when you’re done.</p>
      </div>
      {TIME_SLOTS.map((slot) => {
        const items = draft.filter((d) => d.timeOfDay === slot.id);
        return (
          <div
            key={slot.id}
            className="reorder-group"
            data-slot={slot.id}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); if (draggingId) moveInDraft(draggingId, null, slot.id); setDraggingId(null); }}
          >
            <div className="slot-head"><span className="slot-pill">{slot.emoji} {slot.label}</span><small className="slot-hint">{slot.hint}</small></div>
            {items.length === 0 && <div className="reorder-empty">Drop a habit here</div>}
            {items.map((item, i) => {
              const habit = habits.find((h) => h._id === item.id);
              if (!habit) return null;
              return (
                <div
                  key={item.id}
                  className={`reorder-row ${draggingId === item.id ? 'dragging' : ''}`}
                  draggable
                  onDragStart={(e) => { setDraggingId(item.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', item.id); }}
                  onDragEnd={() => setDraggingId(null)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (draggingId) {
                      const box = e.currentTarget.getBoundingClientRect();
                      const after = e.clientY > box.top + box.height / 2;
                      moveInDraft(draggingId, after ? items[i + 1]?.id ?? null : item.id, slot.id);
                    }
                    setDraggingId(null);
                  }}
                >
                  <span className="grip" aria-hidden="true"><Icon name="grip" size={16} /></span>
                  <span className="reorder-emoji">{iconFor(habit)}</span>
                  <strong>{habit.name}</strong>
                  <TimeSlotSelect value={item.timeOfDay} onChange={(s) => moveInDraft(item.id, null, s)} />
                  <button className="icon-btn" type="button" aria-label={`Move ${habit.name} up`} disabled={i === 0} onClick={() => nudgeInDraft(item.id, -1)}><Icon name="up" size={16} /></button>
                  <button className="icon-btn" type="button" aria-label={`Move ${habit.name} down`} disabled={i === items.length - 1} onClick={() => nudgeInDraft(item.id, 1)}><Icon name="down" size={16} /></button>
                </div>
              );
            })}
          </div>
        );
      })}
      <div className="reorder-actions">
        <button className="btn btn-ghost btn-sm" type="button" disabled={savingOrder} onClick={() => setReorderDraft(null)}>Cancel</button>
        <button className="btn btn-primary btn-sm" type="button" disabled={savingOrder} onClick={saveOrder}>{savingOrder ? 'Saving…' : 'Save order'}</button>
      </div>
    </div>
  );

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Brand />
        <nav className="nav" aria-label="Main">
          {NAV.map((item) => (
            <button key={item.id} type="button" className={`nav-btn ${activeTab === item.id ? 'active' : ''}`} aria-current={activeTab === item.id ? 'page' : undefined} onClick={() => setActiveTab(item.id)}>
              <Icon name={item.icon} /> {item.label}
            </button>
          ))}
        </nav>

        <div className="sidebar-foot">
          <div className="user-row">
            <button className="avatar-btn" type="button" onClick={() => avatarInputRef.current?.click()} title="Change photo" aria-label="Change profile photo">
              {user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : initials(user.name)}
              <span className="avatar-edit"><Icon name="camera" size={11} /></span>
            </button>
            <input ref={avatarInputRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { onPickAvatar(e.target.files?.[0]); e.target.value = ''; }} />
            <div className="user-meta">
              <strong>{user.name}</strong>
              <small>{user.email}</small>
            </div>
          </div>
          <div className="meta-block">
            <div><span>Timezone</span><strong>{tz.replace(/_/g, ' ')}</strong></div>
            <div><span>Local time</span><strong>{now.day} {monthName(now.year, now.month, 'short')}, {now.time}</strong></div>
          </div>
          <div className="sidebar-actions">
            <button className="btn btn-ghost btn-sm" type="button" aria-pressed={isDarkTheme} onClick={() => setIsDarkTheme((v) => !v)}>
              <Icon name={isDarkTheme ? 'sun' : 'moon'} size={16} /> {isDarkTheme ? 'Light' : 'Dark'}
            </button>
            <button className="btn btn-ghost btn-sm" type="button" onClick={signOut}>
              <Icon name="logout" size={16} /> Logout
            </button>
          </div>
        </div>
      </aside>

      <main className="workspace">
        {/* ============================ DASHBOARD ============================ */}
        {activeTab === 'dashboard' && (
          <section className="page fade-in">
            <header className="hero">
              <div className="hero-copy">
                <p className="eyebrow">{prettyDate(todayStr)} · {tz.replace(/_/g, ' ')}</p>
                <h1>{greetingFor(tz, clock)}, {firstName}!</h1>
                <p className="hero-sub">
                  {habits.length === 0
                    ? 'Add your first habit below to get started.'
                    : activeHabits.length === 0
                      ? 'All your habits are paused. Resume one whenever you’re ready.'
                      : dueCount === 0
                        ? 'Nothing is scheduled today. Enjoy your day off! 🌤️'
                        : doneToday === dueCount
                          ? 'Every habit is done today. Wonderful work! 🎉'
                          : isRestToday
                            ? 'Today is a rest day. Your streak is safe. ❄️'
                            : `${dueCount - doneToday} habit${dueCount - doneToday === 1 ? '' : 's'} left for today. You’ve got this.`}
                </p>
                <p className="hero-quote">“{quote}”</p>
              </div>
              <ProgressRing done={doneToday} total={dueCount} />
            </header>

            <div className="stat-grid">
              <div className="stat-card">
                <span className="stat-icon flame"><Icon name="flame" /></span>
                <div><small>Current streak</small><strong>{currentStreak} <em>day{currentStreak === 1 ? '' : 's'}</em></strong></div>
                <button className="stat-help" type="button" aria-label="Explain current streak" aria-expanded={activeStreakTip === 'current'} onClick={() => setActiveStreakTip((t) => (t === 'current' ? null : 'current'))}><Icon name="info" size={15} /></button>
                {activeStreakTip === 'current' && <div className="stat-tip">Days in a row where <b>every</b> habit due that day was completed. Days with nothing scheduled, paused habits and rest days are skipped. Yesterday still counts while today is in progress. A missed day breaks the run unless you backfill it (or use a rest day) within 7 days.</div>}
              </div>
              <div className="stat-card">
                <span className="stat-icon trophy"><Icon name="trophy" /></span>
                <div>
                  <small>Longest streak</small>
                  <strong>{longestDisplay} <em>day{longestDisplay === 1 ? '' : 's'}</em></strong>
                  {!accountStreaks?.longestUnlocked && <span className="unlock-bar" title={`${Math.min(longestRaw, 7)} of 7 days to unlock`}><i style={{ width: `${(Math.min(longestRaw, 7) / 7) * 100}%` }} /></span>}
                </div>
                <button className="stat-help" type="button" aria-label="Explain longest streak" aria-expanded={activeStreakTip === 'longest'} onClick={() => setActiveStreakTip((t) => (t === 'longest' ? null : 'longest'))}><Icon name="info" size={15} /></button>
                {activeStreakTip === 'longest' && <div className="stat-tip">Unlocks after 7 consecutive perfect days ({Math.min(longestRaw, 7)}/7 so far). Once unlocked, your best run is saved even if a later streak resets.</div>}
              </div>
              <div className="stat-card">
                <span className="stat-icon target"><Icon name="target" /></span>
                <div><small>Done today</small><strong>{dueCount ? Math.round((doneToday / dueCount) * 100) : 0}<em>%</em></strong></div>
              </div>
              <div className="stat-card">
                <span className="stat-icon chart"><Icon name="chart" /></span>
                <div><small>Total check-ins</small><strong>{totalCheckIns}</strong></div>
              </div>
            </div>

            {accountStreaks?.mood === 'upset' && accountStreaks.message && (
              <div className="note warn"><span>😟</span><p>{accountStreaks.message}</p></div>
            )}
            {habits.length > 0 && !user.reminderTime && !reminderTipHidden && (
              <div className="note info">
                <span aria-hidden="true">🔔</span>
                <p>Never forget a check-in: add a daily reminder to your calendar.</p>
                <button className="btn btn-sm btn-soft" type="button" onClick={() => setActiveTab('profile')}>Set reminder</button>
                <button className="icon-btn" type="button" aria-label="Hide this tip" onClick={hideReminderTip}>×</button>
              </div>
            )}
            {isRestToday && (
              <div className="note rest">
                <Icon name="snow" />
                <div className="note-body">
                  <p><strong>Today is a rest day. Your streak is safe.</strong></p>
                  <p className="note-sub">Check-ins are turned off for today, for every habit (new ones too). Changed your mind? Undo the rest day to check in again.</p>
                </div>
                <span className="rest-meter" title="Rest days left this month">
                  {restLeftToday} of {restInfo?.limit ?? 2} rest days left in {monthName(now.year, now.month)}
                </span>
                <button className="btn btn-sm btn-ghost" type="button" disabled={restBusy} onClick={() => removeRestDay(todayStr)}>Undo rest day</button>
              </div>
            )}
            {accountStreaks?.hasOpenMiss && (
              <div className="note info">
                <Icon name="info" />
                <p>You have a missed day in the last 7 days. Backfill it{(restInfo?.openMissDays.length || 0) > 0 ? ' or use a rest day' : ''} to protect your streak.</p>
                <button className="btn btn-sm btn-soft" type="button" onClick={() => setActiveTab('history')}>Go to backfill</button>
                {(restInfo?.openMissDays.length || 0) > 0 && (
                  <button className="btn btn-sm btn-ghost" type="button" onClick={() => setRestDialogDate([...(restInfo?.openMissDays || [])].reverse()[0] || null)}>
                    <Icon name="snow" size={15} /> Use rest day
                  </button>
                )}
              </div>
            )}

            <div className="dash-grid">
              <div className="dash-main">
                <div className="section-head">
                  <h2>Your habits today</h2>
                  <div className="section-tools">
                    {dueCount > 0 && <span className="pill">{doneToday} of {dueCount} done</span>}
                    {!reorderDraft && dueCount > doneToday && !isRestToday && (
                      <button
                        className="btn btn-sm btn-ghost"
                        type="button"
                        disabled={restLeftToday === 0}
                        title={restLeftToday === 0 ? 'No rest days left this month' : 'Skip today without breaking your streak'}
                        onClick={() => setRestDialogDate(todayStr)}
                      >
                        <Icon name="snow" size={15} /> Rest day <span className="count-badge">{restLeftToday} left</span>
                      </button>
                    )}
                    {!reorderDraft && activeHabits.length > 1 && (
                      <button className="btn btn-sm btn-ghost" type="button" onClick={startReorder}><Icon name="sort" size={15} /> Reorder</button>
                    )}
                    {!guideOpen && (
                      <button className="icon-btn" type="button" aria-label="How Bluestreak works" title="How it works" onClick={() => setGuideOpen(true)}><Icon name="info" size={17} /></button>
                    )}
                  </div>
                </div>

                {guideOpen && !reorderDraft && habits.length > 0 && (
                  <div className="guide-strip">
                    <div className="guide-strip-head">
                      <strong><Icon name="info" size={16} /> How Bluestreak works</strong>
                      <button className="icon-btn" type="button" aria-label="Hide the guide" title="Hide (reopen with the ⓘ button)" onClick={() => { localStorage.setItem('habit-tracker-hide-guide', '1'); setGuideOpen(false); }}>×</button>
                    </div>
                    <div className="guide-items">
                      <div><span className="guide-ico check"><Icon name="check" size={15} /></span><p><b>Check in</b> each habit when you do it. Finish every habit due today to grow your streak.</p></div>
                      <div><span className="guide-ico repeat"><Icon name="repeat" size={15} /></span><p><b>Schedules:</b> a habit only counts on its days. Other days are off and never break your streak.</p></div>
                      <div><span className="guide-ico snow"><Icon name="snow" size={15} /></span><p><b>Rest day:</b> {restInfo?.limit ?? 2} a month. Your streak is safe, and check-ins are off for that day.</p></div>
                      <div><span className="guide-ico pause"><Icon name="pause" size={15} /></span><p><b>Pause</b> a habit you’re taking a break from. Its history is kept, and you can resume it any time.</p></div>
                    </div>
                  </div>
                )}

                {reorderDraft ? renderReorder(reorderDraft) : (
                  <div className="habit-list">
                    {!habitsLoaded && <div className="skeleton" />}
                    {habitsLoaded && habits.length === 0 && (
                      <div className="empty-card">
                        <div className="empty-icon">🌱</div>
                        <strong>No habits yet</strong>
                        <p>Start with one small habit. Use the form below or pick a quick starter.</p>
                      </div>
                    )}
                    {habitGroups.map((group) => (
                      <div className="habit-group" data-slot={group.slot?.id} key={group.slot?.id || 'all'}>
                        {group.slot && (
                          <h3 className="slot-head">
                            <span className="slot-pill">{group.slot.emoji} {group.slot.label}</span>
                            <small className="slot-hint">{group.slot.hint}</small>
                            <span className="slot-count">{group.items.filter((h) => h.completedDates?.includes(todayStr)).length}/{group.items.length} done</span>
                          </h3>
                        )}
                        {group.items.map(renderHabitCard)}
                      </div>
                    ))}
                  </div>
                )}

                {!reorderDraft && pausedHabits.length > 0 && (
                  <div className="paused-section">
                    <button className="paused-toggle" type="button" aria-expanded={showPaused} onClick={() => setShowPaused((v) => !v)}>
                      <Icon name="pause" size={16} /> Paused habits <span className="count-badge">{pausedHabits.length}</span>
                      <span className="spacer" />
                      <Icon name={showPaused ? 'up' : 'down'} size={16} />
                    </button>
                    {showPaused && (
                      <div className="paused-list">
                        <p className="paused-explain">Paused habits are on a break: they don’t need check-ins and never count as missed. Their history is kept. Tap <b>Resume</b> to bring one back from today.</p>
                        {pausedHabits.map((habit) => (
                          <div className="paused-row" key={habit._id}>
                            <span className="reorder-emoji">{iconFor(habit)}</span>
                            <div className="paused-info">
                              <strong>{habit.name}</strong>
                              <small>{habit.pausedSince ? `Paused since ${prettyDate(habit.pausedSince)}` : 'Paused'} · history kept · {habit.completedDates?.length || 0} check-ins</small>
                            </div>
                            <button className="btn btn-sm btn-soft" type="button" disabled={busyHabitId !== null} onClick={() => setPaused(habit, false)}><Icon name="play" size={14} /> Resume</button>
                            <button className="icon-btn danger" type="button" aria-label={`Delete ${habit.name}`} title="Delete" onClick={() => setHabitToDelete(habit)}><Icon name="trash" size={16} /></button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <form className="card add-card" onSubmit={handleManualCreate}>
                  <h3><Icon name="plus" /> Add a custom habit</h3>
                  <div className="add-form">
                    <input placeholder="Habit name, e.g. Drink 2L water" value={habitName} onChange={(e) => setHabitName(e.target.value)} maxLength={80} required />
                    <input placeholder="Description (optional)" value={habitDesc} onChange={(e) => setHabitDesc(e.target.value)} maxLength={240} />
                    <button className="btn btn-primary" type="submit" disabled={addingName !== null}>Add habit</button>
                  </div>
                  <div className="add-options">
                    <div className="field"><span>Repeat</span><ScheduleSelect value={habitDays} onChange={setHabitDays} /></div>
                    <label className="field"><span>Time of day</span><TimeSlotSelect value={habitSlot} onChange={setHabitSlot} /></label>
                  </div>
                  <small className="hint add-hint">
                    {habitDays.length === 0
                      ? 'Repeats every day. Pick days if you only do it on some days. Unpicked days are off and never count as missed.'
                      : `Due on ${scheduleLabel(habitDays)}. Other days are off and never count as missed.`}
                    {isRestToday && ' Today is a rest day, so new habits can be checked in from tomorrow.'}
                  </small>
                  <div className="icon-picker compact" aria-label="Pick an icon">
                    {HABIT_ICONS.map((em) => <button key={em} type="button" className={habitIcon === em ? 'selected' : ''} onClick={() => setHabitIcon((cur) => (cur === em ? '' : em))} aria-label={`Use ${em} icon`}>{em}</button>)}
                  </div>
                </form>
              </div>

              <aside className="dash-side">
                <div className="card calendar-card">
                  <div className="cal-head">
                    <button className="icon-btn" type="button" aria-label="Previous month" onClick={() => setCalendarOffset((o) => o - 1)}><Icon name="left" /></button>
                    <h3>{monthName(calYear, calMonth)} {calYear}</h3>
                    <button className="icon-btn" type="button" aria-label="Next month" disabled={calendarOffset >= 0} onClick={() => setCalendarOffset((o) => o + 1)}><Icon name="right" /></button>
                  </div>
                  {calendarOffset !== 0 && <button className="link-btn small cal-today-link" type="button" onClick={() => setCalendarOffset(0)}>Back to this month</button>}
                  <div className="cal-grid">
                    {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <div className="cal-dow" key={d + i}>{d}</div>)}
                    {cells.map((iso, idx) => (
                      <div key={idx} className={`cal-day ${iso === todayStr ? 'today' : ''} ${dayTone(iso)} ${iso && iso > todayStr ? 'future' : ''}`} title={iso ? prettyDate(iso) : undefined}>
                        {iso ? Number(iso.slice(8)) : ''}
                      </div>
                    ))}
                  </div>
                  <div className="legend">
                    <span><i className="sw full" /> All done</span>
                    <span><i className="sw partial" /> Partial</span>
                    <span><i className="sw missed" /> Missed</span>
                    <span><i className="sw rest" /> Rest day</span>
                  </div>
                </div>

                {startersLeft.length > 0 && (
                  <div className="card">
                    <div className="section-head small"><h3>Quick starters</h3><span className="muted">One tap to add</span></div>
                    <div className="starter-list">
                      {startersLeft.map((item) => (
                        <div className="starter-row" key={item.name}>
                          <span className="starter-emoji">{item.emoji}</span>
                          <div><strong>{item.name}</strong><p>{item.desc}</p></div>
                          {renderAddButton(item, false)}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </aside>
            </div>
          </section>
        )}

        {/* ============================ HISTORY ============================ */}
        {activeTab === 'history' && (
          <section className="page fade-in">
            <header className="page-head">
              <h1>History & Backfill</h1>
              <p>Log a missed day from the last 7 days, or review every check-in.</p>
            </header>

            <div className="summary-chips">
              <span className="sum on"><strong>{historyCounts['On Time']}</strong> on time</span>
              <span className="sum back"><strong>{historyCounts.Backfilled}</strong> backfilled</span>
              <span className="sum miss"><strong>{historyCounts.Missed}</strong> missed</span>
              {historyCounts['Rest day'] > 0 && <span className="sum rest"><strong>{historyCounts['Rest day']}</strong> rest day{historyCounts['Rest day'] === 1 ? '' : 's'}</span>}
            </div>

            <div className="history-grid">
              <div className="history-side">
              <form className="card" onSubmit={submitBackfill}>
                <h3>Backfill a missed day</h3>
                <label className="field"><span>Habit</span>
                  <select value={backfillHabitId} onChange={(e) => { setBackfillHabitId(e.target.value); setBackfillDate(''); }} required>
                    <option value="">Choose a habit</option>
                    {habits.map((h) => <option key={h._id} value={h._id}>{h.name}</option>)}
                  </select>
                </label>
                <label className="field"><span>Date</span>
                  <input type="date" min={backfillMinForHabit} max={yesterdayStr} value={backfillDate} onChange={(e) => setBackfillDate(e.target.value)} disabled={!backfillHabitId || backfillImpossible} required />
                  <small className="hint">
                    {backfillImpossible
                      ? 'This habit was created today, so there is nothing to backfill yet.'
                      : `Pick a day between ${prettyDate(backfillMinForHabit)} and ${prettyDate(yesterdayStr)}. Use the dashboard for today.`}
                  </small>
                </label>
                {backfillDate && restDaySet.has(backfillDate) && (
                  <div className="note rest compact"><Icon name="snow" size={16} /><p>{prettyDate(backfillDate)} is a rest day, so check-ins are off. Undo the rest day in the table to log it.</p></div>
                )}
                <button className="btn btn-primary btn-block" type="submit" disabled={!backfillHabitId || !backfillDate || busyHabitId !== null || restDaySet.has(backfillDate)}>
                  {busyHabitId ? 'Saving…' : 'Log check-in'}
                </button>
              </form>

              <div className="card guide-card">
                <h3><Icon name="info" size={17} /> What the statuses mean</h3>
                <ul className="status-guide">
                  <li><span className="tag on">On Time</span><p>You checked in on the day itself.</p></li>
                  <li><span className="tag back">Backfilled</span><p>You logged it later, within 7 days. It still counts.</p></li>
                  <li><span className="tag miss">Missed</span><p>It wasn’t done. For 7 days you can fix it: tap <b>I did it</b> if you forgot to log it, or <b>Use rest day</b> to protect your streak.</p></li>
                  <li><span className="tag rest">❄ Rest day</span><p>A day off for all habits. Your streak is safe, but check-ins are turned off for that day.</p></li>
                </ul>
                <small className="hint">After 7 days, a day can’t be changed any more. Days a habit isn’t scheduled never show up as missed.</small>
              </div>
              </div>

              <div className="card table-card">
                <div className="table-toolbar">
                  <h3>Check-in history</h3>
                  <div className="toolbar-filters">
                    <select value={historyStatus} onChange={(e) => setHistoryStatus(e.target.value as typeof historyStatus)} aria-label="Filter by status">
                      <option value="all">All statuses</option>
                      <option value="On Time">On time</option>
                      <option value="Backfilled">Backfilled</option>
                      <option value="Missed">Missed</option>
                      <option value="Rest day">Rest days</option>
                    </select>
                    <select value={historyHabit} onChange={(e) => setHistoryHabit(e.target.value)} aria-label="Filter by habit">
                      <option value="all">All habits</option>
                      {habits.map((h) => <option key={h._id} value={h._id}>{h.name}</option>)}
                    </select>
                    <button className="btn btn-sm btn-ghost" type="button" disabled={filteredHistory.length === 0} title="Download the rows that match your filters" onClick={() => exportCsv(filteredHistory)}>
                      <Icon name="download" size={15} /> Export CSV
                    </button>
                  </div>
                </div>
                <div className="table-scroll">
                  <table className="table">
                    <thead><tr><th>Date</th><th>Habit</th><th>Status</th><th>Logged on</th><th className="actions-col">What you can do</th></tr></thead>
                    <tbody>
                      {pageRows.length === 0 && <tr><td colSpan={5} className="empty-row">No history for this filter yet.</td></tr>}
                      {pageRows.map((row) => {
                        const inWindow = row.date >= backfillMin;
                        const isRest = row.status === 'Rest day';
                        const isMissed = row.status === 'Missed';
                        const lockedByRest = !isRest && restDaySet.has(row.date);
                        const fixUntil = prettyDate(shiftIso(row.date, BACKFILL_DAYS));
                        const canRest = isMissed && inWindow && restLeftInMonth(row.date) > 0 && (restInfo?.openMissDays || []).includes(row.date);
                        const tagClass = row.status === 'On Time' ? 'on' : row.status === 'Backfilled' ? 'back' : isRest ? 'rest' : 'miss';
                        const subline = isMissed
                          ? (inWindow ? `Not done · fix by ${fixUntil}` : 'Not done · too old to fix')
                          : isRest ? 'Streak protected · check-ins off'
                            : row.status === 'Backfilled' ? 'Logged later' : 'Logged the same day';
                        return (
                          <tr key={`${row.habitId}-${row.date}`} className={isMissed && inWindow ? 'row-fixable' : ''}>
                            <td>{prettyDate(row.date)}</td>
                            <td className="strong">{row.habit}</td>
                            <td>
                              <span className={`tag ${tagClass}`}>{isRest ? '❄ Rest day' : row.status}</span>
                              <small className="status-sub">{subline}</small>
                            </td>
                            <td className="muted logged-cell">
                              {row.loggedOn ? (() => {
                                const m = row.loggedOn.match(/^(.*?) \((.+)\)$/);
                                return m ? <>{m[1]}<small>{m[2].replace(/_/g, ' ')}</small></> : row.loggedOn;
                              })() : '—'}
                            </td>
                            <td className="row-actions">
                              {!inWindow ? (
                                <span className="action-note">No changes after 7 days</span>
                              ) : isMissed ? (
                                <div className="action-group">
                                  <button className="btn btn-xs btn-soft" type="button" disabled={busyHabitId !== null} onClick={() => checkIn(row.habitId, row.date)} title="I did this habit that day — log it now">
                                    <Icon name="check" size={13} /> I did it
                                  </button>
                                  {canRest && (
                                    <button className="btn btn-xs btn-rest" type="button" disabled={restBusy} onClick={() => setRestDialogDate(row.date)} title="Mark the whole day as a rest day">
                                      <Icon name="snow" size={13} /> Use rest day
                                    </button>
                                  )}
                                </div>
                              ) : isRest ? (
                                <button className="btn btn-xs btn-ghost" type="button" disabled={restBusy} onClick={() => removeRestDay(row.date)}>
                                  <Icon name="undo" size={13} /> Undo rest day
                                </button>
                              ) : lockedByRest ? (
                                <span className="action-note">Locked by rest day</span>
                              ) : (
                                <button className="btn btn-xs btn-ghost" type="button" disabled={busyHabitId !== null} onClick={() => undoCheckIn(row.habitId, row.date)} title="Remove this check-in">
                                  <Icon name="undo" size={13} /> Undo
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="pager">
                  <button className="icon-btn" type="button" aria-label="Previous page" disabled={safePage <= 1} onClick={() => setHistoryPage(safePage - 1)}><Icon name="left" /></button>
                  <span>Page {safePage} of {pageCount}</span>
                  <button className="icon-btn" type="button" aria-label="Next page" disabled={safePage >= pageCount} onClick={() => setHistoryPage(safePage + 1)}><Icon name="right" /></button>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* ============================ SUGGESTIONS ============================ */}
        {activeTab === 'suggestions' && (
          <section className="page fade-in">
            <header className="page-head">
              <h1>Healthy habit ideas</h1>
              <p>Small, finishable habits. Add one and keep browsing — it saves in the background.</p>
            </header>
            <div className="filters" role="tablist" aria-label="Categories">
              {SUGGEST_CATEGORIES.map((cat) => (
                <button key={cat} role="tab" aria-selected={suggestCategory === cat} className={`chip ${suggestCategory === cat ? 'active' : ''}`} type="button" onClick={() => setSuggestCategory(cat)}>{cat}</button>
              ))}
            </div>
            <div className="suggest-grid">
              {filteredSuggestions.map((item) => (
                <article className="suggest-card" key={item.name}>
                  <div className="suggest-emoji">{item.emoji}</div>
                  <span className="suggest-cat">{item.category}</span>
                  <h3>{item.name}</h3>
                  <p>{item.desc}</p>
                  {renderAddButton(item, true)}
                </article>
              ))}
            </div>
          </section>
        )}

        {/* ============================ PROFILE ============================ */}
        {activeTab === 'profile' && (
          <section className="page fade-in">
            <header className="page-head">
              <h1>Profile</h1>
              <p>Account details, password and a snapshot of your progress.</p>
            </header>

            <div className="profile-banner card">
              <button className="avatar-btn large" type="button" onClick={() => avatarInputRef.current?.click()} aria-label="Change profile photo">
                {user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : initials(user.name)}
                <span className="avatar-edit"><Icon name="camera" size={13} /></span>
              </button>
              <div>
                <h2>{user.name}</h2>
                <p className="muted">{user.email} · Member since {memberSince}</p>
              </div>
              <div className="profile-stats">
                <div><strong>{habits.length}</strong><small>Habits</small></div>
                <div><strong>{totalCheckIns}</strong><small>Check-ins</small></div>
                <div><strong>{currentStreak}</strong><small>Streak</small></div>
                <div><strong>{longestDisplay}</strong><small>Best</small></div>
              </div>
            </div>

            <div className="profile-grid">
              <form className="card" onSubmit={saveProfile}>
                <h3>Profile information</h3>
                <label className="field"><span>Full name</span><input value={profileName} onChange={(e) => setProfileName(e.target.value)} maxLength={60} required /></label>
                <label className="field"><span>Email address</span><input type="email" value={profileEmail} onChange={(e) => setProfileEmail(e.target.value)} required /></label>
                <label className="field"><span>Timezone</span>
                  <select value={profileTimezone} onChange={(e) => setProfileTimezone(e.target.value)}>
                    {allTimezones.map((z) => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}
                  </select>
                  <small className="hint">Changing this affects future days only. Past check-ins keep their dates.</small>
                </label>
                <button className="btn btn-primary" type="submit">Save changes</button>
              </form>

              <div className="card reminder-card">
                <h3>🔔 Reminders</h3>
                <p className="muted small-text">Get a daily nudge in the calendar you already use.</p>
                <label className="field"><span>Remind me every day at</span>
                  <input type="time" value={reminderDraft} onChange={(e) => setReminderDraft(e.target.value)} required />
                </label>
                <div className="cal-buttons">
                  <button className="btn btn-primary" type="button" disabled={!reminderDraft} onClick={() => addReminderToCalendar('google', todayStr)}>Add to Google Calendar</button>
                  <button className="btn btn-ghost" type="button" disabled={!reminderDraft} onClick={() => addReminderToCalendar('ics', todayStr)}>Apple / Outlook</button>
                </div>
                <small className="hint">
                  {user.reminderTime
                    ? `Reminder set for ${user.reminderTime}. To change it, pick a new time and add it again (then delete the old event in your calendar).`
                    : 'Your calendar app sends the notification, so it works even when Bluestreak is closed.'}
                </small>

                <div className="divider" />

                <label className="switch-row">
                  <input type="checkbox" checked={user.emailAlerts !== false} onChange={(e) => savePreferences({ emailAlerts: e.target.checked }, e.target.checked ? 'Streak alerts turned on.' : 'Streak alerts turned off.')} />
                  <span className="switch" aria-hidden="true" />
                  <span>
                    <strong>Email me only if my streak is at risk</strong>
                    <small>At most one email a day, in the evening — when your streak would end at midnight, or it is the last day to backfill a missed day.</small>
                  </span>
                </label>
                {user.emailAlerts !== false && (
                  <button className="link-btn small" type="button" disabled={sendingTest} onClick={sendTestAlert}>{sendingTest ? 'Sending…' : 'Send me a test email'}</button>
                )}
              </div>

              <form className="card" onSubmit={savePassword}>
                <h3>Change password</h3>
                <label className="field"><span>Current password</span><PasswordInput value={currPassword} onChange={setCurrPassword} label="current password" autoComplete="current-password" /></label>
                <label className="field"><span>New password</span><PasswordInput value={newPassword} onChange={setNewPassword} label="new password" autoComplete="new-password" /></label>
                <label className="field"><span>Confirm new password</span><PasswordInput value={confirmPassword} onChange={setConfirmPassword} label="confirmed password" autoComplete="new-password" />
                  {confirmPassword && newPassword !== confirmPassword && <small className="hint err">Passwords do not match.</small>}
                </label>
                <button className="btn btn-primary" type="submit">Update password</button>
              </form>

              <div className="card">
                <h3>Your data</h3>
                <p className="muted small-text">Download your full check-in history (on time, backfilled, missed and rest days) as a CSV file. It opens in Excel, Numbers or Google Sheets.</p>
                <button className="btn btn-ghost" type="button" onClick={() => exportCsv()}><Icon name="download" size={16} /> Download my history (CSV)</button>
              </div>

              <div className="card danger-card">
                <h3>Danger zone</h3>
                <p className="muted">Permanently delete your account, all habits and the full check-in history. This cannot be undone.</p>
                <button className="btn btn-danger-outline" type="button" onClick={() => setDeleteAccountOpen(true)}>Delete account</button>
              </div>
            </div>
          </section>
        )}
      </main>

      <nav className="mobile-nav" aria-label="Main">
        {NAV.map((item) => (
          <button key={item.id} type="button" className={activeTab === item.id ? 'active' : ''} onClick={() => setActiveTab(item.id)}>
            <Icon name={item.icon} /> <span>{item.short}</span>
          </button>
        ))}
      </nav>

      {habitToDelete && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setHabitToDelete(null); }}>
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="del-habit-title">
            <div className="modal-icon danger"><Icon name="trash" size={22} /></div>
            <h2 id="del-habit-title">Delete “{habitToDelete.name}”?</h2>
            <p>This removes the habit and all {habitToDelete.completedDates?.length || 0} of its check-ins. Your overall streaks will be recalculated.</p>
            <div className="modal-actions">
              <button className="btn btn-ghost" type="button" onClick={() => setHabitToDelete(null)}>Cancel</button>
              <button className="btn btn-danger" type="button" disabled={busyHabitId !== null} onClick={confirmDeleteHabit}>{busyHabitId ? 'Deleting…' : 'Delete habit'}</button>
            </div>
          </section>
        </div>
      )}

      {deleteAccountOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setDeleteAccountOpen(false); }}>
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="del-acct-title">
            <div className="modal-icon danger">!</div>
            <h2 id="del-acct-title">Delete your account?</h2>
            <p>This permanently removes your profile, habits and check-in history. You will be returned to the sign-in page.</p>
            <div className="modal-actions">
              <button className="btn btn-ghost" type="button" disabled={isDeletingAccount} onClick={() => setDeleteAccountOpen(false)}>Cancel</button>
              <button className="btn btn-danger" type="button" disabled={isDeletingAccount} onClick={handleDeleteAccount}>{isDeletingAccount ? 'Deleting…' : 'Yes, delete account'}</button>
            </div>
          </section>
        </div>
      )}

      {restDialogDate && (() => {
        const options = [...new Set([restDialogDate, ...restCandidates])].sort().reverse();
        const left = restLeftInMonth(restDialogDate);
        const month = monthName(Number(restDialogDate.slice(0, 4)), Number(restDialogDate.slice(5, 7)));
        return (
          <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setRestDialogDate(null); }}>
            <section className="modal" role="dialog" aria-modal="true" aria-labelledby="rest-title">
              <div className="modal-icon rest"><Icon name="snow" size={22} /></div>
              <h2 id="rest-title">Take a rest day?</h2>
              <p>Everyone needs a break. A rest day keeps your streak safe: it won’t break it, and it won’t add to it.</p>
              <ul className="modal-points">
                <li><Icon name="snow" size={15} /> Check-ins are turned off for that day, for every habit.</li>
                <li><Icon name="undo" size={15} /> You can undo it any time within 7 days.</li>
                <li><Icon name="info" size={15} /> You get {restInfo?.limit ?? 2} rest days each month.</li>
              </ul>
              {options.length > 1 && (
                <label className="field modal-field"><span>Which day?</span>
                  <select value={restDialogDate} onChange={(e) => setRestDialogDate(e.target.value)}>
                    {options.map((d) => <option key={d} value={d}>{d === todayStr ? `Today (${prettyDate(d)})` : prettyDate(d)}</option>)}
                  </select>
                </label>
              )}
              <p className={`rest-left ${left === 0 ? 'none' : ''}`}>{left === 0 ? `No rest days left for ${month}.` : `${left} of ${restInfo?.limit ?? 2} left for ${month}.`}</p>
              <div className="modal-actions">
                <button className="btn btn-ghost" type="button" disabled={restBusy} onClick={() => setRestDialogDate(null)}>Cancel</button>
                <button className="btn btn-primary" type="button" disabled={restBusy || left === 0} onClick={() => takeRestDay(restDialogDate)}>{restBusy ? 'Saving…' : 'Use rest day'}</button>
              </div>
            </section>
          </div>
        );
      })()}

      {toastEl}
    </div>
  );
}
