/**
 * Asks the worker for a picture of a hole and keeps the last few, so going back to one is instant. A phone that
 * can't draw one (no worker canvas, no graphics chip, too slow) is asked only once, then keeps the still picture.
 */
import type { Done, Job } from './worker';
import type { SceneSpec } from './world';

const KEEP = 6;
const cache = new Map<string, ImageBitmap>();
let worker: Worker | null = null;
let unavailable = typeof OffscreenCanvas === 'undefined';
let lastId = 0;
let waiting: { id: number; key: string; done: (picture: ImageBitmap) => void } | null = null;

const send = (job: Job) => worker?.postMessage(job);

function giveUp() {
  unavailable = true;
  waiting = null;
  worker?.terminate();
  worker = null;
}

function receive({ data: { id, picture } }: MessageEvent<Done>) {
  if (picture === 'never') return giveUp();
  if (picture === 'cancelled') return;
  if (waiting?.id !== id) return picture.close();
  const { key, done } = waiting;
  waiting = null;
  cache.set(key, picture);
  if (cache.size > KEEP) {
    const [oldest, old] = cache.entries().next().value!;
    cache.delete(oldest);
    old.close();
  }
  done(picture);
}

/** Calls `done` with the finished picture, if there is ever one. Returns a function that calls it off. */
export function renderScene(spec: SceneSpec, w: number, h: number, done: (picture: ImageBitmap) => void): () => void {
  const key = JSON.stringify([spec, w, h]);
  const hit = cache.get(key);
  if (hit) done(hit);
  if (hit || unavailable) return () => {};
  if (!worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = receive;
    worker.onerror = giveUp;
  }
  const id = ++lastId;
  waiting = { id, key, done };
  send({ id, scene: { spec, w, h } });
  return () => {
    if (waiting?.id !== id) return;
    waiting = null;
    send({ id: ++lastId });
  };
}
