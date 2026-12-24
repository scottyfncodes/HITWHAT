/** Where the trouble is, laid out around the green the way the golfer sees it. */
import type { Trouble } from '../core/types';

const SPOTS: { t: Trouble; label: string; area: string }[] = [
  { t: 'long', label: 'Long', area: 'long' },
  { t: 'left', label: 'Left', area: 'left' },
  { t: 'right', label: 'Right', area: 'right' },
  { t: 'short', label: 'Short', area: 'short' },
];

export function TroublePicker({ value, onChange }: { value: Trouble[]; onChange: (v: Trouble[]) => void }) {
  const toggle = (t: Trouble) => onChange(value.includes(t) ? value.filter((x) => x !== t) : [...value, t]);
  return (
    <div class="trouble" role="group" aria-label="Where is the trouble?">
      {SPOTS.map((s) => (
        <button
          key={s.t}
          type="button"
          aria-pressed={value.includes(s.t)}
          class={`chip trouble-${s.area}${value.includes(s.t) ? ' danger' : ''}`}
          onClick={() => toggle(s.t)}
        >
          {s.label}
        </button>
      ))}
      <div class="trouble-green" aria-hidden="true">
        <svg viewBox="0 0 84 72" width="98" height="84">
          <rect width="84" height="72" rx="10" fill="var(--turf-rough)" />
          {value.includes('long') && <path d="M26 9c6-5 13-1 18-3s12 1 11 5-9 3-14 4-18 0-15-6Z" class="tp-sand" />}
          {value.includes('short') && <path d="M24 63c3-5 12-2 17-4s16-1 17 3-8 6-15 5-22 1-19-4Z" class="tp-sand" />}
          {value.includes('left') && <path d="M0 18c7-3 12 3 11 11s3 12-1 19-6 6-10 5Z" class="tp-water" />}
          {value.includes('right') && <path d="M84 16c-7-1-12 4-10 12s-4 13 0 19 6 7 10 6Z" class="tp-water" />}
          <path d="M42 15c14-1 25 7 25 20S57 57 42 57 16 49 17 36s11-20 25-21Z" fill="var(--turf-fringe)" />
          <path d="M42 19c11-1 21 6 21 16S55 53 42 53 20 47 21 36s9-16 21-17Z" fill="var(--turf-green)" />
          <path d="M42 38V21" stroke="#f7f4ea" stroke-width="1.8" stroke-linecap="round" />
          <path d="M42.6 21l10 3.6-10 3.8z" fill="var(--flag)" />
        </svg>
      </div>
    </div>
  );
}
