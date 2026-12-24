import { describe, expect, it } from 'vitest';
import { recommend } from '../../src/core/recommend';
import type { ShotInput } from '../../src/core/types';
import { defaultProfile, defaultSituation } from '../../src/state/profile';
import { ballAt, flightFor } from '../../src/ui/scene/flight';
import { camera, greenSpec, lightFor, pinSpot, project, shotSpec, vistaSpec } from '../../src/ui/scene/world';

const shot = (patch: Partial<ShotInput> = {}): ShotInput => ({ ...defaultSituation(), distance: 150, ...patch });
const W = 358;
const H = 352;

const rec = (patch: Partial<ShotInput> = {}) => {
  const p = defaultProfile();
  const r = recommend(shot(patch), { clubs: p.clubs, handedness: 'right', tendency: 'neutral', baseline: p.baseline });
  if (r.status !== 'ok') throw new Error('expected a recommendation');
  return r;
};

describe('shot scene', () => {
  it('shows what the golfer entered', () => {
    const s = shotSpec(shot({ lie: 'bunker', trouble: ['left', 'long'], elevationFt: 40 }), 'day');
    expect(s.trouble).toEqual([true, false, false, true]);
    expect(s.lie).toBe(5);
    expect(s.e).toBeGreaterThan(0);
    expect(shotSpec(shot({ elevationFt: -40 }), 'day').e).toBeLessThan(0);
    expect(shotSpec(shot({ distance: 240 }), 'day').d).toBeGreaterThan(shotSpec(shot({ distance: 80 }), 'day').d);
  });

  it('does not redraw for a one-yard nudge', () => {
    expect(shotSpec(shot({ distance: 151 }), 'dusk')).toEqual(shotSpec(shot({ distance: 150 }), 'dusk'));
  });

  it('keeps ball and pin in frame for any distance and slope', () => {
    for (const distance of [1, 60, 150, 260, 700]) {
      for (const elevationFt of [-300, 0, 300]) {
        const s = shotSpec(shot({ distance, elevationFt }), 'day');
        for (const spot of [[0, 0.16, 0] as const, pinSpot(s, { depth: 'back', side: 'right' }), pinSpot(s, { depth: 'front', side: 'left' })]) {
          const p = project(s, W, H, spot);
          expect(p.x).toBeGreaterThan(0);
          expect(p.x).toBeLessThan(W);
          expect(p.y).toBeGreaterThan(0);
          expect(p.y).toBeLessThan(H);
        }
      }
    }
  });

  it('puts the horizon where the layout asks', () => {
    for (const s of [vistaSpec('day'), greenSpec('dusk', 0.5), shotSpec(shot(), 'day')]) {
      const { pitch, cy } = camera(s, W, H);
      const y = H / 2 - (s.focal * Math.tan(pitch) + cy) * (W / 2);
      expect(y / H).toBeCloseTo(s.horizon, 5);
    }
  });

  it('lowers the sun as the round goes on', () => {
    for (const look of ['day', 'dusk'] as const) expect(lightFor(look, 1).sun[1]).toBeLessThan(lightFor(look, 0).sun[1]);
  });
});

describe('ball flight', () => {
  const s = shotSpec(shot(), 'day');
  const pin = pinSpot(s, null);

  it('flies straight at the pin when there is nothing to aim off', () => {
    const f = flightFor(rec(), 'right');
    expect(f).toMatchObject({ aim: 0, land: 0, carry: 1 });
    expect(ballAt(f, s, pin, 1)[0]).toBeCloseTo(pin[0], 5);
    expect(ballAt(f, s, pin, 1)[2]).toBeCloseTo(pin[2], 5);
    expect(ballAt(f, s, pin, 0.5)[1]).toBeGreaterThan(ballAt(f, s, pin, 1)[1]);
  });

  it('starts upwind and comes back to the pin', () => {
    // wind from the right pushes the ball left, so the line is right
    const f = flightFor(rec({ wind: { speedMph: 15, fromDeg: 90 } }), 'right');
    expect(f.aim).toBeGreaterThan(1);
    expect(Math.abs(f.land)).toBeLessThan(0.6);
  });

  it('starts right for ball above feet and curves back', () => {
    const f = flightFor(rec({ stance: 'ball-above' }), 'right');
    expect(f.aim).toBeGreaterThan(0);
    expect(Math.abs(f.land)).toBeLessThan(0.6);
  });

  it('finishes on the safe side of trouble', () => {
    expect(flightFor(rec({ trouble: ['left'] }), 'right').land).toBeGreaterThan(0);
    expect(flightFor(rec({ trouble: ['right'] }), 'right').land).toBeLessThan(0);
  });

  it('comes up short when no club reaches', () => {
    const f = flightFor(rec({ distance: 400 }), 'right');
    expect(f.carry).toBeLessThan(1);
    expect(ballAt(f, s, pin, 1)[2]).toBeLessThan(pin[2]);
  });
});
