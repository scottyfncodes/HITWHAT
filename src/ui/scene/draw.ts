/**
 * Draws a scene once with WebGL. It goes in strips with a breath between them, so the screen can use the
 * graphics chip too. Runs in a worker (`worker.ts`); the still pictures are baked with the same code.
 */
import { FRAG, VERT } from './shader';
import { camera, lightFor, type SceneSpec } from './world';

interface Gl {
  gl: WebGLRenderingContext;
  canvas: OffscreenCanvas;
  at: (name: string) => WebGLUniformLocation | null;
}

interface Options {
  cancelled?: () => boolean;
  /** Draw however long it takes, on whatever draws it. For baking stills, never on a phone. */
  baking?: boolean;
}

const STRIPS = 10;
/** Side of the trial square, and the longest a whole picture may take going by it. */
const TRIAL_PX = 24;
const MAX_PICTURE_MS = 1600;
/** WebGL without a graphics chip: compiling this scene alone would hold the page up for seconds. */
const NO_CHIP = /swiftshader|llvmpipe|softpipe|software|basic render/i;

let shared: Promise<Gl | null> | null = null;

const breath = () => new Promise<void>((r) => setTimeout(r, 8));

async function setup(baking: boolean): Promise<Gl | null> {
  const canvas = new OffscreenCanvas(TRIAL_PX, TRIAL_PX);
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: true, failIfMajorPerformanceCaveat: !baking });
  if (!gl) return null;
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  if (!baking && info && NO_CHIP.test(String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)))) return null;
  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const program = gl.createProgram()!;
  gl.attachShader(program, compile(gl.VERTEX_SHADER, VERT));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(program);
  // Where the browser can compile in the background, let it, rather than stall on the first question.
  const background = gl.getExtension('KHR_parallel_shader_compile');
  if (background) while (!gl.isContextLost() && !gl.getProgramParameter(program, background.COMPLETION_STATUS_KHR)) await breath();
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(p);
  gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  gl.enable(gl.SCISSOR_TEST);
  // iOS can drop the context in the background; a new one is made the next time a picture is needed.
  canvas.addEventListener('webglcontextlost', () => (shared = null));
  return { gl, canvas, at: (n) => gl.getUniformLocation(program, n) };
}

/** Milliseconds to draw one rectangle of the picture, waiting until it really is drawn. */
function drawRect(gl: WebGLRenderingContext, x: number, y: number, w: number, h: number): number {
  const t0 = performance.now();
  gl.scissor(x, y, w, h);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  return performance.now() - t0;
}

function setUniforms({ gl, at }: Gl, s: SceneSpec, w: number, h: number) {
  const light = lightFor(s.look, s.t);
  const { pitch, cy } = camera(s, w, h);
  const one = (n: string, v: number) => gl.uniform1f(at(n), v);
  const three = (n: string, v: readonly number[]) => gl.uniform3fv(at(n), [...v]);
  gl.uniform2f(at('uRes'), w, h);
  gl.uniform4fv(at('uTrouble'), s.trouble.map(Number));
  one('uPitch', pitch);
  one('uFocal', s.focal);
  one('uCy', cy);
  one('uD', s.d);
  one('uE', s.e);
  one('uVista', Number(s.vista));
  one('uLie', s.lie);
  one('uHaze', light.haze);
  one('uExp', light.exposure);
  three('uCam', s.cam);
  three('uSun', light.sun);
  three('uSunCol', light.sunCol);
  three('uSkyTop', light.skyTop);
  three('uSkyLow', light.skyLow);
  three('uGlow', light.glow);
  three('uAmb', light.amb);
}

let tried = false;

/** The finished picture, `cancelled`, or `never` when this phone can't draw it quickly enough to be worth it. */
export async function drawScene(s: SceneSpec, w: number, h: number, { cancelled = () => false, baking = false }: Options = {}): Promise<ImageBitmap | 'cancelled' | 'never'> {
  const mine = (shared ??= setup(baking));
  const ready = await mine;
  if (!ready) return 'never';
  const stop = () => cancelled() || shared !== mine;
  if (stop()) return 'cancelled';
  const { gl, canvas } = ready;
  canvas.width = w;
  canvas.height = h;
  gl.viewport(0, 0, w, h);
  setUniforms(ready, s, w, h);
  if (!tried && !baking) {
    // Mid-frame, where trees and shadows make it dear. The first draw also warms up the driver, so time the second.
    const x = Math.floor((w - TRIAL_PX) / 2);
    const y = Math.floor((h - TRIAL_PX) / 2);
    drawRect(gl, x, y, TRIAL_PX, TRIAL_PX);
    const ms = drawRect(gl, x, y, TRIAL_PX, TRIAL_PX);
    // Even a fast phone needs a millisecond or two just to answer; that part doesn't grow with the picture.
    if (((ms - 2) * w * h) / TRIAL_PX ** 2 > MAX_PICTURE_MS) return 'never';
    tried = true;
  }
  for (let i = 0; i < STRIPS; i++) {
    await breath();
    if (stop()) return 'cancelled';
    const y = Math.floor((h * i) / STRIPS);
    drawRect(gl, 0, y, w, Math.floor((h * (i + 1)) / STRIPS) - y);
  }
  return canvas.transferToImageBitmap();
}
