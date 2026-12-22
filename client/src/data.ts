// Static content used by the UI: suggestion cards, quick starters, quotes and icon choices.

export type SuggestCategory = 'All' | 'Physical Health' | 'Mental Wellbeing' | 'Productivity' | 'Lifestyle';

export interface Suggestion {
  name: string;
  desc: string;
  emoji: string;
  category: Exclude<SuggestCategory, 'All'>;
}

/* ---------- Schedules & time of day ---------- */
export type TimeSlot = 'morning' | 'afternoon' | 'evening' | 'anytime';

/** ISO weekday numbers: 1 = Monday … 7 = Sunday (same as the server). */
export const WEEKDAYS = [
  { n: 1, letter: 'M', short: 'Mon' }, { n: 2, letter: 'T', short: 'Tue' }, { n: 3, letter: 'W', short: 'Wed' },
  { n: 4, letter: 'T', short: 'Thu' }, { n: 5, letter: 'F', short: 'Fri' }, { n: 6, letter: 'S', short: 'Sat' },
  { n: 7, letter: 'S', short: 'Sun' }
];

/** Dashboard section order. */
export const TIME_SLOTS: Array<{ id: TimeSlot; label: string; emoji: string; hint: string }> = [
  { id: 'morning', label: 'Morning', emoji: '🌅', hint: 'Start your day' },
  { id: 'afternoon', label: 'Afternoon', emoji: '☀️', hint: 'Midday boost' },
  { id: 'evening', label: 'Evening', emoji: '🌙', hint: 'Wind down' },
  { id: 'anytime', label: 'Anytime', emoji: '⏱️', hint: 'Whenever it fits' }
];

/** [] → "Every day", [1..5] → "Weekdays", [6,7] → "Weekends", otherwise "Mon, Wed, Fri". */
export function scheduleLabel(days: number[] | undefined): string {
  const list = [...(days || [])].sort();
  if (list.length === 0 || list.length === 7) return 'Every day';
  if (list.join() === '1,2,3,4,5') return 'Weekdays';
  if (list.join() === '6,7') return 'Weekends';
  return list.map((n) => WEEKDAYS[n - 1]?.short).join(', ');
}

export const SUGGEST_CATEGORIES: SuggestCategory[] =['All', 'Physical Health', 'Mental Wellbeing', 'Productivity', 'Lifestyle'];

export const SUGGESTIONS: Suggestion[] = [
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

export const STARTER_HABITS: Suggestion[] = [
  { name: 'Morning sunlight', desc: 'Step outside for a few minutes and start the day gently.', emoji: '☀️', category: 'Lifestyle' },
  { name: 'Drink a glass of water', desc: 'A simple first check-in to make hydration automatic.', emoji: '🥤', category: 'Physical Health' },
  { name: 'Write one good thing', desc: 'Capture one small win, thought, or moment of gratitude.', emoji: '✍️', category: 'Mental Wellbeing' },
  { name: 'Stretch for 5 minutes', desc: 'Loosen up with a short movement break you can repeat daily.', emoji: '🤸', category: 'Physical Health' }
];

export const QUOTES = [
  'Small steps every day outrun rare heroic ones.',
  'Consistency is the quiet form of confidence.',
  'Show up for the habit. The mood can follow later.',
  'You do not rise to your goals — you fall to your systems.',
  'Done today beats perfect someday.'
];

export const HABIT_ICONS = ['🌱', '💧', '📖', '🏃', '🧘', '🎯', '🥗', '🎵', '💪', '😴', '✍️', '🧹'];
