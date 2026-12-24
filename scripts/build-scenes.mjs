// Bakes the still course pictures in src/ui/scenes from the same shader the Caddie draws live, so the home
// screen and the hole headers cost the phone nothing. Slow without a GPU (a minute or two per picture).
// Usage: npm run scenes [name ...]   (CHROMIUM_PATH=/path/to/chrome to use a browser Playwright didn't install)
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const out = new URL('../src/ui/scenes/', import.meta.url);
mkdirSync(out, { recursive: true });
const only = process.argv.slice(2);

const server = await createServer({ server: { port: 5199, hmr: false, watch: null }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
await page.goto('http://localhost:5199/manifest.webmanifest');
const names = await page.evaluate(async () => (await import('/src/ui/scene/stills.ts')).STILLS.map((s) => s.name));
for (const name of names.filter((n) => !only.length || only.includes(n))) {
  const url = await page.evaluate(async (n) => {
    const { STILLS } = await import('/src/ui/scene/stills.ts');
    const { drawScene } = await import('/src/ui/scene/draw.ts');
    const { spec, w, h } = STILLS.find((s) => s.name === n);
    // Drawn larger than it ships, then scaled down: that is the anti-aliasing.
    const big = await drawScene(spec, Math.round(w * 1.4), Math.round(h * 1.4), { baking: true });
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(big, 0, 0, w, h);
    return c.toDataURL('image/webp', 0.86);
  }, name);
  const bytes = Buffer.from(url.split(',')[1], 'base64');
  writeFileSync(new URL(`${name}.webp`, out), bytes);
  console.log(name, `${Math.round(bytes.length / 1024)} KB`);
}
await browser.close();
await server.close();
