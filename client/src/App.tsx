import { useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import './App.css';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

type Tab = 'dashboard' | 'history' | 'suggestions' | 'profile';
type SuggestCategory = 'All' | 'Physical Health' | 'Mental Wellbeing' | 'Productivity' | 'Lifestyle';

interface User {
  id: string;
  name: string;
  email: string;
  timezone: string;
  avatarUrl?: string;
  createdAt?: string;
}

interface Habit {
  _id: string;
  name: string;
  ownerName?: string;
  description?: string;
  currentStreak?: number;
  longestStreak?: number;
  completedDates?: string[];
  createdAt?: string;
  createdAtLocal?: string;
  iconEmoji?: string;
}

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
  status: string;
  loggedOn: string | null;
}

interface Suggestion {
  name: string;
  desc: string;
  emoji: string;
  category: Exclude<SuggestCategory, 'All'>;
}

const SUGGESTIONS: Suggestion[] = [
  { name: 'Push-ups — 15 reps', desc: 'Three short sets to keep shoulders and core awake.', emoji: '💪', category: 'Physical Health' },
  { name: 'Jump rope 15 min (max 30)', desc: 'Cardio burst you can cap at thirty minutes.', emoji: '🪢', category: 'Physical Health' },
  { name: 'Skipping 10 minutes', desc: 'Light, repeatable footwork without gym gear.', emoji: '👟', category: 'Physical Health' },
  { name: 'Skating 20 minutes', desc: 'Balance, legs, and outdoor air in one loop.', emoji: '⛸️', category: 'Physical Health' },
  { name: 'Swimming 20 lengths', desc: 'Full-body work that is gentle on the joints.', emoji: '🏊', category: 'Physical Health' },
  { name: 'Walk 8,000 steps', desc: 'Keep circulation moving through the day.', emoji: '🚶', category: 'Physical Health' },
  { name: 'Bird watching 15 min', desc: 'Slow outdoor attention that quiets racing thoughts.', emoji: '🐦', category: 'Mental Wellbeing' },
  { name: 'Meditate 10 minutes', desc: 'Sit still, follow the breath, reset the nervous system.', emoji: '🧘', category: 'Mental Wellbeing' },
  { name: 'Gratitude list (3 lines)', desc: 'Write three specific things that went well today.', emoji: '📝', category: 'Mental Wellbeing' },
  { name: 'Digital sunset 30 min', desc: 'Screens down before bed so sleep can land.', emoji: '🌙', category: 'Mental Wellbeing' },
  { name: 'Box breathing 5 min', desc: 'Four-count inhale and exhale when stress spikes.', emoji: '🌬️', category: 'Mental Wellbeing' },
  { name: 'Read 10 pages', desc: 'A small, finishable reading block every day.', emoji: '📖', category: 'Productivity' },
  { name: 'Plan tomorrow in 10 min', desc: 'Write the top three tasks before you log off.', emoji: '🗓️', category: 'Productivity' },
  { name: 'Deep work 45 minutes', desc: 'One protected block with notifications off.', emoji: '🎯', category: 'Productivity' },
  { name: 'Inbox sweep 15 min', desc: 'Clear, archive, or schedule — no lingering tabs.', emoji: '✉️', category: 'Productivity' },
  { name: 'Learn 15 minutes', desc: 'A language, course, or skill in a tiny daily slice.', emoji: '📚', category: 'Productivity' },
  { name: 'Sleep by 10:30 PM', desc: 'Protect a consistent local bedtime.', emoji: '😴', category: 'Lifestyle' },
  { name: 'Home-cooked meal', desc: 'One meal prepared at home instead of delivery.', emoji: '🥗', category: 'Lifestyle' },
  { name: 'No sugary drinks', desc: 'Water, tea, or black coffee only for the day.', emoji: '💧', category: 'Lifestyle' },
  { name: 'Tidy for 10 minutes', desc: 'Reset one surface so tomorrow starts calmer.', emoji: '🧹', category: 'Lifestyle' },
  { name: 'Call a friend', desc: 'A real conversation, not just a like or a react.', emoji: '📞', category: 'Lifestyle' }
];

const QUOTES = [
  'Small steps every day outrun rare heroic ones.',
  'Consistency is the quiet form of confidence.',
  'Show up for the habit. The mood can follow later.'
];

const HABIT_ICONS = ['🌱', '💧', '📖', '🏃', '🧘', '🎯', '🥗', '🎵'];

const STARTER_HABITS: Suggestion[] = [
  { name: 'Morning sunlight', desc: 'Step outside for a few minutes and start the day gently.', emoji: '☀️', category: 'Lifestyle' },
  { name: 'Drink a glass of water', desc: 'A simple first check-in to make hydration automatic.', emoji: '🥤', category: 'Physical Health' },
  { name: 'Write one good thing', desc: 'Capture one small win, thought, or moment of gratitude.', emoji: '✍️', category: 'Mental Wellbeing' },
  { name: 'Stretch for 5 minutes', desc: 'Loosen up with a short movement break you can repeat daily.', emoji: '🤸', category: 'Physical Health' }
];

function localParts(timezone: string, date = new Date()) {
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
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return {
    year,
    month,
    day,
    iso,
    time: `${grab('hour')}:${grab('minute')} ${grab('dayPeriod')}`,
    monthName: new Date(year, month - 1, 1).toLocaleString('en-US', { month: 'long' })
  };
}

function greetingFor(timezone: string) {
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: timezone, hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
  if (hour < 12) return 'Good Morning';
  if (hour < 17) return 'Good Afternoon';
  return 'Good Evening';
}

function monthCells(year: number, month: number) {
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

function initials(name: string) {
  return name.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?';
}

function prettyDate(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function apiErrorMessage(error: unknown, fallback: string): string {
  if (!axios.isAxiosError(error)) return fallback;
  const data: unknown = error.response?.data;
  if (typeof data === 'object' && data !== null && 'message' in data && typeof data.message === 'string') {
    return data.message;
  }
  return fallback;
}

export default function App() {
  const [user, setUser] = useState<User | null>(() => {
    try { return JSON.parse(localStorage.getItem('habit-tracker-user') || 'null') as User | null; } catch { return null; }
  });
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('habit-tracker-token'));
  const [authHydrated, setAuthHydrated] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>('dashboard');
  const [isDarkTheme, setIsDarkTheme] = useState(() => localStorage.getItem('habit-tracker-theme') === 'dark');
  const [activeStreakTip, setActiveStreakTip] = useState<'current' | 'longest' | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(true);
  const [clock, setClock] = useState(new Date());

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [userTimezone, setUserTimezone] = useState(() => {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata'; } catch { return 'Asia/Kolkata'; }
  });

  const [habits, setHabits] = useState<Habit[]>([]);
  const [accountStreaks, setAccountStreaks] = useState<AccountStreaks | null>(null);
  const [totalCheckIns, setTotalCheckIns] = useState(0);
  const [localToday, setLocalToday] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [editingDescription, setEditingDescription] = useState('');
  const [savingEditField, setSavingEditField] = useState<'name' | 'description' | null>(null);
  const [habitName, setHabitName] = useState('');
  const [habitDesc, setHabitDesc] = useState('');

  const [backfillHabitId, setBackfillHabitId] = useState('');
  const [backfillDate, setBackfillDate] = useState('');
  const [backfillMessage, setBackfillMessage] = useState('');
  const [backfillError, setBackfillError] = useState('');
  const [historyRows, setHistoryRows] = useState<HistoryRow[]>([]);
  const [historyFilter, setHistoryFilter] = useState('all');
  const [historyPage, setHistoryPage] = useState(1);

  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [dashboardNotice, setDashboardNotice] = useState('');
  const [dashboardNoticeType, setDashboardNoticeType] = useState<'ok' | 'err'>('ok');
  const [dashboardNoticeHabitId, setDashboardNoticeHabitId] = useState<string | null>(null);
  const [customHabitError, setCustomHabitError] = useState('');
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [suggestNotice, setSuggestNotice] = useState('');

  const [profileName, setProfileName] = useState('');
  const [profileEmail, setProfileEmail] = useState('');
  const [profileTimezone, setProfileTimezone] = useState('');
  const [currPassword, setCurrPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [suggestCategory, setSuggestCategory] = useState<SuggestCategory>('All');
  const [addingSuggestion, setAddingSuggestion] = useState<string | null>(null);
  const [addingStarter, setAddingStarter] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setClock(new Date()), 30000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setStatusMessage('');
    setErrorMessage('');
  }, [activeTab, isLoggingIn]);

  useEffect(() => {
    if (!user) return;
    setProfileName(user.name);
    setProfileEmail(user.email);
    setProfileTimezone(user.timezone);
  }, [user]);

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
    setAuthHydrated(true);
  }, []);

  useEffect(() => {
    localStorage.setItem('habit-tracker-theme', isDarkTheme ? 'dark' : 'light');
  }, [isDarkTheme]);

  useEffect(() => {
    if (!dashboardNotice || activeTab !== 'dashboard') return;
    const timeoutId = window.setTimeout(() => {
      setDashboardNotice('');
      setDashboardNoticeHabitId(null);
    }, 3000);
    return () => window.clearTimeout(timeoutId);
  }, [dashboardNotice, dashboardNoticeHabitId, activeTab]);

  const headers = token ? { Authorization: `Bearer ${token}` } : {};

  const syncHabitState = async (currentUser: User, currentToken: string) => {
    const auth = { Authorization: `Bearer ${currentToken}` };
    const res = await axios.get(`${API}/habits/${currentUser.id}`, { headers: auth });
    const payload = Array.isArray(res.data)
      ? { habits: res.data, accountStreaks: null, totalCheckIns: 0, localToday: '' }
      : res.data;
    setHabits(payload.habits || []);
    setAccountStreaks(payload.accountStreaks || null);
    setTotalCheckIns(payload.totalCheckIns || 0);
    setLocalToday(payload.localToday || '');
  };

  const loadHistory = async (currentUser: User, currentToken: string) => {
    const res = await axios.get(`${API}/history/${currentUser.id}`, {
      headers: { Authorization: `Bearer ${currentToken}` }
    });
    setHistoryRows(res.data || []);
  };

  useEffect(() => {
    if (!user || !token) return;
    syncHabitState(user, token).catch(() => setErrorMessage('Could not load habits.'));
  }, [user, token]);

  useEffect(() => {
    if (!user || !token || activeTab !== 'history') return;
    loadHistory(user, token).catch(() => setErrorMessage('Could not load history.'));
  }, [user, token, activeTab, habits.length]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await axios.post(`${API}/auth/register`, { name, email, password, timezone: userTimezone });
      setStatusMessage('Registration complete! Please sign in below.');
      setIsLoggingIn(true);
      setPassword('');
    } catch (err: unknown) {
      setErrorMessage(apiErrorMessage(err, 'Registration failed.'));
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await axios.post(`${API}/auth/login`, { email, password });
      setToken(res.data.token);
      setUser(res.data.user);
      setStatusMessage(`Welcome back, ${res.data.user.name}.`);
    } catch (err: unknown) {
      setErrorMessage(apiErrorMessage(err, 'Invalid credentials.'));
    }
  };

  const commitNewHabit = async (targetName: string, targetDesc: string, options?: { isSuggestion?: boolean; emoji?: string }) => {
    if (!user || !token) return false;
    try {
      await axios.post(`${API}/habits`, {
        name: targetName,
        description: targetDesc,
        userId: user.id,
        isHealthySuggestion: options?.isSuggestion || false,
        iconEmoji: options?.emoji || ''
      }, { headers });
      await syncHabitState(user, token);
      return true;
    } catch (err: unknown) {
      const msg = apiErrorMessage(err, 'Could not add that habit.');
      if (activeTab === 'suggestions') setSuggestNotice(msg);
      else setCustomHabitError(msg);
      return false;
    }
  };

  const handleManualCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await commitNewHabit(habitName, habitDesc);
    if (ok) {
      setHabitName('');
      setHabitDesc('');
      setCustomHabitError('');
      setDashboardNotice('Habit added. It will start counting from today.');
      setDashboardNoticeType('ok');
      setDashboardNoticeHabitId(null);
    }
  };

  const handleCheckIn = async (habitId: string, customDateStr?: string, source: 'dashboard' | 'backfill' = 'dashboard') => {
    if (!user || !token) return;
    if (source === 'backfill' && customDateStr === localToday) {
      setBackfillMessage('');
      setBackfillError("Today is still in progress. Please check in from Today's Dashboard instead.");
      return;
    }
    try {
      const res = await axios.post(`${API}/habits/checkin`, {
        habitId,
        userId: user.id,
        customDate: customDateStr || null
      }, { headers });
      if (source === 'backfill') {
        setBackfillError('');
        setBackfillMessage(res.data.message);
        await loadHistory(user, token);
      } else {
        setDashboardNotice(res.data.message);
        setDashboardNoticeType('ok');
        setDashboardNoticeHabitId(habitId);
      }
      await syncHabitState(user, token);
    } catch (err: unknown) {
      const msg = apiErrorMessage(err, 'Could not save that check-in.');
      if (source === 'backfill') {
        setBackfillMessage('');
        setBackfillError(msg);
      } else {
        setDashboardNotice(msg);
        setDashboardNoticeType('err');
        setDashboardNoticeHabitId(habitId);
      }
    }
  };

  const handleDeleteAccount = async () => {
    if (!user || !token || isDeletingAccount) return;
    setIsDeletingAccount(true);
    try {
      await axios.delete(`${API}/users/${user.id}`, { headers });
      setUser(null);
      setToken(null);
      setDeleteConfirmOpen(false);
    } catch {
      setErrorMessage('Could not delete the account.');
    } finally {
      setIsDeletingAccount(false);
    }
  };

  const saveInlineEdit = async (habitId: string, field: 'name' | 'description') => {
    if (!user || !token) return;
    const nextName = editingText.trim();
    const nextDescription = editingDescription.trim();
    if (field === 'name' && !nextName) {
      setDashboardNotice('Habit name is required.');
      setDashboardNoticeType('err');
      setDashboardNoticeHabitId(habitId);
      return;
    }
    const previousHabit = habits.find((habit) => habit._id === habitId);
    setSavingEditField(field);
    setHabits((currentHabits) => currentHabits.map((habit) => habit._id === habitId
      ? { ...habit, ...(field === 'name' ? { name: nextName } : { description: nextDescription }) }
      : habit));
    try {
      const res = await axios.put(`${API}/habits/${habitId}`, {
        name: field === 'name' ? nextName : previousHabit?.name || nextName,
        description: field === 'description' ? nextDescription : previousHabit?.description || '',
        userId: user.id
      }, { headers });
      setEditingId(null);
      setDashboardNotice(field === 'name' ? 'Habit name saved.' : 'Habit description saved.');
      setDashboardNoticeType('ok');
      setDashboardNoticeHabitId(habitId);
      await syncHabitState(user, token);
      setHabits((currentHabits) => currentHabits.map((habit) => habit._id === habitId ? { ...habit, name: res.data.name || nextName, description: res.data.description ?? nextDescription } : habit));
    } catch (err: unknown) {
      if (previousHabit) setHabits((currentHabits) => currentHabits.map((habit) => habit._id === habitId ? previousHabit : habit));
      setDashboardNotice(apiErrorMessage(err, field === 'name' ? 'Could not rename that habit.' : 'Could not save that description.'));
      setDashboardNoticeType('err');
      setDashboardNoticeHabitId(habitId);
    } finally {
      setSavingEditField(null);
    }
  };

  const saveProfile = async () => {
    if (!user || !token) return;
    try {
      const res = await axios.put(`${API}/users/${user.id}`, {
        name: profileName,
        email: profileEmail,
        timezone: profileTimezone
      }, { headers });
      setUser(res.data.user);
      setStatusMessage('Profile saved. Historical check-ins keep their original local dates.');
      await syncHabitState(res.data.user, token);
    } catch (err: unknown) {
      setErrorMessage(apiErrorMessage(err, 'Could not save profile.'));
    }
  };

  const savePassword = async () => {
    if (!user || !token) return;
    if (newPassword !== confirmPassword) {
      setErrorMessage('New password and confirmation do not match.');
      return;
    }
    try {
      await axios.put(`${API}/users/${user.id}/password`, {
        currentPassword: currPassword,
        newPassword
      }, { headers });
      setCurrPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setStatusMessage('Password updated.');
    } catch (err: unknown) {
      setErrorMessage(apiErrorMessage(err, 'Could not update password.'));
    }
  };

  const onPickAvatar = (file: File | undefined) => {
    if (!file || !user || !token) return;
    if (file.size > 700_000) {
      setErrorMessage('Please choose an image under 700 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await axios.put(`${API}/users/${user.id}/avatar`, { avatarUrl: String(reader.result) }, { headers });
        setUser(res.data.user);
      } catch (err: unknown) {
        setErrorMessage(apiErrorMessage(err, 'Could not update photo.'));
      }
    };
    reader.readAsDataURL(file);
  };

  const addSuggestion = async (item: Suggestion) => {
    if (habits.some((h) => h.name.toLowerCase() === item.name.toLowerCase())) return;
    setAddingSuggestion(item.name);
    setSuggestNotice('');
    const ok = await commitNewHabit(item.name, item.desc, { isSuggestion: true, emoji: item.emoji });
    setAddingSuggestion(null);
    if (ok) setSuggestNotice(`“${item.name}” was added. Stay here, or open Today’s Dashboard when you want to check in.`);
  };

  const addStarter = async (item: Suggestion) => {
    setAddingStarter(item.name);
    setCustomHabitError('');
    const ok = await commitNewHabit(item.name, item.desc, { isSuggestion: false, emoji: item.emoji });
    setAddingStarter(null);
    if (ok) setDashboardNotice(`“${item.name}” was added. Check it in whenever you are ready.`);
  };

  const ownedNames = useMemo(() => new Set(habits.map((h) => h.name.toLowerCase())), [habits]);
  const filteredSuggestions = SUGGESTIONS.filter((s) => suggestCategory === 'All' || s.category === suggestCategory);
  const filteredHistory = historyRows.filter((row) => historyFilter === 'all' || row.habitId === historyFilter);
  const pageSize = 7;
  const pageCount = Math.max(1, Math.ceil(filteredHistory.length / pageSize));
  const pageRows = filteredHistory.slice((historyPage - 1) * pageSize, historyPage * pageSize);

  useEffect(() => { setHistoryPage(1); }, [historyFilter, historyRows.length]);

  if (!authHydrated) {
    return <div className={`auth-page ${isDarkTheme ? 'dark-theme' : ''}`} aria-label="Loading HabitTracker" />;
  }

  if (!user) {
    return (
      <div className={`auth-page ${isDarkTheme ? 'dark-theme' : ''}`}>
        <div className="auth-card">
          <div className="auth-brand">
            <span className="logo-mark">H</span>
            <h1>HabitTracker</h1>
          </div>
          <p className="tagline">Build better. Every day.</p>
          {statusMessage && <div className="banner ok">{statusMessage}</div>}
          {errorMessage && <div className="banner err">{errorMessage}</div>}
          {isLoggingIn ? (
            <form onSubmit={handleLogin}>
              <h2>Sign in</h2>
              <label className="field">
                <span>Email Address</span>
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </label>
              <label className="field">
                <span>Password</span>
                <div className="password-wrap">
                  <input type={showPassword ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} required />
                  <button className={`password-toggle ${showPassword ? 'is-visible' : ''}`} type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((value) => !value)}><span className="eye-icon" aria-hidden="true" /></button>
                </div>
              </label>
              <button className="auth-submit" type="submit">Sign in</button>
              <p className="switch-auth">New here? <span className="linkish" onClick={() => setIsLoggingIn(false)}>Create an account</span></p>
            </form>
          ) : (
            <form onSubmit={handleRegister}>
              <h2>Create account</h2>
              <label className="field">
                <span>Full Name</span>
                <input value={name} onChange={(e) => setName(e.target.value)} required />
              </label>
              <label className="field">
                <span>Email Address</span>
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </label>
              <label className="field">
                <span>Password</span>
                <div className="password-wrap">
                  <input type={showPassword ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} required />
                  <button className={`password-toggle ${showPassword ? 'is-visible' : ''}`} type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((value) => !value)}><span className="eye-icon" aria-hidden="true" /></button>
                </div>
              </label>
              <label className="field">
                <span>Timezone</span>
                <select value={userTimezone} onChange={(e) => setUserTimezone(e.target.value)}>
                  <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                  <option value="America/New_York">America/New_York</option>
                  <option value="Europe/London">Europe/London</option>
                  <option value="Asia/Tokyo">Asia/Tokyo</option>
                </select>
              </label>
              <button className="auth-submit" type="submit">Create account</button>
              <p className="switch-auth">Already registered? <span className="linkish" onClick={() => setIsLoggingIn(true)}>Sign in</span></p>
            </form>
          )}
        </div>
      </div>
    );
  }

  const tz = user.timezone;
  const now = localParts(tz, clock);
  const todayStr = localToday || now.iso;
  const backfillMin = (() => {
    const date = new Date(`${todayStr}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() - 7);
    return date.toISOString().slice(0, 10);
  })();
  const greeting = greetingFor(tz);
  const cells = monthCells(now.year, now.month);
  const currentStreak = accountStreaks?.currentStreak ?? 0;
  const longestDisplay = accountStreaks?.displayedLongestStreak ?? 0;
  const quote = QUOTES[now.day % QUOTES.length];
  const memberSince = user.createdAt
    ? new Date(user.createdAt).toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric', timeZone: tz })
    : `${now.monthName} ${now.year}`;

  const dayTone = (iso: string | null) => {
    if (!iso) return '';
    const active = habits.filter((h) => !h.createdAtLocal || h.createdAtLocal <= iso);
    if (active.length === 0) return '';
    const done = active.filter((h) => h.completedDates?.includes(iso)).length;
    if (done === active.length) return 'full';
    if (done > 0) return 'partial';
    if (iso < todayStr) return 'missed';
    return '';
  };

  return (
    <div className={`app-shell ${isDarkTheme ? 'dark-theme' : ''}`}>
      <aside className="sidebar">
        <div className="brand">
          <span className="logo-mark">H</span>
          <h2>HabitTracker</h2>
        </div>
        <p className="tagline">Build better. Every day.</p>
        <nav className="nav">
          {([
            ['dashboard', "Today's Dashboard"],
            ['history', 'History & Backfill'],
            ['suggestions', 'Healthy Suggestions'],
            ['profile', 'Profile']
          ] as const).map(([id, label]) => (
            <button key={id} className={`nav-btn ${activeTab === id ? 'active' : ''}`} onClick={() => setActiveTab(id)}>
              {label}
            </button>
          ))}
        </nav>
        <div className="sidebar-user">
          <div className="user-row">
            <button className="avatar-btn" type="button" onClick={() => avatarInputRef.current?.click()} title="Add or change photo">
              {user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : initials(user.name)}
              <span className="avatar-edit">✎</span>
            </button>
            <input ref={avatarInputRef} type="file" accept="image/*" hidden onChange={(e) => onPickAvatar(e.target.files?.[0])} />
            <div>
              <h4>{user.name}</h4>
              <small>{user.email}</small>
            </div>
          </div>
          <div className="meta-block">
            <div className="row">
              <span>Timezone</span>
              <strong>{user.timezone}</strong>
            </div>
            <div className="row">
              <span>Local now</span>
              <strong>{now.day} {now.monthName.slice(0, 3)} {now.year}, {now.time}</strong>
            </div>
            <button className="linkish" type="button" onClick={() => setActiveTab('profile')}>Edit</button>
            <button className="theme-toggle" type="button" aria-pressed={isDarkTheme} onClick={() => setIsDarkTheme((value) => !value)}>
              <span className="theme-toggle-track"><span className="theme-toggle-thumb" /></span>
              {isDarkTheme ? 'Light mode' : 'Dark mode'}
            </button>
          </div>
          <button className="logout-btn" type="button" onClick={() => { setUser(null); setToken(null); }}>Logout</button>
        </div>
      </aside>

      <main className="workspace">
        <div className="stage">
          <div className="top-tabs">
            {([
              ['dashboard', "Today's Dashboard"],
              ['history', 'History & Backfill'],
              ['suggestions', 'Healthy Suggestions'],
              ['profile', 'Profile']
            ] as const).map(([id, label]) => (
              <button key={id} className={`top-tab ${activeTab === id ? 'active' : ''}`} onClick={() => setActiveTab(id)}>{label}</button>
            ))}
          </div>

          {statusMessage && activeTab !== 'history' && <div className="banner ok">{statusMessage}</div>}
          {errorMessage && activeTab !== 'history' && <div className="banner err">{errorMessage}</div>}

          {activeTab === 'dashboard' && (
            <section className="fade-in">
              <div className="page-head">
                <div>
                  <h1>{greeting}, {user.name.split(' ')[0]}!</h1>
                  <p>Streaks use your <strong>{tz}</strong> calendar day — not elapsed hours.</p>
                </div>
                <div className="stat-row">
                  <div className="stat-tip-item">
                    <div className="stat-card">
                      <span>🔥</span>
                      <div>
                        <small>CURRENT STREAK</small>
                        <strong>{currentStreak} days</strong>
                      </div>
                      <button className="stat-help" type="button" aria-label="Explain current streak" aria-expanded={activeStreakTip === 'current'} onClick={() => setActiveStreakTip((tip) => tip === 'current' ? null : 'current')}>i</button>
                    </div>
                    {activeStreakTip === 'current' && <div className="stat-tip">Your current streak is your progress through consecutive local calendar days where every active habit was completed. It can include yesterday while today is still in progress. A missed day resets current progress unless you backfill it.</div>}
                  </div>
                  <div className="stat-tip-item">
                    <div className="stat-card">
                      <span>🏆</span>
                      <div>
                        <small>LONGEST STREAK</small>
                        <strong>{longestDisplay} days</strong>
                      </div>
                      <button className="stat-help" type="button" aria-label="Explain longest streak" aria-expanded={activeStreakTip === 'longest'} onClick={() => setActiveStreakTip((tip) => tip === 'longest' ? null : 'longest')}>i</button>
                    </div>
                    {activeStreakTip === 'longest' && <div className="stat-tip">Longest streak stays at 0 until you complete 7 consecutive local days with every active habit completed. A missed day can be backfilled for 7 days. After that grace period, the old run resets and a new long streak starts from 0.</div>}
                  </div>
                </div>
              </div>

              {accountStreaks?.mood === 'upset' && accountStreaks.message && (
                <div className="streak-note">
                  <span>😟</span>
                  <p>{accountStreaks.message}</p>
                </div>
              )}
              <div className="dash-grid">
                <div>
                  <h3 className="section-title">Your Habits Today</h3>
                  <div className="habit-list">
                    {habits.length === 0 && <div className="empty-card">No habits yet. Start with one small habit today. Quick starters are available beside this list.</div>}
                    {habits.map((habit, habitIndex) => {
                      const done = habit.completedDates?.includes(todayStr);
                      const habitIcon = habit.iconEmoji || HABIT_ICONS[habitIndex % HABIT_ICONS.length];
                      return (
                        <article className={`habit-card ${editingId === habit._id ? 'is-editing' : ''}`} key={habit._id}>
                          <div className="habit-left">
                            <div className="habit-icon-wrap">
                              <div className="habit-icon">{habitIcon}</div>
                              <span className="habit-number">{habitIndex + 1}</span>
                            </div>
                            <div>
                              {editingId === habit._id ? (
                                <div className="inline-edit">
                                  <div className="edit-fields">
                                    <div className="edit-row">
                                      <input placeholder="Habit name" value={editingText} onChange={(e) => setEditingText(e.target.value)} />
                                      <button className="btn-green" type="button" disabled={savingEditField !== null} onClick={() => saveInlineEdit(habit._id, 'name')}>{savingEditField === 'name' ? 'Saving...' : 'Save habit name'}</button>
                                    </div>
                                    <div className="edit-row">
                                      <input placeholder="Optional description" value={editingDescription} onChange={(e) => setEditingDescription(e.target.value)} />
                                      <button className="btn-green" type="button" disabled={savingEditField !== null} onClick={() => saveInlineEdit(habit._id, 'description')}>{savingEditField === 'description' ? 'Saving...' : 'Save description'}</button>
                                      <button className="btn-ghost edit-cancel" type="button" disabled={savingEditField !== null} onClick={() => setEditingId(null)}>Cancel</button>
                                    </div>
                                  </div>
                                </div>
                              ) : (
                                <div className="habit-name-row">
                                  <h4>{habit.name}</h4>
                                  <button className="icon-btn" type="button" onClick={() => { setEditingId(habit._id); setEditingText(habit.name); setEditingDescription(habit.description || ''); }}>✏️</button>
                                </div>
                              )}
                              {editingId !== habit._id && habit.description && <p className="habit-description">{habit.description}</p>}
                              <div className="habit-details">
                                <span className="detail-chip owner-chip">{habit.ownerName || user.name}</span>
                                <span className="detail-chip created-chip">Created {habit.createdAt ? new Date(habit.createdAt).toLocaleString('en-US', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: tz }) : habit.createdAtLocal}</span>
                                <span className="detail-chip progress-chip">🔥 {habit.currentStreak || 0} day{habit.currentStreak === 1 ? '' : 's'} progress</span>
                              </div>
                            </div>
                          </div>
                          <button
                            className={done ? 'btn-done' : 'btn-green'}
                            type="button"
                            disabled={Boolean(done)}
                            onClick={() => handleCheckIn(habit._id)}
                          >
                            {done ? '✓ Checked in today' : 'Check in for today'}
                          </button>
                          {dashboardNotice && dashboardNoticeHabitId === habit._id && (
                            <p className={`field-msg ${dashboardNoticeType}`}>{dashboardNotice}</p>
                          )}
                        </article>
                      );
                    })}
                  </div>
                  {dashboardNotice && dashboardNoticeHabitId === null && (
                    <div className={`banner ${dashboardNoticeType}`}>{dashboardNotice}</div>
                  )}
                  <div className="add-bar card">
                    <h3>Add a custom habit</h3>
                    <form className="add-form" onSubmit={handleManualCreate}>
                      <input placeholder="Habit name" value={habitName} onChange={(e) => setHabitName(e.target.value)} required />
                      <input placeholder="Optional description" value={habitDesc} onChange={(e) => setHabitDesc(e.target.value)} />
                      <button className="btn-green" type="submit">Add</button>
                    </form>
                    {customHabitError && <p className="field-msg err">{customHabitError}</p>}
                  </div>
                  {habits.length === 0 && (
                    <div className="empty-rhythm" aria-label="Your daily habit rhythm is ready to begin">
                      <div className="rhythm-orbit"><span>✦</span><span>·</span><span>✧</span></div>
                      <div>
                        <strong>Your daily rhythm starts small.</strong>
                        <p>Add one habit above, then let a little consistency do the work.</p>
                      </div>
                    </div>
                  )}
                </div>

                <aside className="calendar-card">
                  <div className="starter-panel">
                    <div className="starter-panel-head">
                      <h3>Quick starters</h3>
                      <span>Build your first run</span>
                    </div>
                    <div className="starter-list">
                      {STARTER_HABITS.map((item) => {
                        const added = ownedNames.has(item.name.toLowerCase());
                        return (
                          <article className="starter-card" key={item.name}>
                            <div className="starter-icon">{item.emoji}</div>
                            <div>
                              <h4>{item.name}</h4>
                              <p>{item.desc}</p>
                              <button className={added ? 'btn-done' : 'btn-ghost'} type="button" disabled={added || addingStarter === item.name} onClick={() => addStarter(item)}>
                                {added ? 'Added' : addingStarter === item.name ? 'Adding...' : 'Add Habit'}
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </div>
                  <div className="cal-head">
                    <h3>{now.monthName} {now.year}</h3>
                    <span className="tz-pill">{tz}</span>
                  </div>
                  <p className="cal-today-line">Today in your timezone: <strong>{prettyDate(todayStr)}</strong></p>
                  <div className="cal-grid">
                    {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <div className="cal-dow" key={d + i}>{d}</div>)}
                    {cells.map((iso, idx) => {
                      const tone = dayTone(iso);
                      const isToday = iso === todayStr;
                      return (
                        <div key={idx} className={`cal-day ${isToday ? 'today' : ''} ${tone}`}>
                          {iso ? Number(iso.slice(8)) : ''}
                          {tone ? <span className={`dot ${tone}`} /> : null}
                        </div>
                      );
                    })}
                  </div>
                  <div className="legend">
                    <span><i className="dot full" /> Completed</span>
                    <span><i className="dot partial" /> Partial</span>
                    <span><i className="dot missed" /> Missed</span>
                    <span><i className="today-swatch" /> Today</span>
                  </div>
                  <div className="quote">✨ {quote}</div>
                </aside>
              </div>
            </section>
          )}

          {activeTab === 'history' && (
            <section className="fade-in">
              <div className="page-head">
                <div>
                  <h2>History & Backfill</h2>
                  <p>Log a missed day or review recent check-ins. Habits only appear from the local day they were created.</p>
                </div>
              </div>
              <div className="history-grid">
                <div className="card">
                  <h3>Backfill a Missed Check-in</h3>
                  <label className="field">
                    <span>Select Habit</span>
                    <select value={backfillHabitId} onChange={(e) => setBackfillHabitId(e.target.value)}>
                      <option value="">Choose a habit</option>
                      {habits.map((h) => <option key={h._id} value={h._id}>{h.name}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span>Select Date</span>
                    <input type="date" min={backfillMin} max={todayStr} value={backfillDate} onChange={(e) => setBackfillDate(e.target.value)} />
                    <small className="hint">Backfills are allowed up to 7 days in the past, and only for days after the habit was created.</small>
                  </label>
                  <button
                    className="btn-green"
                    type="button"
                    disabled={!backfillHabitId || !backfillDate}
                    onClick={() => handleCheckIn(backfillHabitId, backfillDate, 'backfill')}
                  >
                    Log Check-in
                  </button>
                  {backfillMessage && <p className="field-msg ok">{backfillMessage}</p>}
                  {backfillError && <p className="field-msg err">{backfillError}</p>}
                </div>

                <div className="card muted-panel">
                  <div className="table-toolbar">
                    <h3>Check-in History</h3>
                    <select value={historyFilter} onChange={(e) => setHistoryFilter(e.target.value)}>
                      <option value="all">All Habits</option>
                      {habits.map((h) => <option key={h._id} value={h._id}>{h.name}</option>)}
                    </select>
                  </div>
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Habit</th>
                        <th>Status</th>
                        <th>Logged On</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pageRows.length === 0 && (
                        <tr><td colSpan={4}>No history yet for this filter.</td></tr>
                      )}
                      {pageRows.map((row, idx) => (
                        <tr key={row.habitId + row.date + idx}>
                          <td>{prettyDate(row.date)}</td>
                          <td>{row.habit}</td>
                          <td>
                            <span className={`tag ${row.status === 'On Time' ? 'on' : row.status === 'Backfilled' ? 'back' : 'miss'}`}>
                              {row.status === 'On Time' ? '● On Time' : row.status === 'Backfilled' ? '● Backfilled' : '❌ Missed'}
                            </span>
                          </td>
                          <td>{row.loggedOn || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="pager">
                    <button type="button" disabled={historyPage <= 1} onClick={() => setHistoryPage((p) => p - 1)}>&lt;</button>
                    <span>{historyPage} / {pageCount}</span>
                    <button type="button" disabled={historyPage >= pageCount} onClick={() => setHistoryPage((p) => p + 1)}>&gt;</button>
                  </div>
                </div>
              </div>
            </section>
          )}

          {activeTab === 'suggestions' && (
            <section className="fade-in">
              <div className="page-head">
                <div>
                  <h2>Healthy Habits Suggestions</h2>
                  <p>Add a card and it is saved in the background — you stay on this tab.</p>
                </div>
              </div>
              <div className="filters">
                {(['All', 'Physical Health', 'Mental Wellbeing', 'Productivity', 'Lifestyle'] as SuggestCategory[]).map((cat) => (
                  <button key={cat} className={`chip ${suggestCategory === cat ? 'active' : ''}`} type="button" onClick={() => setSuggestCategory(cat)}>{cat}</button>
                ))}
              </div>
              {suggestNotice && <div className="banner ok">{suggestNotice}</div>}
              <div className="suggest-grid">
                {filteredSuggestions.map((item) => {
                  const added = ownedNames.has(item.name.toLowerCase());
                  return (
                    <article className="suggest-card" key={item.name}>
                      <div className="emoji">{item.emoji}</div>
                      <div>
                        <h4>{item.name}</h4>
                        <p>{item.desc}</p>
                        <button
                          className={added ? 'btn-done' : 'btn-ghost'}
                          type="button"
                          disabled={added || addingSuggestion === item.name}
                          onClick={() => addSuggestion(item)}
                        >
                          {added ? 'Added' : addingSuggestion === item.name ? 'Adding…' : 'Add Habit'}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
              <div className="quote">💡 Pick something small enough that today still feels possible.</div>
            </section>
          )}

          {activeTab === 'profile' && (
            <section className="fade-in">
              <div className="page-head">
                <div>
                  <h2>Profile</h2>
                  <p>Account details, password, and a snapshot of your tracking.</p>
                </div>
              </div>
              <div className="profile-grid">
                <div className="card">
                  <h3>Profile Information</h3>
                  <label className="field"><span>Full Name</span><input value={profileName} onChange={(e) => setProfileName(e.target.value)} /></label>
                  <label className="field"><span>Email Address</span><input type="email" value={profileEmail} onChange={(e) => setProfileEmail(e.target.value)} /></label>
                  <label className="field">
                    <span>City / Timezone</span>
                    <select value={profileTimezone} onChange={(e) => setProfileTimezone(e.target.value)}>
                      <option value="Asia/Kolkata">Asia/Kolkata</option>
                      <option value="America/New_York">America/New_York</option>
                      <option value="Europe/London">Europe/London</option>
                      <option value="Asia/Tokyo">Asia/Tokyo</option>
                    </select>
                  </label>
                  <button className="btn-green" type="button" onClick={saveProfile}>Save Changes</button>
                </div>
                <div className="card">
                  <h3>Change Password</h3>
                  <label className="field"><span>Current Password</span><div className="password-wrap"><input type={showCurrentPassword ? 'text' : 'password'} value={currPassword} onChange={(e) => setCurrPassword(e.target.value)} /><button className={`password-toggle ${showCurrentPassword ? 'is-visible' : ''}`} type="button" aria-label={showCurrentPassword ? 'Hide current password' : 'Show current password'} onClick={() => setShowCurrentPassword((value) => !value)}><span className="eye-icon" aria-hidden="true" /></button></div></label>
                  <label className="field"><span>New Password</span><div className="password-wrap"><input type={showNewPassword ? 'text' : 'password'} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} /><button className={`password-toggle ${showNewPassword ? 'is-visible' : ''}`} type="button" aria-label={showNewPassword ? 'Hide new password' : 'Show new password'} onClick={() => setShowNewPassword((value) => !value)}><span className="eye-icon" aria-hidden="true" /></button></div></label>
                  <label className="field"><span>Confirm New Password</span><div className="password-wrap"><input type={showConfirmPassword ? 'text' : 'password'} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} /><button className={`password-toggle ${showConfirmPassword ? 'is-visible' : ''}`} type="button" aria-label={showConfirmPassword ? 'Hide confirmed password' : 'Show confirmed password'} onClick={() => setShowConfirmPassword((value) => !value)}><span className="eye-icon" aria-hidden="true" /></button></div></label>
                  <button className="btn-primary" type="button" onClick={savePassword}>Update Password</button>
                </div>
                <div className="card">
                  <h3>Account Summary</h3>
                  <div className="summary-line"><span>Member Since</span><strong>{memberSince}</strong></div>
                  <div className="summary-line"><span>Total Habits</span><strong>{habits.length}</strong></div>
                  <div className="summary-line"><span>Total Check-ins</span><strong>{totalCheckIns}</strong></div>
                  <div className="summary-line"><span>Current Streak (Best)</span><strong>{currentStreak} / {longestDisplay} days</strong></div>
                  <button className="btn-danger-outline" type="button" onClick={() => setDeleteConfirmOpen(true)}>Delete Account</button>
                </div>
              </div>
            </section>
          )}
        </div>
      </main>

      {deleteConfirmOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDeleteConfirmOpen(false); }}>
          <section className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="delete-title">
            <div className="confirm-icon">!</div>
            <h2 id="delete-title">Delete your account?</h2>
            <p>This permanently removes your profile, habits, and check-in history. You will be returned to the sign-in page.</p>
            <div className="confirm-actions">
              <button className="btn-ghost" type="button" disabled={isDeletingAccount} onClick={() => setDeleteConfirmOpen(false)}>Cancel</button>
              <button className="btn-danger" type="button" disabled={isDeletingAccount} onClick={handleDeleteAccount}>{isDeletingAccount ? 'Deleting...' : 'Yes, Delete Account'}</button>
            </div>
          </section>
        </div>
      )}

      <nav className="mobile-nav">
        <button className={activeTab === 'dashboard' ? 'active' : ''} onClick={() => setActiveTab('dashboard')}>Today</button>
        <button className={activeTab === 'history' ? 'active' : ''} onClick={() => setActiveTab('history')}>History</button>
        <button className={activeTab === 'suggestions' ? 'active' : ''} onClick={() => setActiveTab('suggestions')}>Ideas</button>
        <button className={activeTab === 'profile' ? 'active' : ''} onClick={() => setActiveTab('profile')}>Profile</button>
      </nav>
    </div>
  );
}
