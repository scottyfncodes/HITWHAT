/** Draws scenes away from the page, so taps and scrolling never wait for one. */
import { drawScene } from './draw';
import type { SceneSpec } from './world';

export interface Job {
  id: number;
  /** Left out to just stop the drawing in progress. */
  scene?: { spec: SceneSpec; w: number; h: number };
}
export interface Done {
  id: number;
  picture: ImageBitmap | 'cancelled' | 'never';
}

const scope = self as unknown as { onmessage: (e: MessageEvent<Job>) => void; postMessage: (m: Done, transfer: Transferable[]) => void };
let latest = 0;

// Only the newest hole is worth drawing; asking for another drops the one in progress.
scope.onmessage = async ({ data: { id, scene } }) => {
  latest = id;
  if (!scene) return;
  const picture = await drawScene(scene.spec, scene.w, scene.h, { cancelled: () => latest !== id }).catch(() => 'never' as const);
  scope.postMessage({ id, picture }, typeof picture === 'string' ? [] : [picture]);
};
