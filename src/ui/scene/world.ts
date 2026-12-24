/** What a scene contains, how it is lit, and where a point in it lands on screen. Pure: no DOM, no WebGL. */
import type { Lie, ShotInput } from '../../core/types';
import type { PinPosition } from '../../core/strategy';

type V3 = readonly [number, number, number];

export type Look = 'day' | 'dusk';

export interface SceneSpec {
  /** Distance to the green and its height above the ball, in scene units. */
  d: number;
  e: number;
  trouble: readonly [boolean, boolean, boolean, boolean]; // left, right, short, long
  vista: boolean;
  lie: number;
  look: Look;
  /** 0 = morning, 1 = last light. */
  t: number;
  /** Horizon height as a fraction of the frame, measured from the top. */
  horizon: number;
  cam: V3;
  focal: number;
}

const LIE_CODE: Record<Lie, number> = { tee: 0, fairway: 1, 'first-cut': 2, rough: 3, 'deep-rough': 4, bunker: 5, hardpan: 6 };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** The shot as a scene. Distances and heights are compressed so a wedge and a 5 wood both read on a phone. */
export function shotSpec(shot: ShotInput, look: Look): SceneSpec {
  const yards = shot.distance ?? 150;
  return {
    // In steps, so nudging the yardage by one doesn't redraw the hole.
    d: 26 + 3 * Math.round(6 * clamp((yards - 40) / 220, 0, 1)),
    e: Math.round(clamp(shot.elevationFt / 14, -2.4, 4) / 0.6) * 0.6,
    trouble: [shot.trouble.includes('left'), shot.trouble.includes('right'), shot.trouble.includes('short'), shot.trouble.includes('long')],
    vista: false,
    lie: LIE_CODE[shot.lie],
    look,
    t: 0.45,
    horizon: 0.47,
    cam: [-2.7, 5.3, -11.5],
    focal: 1.75,
  };
}

/** The composed home hole, seen from the tee. */
export const vistaSpec = (look: Look): SceneSpec => ({ ...HOLE, d: 34, look, t: look === 'day' ? 0.35 : 0.3, horizon: 0.53, cam: [-2.4, 7, -9.5] });

/** The same hole from just short of the green, for the hole header and the round summary. */
export const greenSpec = (look: Look, t: number): SceneSpec => ({ ...HOLE, d: 34, look, t, horizon: 0.63, cam: [-3.4, 5.9, 14.5] });

const HOLE = { e: 0.4, trouble: [false, false, false, false], vista: true, lie: 1, focal: 1.75 } as const;

export interface Light {
  sun: V3;
  sunCol: V3;
  skyTop: V3;
  skyLow: V3;
  glow: V3;
  amb: V3;
  haze: number;
  exposure: number;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mix3 = (a: V3, b: V3, t: number): V3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const dir = (azimuth: number, height: number): V3 => {
  const a = (azimuth * Math.PI) / 180;
  const h = (height * Math.PI) / 180;
  return [Math.sin(a) * Math.cos(h), Math.sin(h), Math.cos(a) * Math.cos(h)];
};

/** Day looks run clear morning to warm afternoon; dusk looks run golden hour to last light. */
const LIGHTS: Record<Look, [Omit<Light, 'sun'> & { az: number; h: number }, Omit<Light, 'sun'> & { az: number; h: number }]> = {
  day: [
    { az: -70, h: 44, sunCol: [1.0, 0.92, 0.76], skyTop: [0.14, 0.36, 0.7], skyLow: [0.66, 0.8, 0.88], glow: [0.16, 0.13, 0.07], amb: [0.3, 0.42, 0.54], haze: 0.0036, exposure: 1.02 },
    { az: -58, h: 27, sunCol: [1.2, 0.86, 0.52], skyTop: [0.2, 0.37, 0.58], skyLow: [0.92, 0.78, 0.56], glow: [0.4, 0.24, 0.08], amb: [0.3, 0.37, 0.45], haze: 0.0044, exposure: 0.98 },
  ],
  dusk: [
    { az: 58, h: 24, sunCol: [1.3, 0.72, 0.33], skyTop: [0.016, 0.075, 0.115], skyLow: [0.62, 0.33, 0.13], glow: [0.62, 0.28, 0.06], amb: [0.13, 0.2, 0.24], haze: 0.0058, exposure: 0.86 },
    { az: 33, h: 12, sunCol: [0.95, 0.4, 0.2], skyTop: [0.008, 0.034, 0.075], skyLow: [0.36, 0.17, 0.13], glow: [0.52, 0.17, 0.06], amb: [0.1, 0.15, 0.23], haze: 0.0068, exposure: 0.92 },
  ],
};

export function lightFor(look: Look, t: number): Light {
  const [a, b] = LIGHTS[look];
  return {
    sun: dir(mix(a.az, b.az, t), mix(a.h, b.h, t)),
    sunCol: mix3(a.sunCol, b.sunCol, t),
    skyTop: mix3(a.skyTop, b.skyTop, t),
    skyLow: mix3(a.skyLow, b.skyLow, t),
    glow: mix3(a.glow, b.glow, t),
    amb: mix3(a.amb, b.amb, t),
    haze: mix(a.haze, b.haze, t),
    exposure: mix(a.exposure, b.exposure, t),
  };
}

/** Camera tilt that aims at the front of the green, and the optical shift that then puts the horizon where asked. */
export function camera(s: SceneSpec, w: number, h: number): { pitch: number; cy: number } {
  const pitch = 0.1;
  // The horizon sits at uv.y = focal * tan(pitch) + cy, in half-widths from the frame centre.
  const wanted = ((0.5 - s.horizon) * h) / (w / 2);
  return { pitch, cy: wanted - s.focal * Math.tan(pitch) };
}

/** Project a world point to pixels in a w × h frame. `scale` is pixels per world unit at that depth. */
export function project(s: SceneSpec, w: number, h: number, [x, y, z]: V3): { x: number; y: number; scale: number } {
  const { pitch, cy } = camera(s, w, h);
  const dx = x - s.cam[0];
  const dy = y - s.cam[1];
  const dz = z - s.cam[2];
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const up = dy * cp + dz * sp;
  const fwd = Math.max(0.01, dz * cp - dy * sp);
  const k = (s.focal / fwd) * (w / 2);
  return { x: w / 2 + dx * k, y: h / 2 - cy * (w / 2) - up * k, scale: k };
}

/** Height of the putting surface at a point on it (matches the shader). */
export const greenY = (s: SceneSpec, x: number, z: number) => s.e + 0.28 + 0.012 * x + 0.105 * (z - s.d);

/** Where the marked pin stands on the green, in scene units. */
export function pinSpot(s: SceneSpec, pin: PinPosition | null): V3 {
  const x = pin?.side === 'left' ? -3.7 : pin?.side === 'right' ? 3.7 : s.vista ? 1.2 : 0;
  const z = s.d + (pin?.depth === 'front' ? -3 : pin?.depth === 'back' ? 3 : 0);
  return [x, greenY(s, x, z), z];
}
