import express from 'express';
import type { Application, Request, Response } from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import dotenv from 'dotenv'; // importing the .env
import bcrypt from 'bcryptjs'; // Hashes passwords and verifies login passwords.
import jwt from 'jsonwebtoken'; // Creates and checks login tokens.
import type { JwtPayload } from 'jsonwebtoken';
import { DateTime } from 'luxon'; // luxon - Performs timezone-aware date calculations.
import {
  BACKFILL_WINDOW_DAYS,
  REST_DAYS_PER_MONTH,
  computeAccountStreaks,
  computeHabitStats,
  findStreakRisk,
  getLocalDayString,
  isFutureDate,
  isHabitDueOn,
  isPausedOn,
  listLocalDatesInclusive,
  listOpenMissDays,
  shiftLocalDay,
  type HabitForAccountStreak,
  type PauseRange,
  type ScheduleEntry
} from './utils/dateHelpers.ts';
import { buildStreakEmail, isMailerConfigured, sendMail } from './utils/mailer.ts';

dotenv.config();
const app: Application = express();

// CLIENT_ORIGIN can hold a comma-separated list, e.g. "http://localhost:5173,https://my-app.vercel.app"
const allowedOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173').split(',').map((o) => o.trim()).filter(Boolean);
app.use(cors({ origin: allowedOrigins, credentials: true }));
app.use(express.json({ limit: '2mb' }));

const mongoUri = process.env.MONGO_URI || '';
if (!mongoUri) console.warn('⚠️  MONGO_URI is not set. Copy server/.env.example to server/.env and fill it in.');
const JWT_SECRET = process.env.JWT_SECRET || 'development_only_change_me';
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET must be configured in production.');
}

const MAX_HABIT_NAME = 80;
const MAX_HABIT_DESCRIPTION = 240;
const MAX_USER_NAME = 60;
const TIMES_OF_DAY = ['anytime', 'morning', 'afternoon', 'evening'];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REMINDER_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/; // "HH:MM", 24-hour
const APP_URL = process.env.APP_URL || 'http://localhost:5173';
// Local hour (in each user's own timezone) when streak-risk emails go out. 20 = 8 PM.
const STREAK_ALERT_HOUR = Number(process.env.STREAK_ALERT_HOUR || 20);

mongoose.connect(mongoUri)
  .then(() => console.log('🚀 Connected smoothly to MongoDB Atlas Cloud Cluster!'))
  .catch((err) => console.error('❌ Connection error:', err));

const userSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true, lowercase: true },
  password: { type: String, required: true },
  timezone: { type: String, required: true, default: 'Asia/Kolkata' },
  avatarUrl: { type: String, default: '' },
  reminderTime: { type: String, default: '' },          // daily calendar reminder, "HH:MM" local
  emailAlerts: { type: Boolean, default: true },         // Gmail only when a streak is at risk
  lastStreakAlertDate: { type: String, default: '' },    // local day of the last alert (max 1 per day)
  restDays: { type: [String], default: [] }              // local days used as rest days ("streak freezes")
}, { timestamps: true });
const User = mongoose.model('User', userSchema);

const habitSchema = new mongoose.Schema({
  name: { type: String, required: true },
  normalizedName: { type: String, default: '' },
  createdLocalDate: { type: String, default: '' },
  description: { type: String },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  isHealthySuggestion: { type: Boolean, default: false },
  iconEmoji: { type: String, default: '' },
  // Which weekdays it's due (1 = Mon … 7 = Sun), as a history of changes. Empty = every day.
  schedule: { type: [{ _id: false, from: String, days: [Number] }], default: [] },
  // Pause periods (from ≤ day < to; to '' = still paused). Paused days are never "missed".
  pausedRanges: { type: [{ _id: false, from: String, to: { type: String, default: '' } }], default: [] },
  order: { type: Number, default: 0 },                    // position on the dashboard
  timeOfDay: { type: String, default: 'anytime' },        // anytime | morning | afternoon | evening
  createdAt: { type: Date, default: Date.now }
});
habitSchema.index(
  { owner: 1, normalizedName: 1 },
  { unique: true, partialFilterExpression: { normalizedName: { $exists: true, $ne: '' } } }
);
const Habit = mongoose.model('Habit', habitSchema);

const checkInSchema = new mongoose.Schema({
  habit: { type: mongoose.Schema.Types.ObjectId, ref: 'Habit', required: true },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  timestampUTC: { type: Date, required: true },
  timezone: { type: String, required: true },
  localDateString: { type: String, required: true }
});
checkInSchema.index({ habit: 1, localDateString: 1 }, { unique: true });
const CheckIn = mongoose.model('CheckIn', checkInSchema);

/**
rejected:
Habit A + 2026-08-25
Habit A + 2026-08-25

accepeted: 
Habit A + 2026-08-25
Habit A + 2026-08-26
 */


//Data Cleaners & Sanitizers (Helper Functions)typescript
function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// If a user creates a habit named "Gym?", characters like ? or * have special operational meanings in search algorithms. This function adds protective backslashes ("Gym\?") so your backend doesn't accidentally execute a search command error.

function normalizeHabitName(value: string): string {
  return value.trim().toLocaleLowerCase();
}
//Standardizes typed input strings by clearing surrounding white spaces and forcing lowercase.

function isValidTimezone(timezone: unknown): timezone is string {
  if (typeof timezone !== 'string' || !timezone.trim()) return false;
  try {
    Intl.DateTimeFormat('en-US', { timeZone: timezone }).format();
    return true;
  } catch {
    return false;
  }
}

function isValidLocalDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && DateTime.fromISO(value).isValid;
}

type AuthenticatedRequest = Request & { authUserId?: string };

function requireAuth(req: Request, res: Response, next: () => void): void {
  const header = req.header('authorization');
  const token = header?.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) {
    res.status(401).json({ message: 'Authentication is required.' });
    return;
  }
  //header.slice(7): Tokens are sent inside headers prefixed with the word "Bearer eyJ...". This method slices off the first 7 characters ("Bearer ") to leave only the raw crypto token string.

  try {
    const payload = jwt.verify(token, JWT_SECRET) as JwtPayload;
    const authUserId = String(payload.id || '');
    if (!mongoose.isValidObjectId(authUserId)) throw new Error('Invalid token subject.');
    (req as AuthenticatedRequest).authUserId = authUserId;

    //403 - forbidden - a tried to acccess b, 401 - unauthorized, 401 - not logged in, 403 - logged in but not allowed to access
    // NOTE: req.params is always empty here, because this middleware is mounted with app.use('/api').
    // URL ids like /users/:userId are checked by app.param('userId') below; this only guards body.userId.
    const requestedUserId = req.body?.userId;
    if (requestedUserId && String(requestedUserId) !== authUserId) {
      res.status(403).json({ message: 'This account does not belong to the signed-in user.' });
      return;
    }
    next();
  } catch {
    res.status(401).json({ message: 'Your session has expired. Please sign in again.' });
  }
}

function authUserIdOf(req: Request): string {
  return String((req as AuthenticatedRequest).authUserId || '');
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
}

function signToken(userId: unknown): string {
  return jwt.sign({ id: String(userId) }, JWT_SECRET, { expiresIn: '7d' });
}

function publicUser(user: any) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    timezone: user.timezone,
    avatarUrl: user.avatarUrl || '',
    reminderTime: user.reminderTime || '',
    emailAlerts: user.emailAlerts !== false,
    restDays: [...(user.restDays || [])].sort(),
    restDaysPerMonth: REST_DAYS_PER_MONTH,
    createdAt: user.createdAt || user._id.getTimestamp()
  };
}

/** Accepts weekday numbers 1–7. Returns [] for "every day", or null if the input is invalid. */
function parseScheduleDays(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null;
  const days = [...new Set(value.map(Number))].sort();
  if (days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) return null;
  return days.length === 7 ? [] : days;
}

function currentScheduleDays(habit: { schedule?: ArrayLike<{ days?: number[] | null }> | null }): number[] {
  const entries = habit.schedule;
  if (!entries || entries.length === 0) return [];
  return [...(entries[entries.length - 1]!.days || [])];
}

/** Plain copies of the schedule / pause arrays (Mongoose subdocuments → simple objects). */
function streakShape(habit: any, timezone: string, completedDates: string[]): HabitForAccountStreak {
  return {
    createdLocalDate: habitCreatedLocalDay(habit, timezone),
    completedDates,
    schedule: (habit.schedule || []).map((e: ScheduleEntry) => ({ from: e.from, days: [...(e.days || [])] })),
    pausedRanges: (habit.pausedRanges || []).map((r: PauseRange) => ({ from: r.from, to: r.to || '' }))
  };
}

function restDaysUsedInMonth(restDays: string[], localDate: string): number {
  const month = localDate.slice(0, 7);
  return restDays.filter((d) => d.startsWith(month)).length;
}

function habitCreatedLocalDay(habit: { createdAt?: Date; createdLocalDate?: string; _id: any }, timezone: string): string {
  if (habit.createdLocalDate) return habit.createdLocalDate;
  const created = habit.createdAt || (habit._id?.getTimestamp?.() as Date);
  return getLocalDayString(timezone, created);
}

/** Each habit's creation day + completed days — the input every streak calculation needs. */
async function loadStreakInputs(ownerId: mongoose.Types.ObjectId, timezone: string): Promise<HabitForAccountStreak[]> {
  const habits = await Habit.find({ owner: ownerId }).select('createdAt createdLocalDate schedule pausedRanges');
  const logs = await CheckIn.find({ owner: ownerId }).select('habit localDateString');
  return habits.map((habit) => streakShape(
    habit,
    timezone,
    logs.filter((l) => String(l.habit) === String(habit._id)).map((l) => l.localDateString)
  ));
}

app.post('/api/auth/register', async (req: Request, res: Response): Promise<any> => {
  try {
    const { name, email, password, timezone } = req.body;
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const trimmedName = String(name || '').trim();
    if (!trimmedName || trimmedName.length > MAX_USER_NAME || !EMAIL_PATTERN.test(normalizedEmail) || String(password || '').length < 6 || !isValidTimezone(timezone || 'Asia/Kolkata')) {
      return res.status(400).json({ message: 'Name, valid email, six-character password, and valid timezone are required.' });
    }
    //Why the server handles this validation: A user could bypass frontend rules and submit a registration request with a blank name or a 1-character password. This if statement evaluates the data quality on arrival and completely stops poorly formatted payloads.
    
    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) return res.status(400).json({ message: 'Email identifier already registered.' });

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(String(password), salt);
//User.findOne: Queries MongoDB to check if the email address is already in use.bcrypt.hash: Generates a cryptographically strong hash of the password so the plain text version is never exposed.

    const newUser = new User({ name: trimmedName, email: normalizedEmail, password: hashedPassword, timezone: timezone || 'Asia/Kolkata' });
    await newUser.save();
    // Sign the new user in straight away so they land on the dashboard instead of a second form.
    return res.status(201).json({ message: 'Account created.', token: signToken(newUser._id), user: publicUser(newUser) });
  } catch (error) {
    if (isDuplicateKeyError(error)) return res.status(400).json({ message: 'Email identifier already registered.' });
    return res.status(500).json({ message: 'Something went wrong while creating your account.' });
  }
});

app.post('/api/auth/login', async (req: Request, res: Response): Promise<any> => {
  try {
    //bliniding the endpoint to user privacy: The server does not reveal whether the email or password is incorrect. This prevents malicious actors from confirming which emails are registered in the system.
    const { email, password } = req.body;
    const user = await User.findOne({ email: String(email || '').trim().toLowerCase() });
    if (!user) return res.status(400).json({ message: 'Invalid credentials.' });

    const isMatch = await bcrypt.compare(String(password || ''), user.password);
    if (!isMatch) return res.status(400).json({ message: 'Invalid credentials.' });

    return res.status(200).json({ token: signToken(user._id), user: publicUser(user) });
  } catch (error) { return res.status(500).json({ message: 'Something went wrong while signing in.' }); }
});

app.use('/api', requireAuth);
//Express automatically interrupts any incoming request here and runs your requireAuth function first. If the user doesn't provide a valid JWT security token, the request stops dead in its tracks before ever touching your data routes.

// Runs for every route that has :userId in its path (after requireAuth). This is what actually stops
// user A from reading, editing or deleting user B's account by changing the id in the URL.
app.param('userId', (req: Request, res: Response, next: () => void, userId: string) => {
  if (!mongoose.isValidObjectId(userId)) {
    res.status(400).json({ message: 'Invalid user identifier.' });
    return;
  }
  if (userId !== authUserIdOf(req)) {
    res.status(403).json({ message: 'This account does not belong to the signed-in user.' });
    return;
  }
  next();
});

// Lets the client re-check a saved session on page load and pick up profile changes.
app.get('/api/me', async (req: Request, res: Response): Promise<any> => {
  try {
    const user = await User.findById(authUserIdOf(req));
    if (!user) return res.status(401).json({ message: 'Your session has expired. Please sign in again.' });
    return res.status(200).json({ user: publicUser(user) });
  } catch (error) {
    return res.status(500).json({ message: 'Could not load your profile.' });
  }
});

app.get('/api/habits/:userId', async (req: Request, res: Response): Promise<any> => {
  try {
    const userIdString = req.params.userId as string;
    if (!mongoose.isValidObjectId(userIdString)) return res.status(400).json({ message: 'Invalid user identifier.' });
    const userProfile = await User.findById(userIdString);
    if (!userProfile) return res.status(404).json({ message: 'User profile not found.' });

    const userTimezone = userProfile.timezone;
    const ownerId = new mongoose.Types.ObjectId(userIdString);
    const targetHabits = await Habit.find({ owner: ownerId }).sort({ order: 1, createdAt: 1 });
    const userLocalTodayStr = getLocalDayString(userTimezone);
    const restDays: string[] = [...(userProfile.restDays || [])];
    const accountHabits: HabitForAccountStreak[] = [];

    // One query for every check-in, grouped by habit (instead of one query per habit).
    const allLogs = await CheckIn.find({ owner: ownerId }).select('habit localDateString').sort({ localDateString: 1 });
    const datesByHabit = new Map<string, string[]>();
    for (const log of allLogs) {
      const key = String(log.habit);
      const list = datesByHabit.get(key) || [];
      list.push(log.localDateString);
      datesByHabit.set(key, list);
    }

    const enrichedHabits = targetHabits.map((habit) => {
      const completedDates = datesByHabit.get(String(habit._id)) || [];
      const shape = streakShape(habit, userTimezone, completedDates);
      const createdAtLocal = shape.createdLocalDate;
      // Streak + 30-day rate follow the habit's schedule: off days and rest days are skipped, not missed.
      const { currentStreak, longestStreak, completionRate } = computeHabitStats(shape, userLocalTodayStr, restDays);
      const paused = isPausedOn(shape, userLocalTodayStr);
      const openPause = (shape.pausedRanges || []).find((r) => !r.to);

      accountHabits.push(shape);

      return {
        _id: habit._id,
        name: habit.name,
        ownerName: userProfile.name,
        description: habit.description,
        isHealthySuggestion: habit.isHealthySuggestion,
        iconEmoji: habit.iconEmoji,
        createdAt: habit.createdAt,
        createdAtLocal,
        currentStreak,
        longestStreak,
        completionRate,
        completedDates,
        scheduleDays: currentScheduleDays(habit),   // [] = every day
        // Last 14 days on which it was due, so the card can show "off" days in its 7-day dots.
        dueDays: listLocalDatesInclusive(shiftLocalDay(userLocalTodayStr, -13), userLocalTodayStr).filter((d) => isHabitDueOn(shape, d)),
        dueToday: isHabitDueOn(shape, userLocalTodayStr),
        paused,
        pausedSince: paused && openPause ? openPause.from : null,
        timeOfDay: TIMES_OF_DAY.includes(habit.timeOfDay || '') ? habit.timeOfDay : 'anytime',
        order: habit.order || 0
      };
    });

    const accountStreaks = computeAccountStreaks(accountHabits, userLocalTodayStr, restDays);
    const totalCheckIns = allLogs.length;

    // Calendar colours for every day since the first habit: what was due, and how much got done.
    const calendar: Record<string, 'full' | 'partial' | 'missed' | 'rest' | 'off'> = {};
    const firstDay = accountHabits.map((h) => h.createdLocalDate).filter(Boolean).sort()[0];
    if (firstDay) {
      const doneSets = accountHabits.map((h) => new Set(h.completedDates));
      for (const day of listLocalDatesInclusive(firstDay, userLocalTodayStr)) {
        const due = accountHabits.map((h, i) => (isHabitDueOn(h, day) ? i : -1)).filter((i) => i >= 0);
        const done = due.filter((i) => doneSets[i]!.has(day)).length;
        if (due.length > 0 && done === due.length) calendar[day] = 'full';
        else if (restDays.includes(day)) calendar[day] = 'rest';
        else if (due.length === 0) calendar[day] = 'off';
        else if (done > 0) calendar[day] = 'partial';
        else if (day < userLocalTodayStr) calendar[day] = 'missed';
      }
    }

    return res.status(200).json({
      habits: enrichedHabits,
      accountStreaks,
      totalCheckIns,
      localToday: userLocalTodayStr,
      calendar,
      restDays: {
        days: [...restDays].sort(),
        limit: REST_DAYS_PER_MONTH,
        usedThisMonth: restDaysUsedInMonth(restDays, userLocalTodayStr),
        today: restDays.includes(userLocalTodayStr),
        openMissDays: listOpenMissDays(accountHabits, userLocalTodayStr, restDays)
      }
    });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to resolve historical data models.' });
  }
});

app.post('/api/habits', async (req: Request, res: Response): Promise<any> => {
  try {
    const userIdString = authUserIdOf(req);
    const { name, description, isHealthySuggestion, iconEmoji, scheduleDays, timeOfDay } = req.body;
    const trimmedName = String(name || '').trim();
    const trimmedDescription = String(description || '').trim();
    const days = scheduleDays === undefined ? [] : parseScheduleDays(scheduleDays);
    if (days === null) return res.status(400).json({ message: 'Pick the days this habit repeats on.' });
    const slot = timeOfDay === undefined ? 'anytime' : String(timeOfDay);
    if (!TIMES_OF_DAY.includes(slot)) return res.status(400).json({ message: 'Time of day must be anytime, morning, afternoon or evening.' });
    if (!trimmedName) return res.status(400).json({ message: 'Habit name is required.' });
    if (trimmedName.length > MAX_HABIT_NAME) return res.status(400).json({ message: `Keep the habit name under ${MAX_HABIT_NAME} characters.` });
    if (trimmedDescription.length > MAX_HABIT_DESCRIPTION) return res.status(400).json({ message: `Keep the description under ${MAX_HABIT_DESCRIPTION} characters.` });
    const habitOwner = await User.findById(userIdString).select('timezone');
    if (!habitOwner) return res.status(404).json({ message: 'User profile not found.' });

    const duplicate = await Habit.findOne({
      owner: new mongoose.Types.ObjectId(userIdString),
      name: { $regex: new RegExp(`^${escapeRegex(trimmedName)}$`, 'i') }
    });
    if (duplicate) {
      return res.status(400).json({ message: 'You already track a habit with this exact name.' });
    }

    const createdLocalDate = getLocalDayString(habitOwner.timezone);
    const last = await Habit.findOne({ owner: new mongoose.Types.ObjectId(userIdString) }).sort({ order: -1 }).select('order');
    const newHabit = new Habit({
      name: trimmedName,
      normalizedName: normalizeHabitName(trimmedName),
      createdLocalDate,
      description: trimmedDescription,
      owner: new mongoose.Types.ObjectId(userIdString),
      isHealthySuggestion: Boolean(isHealthySuggestion),
      iconEmoji: String(iconEmoji || '').slice(0, 8),
      schedule: days.length ? [{ from: createdLocalDate, days }] : [],
      timeOfDay: slot,
      order: (last?.order || 0) + 1                        // new habits go to the bottom
    });

    await newHabit.save();
    return res.status(201).json(newHabit);
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      return res.status(400).json({ message: 'You already track a habit with this exact name.' });
    }
    return res.status(500).json({ message: 'Failed to deploy tracking signature.' });
  }
});

app.put('/api/habits/:habitId', async (req: Request, res: Response): Promise<any> => {
  try {
    const { habitId } = req.params;
    const { name, description, iconEmoji, scheduleDays, timeOfDay } = req.body;
    const hasName = typeof name === 'string';
    const hasDescription = typeof description === 'string';
    const hasIcon = typeof iconEmoji === 'string';
    const hasSchedule = scheduleDays !== undefined;
    const hasSlot = timeOfDay !== undefined;
    if (!hasName && !hasDescription && !hasIcon && !hasSchedule && !hasSlot) return res.status(400).json({ message: 'Provide a habit name or description to update.' });
    if (!mongoose.isValidObjectId(habitId)) return res.status(400).json({ message: 'Invalid habit identifier.' });
    const nextDays = hasSchedule ? parseScheduleDays(scheduleDays) : null;
    if (hasSchedule && nextDays === null) return res.status(400).json({ message: 'Pick the days this habit repeats on.' });
    if (hasSlot && !TIMES_OF_DAY.includes(String(timeOfDay))) return res.status(400).json({ message: 'Time of day must be anytime, morning, afternoon or evening.' });

    const habit = await Habit.findById(habitId);
    if (!habit) return res.status(404).json({ message: 'Habit not found.' });
    if (String(habit.owner) !== authUserIdOf(req)) {
      return res.status(403).json({ message: 'This habit belongs to another account.' });
    }
    const nextName = hasName ? name.trim() : habit.name;
    const nextDescription = hasDescription ? description.trim() : (habit.description || '');
    const nextIcon = hasIcon ? iconEmoji.slice(0, 8) : (habit.iconEmoji || '');
    if (!nextName) return res.status(400).json({ message: 'Habit name is required.' });
    if (nextName.length > MAX_HABIT_NAME) return res.status(400).json({ message: `Keep the habit name under ${MAX_HABIT_NAME} characters.` });
    if (nextDescription.length > MAX_HABIT_DESCRIPTION) return res.status(400).json({ message: `Keep the description under ${MAX_HABIT_DESCRIPTION} characters.` });

    const duplicate = await Habit.findOne({
      owner: habit.owner,
      _id: { $ne: habit._id },
      name: { $regex: new RegExp(`^${escapeRegex(nextName)}$`, 'i') }
    });
    if (duplicate) {
      return res.status(400).json({ message: 'You already track a habit with this exact name.' });
    }

    const changes: Record<string, unknown> = {
      name: nextName,
      description: nextDescription,
      iconEmoji: nextIcon,
      normalizedName: normalizeHabitName(nextName)
    };
    if (hasSlot) changes.timeOfDay = String(timeOfDay);

    // A schedule change applies from today on; earlier days keep the schedule they had.
    if (nextDays && nextDays.join(',') !== currentScheduleDays(habit).join(',')) {
      const owner = await User.findById(habit.owner).select('timezone');
      const todayStr = getLocalDayString(owner?.timezone || 'Asia/Kolkata');
      const schedule = (habit.schedule || []).map((e) => ({ from: e.from || '', days: [...(e.days || [])] }));
      if (schedule.length && schedule[schedule.length - 1]!.from === todayStr) schedule[schedule.length - 1]!.days = nextDays;
      else schedule.push({ from: todayStr, days: nextDays });
      changes.schedule = schedule;
    }

    await Habit.updateOne({ _id: habitId }, { $set: changes }, { runValidators: true });
    const updatedHabit = await Habit.findById(habitId);
    if (!updatedHabit) return res.status(404).json({ message: 'Habit not found.' });
    return res.status(200).json(updatedHabit);
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      return res.status(400).json({ message: 'You already track a habit with this exact name.' });
    }
    return res.status(500).json({ message: 'Could not update that habit.' });
  }
});

// Delete a habit together with all of its check-ins.
app.delete('/api/habits/:habitId', async (req: Request, res: Response): Promise<any> => {
  try {
    const habitId = req.params.habitId as string;
    if (!mongoose.isValidObjectId(habitId)) return res.status(400).json({ message: 'Invalid habit identifier.' });
    const habit = await Habit.findById(habitId);
    if (!habit) return res.status(404).json({ message: 'Habit not found.' });
    if (String(habit.owner) !== authUserIdOf(req)) {
      return res.status(403).json({ message: 'This habit belongs to another account.' });
    }
    await CheckIn.deleteMany({ habit: habit._id });
    await Habit.deleteOne({ _id: habit._id });
    return res.status(200).json({ message: `"${habit.name}" was deleted.` });
  } catch (error) {
    return res.status(500).json({ message: 'Could not delete that habit.' });
  }
});

// Save a new dashboard order. Body: { items: [{ id, timeOfDay? }] } in the order they should appear.
app.post('/api/habits/reorder', async (req: Request, res: Response): Promise<any> => {
  try {
    const items = req.body?.items;
    if (!Array.isArray(items) || items.length === 0 || items.length > 500) return res.status(400).json({ message: 'Send the habits in their new order.' });
    for (const item of items) {
      if (!mongoose.isValidObjectId(item?.id)) return res.status(400).json({ message: 'Invalid habit identifier.' });
      if (item.timeOfDay !== undefined && !TIMES_OF_DAY.includes(String(item.timeOfDay))) {
        return res.status(400).json({ message: 'Time of day must be anytime, morning, afternoon or evening.' });
      }
    }
    const owner = new mongoose.Types.ObjectId(authUserIdOf(req));
    // The owner filter means ids from another account are simply ignored.
    await Habit.bulkWrite(items.map((item: { id: string; timeOfDay?: string }, index: number) => ({
      updateOne: {
        filter: { _id: new mongoose.Types.ObjectId(item.id), owner },
        update: { $set: { order: index + 1, ...(item.timeOfDay !== undefined ? { timeOfDay: String(item.timeOfDay) } : {}) } }
      }
    })));
    return res.status(200).json({ message: 'Order saved.' });
  } catch (error) {
    return res.status(500).json({ message: 'Could not save the new order.' });
  }
});

/** Loads a habit the signed-in user owns, plus their "today". Sends the error response itself. */
async function ownedHabitWithToday(req: Request, res: Response) {
  const habitId = req.params.habitId as string;
  if (!mongoose.isValidObjectId(habitId)) { res.status(400).json({ message: 'Invalid habit identifier.' }); return null; }
  const habit = await Habit.findById(habitId);
  if (!habit) { res.status(404).json({ message: 'Habit not found.' }); return null; }
  if (String(habit.owner) !== authUserIdOf(req)) { res.status(403).json({ message: 'This habit belongs to another account.' }); return null; }
  const owner = await User.findById(habit.owner).select('timezone');
  return { habit, todayStr: getLocalDayString(owner?.timezone || 'Asia/Kolkata') };
}

// Pause (archive) a habit: it stops being due from today, and its history is kept.
app.post('/api/habits/:habitId/pause', async (req: Request, res: Response): Promise<any> => {
  try {
    const found = await ownedHabitWithToday(req, res);
    if (!found) return;
    const { habit, todayStr } = found;
    const ranges = (habit.pausedRanges || []).map((r) => ({ from: r.from || '', to: r.to || '' }));
    if (ranges.some((r) => !r.to)) return res.status(400).json({ message: 'This habit is already paused.' });
    ranges.push({ from: todayStr, to: '' });
    await Habit.updateOne({ _id: habit._id }, { $set: { pausedRanges: ranges } });
    return res.status(200).json({ message: `"${habit.name}" is paused. Its history is kept and it won't affect your streak.` });
  } catch (error) {
    return res.status(500).json({ message: 'Could not pause that habit.' });
  }
});

// Resume a paused habit: it is due again from today.
app.post('/api/habits/:habitId/resume', async (req: Request, res: Response): Promise<any> => {
  try {
    const found = await ownedHabitWithToday(req, res);
    if (!found) return;
    const { habit, todayStr } = found;
    const ranges = (habit.pausedRanges || []).map((r) => ({ from: r.from || '', to: r.to || '' }));
    const open = ranges.find((r) => !r.to);
    if (!open) return res.status(400).json({ message: 'This habit is not paused.' });
    open.to = todayStr;
    const kept = ranges.filter((r) => r.from < r.to || !r.to); // paused and resumed the same day → no gap
    await Habit.updateOne({ _id: habit._id }, { $set: { pausedRanges: kept } });
    return res.status(200).json({ message: `Welcome back! "${habit.name}" is active again.` });
  } catch (error) {
    return res.status(500).json({ message: 'Could not resume that habit.' });
  }
});

// Take a rest day (today, or a missed day inside the backfill window). It neither breaks nor adds to streaks.
app.post('/api/rest-days', async (req: Request, res: Response): Promise<any> => {
  try {
    const user = await User.findById(authUserIdOf(req));
    if (!user) return res.status(404).json({ message: 'User profile not found.' });
    const todayStr = getLocalDayString(user.timezone);
    const localDate = req.body?.localDate ? String(req.body.localDate) : todayStr;
    if (!isValidLocalDate(localDate)) return res.status(400).json({ message: 'Rest day must be a valid date.' });
    if (localDate > todayStr) return res.status(400).json({ message: 'Rest days can only be used for today or the last 7 days.' });
    if (localDate < shiftLocalDay(todayStr, -BACKFILL_WINDOW_DAYS)) {
      return res.status(400).json({ message: 'Rest days can only be used for today or the last 7 days.' });
    }
    const restDays: string[] = [...(user.restDays || [])];
    if (restDays.includes(localDate)) return res.status(400).json({ message: 'That day is already a rest day.' });
    if (restDaysUsedInMonth(restDays, localDate) >= REST_DAYS_PER_MONTH) {
      return res.status(400).json({ message: `You've used all ${REST_DAYS_PER_MONTH} rest days for that month.` });
    }
    restDays.push(localDate);
    const updated = await User.findByIdAndUpdate(user._id, { restDays: restDays.sort() }, { returnDocument: 'after' });
    return res.status(200).json({
      message: localDate === todayStr ? 'Enjoy your rest day! Your streak is safe today.' : `${localDate} is now a rest day. Your streak is safe.`,
      user: publicUser(updated)
    });
  } catch (error) {
    return res.status(500).json({ message: 'Could not save the rest day.' });
  }
});

app.delete('/api/rest-days/:localDate', async (req: Request, res: Response): Promise<any> => {
  try {
    const localDate = req.params.localDate as string;
    if (!isValidLocalDate(localDate)) return res.status(400).json({ message: 'Rest day must be a valid date.' });
    const user = await User.findById(authUserIdOf(req));
    if (!user) return res.status(404).json({ message: 'User profile not found.' });
    const todayStr = getLocalDayString(user.timezone);
    if (localDate < shiftLocalDay(todayStr, -BACKFILL_WINDOW_DAYS) || localDate > todayStr) {
      return res.status(400).json({ message: 'Only rest days from the last 7 days can be removed.' });
    }
    if (!(user.restDays || []).includes(localDate)) return res.status(404).json({ message: 'That day is not a rest day.' });
    const updated = await User.findByIdAndUpdate(user._id, { $pull: { restDays: localDate } }, { returnDocument: 'after' });
    return res.status(200).json({ message: 'Rest day removed.', user: publicUser(updated) });
  } catch (error) {
    return res.status(500).json({ message: 'Could not remove the rest day.' });
  }
});

// Undo a check-in (today, or any day still inside the backfill window) — for accidental taps.
app.delete('/api/habits/:habitId/checkins/:localDate', async (req: Request, res: Response): Promise<any> => {
  try {
    const habitId = req.params.habitId as string;
    const localDate = req.params.localDate as string;
    if (!mongoose.isValidObjectId(habitId)) return res.status(400).json({ message: 'Invalid habit identifier.' });
    if (!isValidLocalDate(localDate)) return res.status(400).json({ message: 'Check-in date must be a valid local date.' });

    const habit = await Habit.findById(habitId);
    if (!habit) return res.status(404).json({ message: 'Habit not found.' });
    if (String(habit.owner) !== authUserIdOf(req)) {
      return res.status(403).json({ message: 'This habit belongs to another account.' });
    }
    const owner = await User.findById(habit.owner).select('timezone restDays');
    const todayStr = getLocalDayString(owner?.timezone || 'Asia/Kolkata');
    if (localDate < shiftLocalDay(todayStr, -BACKFILL_WINDOW_DAYS) || localDate > todayStr) {
      return res.status(400).json({ message: 'Only check-ins from the last 7 days can be undone.' });
    }
    if ((owner?.restDays || []).includes(localDate)) {
      return res.status(400).json({ message: 'That day is a rest day, so its check-ins are locked. Undo the rest day first.' });
    }
    const result = await CheckIn.deleteOne({ habit: habit._id, localDateString: localDate });
    if (result.deletedCount === 0) return res.status(404).json({ message: 'There is no check-in on that day to undo.' });
    return res.status(200).json({ message: localDate === todayStr ? 'Today\'s check-in was undone.' : `Check-in for ${localDate} was removed.` });
  } catch (error) {
    return res.status(500).json({ message: 'Could not undo that check-in.' });
  }
});

app.post('/api/habits/checkin', async (req: Request, res: Response): Promise<any> => {
  try {
    const userIdString = authUserIdOf(req);
    const { habitId, customDate } = req.body;
    if (!mongoose.isValidObjectId(userIdString) || !mongoose.isValidObjectId(habitId)) {
      return res.status(400).json({ message: 'Invalid habit or user identifier.' });
    }

    const targetUser = await User.findById(userIdString);
    if (!targetUser) return res.status(404).json({ message: 'User reference missing.' });

    const habit = await Habit.findById(habitId);
    if (!habit) return res.status(404).json({ message: 'Habit not found.' });
    if (String(habit.owner) !== String(targetUser._id)) {
      return res.status(403).json({ message: 'This habit belongs to another account.' });
    }

    const userTimezone = targetUser.timezone;
    const todayStr = getLocalDayString(userTimezone);
    const targetLocalDateStr = customDate || todayStr;

    if (customDate !== undefined && customDate !== null && !isValidLocalDate(customDate)) {
      return res.status(400).json({ message: 'Check-in date must be a valid local date.' });
    }

    if (customDate && targetLocalDateStr === todayStr) {
      return res.status(400).json({ message: 'Today is still in progress. Please check in from Today\'s Dashboard instead.' });
    }

    if (isFutureDate(targetLocalDateStr, userTimezone)) {
      return res.status(400).json({ message: 'Future dates cannot be checked in.' });
    }

    const createdLocal = habitCreatedLocalDay(habit, userTimezone);
    if (targetLocalDateStr < createdLocal) {
      return res.status(400).json({
        message: 'This habit did not exist on that date. You can only log from the day it was created.'
      });
    }

    if (customDate) {
      const earliest = DateTime.fromISO(todayStr).minus({ days: BACKFILL_WINDOW_DAYS }).toISODate() || '';
      if (targetLocalDateStr < earliest) {
        return res.status(400).json({ message: 'Backfills are allowed up to 7 days in the past for habits that already existed then.' });
      }
    }

    // A rest day locks that whole day: no check-ins for any habit (new ones included) until it's undone.
    if ((targetUser.restDays || []).includes(targetLocalDateStr)) {
      return res.status(400).json({ message: `${targetLocalDateStr === todayStr ? 'Today' : 'That day'} is a rest day, so check-ins are turned off. Undo the rest day first if you want to check in.` });
    }

    const duplicateLog = await CheckIn.findOne({ habit: habitId, localDateString: targetLocalDateStr });
    if (duplicateLog) {
      return res.status(400).json({
        message: targetLocalDateStr === todayStr
          ? 'This habit is already checked in for today.'
          : 'This habit is already logged for that day.'
      });
    }

    const logEntry = new CheckIn({
      habit: habitId,
      owner: new mongoose.Types.ObjectId(userIdString),
      timestampUTC: new Date(),
      timezone: userTimezone,
      localDateString: targetLocalDateStr
    });

    try {
      await logEntry.save();
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
        return res.status(400).json({ message: targetLocalDateStr === todayStr ? 'This habit is already checked in for today.' : 'This habit is already logged for that day.' });
      }
      throw error;
    }
    const backfilled = Boolean(customDate) && targetLocalDateStr < todayStr;
    const checkedAt = DateTime.now().setZone(userTimezone).toFormat('dd LLL yyyy, hh:mm a');
    return res.status(200).json({
      message: backfilled
        ? `Backfilled ${targetLocalDateStr} at ${checkedAt} (${userTimezone}).`
        : `Checked in for ${targetLocalDateStr} at ${checkedAt} (${userTimezone}).`
    });
  } catch (error) {
    return res.status(500).json({ message: 'Write calculation dropped.' });
  }
});

// Reminder settings: the calendar reminder time and the streak-risk email switch.
app.put('/api/users/:userId/preferences', async (req: Request, res: Response): Promise<any> => {
  try {
    const { reminderTime, emailAlerts } = req.body;
    const update: Record<string, unknown> = {};
    if (reminderTime !== undefined) {
      if (typeof reminderTime !== 'string' || (reminderTime !== '' && !REMINDER_TIME_PATTERN.test(reminderTime))) {
        return res.status(400).json({ message: 'Reminder time must look like 08:30.' });
      }
      update.reminderTime = reminderTime;
    }
    if (emailAlerts !== undefined) update.emailAlerts = Boolean(emailAlerts);
    if (Object.keys(update).length === 0) return res.status(400).json({ message: 'Nothing to update.' });
    const updated = await User.findByIdAndUpdate(req.params.userId, update, { returnDocument: 'after' });
    if (!updated) return res.status(404).json({ message: 'User profile not found.' });
    return res.status(200).json({ user: publicUser(updated) });
  } catch (error) {
    return res.status(500).json({ message: 'Could not save reminder settings.' });
  }
});

// Lets the user confirm that alert emails reach their inbox.
app.post('/api/users/:userId/test-alert', async (req: Request, res: Response): Promise<any> => {
  try {
    if (!isMailerConfigured()) {
      return res.status(503).json({ message: 'Email is not set up on the server yet (GMAIL_USER / GMAIL_APP_PASSWORD).' });
    }
    const user = await User.findById(req.params.userId);
    if (!user) return res.status(404).json({ message: 'User profile not found.' });
    const email = buildStreakEmail(user.name, { type: 'ends-tonight', streak: 5, pendingHabits: 1 }, APP_URL);
    await sendMail(user.email, { ...email, subject: `[Test] ${email.subject}` });
    return res.status(200).json({ message: `Test email sent to ${user.email}.` });
  } catch (error) {
    return res.status(500).json({ message: 'Could not send the test email. Check the Gmail app password.' });
  }
});

app.put('/api/users/:userId', async (req: Request, res: Response): Promise<any> => {
  try {
    const userIdString = req.params.userId as string;
    const { name, email, timezone } = req.body;
    if (!mongoose.isValidObjectId(userIdString)) return res.status(400).json({ message: 'Invalid user identifier.' });
    const trimmedName = String(name || '').trim();
    const normalizedEmail = String(email || '').trim().toLowerCase();
    if (!trimmedName || trimmedName.length > MAX_USER_NAME || !EMAIL_PATTERN.test(normalizedEmail) || !isValidTimezone(timezone)) {
      return res.status(400).json({ message: 'Name, a valid email, and a valid timezone are required.' });
    }
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing && String(existing._id) !== userIdString) {
      return res.status(400).json({ message: 'That email is already in use.' });
    }
    const updated = await User.findByIdAndUpdate(
      userIdString,
      { name: trimmedName, email: normalizedEmail, timezone },
      { returnDocument: 'after' }
    );
    if (!updated) return res.status(404).json({ message: 'User profile not found.' });
    return res.status(200).json({ user: publicUser(updated) });
  } catch (error) {
    return res.status(500).json({ message: 'Could not update profile.' });
  }
});

app.put('/api/users/:userId/avatar', async (req: Request, res: Response): Promise<any> => {
  try {
    const userIdString = req.params.userId as string;
    const { avatarUrl } = req.body;
    if (!mongoose.isValidObjectId(userIdString)) return res.status(400).json({ message: 'Invalid user identifier.' });
    if (typeof avatarUrl !== 'string' || avatarUrl.length > 1_800_000 || !/^data:image\/(png|jpeg|webp);base64,/.test(avatarUrl)) {
      return res.status(400).json({ message: 'Please choose a PNG, JPEG or WebP image under 700 KB.' });
    }
    const updated = await User.findByIdAndUpdate(userIdString, { avatarUrl }, { returnDocument: 'after' });
    if (!updated) return res.status(404).json({ message: 'User profile not found.' });
    return res.status(200).json({ user: publicUser(updated) });
  } catch (error) {
    return res.status(500).json({ message: 'Could not update profile photo.' });
  }
});

app.put('/api/users/:userId/password', async (req: Request, res: Response): Promise<any> => {
  try {
    const userIdString = req.params.userId as string;
    const { currentPassword, newPassword } = req.body;
    if (!mongoose.isValidObjectId(userIdString)) return res.status(400).json({ message: 'Invalid user identifier.' });
    if (!newPassword || String(newPassword).length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters.' });
    }
    const targetUser = await User.findById(userIdString);
    if (!targetUser) return res.status(404).json({ message: 'User profile not found.' });
    const isMatch = await bcrypt.compare(String(currentPassword || ''), targetUser.password);
    if (!isMatch) return res.status(400).json({ message: 'Current password is incorrect.' });
    const salt = await bcrypt.genSalt(10);
    targetUser.password = await bcrypt.hash(String(newPassword), salt);
    await targetUser.save();
    return res.status(200).json({ message: 'Password updated.' });
  } catch (error) {
    return res.status(500).json({ message: 'Could not update password.' });
  }
});

app.get('/api/history/:userId', async (req: Request, res: Response): Promise<any> => {
  try {
    const userIdString = req.params.userId as string;
    if (!mongoose.isValidObjectId(userIdString)) return res.status(400).json({ message: 'Invalid user identifier.' });
    const targetUser = await User.findById(userIdString);
    if (!targetUser) return res.status(404).json({ message: 'User profile not found.' });

    const userTimezone = targetUser.timezone;
    const habits = await Habit.find({ owner: new mongoose.Types.ObjectId(userIdString) });
    const logs = await CheckIn.find({ owner: new mongoose.Types.ObjectId(userIdString) }).sort({ localDateString: -1, timestampUTC: -1 });
    const habitName = new Map(habits.map((h) => [String(h._id), h.name]));

    const rows: Array<{ date: string; habit: string; habitId: string; status: string; loggedOn: string | null }> = [];
    const loggedKeys = new Set<string>();

    for (const log of logs) {
      const habitId = String(log.habit);
      loggedKeys.add(`${habitId}|${log.localDateString}`);
      const logTimezone = log.timezone || userTimezone;
      const loggedLocal = DateTime.fromJSDate(log.timestampUTC).setZone(logTimezone).toISODate();
      const status = loggedLocal === log.localDateString ? 'On Time' : 'Backfilled';
      rows.push({
        date: log.localDateString,
        habit: habitName.get(habitId) || 'Habit',
        habitId,
        status,
        loggedOn: `${DateTime.fromJSDate(log.timestampUTC).setZone(logTimezone).toFormat('dd LLL yyyy, hh:mm a')} (${logTimezone})`
      });
    }

    // Compare plain YYYY-MM-DD strings in the user's calendar. (The old loop compared a server-zone
    // midnight with a user-zone midnight, which listed *today* as "Missed" for users west of the server.)
    const yesterdayLocal = shiftLocalDay(getLocalDayString(userTimezone), -1);
    const restDays = new Set<string>(targetUser.restDays || []);
    for (const habit of habits) {
      const shape = streakShape(habit, userTimezone, []);
      for (const day of listLocalDatesInclusive(shape.createdLocalDate, yesterdayLocal)) {
        // Off days (not on its schedule), paused days and rest days are not misses.
        if (!isHabitDueOn(shape, day) || restDays.has(day)) continue;
        const key = `${String(habit._id)}|${day}`;
        if (!loggedKeys.has(key)) {
          rows.push({
            date: day,
            habit: habit.name,
            habitId: String(habit._id),
            status: 'Missed',
            loggedOn: null
          });
        }
      }
    }

    for (const day of restDays) {
      rows.push({ date: day, habit: 'All habits', habitId: '', status: 'Rest day', loggedOn: null });
    }

    rows.sort((a, b) => b.date.localeCompare(a.date) || a.habit.localeCompare(b.habit));
    return res.status(200).json(rows);
  } catch (error) {
    return res.status(500).json({ message: 'Failed to load check-in history.' });
  }
});

app.delete('/api/users/:userId', async (req: Request, res: Response): Promise<any> => {
  try {
    const userIdString = req.params.userId as string;
    if (!mongoose.isValidObjectId(userIdString)) return res.status(400).json({ message: 'Invalid user identifier.' });

    await User.findByIdAndDelete(userIdString);
    await Habit.deleteMany({ owner: new mongoose.Types.ObjectId(userIdString) });
    await CheckIn.deleteMany({ owner: new mongoose.Types.ObjectId(userIdString) });

    return res.status(200).json({ message: 'Footprint wiped.' });
  } catch (error) {
    return res.status(500).json({ message: 'Operation failed.' });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Server is running beautifully on port ${PORT}`));

/* ------------------------------------------------------------------ */
/*  Streak-risk emails: checked every 15 minutes. Each user gets at   */
/*  most ONE email per local day, after STREAK_ALERT_HOUR, and only   */
/*  when findStreakRisk() says a streak is really about to be lost.   */
/* ------------------------------------------------------------------ */
let alertRunInProgress = false;
export async function runStreakAlerts(now: Date = new Date()): Promise<number> {
  if (alertRunInProgress || !isMailerConfigured() || mongoose.connection.readyState !== 1) return 0;
  alertRunInProgress = true;
  let sent = 0;
  try {
    const users = await User.find({ emailAlerts: { $ne: false } }).select('name email timezone lastStreakAlertDate restDays');
    for (const user of users) {
      try {
        const local = DateTime.fromJSDate(now).setZone(user.timezone);
        const today = local.toISODate() || '';
        if (local.hour < STREAK_ALERT_HOUR || user.lastStreakAlertDate === today) continue;
        const risk = findStreakRisk(await loadStreakInputs(user._id, user.timezone), today, [...(user.restDays || [])]);
        if (!risk) continue;
        const delivered = await sendMail(user.email, buildStreakEmail(user.name, risk, APP_URL));
        if (delivered) {
          await User.updateOne({ _id: user._id }, { $set: { lastStreakAlertDate: today } });
          sent += 1;
        }
      } catch (error) {
        console.error('Streak alert failed for one user:', error);
      }
    }
  } finally {
    alertRunInProgress = false;
  }
  return sent;
}

if (isMailerConfigured()) {
  const tick = () => { runStreakAlerts().catch((err) => console.error('Streak alert run failed:', err)); };
  setInterval(tick, 15 * 60 * 1000);
  mongoose.connection.once('open', () => setTimeout(tick, 5000)); // first check soon after start-up
  console.log(`✉️  Streak alert emails enabled (sent after ${STREAK_ALERT_HOUR}:00 in each user's timezone).`);
} else {
  console.log('✉️  Streak alert emails are off — add GMAIL_USER and GMAIL_APP_PASSWORD to server/.env to enable them.');
}


/**
 *                  USER CLICKS
               "Check in today"
                       ↓
                React frontend
                       ↓
                  Axios request
                       ↓
              POST /checkin
                       ↓
                Express route
                       ↓
                 Find user
                       ↓
                 Find habit
                       ↓
              Verify ownership
                       ↓
            Get user's timezone
                       ↓
          getLocalDayString()
                       ↓
             Get local date
                       ↓
            Validate future date
                       ↓
       Validate habit creation date
                       ↓
          Validate backfill window
                       ↓
             Check duplicate
                       ↓
             CheckIn.create()
                       ↓
                 MongoDB
                       ↓
          Unique index protection
                       ↓
           Calculate streaks
                       ↓
             JSON response
                       ↓
                React state
                       ↓
                    UI
 */