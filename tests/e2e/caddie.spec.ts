import { expect, test, type Page } from '@playwright/test';

/** Seed the profile once per test (so reloads keep what the app saved). Skips the welcome screen. */
async function seed(page: Page, patch: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  await page.addInitScript(
    ([p, x]) => {
      if (!sessionStorage.getItem('__seeded')) {
        localStorage.setItem('caddaie.profile', JSON.stringify(p));
        for (const [k, v] of Object.entries(x)) localStorage.setItem(k, JSON.stringify(v));
        sessionStorage.setItem('__seeded', '1');
      }
    },
    [{ onboarded: true, ...patch }, extra] as const,
  );
}

const distance = (page: Page) => page.getByRole('textbox', { name: /Distance to target/ });

/** Wind, slope, lie, stance, air and the green live in the Conditions card, collapsed until needed. */
async function openConditions(page: Page) {
  const toggle = page.getByTestId('conditions-toggle');
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

test.describe('first load', () => {
  test('explains HitWhat in one screen, then remembers', async ({ page }) => {
    await page.goto('./');
    await expect(page).toHaveTitle(/HitWhat/);
    await expect(page.getByTestId('welcome')).toContainText('What do I hit here?');
    for (const t of ['Keep score', 'Get the club', 'Measure the distance', 'Check your swing', 'Track your handicap']) {
      await expect(page.getByTestId('welcome')).toContainText(t);
    }
    await page.getByTestId('welcome-start').click();
    await expect(page.getByTestId('start-round')).toBeVisible();
    for (const t of ['Round', 'Caddie', 'Stats', 'Swing', 'Handicap']) await expect(page.getByRole('navigation', { name: 'Main' })).toContainText(t);
    await page.reload();
    await expect(page.getByTestId('welcome')).toHaveCount(0);
  });

  test('"just need a club" goes straight to the caddie', async ({ page }) => {
    await page.goto('./');
    await page.getByTestId('welcome-caddie').click();
    await expect(page.getByTestId('recommendation')).toContainText('How far to the target?');
    await expect(page.getByTestId('club')).toHaveCount(0);
  });

  test('has PWA and iOS metadata', async ({ page, request }) => {
    await page.goto('./');
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', './manifest.webmanifest');
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
    await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute('content', 'yes');
    const manifest = await (await request.get('manifest.webmanifest')).json();
    expect(manifest.short_name).toBe('HitWhat');
    expect(manifest.name).toContain('HitWhat');
    await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute('content', 'HitWhat');
    expect(manifest.display).toBe('standalone');
    for (const icon of manifest.icons) expect((await request.get(icon.src)).ok()).toBe(true);
    // The swing model ships with the app (no third-party CDN at runtime).
    expect((await request.get('models/pose_landmarker_lite.task')).ok()).toBe(true);
    expect((await request.get('mediapipe/vision_wasm_internal.wasm')).ok()).toBe(true);
  });
});

test.describe('caddie', () => {
  test.beforeEach(async ({ page }) => {
    await seed(page);
    await page.goto('./#caddie');
  });

  test('distance → club, plays-like and reasoning', async ({ page }) => {
    await distance(page).fill('152');
    await expect(page.getByTestId('club')).toHaveText('7 Iron');
    await expect(page.getByTestId('swing')).toHaveText('Full swing');
    await expect(page.getByTestId('plays-like')).toContainText('152');
  });

  test('wind and elevation change the club, and the math adds up on screen', async ({ page }) => {
    await distance(page).fill('150');
    await openConditions(page);
    await page.getByRole('radio', { name: 'Into your face' }).click();
    await page.getByRole('radiogroup', { name: 'Quick wind speed' }).getByRole('radio', { name: '10' }).click();
    await page.getByRole('button', { name: 'Increase Elevation change' }).click();
    await page.getByText('The math').click();
    await expect(page.getByTestId('math')).toContainText('10 mph into');
    await expect(page.getByTestId('math')).toContainText('5 ft uphill');
    const total = Number((await page.getByTestId('plays-like').innerText()).match(/\d+/)![0]);
    expect(total).toBe(167);
    await expect(page.getByTestId('club')).not.toHaveText('7 Iron');
  });

  test('steppers work without typing', async ({ page }) => {
    await page.getByRole('button', { name: 'Plus 5' }).click();
    await expect(distance(page)).toHaveValue('155');
    await page.getByRole('button', { name: 'Minus 1' }).click();
    await expect(distance(page)).toHaveValue('154');
    await expect(page.getByTestId('club')).toBeVisible();
  });

  test('trouble changes strategy and the safest miss', async ({ page }) => {
    await distance(page).fill('154');
    await expect(page.getByTestId('club')).toHaveText('7 Iron');
    await openConditions(page);
    await page.getByRole('button', { name: 'Short', exact: true }).click();
    await expect(page.getByTestId('club')).toHaveText('6 Iron');
    await page.getByRole('button', { name: 'Left', exact: true }).click();
    await expect(page.getByTestId('aim')).toContainText('R');
    await expect(page.getByTestId('safe-miss')).toHaveText('Safest miss: long and right.');
  });

  test('pin position gives one clear aim', async ({ page }) => {
    await distance(page).fill('154');
    await openConditions(page);
    await page.getByRole('radio', { name: 'Pin back-left' }).click();
    await expect(page.getByTestId('local-take')).toContainText('Favor the middle. Pin is back-left.');
    await expect(page.getByTestId('safe-miss')).toHaveText('Safest miss: short and right.');
  });

  test('invalid distance explains itself instead of guessing', async ({ page }) => {
    await distance(page).fill('900');
    await expect(page.getByTestId('recommendation')).toContainText('between 1 and 700');
    await expect(page.getByTestId('club')).toHaveCount(0);
    await distance(page).fill('');
    await expect(page.getByTestId('recommendation')).toContainText('How far to the target?');
  });

  test('new shot keeps conditions but clears the shot', async ({ page }) => {
    await distance(page).fill('140');
    await openConditions(page);
    await page.getByRole('radiogroup', { name: 'Quick wind speed' }).getByRole('radio', { name: '10' }).click();
    await page.getByRole('radio', { name: 'Rough', exact: true }).click();
    await page.getByTestId('new-shot').click();
    await expect(distance(page)).toHaveValue('');
    await expect(page.getByRole('radio', { name: 'Fairway' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('group', { name: 'Wind speed' })).toContainText('10 mph');
  });
});

test.describe('bag, settings and persistence', () => {
  test('editing a carry changes the recommendation and persists across reloads', async ({ page }) => {
    await seed(page);
    await page.goto('./#caddie');
    await distance(page).fill('158');
    await expect(page.getByTestId('club')).toHaveText('6 Iron');
    await page.getByTestId('open-settings').click();
    await page.getByLabel('7 Iron carry in yds').fill('158');
    await page.getByTestId('sheet-done').click();
    await expect(page.getByTestId('club')).toHaveText('7 Iron');
    await page.reload();
    await expect(distance(page)).toHaveValue('158');
    await expect(page.getByTestId('club')).toHaveText('7 Iron');
  });

  test('measured shots build a club profile and feed the caddie', async ({ page }) => {
    await seed(page);
    await page.goto('./#caddie');
    await page.getByTestId('open-settings').click();
    await page.getByRole('button', { name: '7 Iron details' }).click();
    const box = page.getByTestId('club-7i');
    for (const d of ['160', '161', '159', '160', '160']) {
      await box.getByRole('textbox', { name: /Add a measured 7 Iron shot/ }).fill(d);
      await box.getByRole('button', { name: 'Add shot' }).click();
    }
    await expect(box).toContainText('160 yds');
    await expect(box).toContainText('Medium');
    await page.getByTestId('sheet-done').click();
    await distance(page).fill('160');
    await expect(page.getByTestId('club')).toHaveText('7 Iron');
    await expect(page.getByTestId('local-take')).toContainText('Using your recent 7-iron average of 160 (5 shots).');
  });

  test('metric units', async ({ page }) => {
    await seed(page);
    await page.goto('./#caddie');
    await page.getByTestId('open-settings').click();
    await page.getByRole('radio', { name: /Meters/ }).click();
    await page.getByTestId('sheet-done').click();
    await page.getByRole('textbox', { name: /Distance to target in m/ }).fill('139');
    await expect(page.getByTestId('club')).toHaveText('7 Iron');
    await expect(page.getByTestId('plays-like')).toContainText('m');
  });

  test('removing every club asks for clubs instead of breaking', async ({ page }) => {
    await seed(page);
    await page.goto('./#caddie');
    await page.getByTestId('open-settings').click();
    // .all() doesn't wait, so make sure the bag has rendered before collecting checkboxes.
    const boxes = page.getByTestId('bag').getByRole('checkbox');
    await expect(boxes).toHaveCount(14);
    for (const box of await boxes.all()) await box.uncheck();
    for (const box of await boxes.all()) await expect(box).not.toBeChecked();
    await page.getByTestId('sheet-done').click();
    await distance(page).fill('150');
    await expect(page.getByTestId('recommendation')).toContainText('Add at least one club');
  });

  test('corrupt storage falls back to defaults', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('caddaie.profile', '{broken');
      localStorage.setItem('caddaie.situation', '"nope"');
      localStorage.setItem('caddaie.rounds', '[{"id":7}]');
    });
    await page.goto('./');
    await page.getByTestId('welcome-caddie').click();
    await distance(page).fill('152');
    await expect(page.getByTestId('club')).toHaveText('7 Iron');
  });

  test('theme and privacy', async ({ page }) => {
    await seed(page);
    await page.goto('./');
    await page.getByTestId('open-settings').click();
    await page.getByRole('radio', { name: 'Sun (light)' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByTestId('privacy')).toContainText('never uploaded');
  });

  test('backup exports everything as a file', async ({ page }) => {
    const session = { id: 'p1', drill: 'short-putts', at: Date.UTC(2026, 9, 1), attempts: [{ target: 3, clubId: null, outcome: 'made', carry: null }], shotIds: [] };
    await seed(page, {}, { 'caddaie.practice': [session] });
    await page.goto('./');
    await page.getByTestId('open-settings').click();
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-backup').click()]);
    const text = await (await download.createReadStream()).toArray();
    const json = JSON.parse(Buffer.concat(text).toString());
    expect(json.format).toBe('hitwhat-backup');
    expect(download.suggestedFilename()).toMatch(/^hitwhat-backup-/);
    expect(json.profile.clubs.length).toBeGreaterThan(5);
    expect(json.golf.practice).toEqual([session]);
  });
});

test.describe('round', () => {
  test('play 18 holes in a few taps each, with feedback, then a summary', async ({ page, isMobile }) => {
    await seed(page);
    await page.goto('./');
    await page.getByTestId('start-round').click();
    await page.getByTestId('course-name').fill('Pine Valley Muni');
    await page.getByTestId('tee-rating').fill('70.0');
    await page.getByLabel('Slope rating').fill('113');
    await page.getByTestId('start-round-go').click();
    await expect(page.getByTestId('hole-number')).toHaveText('Hole 1');

    // Hole 1: bogey with a three-putt and a miss right.
    const strokes = page.getByRole('radiogroup', { name: 'Strokes' });
    const putts = page.getByRole('radiogroup', { name: 'Putts' });
    await expect(page.getByTestId('save-hole')).toBeDisabled();
    await strokes.getByRole('radio', { name: '5' }).click();
    await putts.getByRole('radio', { name: '3' }).click();
    await page.getByRole('radio', { name: 'Right →' }).click();
    await page.getByTestId('save-hole').click();
    await expect(page.getByTestId('hole-number')).toHaveText('Hole 2');
    await expect(page.getByTestId('hole-feedback')).toContainText('Hole 1: Bogey');
    await expect(page.getByTestId('hole-feedback')).toContainText('+1 through 1');
    // With feedback showing, the next score is still in reach without scrolling.
    if (isMobile) {
      const buttons = (await strokes.boundingBox())!;
      const bar = (await page.getByTestId('save-hole').boundingBox())!;
      expect(buttons.y + buttons.height).toBeLessThanOrEqual(bar.y);
    }

    // The round survives a reload mid-round (offline-safe, saved on every tap).
    await page.reload();
    await expect(page.getByTestId('hole-number')).toHaveText('Hole 2');
    await expect(page.getByTestId('running-score')).toContainText('+1');

    // Pars on the rest: one tap for the score, one for putts.
    for (let h = 2; h <= 18; h++) {
      await strokes.getByRole('radio', { name: '4' }).click();
      await putts.getByRole('radio', { name: '2' }).click();
      await page.getByTestId('save-hole').click();
    }
    await expect(page.getByTestId('round-summary')).toBeVisible();
    await expect(page.getByTestId('summary-score')).toHaveText('73');
    await expect(page.getByTestId('summary-putts')).toContainText('37');
    await expect(page.getByTestId('summary-takeaway')).not.toBeEmpty();
    await expect(page.getByTestId('round-summary')).toContainText('Score differential 3.0');
    await page.getByTestId('summary-done').click();
    await expect(page.getByTestId('round-list')).toContainText('Pine Valley Muni');

    // Stats now has something real to say.
    await page.getByTestId('tab-stats').click();
    await expect(page.getByTestId('stat-avg')).toContainText('73.0');
    await expect(page.getByTestId('game-now')).toContainText('Putting');
  });

  test('caddie shows a hole plan during a round', async ({ page }) => {
    await seed(page);
    await page.goto('./');
    await page.getByTestId('start-round').click();
    await page.getByTestId('course-name').fill('Short Course');
    await page.getByRole('button', { name: /Add yardage/ }).click();
    await page.getByLabel('Hole 1 yards').fill('400');
    await page.getByTestId('start-round-go').click();
    await page.getByTestId('ask-caddie').click();
    await expect(page.getByTestId('hole-plan')).toContainText('Hole 1 · Par 4 · 400 yds');
    await expect(page.getByTestId('hole-plan')).toContainText('Off the tee: Driver');
    await expect(page.getByTestId('round-pill')).toContainText('Hole 1');
  });

  test('GPS shot tracking measures a shot', async ({ page, context }) => {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: 40, longitude: -105, accuracy: 4 });
    await seed(page);
    await page.goto('./#caddie');
    await page.getByTestId('open-settings').click();
    await page.getByTestId('sheet-done').click();
    await page.getByTestId('tab-round').click();
    await page.getByTestId('start-round').click();
    await page.getByTestId('course-name').fill('GPS Links');
    await page.getByTestId('start-round-go').click();
    await page.getByText('Club, shots & notes').click();
    await page.getByLabel('Club for this shot').selectOption('7i');
    await page.getByTestId('mark-shot').click();
    await expect(page.getByTestId('tracker-msg')).toContainText('Marked');
    // Walk 150 yards north.
    await context.setGeolocation({ latitude: 40 + (150 * 0.9144) / 111195, longitude: -105, accuracy: 4 });
    await page.getByTestId('mark-finish').click();
    await expect(page.getByTestId('tracker-msg')).toContainText('7 Iron: 150 yds');
  });
});

test.describe('handicap', () => {
  test('from "no handicap" to an estimate, kept apart from the official index', async ({ page }) => {
    await seed(page);
    await page.goto('./#handicap');
    await expect(page.getByTestId('hcp-missing')).toContainText('No handicap yet');
    for (const score of ['90', '88', '94']) {
      await page.getByTestId('hcp-add').click();
      await page.getByTestId('score-course').fill('Muni');
      await page.getByLabel('Total score').fill(score);
      await page.getByTestId('score-rating').fill('71.0');
      await page.getByLabel('Slope rating').fill('125');
      await page.getByTestId('save-score').click();
    }
    // Differentials (113/125) × (score − 71): 17.2, 15.4, 20.8 → best (15.4) − 2.0
    await expect(page.getByTestId('hcp-number')).toHaveText('13.4');
    await expect(page.getByTestId('hcp-estimate')).toContainText('Not an official Handicap Index');
    await expect(page.getByTestId('diff-list')).toContainText('15.4');
    await expect(page.getByTestId('hcp-official')).toContainText('Not entered');
    await page.getByTestId('edit-official').click();
    await page.getByTestId('official-input').fill('12.4');
    await page.getByTestId('official-save').click();
    await expect(page.getByTestId('hcp-official')).toContainText('12.4');
    await expect(page.getByTestId('hcp-number')).toHaveText('13.4');
  });

  test('scores without rating and slope are explained, not silently dropped', async ({ page }) => {
    await seed(page);
    await page.goto('./#handicap');
    await page.getByTestId('hcp-add').click();
    await page.getByTestId('score-course').fill('Mystery CC');
    await page.getByLabel('Total score').fill('95');
    await page.getByTestId('save-score').click();
    await expect(page.getByText('Not counted yet')).toBeVisible();
    await expect(page.getByText(/needs course rating and slope/)).toBeVisible();
  });
});

const OVERPASS = 'https://overpass-api.de/api/interpreter';
const LAT = 40;
const LON = -105;
/** A 30-yard-deep green centred 150 yards north of the golfer, tagged as hole 1. */
function greenJson() {
  const yd = (n: number) => (n * 0.9144) / 111195;
  const dx = (n: number) => (n * 0.9144) / (111195 * Math.cos((LAT * Math.PI) / 180));
  const box = [
    [135, -10],
    [135, 10],
    [165, 10],
    [165, -10],
    [135, -10],
  ].map(([n, e]) => ({ lat: LAT + yd(n), lon: LON + dx(e) }));
  return {
    elements: [
      { type: 'way', id: 1, tags: { golf: 'green' }, geometry: box },
      { type: 'way', id: 2, tags: { golf: 'hole', ref: '1', par: '4' }, geometry: [{ lat: LAT, lon: LON }, { lat: LAT + yd(150), lon: LON }] },
    ],
  };
}

test.describe('rangefinder', () => {
  test('GPS + mapped green gives front / middle / back, and hands it to the caddie', async ({ page, context }) => {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: LAT, longitude: LON, accuracy: 5 });
    await page.route(OVERPASS, (r) => r.fulfill({ json: greenJson() }));
    await page.route('https://api.open-meteo.com/v1/elevation**', (r) => r.fulfill({ json: { elevation: [1600, 1603] } }));
    await seed(page);
    await page.goto('./#caddie');
    await page.getByTestId('open-rangefinder').click();
    await expect(page.getByTestId('rf-yards')).toContainText('150');
    await expect(page.getByTestId('rf-panel')).toContainText('Front 135');
    await expect(page.getByTestId('rf-panel')).toContainText('Back 165');
    await expect(page.getByTestId('rf-panel')).toContainText('±5 yds');
    await expect(page.getByTestId('rf-panel')).toContainText('+10 ft');
    await page.getByTestId('rf-use').click();
    await expect(distance(page)).toHaveValue('150');
    await expect(page.getByTestId('green-chips')).toContainText('Front 135');
    await page.getByTestId('green-chips').getByRole('button', { name: /Back/ }).click();
    await expect(distance(page)).toHaveValue('165');
  });

  test('no map data: honest message and a way forward', async ({ page, context }) => {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: LAT, longitude: LON, accuracy: 5 });
    await page.route(OVERPASS, (r) => r.fulfill({ json: { elements: [] } }));
    await seed(page);
    await page.goto('./#caddie');
    await page.getByTestId('open-rangefinder').click();
    await expect(page.getByTestId('rf-no-targets')).toContainText('No mapped greens near you');
    await page.getByTestId('rf-help').click();
    await expect(page.getByTestId('rf-help-panel')).toContainText('LiDAR');
    await expect(page.getByTestId('rf-help-panel')).toContainText('No laser');
  });

  test('location denied is explained', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'geolocation', {
        value: { watchPosition: (_ok: unknown, err: (e: unknown) => void) => (err({ code: 1 }), 1), clearWatch: () => {}, getCurrentPosition: (_o: unknown, err: (e: unknown) => void) => err({ code: 1 }) },
      });
    });
    await seed(page);
    await page.goto('./#caddie');
    await page.getByTestId('open-rangefinder').click();
    await expect(page.getByTestId('rf-panel')).toContainText('Location is off');
    await page.getByTestId('rf-manual').click();
    await expect(page.getByTestId('rangefinder')).toHaveCount(0);
    await expect(distance(page)).toBeFocused();
  });
});

test.describe('swing', () => {
  test('setup guide for each angle, with privacy stated', async ({ page }) => {
    await seed(page);
    await page.goto('./#swing');
    await expect(page.getByText('Videos and analysis stay on this phone')).toBeVisible();
    await page.getByTestId('angle-dtl').click();
    await expect(page.getByTestId('swing-capture')).toContainText('behind you, on a line from your hands toward the target');
    await page.getByRole('button', { name: 'Close' }).click();
    await page.getByTestId('angle-face-on').click();
    await expect(page.getByTestId('swing-capture')).toContainText('facing your chest');
  });

  test('analysis runs on-device and says honestly when there is no swing to measure', async ({ page }) => {
    test.setTimeout(120_000);
    await seed(page);
    await page.goto('./#swing');
    await page.getByTestId('swing-from-library').click();
    await page.getByTestId('swing-file').setInputFiles('tests/e2e/fixtures/standing.webm');
    await expect(page.getByTestId('review-video')).toBeVisible();
    await page.getByTestId('analyze-swing').click();
    // A person standing still: the model finds the golfer, but there's no swing to measure.
    await expect(page.getByTestId('swing-error')).toContainText('full swing', { timeout: 100_000 });
  });
});

test.describe('live conditions', () => {
  test('GPS denied keeps the manual path', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'geolocation', {
        value: { getCurrentPosition: (_ok: unknown, err: (e: unknown) => void) => err({ code: 1 }) },
      });
    });
    await seed(page);
    await page.goto('./#caddie');
    await openConditions(page);
    await page.getByTestId('live-weather').click();
    await expect(page.getByTestId('live-error')).toContainText('Location is off');
    await distance(page).fill('150');
    await expect(page.getByTestId('club')).toBeVisible();
  });

  test('live weather fills wind, then aiming direction places it', async ({ page, context }) => {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: 39.74, longitude: -104.99 });
    await page.route('https://api.open-meteo.com/**', (route) =>
      route.fulfill({ json: { elevation: 1609, current: { temperature_2m: 60, wind_speed_10m: 12, wind_direction_10m: 0, wind_gusts_10m: 14 } } }),
    );
    await seed(page);
    await page.goto('./#caddie');
    await distance(page).fill('150');
    await openConditions(page);
    await page.getByTestId('live-weather').click();
    await expect(page.getByTestId('live-ok')).toContainText('12 mph');
    await page.getByRole('radiogroup', { name: 'Direction you are hitting' }).getByRole('radio', { name: 'N', exact: true }).click();
    await expect(page.getByRole('radio', { name: 'Into your face' })).toHaveAttribute('aria-checked', 'true');
    await page.getByText('The math').click();
    await expect(page.getByTestId('math')).toContainText('12 mph into');
    await expect(page.getByTestId('math')).toContainText('altitude');
  });
});

test.describe('offline', () => {
  test('scoring and the caddie work offline after the first visit', async ({ page, context }) => {
    await seed(page);
    await page.goto('./');
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await context.setOffline(true);
    await page.reload();
    await page.getByTestId('start-round').click();
    await page.getByTestId('course-name').fill('No Signal GC');
    await page.getByTestId('start-round-go').click();
    await page.getByRole('radiogroup', { name: 'Strokes' }).getByRole('radio', { name: '4' }).click();
    await page.getByTestId('save-hole').click();
    await expect(page.getByTestId('hole-number')).toHaveText('Hole 2');
    await page.getByTestId('tab-caddie').click();
    await distance(page).fill('152');
    await expect(page.getByTestId('club')).toHaveText('7 Iron');
    await context.setOffline(false);
  });
});

test.describe('distances and practice', () => {
  test('a range session fills the ladder and the caddie switches to the real number', async ({ page }) => {
    await seed(page);
    await page.goto('./#practice');
    // No rounds yet, but the bag and a practice plan still show.
    await expect(page.getByTestId('ladder-9i')).toContainText('Typed');
    await expect(page.getByTestId('practice-plan')).toContainText('Measure your 8 Iron, 9 Iron and 7 Iron');
    await page.getByTestId('open-practice').click();
    await page.getByRole('radio', { name: '9i', exact: true }).click();
    const carry = page.getByRole('textbox', { name: /Carry in/ });
    for (const d of ['134', '136', '135', '133']) {
      await carry.fill(d);
      await carry.press('Enter');
    }
    await page.getByRole('radio', { name: 'Mishit' }).click();
    await carry.fill('90');
    await page.getByTestId('log-range-shot').click();
    await expect(page.getByTestId('range-club-status')).toContainText('4 of 5 full shots');
    await page.getByRole('radio', { name: 'Good full swing' }).click();
    await carry.fill('137');
    await page.getByTestId('log-range-shot').click();
    await expect(page.getByTestId('range-club-status')).toContainText('your average is 135 yds from 5 shots');
    // Undo is one tap.
    await page.getByRole('button', { name: 'Remove 9 Iron 90 yds mishit' }).click();
    await expect(page.getByTestId('range-log')).toContainText('5 shots · avg 135 yds');
    await page.getByTestId('sheet-done').click();
    await expect(page.getByTestId('ladder-9i')).toContainText('5 shots');
    await expect(page.getByTestId('ladder-9i')).toContainText('135');
    await page.getByTestId('tab-caddie').click();
    await distance(page).fill('135');
    await expect(page.getByTestId('club')).toHaveText('9 Iron');
    await expect(page.getByTestId('local-take')).toContainText('Using your recent 9-iron average of 135 (5 shots).');
  });

  test('gaps in the bag are called out with a range job', async ({ page }) => {
    await seed(page);
    await page.goto('./#round');
    await page.getByTestId('open-settings').click();
    await page.getByRole('checkbox', { name: 'Gap Wedge' }).uncheck();
    await page.getByTestId('sheet-done').click();
    await page.getByTestId('tab-stats').click();
    await page.getByTestId('view-practice').click();
    await expect(page.getByTestId('ladder-gap')).toHaveText('28 yds gap, no full swing for this');
    await expect(page.getByTestId('practice-plan')).toContainText('Fill the 28 yds gap');
  });
});

const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5];
/** Bogey golf with three three-putts a round: enough putting data to personalise. */
const threePuttRounds = (n: number) =>
  Array.from({ length: n }, (_, k) => ({
    id: `r${k}`,
    source: 'app',
    status: 'complete',
    date: Date.UTC(2026, 8, 1 + k * 5),
    courseId: null,
    courseName: 'Pebble Creek',
    tee: { name: 'Blue', rating: 71.4, slope: 128, par: PARS, yardage: PARS.map(() => null), strokeIndex: PARS.map(() => null) },
    holeCount: 18,
    startHole: 0,
    holes: PARS.map((p, i) => ({ strokes: p + 1, putts: i < 3 ? 3 : 2, fairway: null, gir: null, penalties: 0, teeClub: null, note: '' })),
    manualScore: null,
    current: 17,
  }));

test.describe('caddie layout', () => {
  test('the answer is above the fold and conditions are summarised, then editable', async ({ page, isMobile }) => {
    await seed(page);
    await page.goto('./#caddie');
    await distance(page).fill('152');
    await expect(page.getByTestId('club')).toHaveText('7 Iron');
    if (isMobile) {
      const box = (await page.getByTestId('club').boundingBox())!;
      const tabbar = (await page.locator('.tabbar').boundingBox())!;
      expect(box.y + box.height).toBeLessThan(tabbar.y);
    }
    // Collapsed by default, with every condition readable.
    await expect(page.getByTestId('conditions-toggle')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('radiogroup', { name: 'Lie' })).toHaveCount(0);
    await expect(page.getByTestId('cond-wind-chip')).toContainText('Calm');
    await expect(page.getByTestId('cond-lie-chip')).toContainText('Fairway');
    await expect(page.getByTestId('adjustments')).toHaveCount(0);
    // A chip opens the editor at its section.
    await page.getByTestId('cond-lie-chip').click();
    await page.getByRole('radio', { name: 'Rough', exact: true }).click();
    await page.getByRole('radio', { name: 'Uphill lie' }).click();
    await page.getByRole('radiogroup', { name: 'Quick wind speed' }).getByRole('radio', { name: '10' }).click();
    await page.getByTestId('conditions-toggle').click();
    // Anything that changes the shot stays visible: highlighted chips, the plays-like breakdown and the cautions.
    await expect(page.getByTestId('cond-lie-chip')).toContainText('Rough · Uphill lie');
    await expect(page.getByTestId('cond-lie-chip')).toHaveClass(/set/);
    await expect(page.getByTestId('cond-wind-chip')).toContainText('10 mph into');
    await expect(page.getByTestId('adjustments')).toContainText('Wind +');
    await expect(page.getByTestId('adjustments')).toContainText('Lie +');
    await expect(page.getByTestId('cautions')).toContainText('Rough');
    // The chips add up to the plays-like number, the same arithmetic as The math.
    const adds = (await page.getByTestId('adjustments').innerText()).match(/[+−]\d+/g)!.map((x) => Number(x.replace('−', '-')));
    const plays = Number((await page.getByTestId('plays-like').innerText()).match(/\d+/)![0]);
    expect(152 + adds.reduce((a, b) => a + b, 0)).toBe(plays);
    await page.getByText('The math').click();
    await expect(page.getByTestId('math')).toContainText(`${plays}`);
  });

  test('metric units carry through the conditions summary', async ({ page }) => {
    await seed(page, { units: { distance: 'm', wind: 'kmh', temperature: 'C', height: 'm' } });
    await page.goto('./#caddie');
    await distance(page).fill('140');
    await openConditions(page);
    await page.getByRole('radiogroup', { name: 'Quick wind speed' }).getByRole('radio', { name: '20' }).click();
    await page.getByRole('button', { name: 'Increase Elevation change' }).click();
    await expect(page.getByTestId('cond-wind-chip')).toContainText('20 km/h');
    await expect(page.getByTestId('cond-elevation-chip')).toContainText('Up 2 m');
  });
});

test.describe('short-game practice', () => {
  test('without data, drills are offered as starters and say so', async ({ page }) => {
    await seed(page);
    await page.goto('./#practice');
    await expect(page.getByTestId('drill-lag-putting')).toContainText('Starter drill');
    await expect(page.getByTestId('drill-lag-putting')).toContainText('Not based on your data yet');
    await expect(page.getByTestId('drill-short-putts')).toContainText('Starter drill');
    // Typed wedge numbers are a fact about the data, so that one is personal.
    await expect(page.getByTestId('drill-wedge-calibration')).toContainText('For you');
    await expect(page.getByTestId('practice-history')).toContainText('Finished drills are saved here');
    await expect(page.getByTestId('tab-stats')).toHaveAttribute('aria-current', 'page');
  });

  test('a putting weakness leads to a drill, a logged session, and a comparison next time', async ({ page }) => {
    await seed(page, {}, { 'caddaie.rounds': threePuttRounds(4) });
    await page.goto('./#stats');
    await expect(page.getByTestId('opportunity')).toContainText('Three-putts');
    await page.getByTestId('practice-this').click();
    await expect(page.getByTestId('drill')).toContainText('Lag putting');
    await expect(page.getByTestId('drill')).toContainText('3.0 three-putts per round from 4 rounds');
    await page.getByTestId('drill-start').click();
    await expect(page.getByTestId('drill-target')).toHaveText('20 ft');
    for (const o of ['in', 'short', 'in', 'in', 'long', 'short', 'in', 'short']) await page.getByTestId(`out-${o}`).click();
    await expect(page.getByTestId('drill-count')).toHaveText('Attempt 9 of 9');
    await page.getByTestId('drill-undo').click();
    await expect(page.getByTestId('drill-count')).toHaveText('Attempt 8 of 9');
    await page.getByTestId('out-short').click();
    await page.getByTestId('out-in').click();
    await expect(page.getByTestId('drill-summary')).toContainText('5/9');
    await expect(page.getByTestId('drill-summary')).toContainText('Most misses were short');
    await expect(page.getByTestId('drill-progress')).toContainText('Save it to compare');
    await page.getByTestId('drill-save').click();
    await expect(page.getByTestId('drill-saved')).toContainText('Saved to your practice log');
    await page.getByTestId('drill-close').click();

    // Saved across a reload, then compared with the next session.
    await page.reload();
    await page.goto('./#practice');
    await expect(page.getByTestId('drill-lag-putting')).toContainText('Last: 56% · 1 session');
    await page.getByRole('button', { name: 'Start Lag putting' }).click();
    await expect(page.getByTestId('drill-history')).toContainText('1 session');
    await page.getByTestId('drill-start').click();
    for (let i = 0; i < 9; i++) await page.getByTestId(i < 8 ? 'out-in' : 'out-short').click();
    await page.getByTestId('drill-save').click();
    await expect(page.getByTestId('drill-progress')).toHaveText('Better than your previous session (56% → 89%).');
    await page.getByTestId('drill-close').click();
    await expect(page.getByTestId('practice-history')).toContainText('89%');

    // Deleting is two taps and only removes that session.
    await page.getByRole('button', { name: /Delete Lag putting session/ }).first().click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByTestId('drill-lag-putting')).toContainText('1 session');
  });

  test('leaving mid-drill asks before throwing the attempts away', async ({ page }) => {
    await seed(page);
    await page.goto('./#practice');
    await page.getByRole('button', { name: 'Start Short-putt circle' }).click();
    await page.getByTestId('drill-start').click();
    await page.getByTestId('out-made').click();
    await page.getByTestId('drill-close').click();
    await expect(page.getByRole('alertdialog', { name: 'Leave the drill?' })).toContainText('logged 1 of 12');
    await page.getByRole('button', { name: 'Keep going' }).click();
    await expect(page.getByTestId('drill-count')).toHaveText('Attempt 2 of 12');
    await page.getByTestId('drill-close').click();
    await page.getByTestId('drill-discard').click();
    await expect(page.getByTestId('drill')).toHaveCount(0);
    await expect(page.getByTestId('practice-history')).toContainText('Finished drills are saved here');
  });

  test('the wedge carry check feeds your club distances', async ({ page }) => {
    await seed(page);
    await page.goto('./#practice');
    await page.getByRole('button', { name: 'Start Wedge carry check' }).click();
    await page.getByTestId('drill-start').click();
    const carry = page.getByRole('textbox', { name: /Carry in/ });
    for (const base of [120, 106, 92, 76]) for (const d of [-1, 0, 1, 0, 0]) {
      await carry.fill(String(base + d));
      await carry.press('Enter');
    }
    await expect(page.getByTestId('drill-summary')).toContainText('Sand Wedge');
    await page.getByTestId('drill-save').click();
    await expect(page.getByTestId('drill-saved')).toContainText('club distances (20 shots)');
    await page.getByTestId('drill-close').click();
    await expect(page.getByTestId('ladder-sw')).toContainText('5 shots');
    await expect(page.getByTestId('ladder-sw')).toContainText('92');
    await expect(page.getByTestId('drill-wedge-calibration')).toContainText('All your wedges are measured');
    await page.getByTestId('tab-caddie').click();
    await distance(page).fill('92');
    await expect(page.getByTestId('club')).toHaveText('Sand Wedge');
    await expect(page.getByTestId('local-take')).toContainText('Using your recent sand wedge average of 92 (5 shots).');
  });
});

test.describe('mobile layout', () => {
  test('every tab: no horizontal scroll and big touch targets', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'mobile only');
    await seed(page);
    await page.goto('./');
    for (const tab of ['round', 'caddie', 'stats', 'swing', 'handicap']) {
      await page.getByTestId(`tab-${tab}`).click();
      await expect(page.getByTestId(`tab-${tab}`)).toHaveAttribute('aria-current', 'page');
      if (tab === 'caddie') {
        await distance(page).fill('150');
        await openConditions(page);
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, tab).toBeLessThanOrEqual(0);
      const small = await page.$$eval('button, a.tab', (els) =>
        els
          .filter((e) => (e as HTMLElement).offsetParent !== null)
          .map((e) => ({ t: e.textContent?.trim() || e.getAttribute('aria-label'), r: e.getBoundingClientRect() }))
          .filter(({ r }) => r.height < 40 || r.width < 40)
          .map(({ t, r }) => `${t} ${Math.round(r.width)}x${Math.round(r.height)}`),
      );
      expect(small, tab).toEqual([]);
    }
    await page.getByTestId('tab-stats').click();
    await page.getByTestId('view-practice').click();
    await expect(page.getByTestId('practice')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 'practice').toBeLessThanOrEqual(0);
  });
});

test.describe('keeping your data safe', () => {
  test('a drill is on the phone the moment the screen says it is saved', async ({ page }) => {
    await seed(page);
    await page.goto('./#practice');
    await page.getByRole('button', { name: 'Start Lag putting' }).click();
    await page.getByTestId('drill-start').click();
    for (let i = 0; i < 9; i++) await page.getByTestId('out-in').click();
    // Read storage in the same instant "Saved" reaches the screen: closing the app then must not lose it.
    const stored = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          new MutationObserver((_, mo) => {
            if (!document.querySelector('[data-testid=drill-saved]')) return;
            mo.disconnect();
            resolve(JSON.parse(localStorage.getItem('caddaie.practice') ?? '[]').length);
          }).observe(document.body, { childList: true, subtree: true });
          document.querySelector<HTMLButtonElement>('[data-testid=drill-save]')!.click();
        }),
    );
    expect(stored).toBe(1);
  });

  test('reminds you to back up finished rounds, saves a file, then goes quiet', async ({ page }) => {
    await seed(page, {}, { 'caddaie.rounds': threePuttRounds(2) });
    await page.goto('./');
    const card = page.getByTestId('backup-reminder');
    await expect(card).toContainText('Your 2 rounds live only in this browser');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('backup-now').click()]);
    expect(download.suggestedFilename()).toMatch(/^hitwhat-backup-\d{4}-\d{2}-\d{2}\.json$/);
    const json = JSON.parse(Buffer.concat(await (await download.createReadStream()).toArray()).toString());
    expect(json.golf.rounds).toHaveLength(2);
    await expect(card).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId('backup-reminder')).toHaveCount(0);
    await page.getByTestId('open-settings').click();
    await expect(page.getByTestId('backup-status')).toContainText('Last backup');
    await expect(page.getByTestId('backup-status')).toContainText('nothing new since');
  });

  test('"Later" hides the reminder', async ({ page }) => {
    await seed(page, {}, { 'caddaie.rounds': threePuttRounds(1) });
    await page.goto('./');
    await page.getByTestId('backup-later').click();
    await expect(page.getByTestId('backup-reminder')).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId('backup-reminder')).toHaveCount(0);
  });

  test('no reminder before there is a round to lose', async ({ page }) => {
    await seed(page);
    await page.goto('./');
    await expect(page.getByTestId('start-round')).toBeVisible();
    await expect(page.getByTestId('backup-reminder')).toHaveCount(0);
  });

  test('keeps the screen on during a round, and lets you turn that off', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __locks: { held: number; requests: number } };
      w.__locks = { held: 0, requests: 0 };
      Object.defineProperty(navigator, 'wakeLock', {
        configurable: true,
        value: {
          request: async () => {
            w.__locks.requests++;
            w.__locks.held++;
            let released = false;
            return {
              get released() {
                return released;
              },
              release: async () => {
                if (!released) w.__locks.held--;
                released = true;
              },
            };
          },
        },
      });
    });
    await seed(page);
    await page.goto('./');
    const locks = () => page.evaluate(() => (window as unknown as { __locks: { held: number } }).__locks.held);
    expect(await locks()).toBe(0);
    await page.getByTestId('start-round').click();
    await page.getByTestId('course-name').fill('Short Course');
    await page.getByTestId('start-round-go').click();
    await expect.poll(locks).toBe(1);
    await page.getByTestId('open-settings').click();
    await page.getByTestId('keep-awake').uncheck();
    await expect.poll(locks).toBe(0);
  });

  test('says how visits are counted', async ({ page }) => {
    await seed(page);
    await page.goto('./');
    await page.getByTestId('open-settings').click();
    await expect(page.getByTestId('privacy')).toContainText('HaveAnApp Pulse');
    await expect(page.getByTestId('privacy')).toContainText('No cookies');
  });
});
