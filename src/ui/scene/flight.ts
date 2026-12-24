/** Where the ball goes in the drawing: starts on the recommended line, moves with the wind and stance, lands by the pin. Pure. */
import { stanceAimYards, windDriftYards } from '../../core/adjustments';
import type { Handedness, Recommendation } from '../../core/types';
import type { SceneSpec } from './world';

export interface Flight {
  /** Sideways offsets from the pin in scene units: where the shot starts at, and where it lands. */
  aim: number;
  land: number;
  /** Peak height in scene units. */
  apex: number;
  /** How much of the way to the pin it carries (under 1 when no club reaches). */
  carry: number;
}

/** The opening shot on the home hole: held up against the breeze, in close. */
export const HOME_SHOT: Flight = { aim: -4, land: 0.9, apex: 8.5, carry: 1 };

const UNITS_PER_YARD = 0.42;
const APEX = { driver: 7, wood: 7.5, hybrid: 8, iron: 9, wedge: 11 } as const;
const clamp = (n: number, m: number) => Math.min(m, Math.max(-m, n));

export function flightFor(rec: Recommendation, hand: Handedness): Flight {
  // Aim = − wind drift + stance curve + a shade away from trouble. Take the first two back out: what's left is where it finishes.
  const drift = windDriftYards(rec.playsLike, rec.input.wind);
  const curve = stanceAimYards(rec.playsLike, rec.input.stance, hand);
  const land = rec.aim.yards === 0 ? 0 : rec.aim.yards + drift - curve;
  return {
    aim: clamp(rec.aim.yards * UNITS_PER_YARD, 11),
    land: clamp((Math.abs(land) < 1 ? 0 : land) * UNITS_PER_YARD, 5),
    apex: APEX[rec.club.type] * (rec.swing === 'knockdown' ? 0.6 : rec.swing === 'partial' ? 0.75 : 1),
    carry: rec.leaves !== undefined ? Math.max(0.4, 1 - rec.leaves / rec.distance) : 1,
  };
}

/** The ball a fraction `t` (0–1) of the way through its flight. */
export function ballAt(f: Flight, s: SceneSpec, pin: readonly [number, number, number], t: number): [number, number, number] {
  const z = pin[2] * f.carry * t;
  const line = pin[0] + f.aim;
  const x = line * t + (pin[0] + f.land - line) * t * t;
  const ground = pin[1] * Math.min(1, Math.max(0, (z - 5) / (s.d - 14))) * (f.carry < 1 ? t : 1);
  return [x, ground + 0.16 + 4 * f.apex * t * (1 - t), z];
}
