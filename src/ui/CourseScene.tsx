/**
 * The course behind the numbers. A still picture shows at once; if a `live` scene is given it is drawn on the
 * phone and fades in over it. Flag, ball and grass move on a light 2D layer that rests when nobody is looking.
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Wind } from '../core/types';
import type { PinPosition } from '../core/strategy';
import { useApp } from './context';
import type { Flight } from './scene/flight';
import { paint, type Projector } from './scene/overlay';
import { renderScene } from './scene/render';
import { stillUrl, type Still } from './scene/stills';
import { pinSpot, project, type Look, type SceneSpec } from './scene/world';

const LIGHT = '(prefers-color-scheme: light)';

/** Light theme is daytime on the course, dark theme is the evening. */
export function useLook(): Look {
  const { theme } = useApp().profile;
  const [light, setLight] = useState(() => matchMedia(LIGHT).matches);
  useEffect(() => {
    const m = matchMedia(LIGHT);
    const on = () => setLight(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return theme === 'light' || (theme === 'auto' && light) ? 'day' : 'dusk';
}

const BREEZE: Wind = { speedMph: 9, fromDeg: 285 };
const FRAME_MS = 1000 / 30;
const FLIGHT_S = 1.9;
const PUTT_S = 1.15;
const RING_S = 1.3;
/** The scene settles after this long with nothing new to show, to spare the battery. */
const REST_AFTER_S = 14;

interface Props {
  still: Still;
  live?: SceneSpec;
  /** Which part of the still to keep when the frame crops it: 0 = top, 1 = bottom. */
  focus?: number;
  wind?: Wind;
  pin?: PinPosition | null;
  label?: string;
  ball?: boolean;
  flight?: Flight | null;
  /** Changes to a new value when a ball is holed; `under` marks it as under par. */
  holed?: { key: string; under: boolean } | null;
  class?: string;
  children?: ComponentChildren;
}

export function CourseScene({ still, live, focus = 0.4, wind = BREEZE, pin = null, label, ball = false, flight = null, holed = null, class: cls = '', children }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const liveCanvas = useRef<HTMLCanvasElement>(null);
  const moving = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [drawn, setDrawn] = useState<SceneSpec | null>(null);
  const wake = useRef<() => void>(() => {});
  const events = useRef({ flight: 0, holed: 0 });

  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w && h) setSize((s) => (s?.w === w && s.h === h ? s : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const liveKey = live && JSON.stringify(live);
  useEffect(() => {
    if (!live || !size) return;
    let cancel = () => {};
    const density = Math.min(2, devicePixelRatio || 1);
    // Wait for the golfer to stop tapping before drawing the hole again.
    const timer = setTimeout(() => {
      cancel = renderScene(live, Math.round(size.w * density), Math.round(size.h * density), (picture) => {
        const c = liveCanvas.current;
        if (!c) return;
        c.width = picture.width;
        c.height = picture.height;
        c.getContext('2d')!.drawImage(picture, 0, 0);
        setDrawn(live);
      });
    }, 220);
    return () => {
      clearTimeout(timer);
      cancel();
    };
  }, [liveKey, size]);

  // A new shot flies; the same shot looked at again does not.
  const flightKey = flight ? JSON.stringify(flight) : '';
  useEffect(() => {
    events.current.flight = performance.now() + 350;
    wake.current();
  }, [flightKey]);
  // Coming back to a hole that already has a score isn't holing out again.
  const opened = useRef(true);
  useEffect(() => {
    events.current.holed = holed ? (opened.current ? -1e6 : performance.now()) : 0;
    opened.current = false;
    wake.current();
  }, [holed?.key]);

  useEffect(() => {
    const c = moving.current;
    const g = c?.getContext('2d');
    if (!c || !g || !size) return;
    const density = Math.min(2, devicePixelRatio || 1);
    c.width = Math.round(size.w * density);
    c.height = Math.round(size.h * density);
    g.setTransform(density, 0, 0, density, 0, 0);
    const spec = drawn ?? still.spec;
    const at: Projector = drawn
      ? (p) => project(spec, size.w, size.h, p)
      : (() => {
          const k = Math.max(size.w / still.w, size.h / still.h);
          const ox = (size.w - still.w * k) / 2;
          const oy = (size.h - still.h * k) * focus;
          return (p) => {
            const q = project(spec, still.w, still.h, p);
            return { x: q.x * k + ox, y: q.y * k + oy, scale: q.scale * k };
          };
        })();
    const spot = pinSpot(spec, pin);
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    let raf = 0;
    let last = 0;
    let awake = performance.now();
    let seen = true;

    const show = (now: number) => {
      const since = (from: number, dur: number) => Math.min(1, Math.max(0, (now - from) / 1000 / dur));
      const { flight: flew, holed: dropped } = events.current;
      const putting = holed && dropped ? since(dropped, PUTT_S) : null;
      const after = holed?.under && dropped ? since(dropped + PUTT_S * 1000, RING_S) : null;
      const still = calm.matches;
      paint(g, {
        spec,
        at,
        ...size,
        wind,
        pin: spot,
        label,
        ball,
        flight,
        flown: still ? 1 : 1 - (1 - since(flew, FLIGHT_S)) ** 1.6,
        settled: still ? 1 : since(flew + FLIGHT_S * 1000, 1.2),
        putt: still ? null : putting,
        ring: still || after === null || after >= 1 ? null : after,
        time: still ? 0.6 : now / 1000,
      });
    };
    const loop = (now: number) => {
      raf = 0;
      if (!seen || document.hidden) return;
      if (now - last >= FRAME_MS - 2) {
        last = now;
        show(now);
      }
      if (!calm.matches && now - awake < REST_AFTER_S * 1000) raf = requestAnimationFrame(loop);
    };
    const start = () => {
      awake = performance.now();
      if (!raf) raf = requestAnimationFrame(loop);
    };
    wake.current = start;
    start();
    const io = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting;
      if (seen) start();
    });
    io.observe(c);
    document.addEventListener('visibilitychange', start);
    // The flag's number needs the display face; draw again once it has arrived.
    void document.fonts?.ready.then(start);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      document.removeEventListener('visibilitychange', start);
    };
  }, [size, drawn, still.name, focus, wind.speedMph, wind.fromDeg, pin?.side, pin?.depth, label, ball, flightKey, holed?.key]);

  return (
    <div class={`scene ${cls}`} ref={box}>
      <div class="scene-art" aria-hidden="true">
        <img src={stillUrl(still)} alt="" decoding="async" style={{ objectPosition: `50% ${focus * 100}%` }} />
        {live && <canvas ref={liveCanvas} class={`scene-live${drawn ? ' on' : ''}`} />}
        <canvas ref={moving} />
      </div>
      {children}
    </div>
  );
}
