import express from 'express';
import type { Application, Request, Response } from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { JwtPayload } from 'jsonwebtoken';
import { DateTime } from 'luxon';
import {
  BACKFILL_WINDOW_DAYS,
  computeAccountStreaks,
  computeConsecutiveStreaks,
  getLocalDayString,
  isFutureDate,
  type HabitForAccountStreak
} from './utils/dateHelpers.ts';

dotenv.config();
const app: Application = express();

app.use(cors({ origin: 'http://localhost:5173', credentials: true }));
app.use(express.json({ limit: '2mb' }));

const mongoUri = process.env.MONGO_URI || '';
const JWT_SECRET = process.env.JWT_SECRET || 'development_only_change_me';
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET must be configured in production.');
}

mongoose.connect(mongoUri)
  .then(() => console.log('🚀 Connected smoothly to MongoDB Atlas Cloud Cluster!'))
  .catch((err) => console.error('❌ Connection error:', err));

const userSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true, lowercase: true },
  password: { type: String, required: true },
  timezone: { type: String, required: true, default: 'Asia/Kolkata' },
  avatarUrl: { type: String, default: '' }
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

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeHabitName(value: string): string {
  return value.trim().toLocaleLowerCase();
}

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

  try {
    const payload = jwt.verify(token, JWT_SECRET) as JwtPayload;
    const authUserId = String(payload.id || '');
    if (!mongoose.isValidObjectId(authUserId)) throw new Error('Invalid token subject.');
    (req as AuthenticatedRequest).authUserId = authUserId;

    const requestedUserId = req.params.userId || req.body?.userId;
    if (requestedUserId && String(requestedUserId) !== authUserId) {
      res.status(403).json({ message: 'This account does not belong to the signed-in user.' });
      return;
    }
    next();
  } catch {
    res.status(401).json({ message: 'Your session has expired. Please sign in again.' });
  }
}

function publicUser(user: any) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    timezone: user.timezone,
    avatarUrl: user.avatarUrl || '',
    createdAt: user.createdAt || user._id.getTimestamp()
  };
}

function habitCreatedLocalDay(habit: { createdAt?: Date; createdLocalDate?: string; _id: any }, timezone: string): string {
  if (habit.createdLocalDate) return habit.createdLocalDate;
  const created = habit.createdAt || (habit._id?.getTimestamp?.() as Date);
  return getLocalDayString(timezone, created);
}

app.post('/api/auth/register', async (req: Request, res: Response): Promise<any> => {
  try {
    const { name, email, password, timezone } = req.body;
    const normalizedEmail = String(email || '').trim().toLowerCase();
    if (!String(name || '').trim() || !normalizedEmail || String(password || '').length < 6 || !isValidTimezone(timezone || 'Asia/Kolkata')) {
      return res.status(400).json({ message: 'Name, valid email, six-character password, and valid timezone are required.' });
    }
    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) return res.status(400).json({ message: 'Email identifier already registered.' });

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const newUser = new User({ name: String(name).trim(), email: normalizedEmail, password: hashedPassword, timezone: timezone || 'Asia/Kolkata' });
    await newUser.save();
    return res.status(201).json({ message: 'Registration profile committed successfully.' });
  } catch (error) { return res.status(500).json({ message: 'Internal server deployment error.' }); }
});

app.post('/api/auth/login', async (req: Request, res: Response): Promise<any> => {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email: String(email || '').trim().toLowerCase() });
    if (!user) return res.status(400).json({ message: 'Invalid credentials.' });

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(400).json({ message: 'Invalid credentials.' });

    const token = jwt.sign({ id: user._id }, JWT_SECRET, { expiresIn: '24h' });
    return res.status(200).json({ token, user: publicUser(user) });
  } catch (error) { return res.status(500).json({ message: 'Internal server verification drop.' }); }
});

app.use('/api', requireAuth);

app.get('/api/habits/:userId', async (req: Request, res: Response): Promise<any> => {
  try {
    const userIdString = req.params.userId as string;
    if (!mongoose.isValidObjectId(userIdString)) return res.status(400).json({ message: 'Invalid user identifier.' });
    const userProfile = await User.findById(userIdString);
    if (!userProfile) return res.status(404).json({ message: 'User profile not found.' });

    const userTimezone = userProfile.timezone;
    const targetHabits = await Habit.find({ owner: new mongoose.Types.ObjectId(userIdString) });
    const userLocalTodayStr = getLocalDayString(userTimezone);
    const accountHabits: HabitForAccountStreak[] = [];

    const enrichedHabits = await Promise.all(targetHabits.map(async (habit) => {
      const logs = await CheckIn.find({ habit: habit._id }).sort({ localDateString: 1 });
      const completedDates = logs.map((l) => l.localDateString);
      const createdAtLocal = habitCreatedLocalDay(habit, userTimezone);
      const { currentStreak, longestStreak } = computeConsecutiveStreaks(completedDates, userLocalTodayStr);

      accountHabits.push({ createdLocalDate: createdAtLocal, completedDates });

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
        completedDates
      };
    }));

    const accountStreaks = computeAccountStreaks(accountHabits, userLocalTodayStr);
    const totalCheckIns = await CheckIn.countDocuments({ owner: new mongoose.Types.ObjectId(userIdString) });

    return res.status(200).json({
      habits: enrichedHabits,
      accountStreaks,
      totalCheckIns,
      localToday: userLocalTodayStr
    });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to resolve historical data models.' });
  }
});

app.post('/api/habits', async (req: Request, res: Response): Promise<any> => {
  try {
    const userIdString = req.body.userId as string;
    const { name, description, isHealthySuggestion, iconEmoji } = req.body;
    const trimmedName = String(name || '').trim();
    if (!trimmedName) return res.status(400).json({ message: 'Habit name is required.' });
    if (!mongoose.isValidObjectId(userIdString)) return res.status(400).json({ message: 'Invalid user identifier.' });
    const habitOwner = await User.findById(userIdString).select('timezone');
    if (!habitOwner) return res.status(404).json({ message: 'User profile not found.' });

    const duplicate = await Habit.findOne({
      owner: new mongoose.Types.ObjectId(userIdString),
      name: { $regex: new RegExp(`^${escapeRegex(trimmedName)}$`, 'i') }
    });
    if (duplicate) {
      return res.status(400).json({ message: 'You already track a habit with this exact name.' });
    }

    const newHabit = new Habit({
      name: trimmedName,
      normalizedName: normalizeHabitName(trimmedName),
      createdLocalDate: getLocalDayString(habitOwner.timezone),
      description,
      owner: new mongoose.Types.ObjectId(userIdString),
      isHealthySuggestion: Boolean(isHealthySuggestion),
      iconEmoji: iconEmoji || ''
    });

    await newHabit.save();
    return res.status(201).json(newHabit);
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      return res.status(400).json({ message: 'You already track a habit with this exact name.' });
    }
    return res.status(500).json({ message: 'Failed to deploy tracking signature.' });
  }
});

app.put('/api/habits/:habitId', async (req: Request, res: Response): Promise<any> => {
  try {
    const { habitId } = req.params;
    const { name, userId, description } = req.body;
    const hasName = typeof name === 'string';
    const hasDescription = typeof description === 'string';
    if (!hasName && !hasDescription) return res.status(400).json({ message: 'Provide a habit name or description to update.' });
    if (!mongoose.isValidObjectId(habitId)) return res.status(400).json({ message: 'Invalid habit identifier.' });

    const habit = await Habit.findById(habitId);
    if (!habit) return res.status(404).json({ message: 'Habit not found.' });
    if (String(habit.owner) !== String((req as AuthenticatedRequest).authUserId)) {
      return res.status(403).json({ message: 'This habit belongs to another account.' });
    }
    const nextName = hasName ? name.trim() : habit.name;
    const nextDescription = hasDescription ? description.trim() : (habit.description || '');

    const duplicate = await Habit.findOne({
      owner: habit.owner,
      _id: { $ne: habit._id },
      name: { $regex: new RegExp(`^${escapeRegex(nextName)}$`, 'i') }
    });
    if (duplicate) {
      return res.status(400).json({ message: 'You already track a habit with this exact name.' });
    }

    await Habit.updateOne(
      { _id: habitId },
      {
        $set: {
          name: nextName,
          description: nextDescription,
          normalizedName: normalizeHabitName(nextName)
        }
      },
      { runValidators: true }
    );
    const updatedHabit = await Habit.findById(habitId);
    if (!updatedHabit) return res.status(404).json({ message: 'Habit not found.' });
    return res.status(200).json(updatedHabit);
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      return res.status(400).json({ message: 'You already track a habit with this exact name.' });
    }
    return res.status(500).json({ message: 'Could not modify tracking parameter label.' });
  }
});

app.post('/api/habits/checkin', async (req: Request, res: Response): Promise<any> => {
  try {
    const userIdString = req.body.userId as string;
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

app.put('/api/users/:userId', async (req: Request, res: Response): Promise<any> => {
  try {
    const userIdString = req.params.userId as string;
    const { name, email, timezone } = req.body;
    if (!mongoose.isValidObjectId(userIdString)) return res.status(400).json({ message: 'Invalid user identifier.' });
    if (!String(name || '').trim() || !String(email || '').trim() || !isValidTimezone(timezone)) {
      return res.status(400).json({ message: 'Name, email, and a valid timezone are required.' });
    }
    const existing = await User.findOne({ email: String(email).toLowerCase() });
    if (existing && String(existing._id) !== userIdString) {
      return res.status(400).json({ message: 'That email is already in use.' });
    }
    const updated = await User.findByIdAndUpdate(
      userIdString,
      { name, email: String(email).toLowerCase(), timezone },
      { new: true }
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
      return res.status(400).json({ message: 'Please choose a smaller profile image.' });
    }
    const updated = await User.findByIdAndUpdate(userIdString, { avatarUrl }, { new: true });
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
    const isMatch = await bcrypt.compare(currentPassword, targetUser.password);
    if (!isMatch) return res.status(400).json({ message: 'Current password is incorrect.' });
    const salt = await bcrypt.genSalt(10);
    targetUser.password = await bcrypt.hash(newPassword, salt);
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

    const today = DateTime.now().setZone(userTimezone).startOf('day');
    for (const habit of habits) {
      const createdLocal = habitCreatedLocalDay(habit, userTimezone);
      const createdDate = DateTime.fromISO(createdLocal).startOf('day');
      for (let dayCursor = createdDate; dayCursor < today; dayCursor = dayCursor.plus({ days: 1 })) {
        const day = dayCursor.toISODate() || '';
        if (day < createdLocal) continue;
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
