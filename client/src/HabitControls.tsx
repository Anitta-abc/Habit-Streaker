import { TIME_SLOTS, WEEKDAYS } from './data';
import type { TimeSlot } from './data';

const PRESETS: Array<{ label: string; days: number[] }> = [
  { label: 'Every day', days: [] },
  { label: 'Weekdays', days: [1, 2, 3, 4, 5] },
  { label: 'Weekends', days: [6, 7] }
];

/** Repeat picker: three one-tap presets plus individual weekday toggles. [] means every day. */
export function ScheduleSelect({ value, onChange }: { value: number[]; onChange: (days: number[]) => void }) {
  const selected = value.length === 0 ? [1, 2, 3, 4, 5, 6, 7] : value;
  const toggle = (n: number) => {
    const next = selected.includes(n) ? selected.filter((d) => d !== n) : [...selected, n].sort();
    if (next.length === 0) return;               // a habit needs at least one day
    onChange(next.length === 7 ? [] : next);
  };
  return (
    <div className="schedule-select">
      <div className="schedule-presets" role="group" aria-label="Repeat presets">
        {PRESETS.map((p) => {
          const active = p.days.join() === value.join();
          return <button key={p.label} type="button" className={`seg ${active ? 'active' : ''}`} aria-pressed={active} onClick={() => onChange(p.days)}>{p.label}</button>;
        })}
      </div>
      <div className="schedule-days" role="group" aria-label="Repeat on">
        {WEEKDAYS.map((d) => {
          const on = selected.includes(d.n);
          return (
            <button key={d.n} type="button" className={`day-toggle ${on ? 'on' : ''}`} aria-pressed={on} aria-label={d.short} title={d.short} onClick={() => toggle(d.n)}>
              {d.letter}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function TimeSlotSelect({ value, onChange, id }: { value: TimeSlot; onChange: (slot: TimeSlot) => void; id?: string }) {
  return (
    <select id={id} className="slot-select" value={value} onChange={(e) => onChange(e.target.value as TimeSlot)} aria-label="Time of day">
      {TIME_SLOTS.map((s) => <option key={s.id} value={s.id}>{s.emoji} {s.label}</option>)}
    </select>
  );
}
