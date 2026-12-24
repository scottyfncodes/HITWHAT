/** The pre-drawn course pictures in src/ui/scenes (made by scripts/build-scenes.mjs from the same shader). */
import { defaultSituation } from '../../state/profile';
import { greenSpec, shotSpec, vistaSpec, type Look, type SceneSpec } from './world';

export interface Still {
  name: string;
  spec: SceneSpec;
  w: number;
  h: number;
}

const LOOKS: Look[] = ['day', 'dusk'];

export const homeStill = (look: Look): Still => ({ name: `home-${look}`, spec: vistaSpec(look), w: 860, h: 1160 });

/** The light moves on through the round: 0 = the first holes, 2 = the last few. */
export const greenStill = (look: Look, step: 0 | 1 | 2): Still => ({ name: `green-${look}-${step}`, spec: greenSpec(look, step / 2), w: 860, h: 740 });

/** Stands in on the Caddie wherever the live picture can't be drawn. */
export const shotStill = (look: Look): Still => ({ name: `shot-${look}`, spec: shotSpec({ ...defaultSituation(), distance: 150 }, look), w: 800, h: 790 });

export const STILLS: Still[] = LOOKS.flatMap((l) => [homeStill(l), greenStill(l, 0), greenStill(l, 1), greenStill(l, 2), shotStill(l)]);

const FILES = import.meta.glob<string>('../scenes/*.webp', { eager: true, query: '?url', import: 'default' });

export const stillUrl = (s: Still) => FILES[`../scenes/${s.name}.webp`];
