/** The moving parts, painted over the still picture with Canvas 2D: flag, ball, its flight, grass and glints. */
import type { Wind } from '../../core/types';
import { ballAt, type Flight } from './flight';
import { greenY, lightFor, type SceneSpec } from './world';

type V3 = readonly [number, number, number];
export type Projector = (p: V3) => { x: number; y: number; scale: number };

export interface OverlayState {
  spec: SceneSpec;
  at: Projector;
  w: number;
  h: number;
  wind: Wind;
  pin: V3;
  /** Printed on the flag. */
  label?: string;
  ball: boolean;
  flight: Flight | null;
  /** 0–1 through the flight; 1 = landed. */
  flown: number;
  /** 0–1 after landing, as the trail quietens. */
  settled: number;
  /** 0–1 along the putt into the cup, or null when there is none. */
  putt: number | null;
  /** 0–1 after a hole under par drops. */
  ring: number | null;
  /** Seconds, for everything that sways. */
  time: number;
}

const FLAG = '#f6c544';
const FLAG_SHADE = '#c9861f';
const POLE = 4.7;

const rand = (n: number) => {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
};

export function paint(g: CanvasRenderingContext2D, o: OverlayState) {
  g.clearRect(0, 0, o.w, o.h);
  glints(g, o);
  if (o.flight) aimLine(g, o, o.flight);
  flag(g, o);
  if (o.ring !== null) ring(g, o, o.ring);
  if (o.putt !== null) putt(g, o, o.putt);
  // where the shot is played from; it stays put once the trail has shown the way
  if (o.ball) ballAtRest(g, o);
  if (o.flight) tracer(g, o, o.flight);
  if (o.ball) grass(g, o);
}

/** A few slow sparkles where the low sun catches the water. */
function glints(g: CanvasRenderingContext2D, { spec, at, time }: OverlayState) {
  const ponds: [number, number, number, number][] = [];
  if (spec.vista) ponds.push([-13.5, spec.d - 14, 5, 6]);
  if (spec.trouble[0]) ponds.push([-16.5, spec.d - 3, 5, 6.5]);
  if (spec.trouble[1]) ponds.push([16.5, spec.d - 3, 5, 6.5]);
  g.fillStyle = spec.look === 'day' ? '#ffffff' : '#ffdca6';
  ponds.forEach(([cx, cz, rx, rz], k) => {
    for (let i = 0; i < 16; i++) {
      const a = rand(i + k * 40) * 6.283;
      const r = Math.sqrt(rand(i + 70 + k * 40));
      const p = at([cx + Math.cos(a) * r * rx, spec.e - 0.75, cz + Math.sin(a) * r * rz]);
      const tw = Math.sin(time * (0.7 + rand(i + 9)) + i * 2.4);
      if (tw < 0.35) continue;
      g.globalAlpha = (tw - 0.35) * 0.8;
      const len = p.scale * 0.28 * tw;
      g.fillRect(p.x - len / 2, p.y, len, Math.max(0.8, p.scale * 0.035));
    }
  });
  g.globalAlpha = 1;
}

function flag(g: CanvasRenderingContext2D, { spec, at, wind, pin, label, time }: OverlayState) {
  const base = at(pin);
  const top = at([pin[0], pin[1] + POLE, pin[2]]);
  const k = base.scale;
  // cup
  g.fillStyle = 'rgba(8,16,10,.75)';
  g.beginPath();
  g.ellipse(base.x, base.y, Math.max(1.6, k * 0.2), Math.max(0.7, k * 0.07), 0, 0, 6.283);
  g.fill();
  // shadow, away from the sun
  const { sun } = lightFor(spec.look, spec.t);
  const reach = Math.min(4.2, POLE / Math.max(0.3, sun[1] * 2.2));
  const flat = Math.hypot(sun[0], sun[2]);
  const sx = pin[0] - (sun[0] / flat) * reach;
  const sz = pin[2] - (sun[2] / flat) * reach;
  const tip = at([sx, greenY(spec, sx, sz), sz]);
  g.strokeStyle = 'rgba(6,20,12,.34)';
  g.lineWidth = Math.max(1, k * 0.07);
  g.beginPath();
  g.moveTo(base.x, base.y);
  g.lineTo(tip.x, tip.y);
  g.stroke();
  // stick
  const wide = Math.max(1.5, k * 0.075);
  g.lineCap = 'round';
  g.lineWidth = wide;
  g.strokeStyle = '#f7f4ea';
  g.beginPath();
  g.moveTo(base.x, base.y);
  g.lineTo(top.x, top.y);
  g.stroke();
  g.strokeStyle = 'rgba(40,40,30,.4)';
  g.lineWidth = wide * 0.35;
  g.beginPath();
  g.moveTo(base.x + wide * 0.3, base.y);
  g.lineTo(top.x + wide * 0.3, top.y);
  g.stroke();

  // cloth: blows the way the wind blows, hangs when there is little
  const from = (wind.fromDeg * Math.PI) / 180;
  const across = -Math.sin(from);
  const calm = wind.speedMph < 1;
  const side = calm || Math.abs(across) < 0.15 ? 1 : Math.sign(across);
  const strength = Math.min(1, 0.3 + wind.speedMph / 18);
  const len = k * 2.35 * Math.max(0.5, calm ? 0.62 : Math.abs(across));
  const tall = k * 1.5;
  const sag = (1 - strength) * tall * 1.15;
  const speed = 2.2 + wind.speedMph * 0.28;
  const N = 14;
  const edge = (i: number, v: number) => {
    const u = i / N;
    const wave = Math.sin(u * 6.2 - time * speed) * u * tall * 0.11 * (0.5 + strength);
    return [top.x + side * u * len, top.y + v * tall * (1 - 0.1 * u) + sag * u * u + wave] as const;
  };
  for (let i = 0; i < N; i++) {
    const [ax, ay] = edge(i, 0);
    const [bx, by] = edge(i + 1, 0);
    const [cx, cy] = edge(i + 1, 1);
    const [dx, dy] = edge(i, 1);
    const fold = Math.cos((i / N) * 6.2 - time * speed) * 0.5 + 0.5;
    g.beginPath();
    g.moveTo(ax, ay);
    g.lineTo(bx + side * 0.6, by);
    g.lineTo(cx + side * 0.6, cy);
    g.lineTo(dx, dy);
    g.closePath();
    g.fillStyle = FLAG;
    g.fill();
    g.globalAlpha = fold * 0.42 * (0.25 + i / N);
    g.fillStyle = FLAG_SHADE;
    g.fill();
    g.globalAlpha = 1;
  }
  if (label && tall > 14) {
    const [mx, my] = edge(N / 2, 0.52);
    g.fillStyle = '#17261c';
    g.font = `800 ${Math.round(tall * 0.66)}px 'Hepta Slab', serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(label, mx, my, len * 0.86);
  }
}

function drawBall(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  const s = g.createRadialGradient(x - r * 0.35, y - r * 0.45, r * 0.1, x, y, r);
  s.addColorStop(0, '#ffffff');
  s.addColorStop(0.6, '#f1efe6');
  s.addColorStop(1, '#a9aa9c');
  g.fillStyle = s;
  g.beginPath();
  g.arc(x, y, r, 0, 6.283);
  g.fill();
}

function ballAtRest(g: CanvasRenderingContext2D, { spec, at }: OverlayState) {
  const teed = spec.lie === 0;
  const p = at([0, teed ? 0.4 : 0.16, 0]);
  const r = p.scale * 0.17;
  const { sun } = lightFor(spec.look, spec.t);
  const foot = at([0, 0, 0]);
  g.fillStyle = 'rgba(4,16,8,.42)';
  g.beginPath();
  g.ellipse(foot.x - Math.sign(sun[0]) * r * 1.1, foot.y + r * 0.1, r * 1.5, r * 0.45, 0, 0, 6.283);
  g.fill();
  if (teed) {
    g.strokeStyle = '#efe6cf';
    g.lineWidth = r * 0.45;
    g.beginPath();
    g.moveTo(p.x, p.y + r * 0.8);
    g.lineTo(foot.x, foot.y);
    g.stroke();
  }
  drawBall(g, p.x, p.y, r);
}

/** The line to start the ball on, laid on the ground. Only when it differs from the flag. */
function aimLine(g: CanvasRenderingContext2D, { spec, at, pin }: OverlayState, f: Flight) {
  if (Math.abs(f.aim) < 0.4) return;
  const x = pin[0] + f.aim;
  g.save();
  g.strokeStyle = 'rgba(255,255,255,.75)';
  g.lineWidth = 1.6;
  g.setLineDash([2, 6]);
  g.beginPath();
  for (let i = 2; i <= 20; i++) {
    const t = i / 20;
    const z = spec.d * t;
    const y = spec.e * Math.min(1, Math.max(0, (z - 5) / (spec.d - 14))) + 0.2;
    const p = at([x * t, y, z]);
    if (i === 2) g.moveTo(p.x, p.y);
    else g.lineTo(p.x, p.y);
  }
  g.stroke();
  g.restore();
}

/** The trail fades out of the ball's own spot and thins with distance; once it lands it hangs back so the scene reads. */
function tracer(g: CanvasRenderingContext2D, { spec, at, pin, flown, settled }: OverlayState, f: Flight) {
  if (flown <= 0) return;
  const N = 60;
  const head = Math.min(1, flown);
  g.lineCap = 'butt';
  let a = at(ballAt(f, spec, pin, 0));
  for (let i = 1; i <= N; i++) {
    const t = (i / N) * head;
    const b = at(ballAt(f, spec, pin, t));
    g.globalAlpha = Math.min(1, t * 5) * (1 - 0.45 * settled);
    g.strokeStyle = '#fff3d0';
    g.lineWidth = 1.4 + Math.min(1.6, a.scale * 0.035);
    g.beginPath();
    g.moveTo(a.x, a.y);
    // a hair past the join, so the pieces meet
    g.lineTo(b.x + (b.x - a.x) * 0.08, b.y + (b.y - a.y) * 0.08);
    g.stroke();
    a = b;
  }
  g.globalAlpha = 1;
  if (flown >= 1) {
    g.strokeStyle = '#fff3d0';
    g.lineWidth = 1.5;
    g.beginPath();
    g.ellipse(a.x, a.y, Math.max(6, a.scale * 0.85), Math.max(2.2, a.scale * 0.26), 0, 0, 6.283);
    g.stroke();
  }
  drawBall(g, a.x, a.y, Math.max(2.6, a.scale * 0.17));
}

function putt(g: CanvasRenderingContext2D, { spec, at, pin }: OverlayState, t: number) {
  if (t >= 1) return;
  const roll = 1 - (1 - t) ** 2.2;
  // a little break, straightening as it dies into the cup
  const x = pin[0] - 5.2 * (1 - roll) + Math.sin(roll * 3.14) * 0.7;
  const z = pin[2] - 3.4 * (1 - roll);
  const p = at([x, greenY(spec, x, z) + 0.15, z]);
  const drop = t > 0.94 ? (t - 0.94) / 0.06 : 0;
  const r = Math.max(2.4, p.scale * 0.15) * (1 - drop * 0.7);
  g.fillStyle = 'rgba(4,16,8,.35)';
  g.beginPath();
  g.ellipse(p.x - r * 0.6, p.y + r * 0.85, r * 1.2, r * 0.4, 0, 0, 6.283);
  g.fill();
  drawBall(g, p.x, p.y + drop * r, r);
}

function ring(g: CanvasRenderingContext2D, { at, pin }: OverlayState, t: number) {
  const p = at(pin);
  g.strokeStyle = FLAG;
  for (const lag of [0, 0.22]) {
    const u = (t - lag) / (1 - lag);
    if (u <= 0 || u >= 1) continue;
    g.globalAlpha = (1 - u) * 0.9;
    g.lineWidth = 2.5 * (1 - u) + 0.5;
    g.beginPath();
    g.ellipse(p.x, p.y, p.scale * (0.3 + u * 3.2), p.scale * (0.1 + u * 1.05), 0, 0, 6.283);
    g.stroke();
  }
  g.globalAlpha = 1;
}

/** Long grass between the golfer and the ball. */
function grass(g: CanvasRenderingContext2D, { spec, at, w, h, wind, time }: OverlayState) {
  const tall = spec.lie === 4 ? 1 : spec.lie === 3 ? 0.62 : spec.lie === 2 ? 0.26 : 0;
  if (!tall) return;
  const ball = at([0, 0, 0]);
  const lean = -Math.sin((wind.fromDeg * Math.PI) / 180) * Math.min(1, wind.speedMph / 20);
  const colours = spec.look === 'day' ? ['#3f6b22', '#578432', '#79993f', '#a39a4c'] : ['#1f3416', '#34501d', '#566425', '#8a7430'];
  const blade = (x: number, y: number, len: number, i: number) => {
    const sway = lean * len * 0.45 + Math.sin(time * (1 + wind.speedMph * 0.06) + i * 0.7) * len * 0.07;
    const tipX = x + (rand(i + 5) - 0.5) * len * 0.7 + sway;
    g.strokeStyle = colours[Math.floor(rand(i + 11) * colours.length)];
    g.lineWidth = 1 + rand(i + 23) * 1.5;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + (tipX - x) * 0.25, y - len * 0.65, tipX, y - len);
    g.stroke();
  };
  g.lineCap = 'round';
  // around the ball, so it sits down in it
  for (let i = 0; i < 34; i++) blade(ball.x + (rand(i + 300) - 0.5) * 46, ball.y + 4 + rand(i + 340) * 7, (7 + rand(i + 380) * 9) * (0.5 + tall), i + 300);
  // and along the near edge, out of the camera's way
  const n = Math.round(w / 3.4);
  for (let i = 0; i < n; i++) blade((i + rand(i)) * 3.4, h + 4, (12 + rand(i + 50) * 34) * tall, i);
}
