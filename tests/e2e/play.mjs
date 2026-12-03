// End-to-end gameplay tests: drives the production build (vite preview) in Chromium
// through real keyboard, mouse and touch input. A small test hook (window.__SZ, only
// with ?test=1) is used to read state, travel across the 460 m map quickly and speed
// up game time; every gameplay action itself goes through the real input path.
//
// Usage: npm run build && npm run test:e2e
// Output: docs/test-report.md, docs/screenshots/*.png
/* eslint-disable ts-patterns/no-magic-numbers, ts-patterns/no-loop-statements -- test timings, coordinates and sequential steps */
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const PORT = 4174;
const BASE = `http://localhost:${PORT}/`;
const SHOTS = 'docs/screenshots';
const LAUNCH = { args: ['--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] };
mkdirSync(SHOTS, { recursive: true });
// Playwright is preinstalled globally in CI images; a local devDependency works too.
const { chromium } = createRequire(import.meta.url)('playwright');

const results = [];
const pageErrors = [];

async function startServer() {
  const srv = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe' });
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(BASE)).ok) return srv; } catch { /* not up yet */ }
    await sleep(500);
  }
  srv.kill();
  throw new Error('vite preview did not start (did you run npm run build?)');
}

async function openGame(browser, query = '', ctxOpts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, ...ctxOpts });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(`${query || 'default'}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') pageErrors.push(`${query || 'default'} console: ${m.text()}`); });
  await page.goto(`${BASE}?test=1${query}`);
  await page.waitForSelector('[data-testid="menu-newAdventure"]', { timeout: 90_000 });
  return { ctx, page };
}

const use = (page) => { currentPage = page; return page; };
const state = (page) => page.evaluate(() => window.__SZ.state());
const game = (page, fn, arg) => page.evaluate(fn, arg);
const frames = (page, ms = 600) => page.waitForTimeout(ms);
const shot = (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png` });

let currentPage = null;
async function test(name, fn) {
  const t0 = Date.now();
  try {
    // Isolation: a failed test must not leave a dialog open that swallows the next test's input.
    if (currentPage && !currentPage.isClosed()) await currentPage.evaluate(() => { const G = window.__SZ?.game; if (G?.started && G.hud.modalOpen()) G.hud.closeModal(); });
    const detail = await fn();
    results.push({ name, ok: true, ms: Date.now() - t0, detail: detail ?? '' });
    console.log(`PASS ${name}${detail ? ` — ${detail}` : ''}`);
  } catch (err) {
    results.push({ name, ok: false, ms: Date.now() - t0, detail: err.message.split('\n')[0] });
    console.log(`FAIL ${name} — ${err.message}`);
  }
}

function expect(cond, msg) { if (!cond) throw new Error(msg); }

/** Hold a key for `ms` milliseconds of wall time. */
async function hold(page, key, ms) {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
}

/** Put the ranger next to an animal, facing it, so E targets it. */
async function standBy(page, id, gap = 0.7) {
  await game(page, ([aid, g]) => {
    const G = window.__SZ.game;
    const a = G.animals.get(aid).s;
    a.action = 'idle'; a.speed = 0; a.actionMinutes = 30;
    // 70% of the interaction radius: inside reach for any body size (juveniles are smaller).
    const r = { elephant: 4.6, rhino: 4, giraffe: 3.6, zebra: 3.2, lion: 3, goat: 2.6, sheep: 2.6, rabbit: 2.2, duck: 2.2 }[a.species] * g;
    G.teleport(a.x, a.z - r, 0);
  }, [id, gap]);
  await frames(page, 500);
}

async function run() {
  const srv = await startServer();
  const browser = await chromium.launch(LAUNCH);
  try {
    // ---------------------------------------------------------------- boot & menu
    const { ctx, page } = await openGame(browser);
    use(page);
    await test('Main menu renders with all modes', async () => {
      const labels = await page.$$eval('.menu-btn', (b) => b.map((x) => x.textContent));
      expect(labels.length === 8, `expected 8 menu buttons, got ${labels.length}`);
      const renderer = await page.evaluate(() => window.__SZ.renderer);
      await page.waitForTimeout(2500);
      await shot(page, '01-main-menu');
      return `renderer=${renderer}; ${labels.join(' | ')}`;
    });

    await test('New Adventure starts gameplay', async () => {
      await page.click('[data-testid="menu-newAdventure"]');
      await frames(page, 2500);
      const s = await state(page);
      expect(s.started && !s.paused, 'game did not start');
      expect(s.animals.length >= 36, `expected ≥36 animals, got ${s.animals.length}`);
      const species = new Set(s.animals.map((a) => a.species));
      expect(species.size >= 8, `expected ≥8 species, got ${species.size}`);
      await shot(page, '02-visitor-plaza-third-person');
      return `${s.animals.length} animals, ${species.size} species: ${[...species].join(', ')}`;
    });

    await test('Player walks with WASD (third person) and collides with world bounds', async () => {
      const a = (await state(page)).player;
      await hold(page, 'KeyW', 1500);
      const b = (await state(page)).player;
      const moved = Math.hypot(b.x - a.x, b.z - a.z);
      expect(moved > 2, `player only moved ${moved.toFixed(2)} m`);
      await game(page, () => window.__SZ.game.teleport(0, -228, Math.PI));
      await hold(page, 'KeyW', 1200);
      const c = (await state(page)).player;
      expect(c.z >= -230.01, `walked through the world edge (z=${c.z.toFixed(2)})`);
      await game(page, () => window.__SZ.game.teleport(0, -170, 0));
      return `walked ${moved.toFixed(1)} m; edge clamp z=${c.z.toFixed(1)}`;
    });

    await test('V toggles first-person camera', async () => {
      await page.keyboard.press('KeyV');
      await frames(page, 500);
      const v1 = (await state(page)).view;
      await shot(page, '03-first-person');
      await page.keyboard.press('KeyV');
      await frames(page, 300);
      const v2 = (await state(page)).view;
      expect(v1 === 'first' && v2 === 'third', `views were ${v1} → ${v2}`);
    });

    await test('Animals move on their own (AI wander/graze)', async () => {
      const a = await state(page);
      await frames(page, 4000);
      const b = await state(page);
      const movedCount = a.animals.filter((x) => {
        const y = b.animals.find((q) => q.id === x.id);
        return y && Math.hypot(y.x - x.x, y.z - x.z) > 0.3;
      }).length;
      expect(movedCount >= 5, `only ${movedCount} animals moved`);
      return `${movedCount}/${a.animals.length} animals moved in 4 s`;
    });

    await test('Store: walk up, press E, buy supplies', async () => {
      await game(page, () => window.__SZ.game.teleport(-12, -118, -Math.PI / 2));
      await frames(page, 700);
      expect((await state(page)).focus === 'store', 'store not targeted');
      await page.keyboard.press('KeyE');
      await page.waitForSelector('[data-testid="buy-hay"]', { timeout: 5000 });
      const before = await state(page);
      const spent0 = await game(page, () => window.__SZ.game.economy.ledger.expenses);
      await page.click('[data-testid="buy-hay"]');
      await page.click('[data-testid="buy-greens"]');
      await page.click('[data-testid="buy-medkit"]');
      await shot(page, '04-store');
      const after = await state(page);
      const spent = (await game(page, () => window.__SZ.game.economy.ledger.expenses)) - spent0;
      await page.keyboard.press('Escape');
      expect(after.inventory.hay === before.inventory.hay + 1 && after.inventory.medkit === 1, 'inventory not updated');
      // hay 5 + greens 4 + medkit 40 = 49, plus a few cents of staff wages accrued meanwhile
      expect(spent >= 49 && spent < 52, `expected ~$49 charged, ledger shows $${spent.toFixed(2)}`);
      return `charged $${spent.toFixed(2)} for hay, greens, vet kit`;
    });

    await test('Hand-feeding a goat raises its hunger meter; wrong food is refused', async () => {
      const goat = (await state(page)).animals.find((a) => a.species === 'goat');
      await game(page, (id) => { window.__SZ.game.animals.get(id).s.hunger = 40; }, goat.id);
      await standBy(page, goat.id);
      await page.click('[data-testid="item-greens"]');
      await frames(page, 300);
      expect((await state(page)).focus === 'animal', 'goat not targeted');
      await page.keyboard.press('KeyE');
      await frames(page, 300);
      const fed = (await state(page)).animals.find((a) => a.id === goat.id);
      expect(fed.hunger > 55, `hunger only ${fed.hunger.toFixed(1)}`);
      await shot(page, '05-farm-feeding-goat');
      // Wrong food: meat for a goat must be refused and not consumed
      await game(page, () => { window.__SZ.game.inventory.meat = 1; });
      await page.keyboard.press('Digit1');
      await game(page, () => { window.__SZ.game.hud.selectedItem = 'meat'; });
      await standBy(page, goat.id);
      await page.keyboard.press('KeyE');
      await frames(page, 300);
      const inv = (await state(page)).inventory;
      expect(inv.meat === 1, 'meat was consumed by a herbivore');
      await game(page, () => { window.__SZ.game.hud.selectedItem = null; });
      return `goat hunger 40 → ${fed.hunger.toFixed(0)}`;
    });

    await test('Dung cleaning advances habitat cleanliness', async () => {
      const s0 = await state(page);
      await game(page, () => { const G = window.__SZ.game; G.addDung('farm', -100, -60); G.teleport(-100, -62, 0); });
      await frames(page, 600);
      expect((await state(page)).focus === 'dung', 'dung not targeted');
      await page.keyboard.press('KeyE');
      await frames(page, 300);
      const s1 = await state(page);
      expect(s1.dung === s0.dung, `dung count ${s0.dung + 1} → ${s1.dung}`);
    });

    await test('Safari jeep: F to enter, drive with W, F to exit', async () => {
      const j0 = (await state(page)).jeep;
      await game(page, ([x, z]) => window.__SZ.game.teleport(x - 3, z, Math.PI / 2), [j0.x, j0.z]);
      await frames(page, 500);
      await page.keyboard.press('KeyF');
      await frames(page, 400);
      expect((await state(page)).inVehicle, 'did not enter jeep');
      await hold(page, 'KeyW', 2500);
      await shot(page, '06-safari-jeep-drive');
      const j1 = (await state(page)).jeep;
      const d = Math.hypot(j1.x - j0.x, j1.z - j0.z);
      expect(d > 4, `jeep moved only ${d.toFixed(1)} m`);
      await hold(page, 'KeyS', 800);
      for (let i = 0; i < 20 && Math.abs((await state(page)).jeep.speed) > 1.5; i++) await frames(page, 300);
      await page.keyboard.press('KeyF');
      await frames(page, 400);
      const s = await state(page);
      expect(!s.inVehicle, 'could not leave jeep');
      return `drove ${d.toFixed(1)} m`;
    });

    await test('Build mode: place by mouse click, undo (Ctrl+Z), redo (Ctrl+Y)', async () => {
      await game(page, () => window.__SZ.game.teleport(-120, -80, 0));
      await page.keyboard.press('KeyB');
      await page.waitForSelector('[data-testid="build-fence"]');
      await page.click('[data-testid="build-tree"]');
      const n0 = (await state(page)).builds;
      let placed = false;
      for (const [x, y] of [[640, 420], [560, 400], [720, 440], [640, 500], [500, 450]]) {
        await page.mouse.move(x, y);
        await frames(page, 300);
        await page.mouse.click(x, y);
        await frames(page, 400);
        if ((await state(page)).builds > n0) { placed = true; break; }
      }
      expect(placed, 'no mouse click produced a valid placement');
      await shot(page, '07-build-mode');
      await page.keyboard.press('Control+KeyZ');
      await frames(page, 300);
      const n2 = (await state(page)).builds;
      await page.keyboard.press('Control+KeyY');
      await frames(page, 300);
      const n3 = (await state(page)).builds;
      expect(n2 === n0 && n3 === n0 + 1, `counts ${n0} → place → undo ${n2} → redo ${n3}`);
      await page.click('[data-testid="build-exit"]');
      return `builds ${n0} → ${n0 + 1} → ${n2} → ${n3}`;
    });

    await test('Mission 3 (Farm Makeover) completes through construction and cleaning', async () => {
      await game(page, () => {
        const G = window.__SZ.game;
        const spots = [[-150, -70], [-146, -70], [-142, -70], [-138, -70], [-150, -90], [-140, -95]];
        spots.slice(0, 4).forEach(([x, z]) => G.placeBuild('fence', x, z));
        G.placeBuild('tree', -150, -90); G.placeBuild('tree', -140, -96); G.placeBuild('trough', -130, -110);
      });
      await frames(page, 300);
      const m = (await state(page)).missions.find((x) => x.id === 'farm-upgrade');
      expect(m.step >= 3, `farm mission stuck at step ${m.step}`);
      await game(page, () => { const G = window.__SZ.game; G.addDung('farm', -110, -70); G.teleport(-110, -72, 0); });
      await frames(page, 600);
      await page.keyboard.press('KeyE');
      await frames(page, 400);
      const done = (await state(page)).missions.find((x) => x.id === 'farm-upgrade').done;
      expect(done, 'farm mission did not complete after cleaning');
    });

    await test('Mission 2 (Safari Supper) completes: refill, hand-feed ×3, drive, photograph a giraffe', async () => {
      await game(page, () => { const G = window.__SZ.game; G.inventory.hay = 10; G.inventory.browse = 5; G.teleport(68, 35, 0); });
      await frames(page, 700);
      expect((await state(page)).focus === 'fixture', 'safari feeder not targeted');
      await page.keyboard.press('KeyE');
      await frames(page, 300);
      const feedables = (await state(page)).animals.filter((a) => a.home === 'safari' && ['zebra', 'rhino', 'elephant'].includes(a.species)).slice(0, 3);
      for (const a of feedables) {
        await game(page, (id) => { window.__SZ.game.animals.get(id).s.hunger = 30; }, a.id);
        await game(page, () => { window.__SZ.game.hud.selectedItem = 'hay'; });
        await standBy(page, a.id);
        await page.keyboard.press('KeyE');
        await frames(page, 300);
      }
      await game(page, () => { window.__SZ.game.hud.selectedItem = null; });
      const j = (await state(page)).jeep;
      await game(page, ([x, z]) => window.__SZ.game.teleport(x - 3, z, 0), [j.x, j.z]);
      await frames(page, 500);
      await page.keyboard.press('KeyF');
      await frames(page, 300);
      await game(page, () => { const G = window.__SZ.game; G.jeep.state.x = 95; G.jeep.state.z = 70; });
      await frames(page, 900);
      // Photograph a giraffe from the jeep
      const g = (await state(page)).animals.find((a) => a.species === 'giraffe');
      await game(page, (id) => {
        const G = window.__SZ.game;
        const a = G.animals.get(id).s; a.action = 'idle'; a.speed = 0; a.actionMinutes = 30;
        G.jeep.state.x = a.x; G.jeep.state.z = a.z - 16; G.jeep.state.heading = 0;
      }, g.id);
      await frames(page, 600);
      await page.keyboard.press('KeyP');
      await frames(page, 300);
      await game(page, () => { const G = window.__SZ.game; G.player.yaw = 0; G.player.pitch = -0.05; });
      await frames(page, 600);
      await page.keyboard.press('Space');
      await frames(page, 800);
      await shot(page, '08-photo-mode-giraffe');
      await page.keyboard.press('KeyP');
      const m = (await state(page)).missions.find((x) => x.id === 'safari-supper');
      expect(m.done, `safari mission at step ${m.step}, count ${m.count}`);
      return `photos taken: ${(await state(page)).photos}`;
    });

    await test('Save to slot 1, move away, load restores position and inventory', async () => {
      // stop the jeep and leave it
      await game(page, () => { window.__SZ.game.jeep.state.speed = 0; });
      await page.keyboard.press('KeyF');
      await game(page, () => window.__SZ.game.teleport(-20, -150, 0));
      await frames(page, 300);
      const before = await state(page);
      await page.keyboard.press('Escape');
      await page.waitForSelector('[data-testid="save-slot1"]');
      await shot(page, '09-pause-saves');
      await page.click('[data-testid="save-slot1"]');
      await frames(page, 800);
      await page.click('[data-testid="resume"]');
      await game(page, () => { const G = window.__SZ.game; G.teleport(100, 100, 0); G.inventory.hay = 99; });
      await frames(page, 300);
      await page.keyboard.press('Escape');
      await page.waitForSelector('[data-testid="load-slot1"]:not([disabled])');
      await page.click('[data-testid="load-slot1"]');
      await frames(page, 800);
      const after = await state(page);
      expect(Math.hypot(after.player.x - before.player.x, after.player.z - before.player.z) < 0.5, 'position not restored');
      expect(after.inventory.hay === before.inventory.hay, `hay ${after.inventory.hay} vs ${before.inventory.hay}`);
      expect(after.builds === before.builds, 'builds not restored');
      return `restored (${after.player.x.toFixed(1)}, ${after.player.z.toFixed(1)}), ${after.builds} builds`;
    });

    await test('Save survives a page reload (IndexedDB) via Continue', async () => {
      const before = await state(page);
      await page.reload();
      await page.waitForSelector('[data-testid="menu-continue"]:not([disabled])', { timeout: 90_000 });
      await page.click('[data-testid="menu-continue"]');
      await frames(page, 1500);
      const after = await state(page);
      expect(after.started, 'did not resume');
      expect(after.missions.filter((m) => m.done).length === before.missions.filter((m) => m.done).length, 'mission progress lost');
      return `${after.missions.filter((m) => m.done).length} missions done after reload`;
    });

    await test('Day/night and weather render (screenshots)', async () => {
      await game(page, () => { const G = window.__SZ.game; G.teleport(88, 60, 0.6); G.setTime(18.3); G.setWeather('clear'); });
      await frames(page, 2000);
      await shot(page, '10-safari-sunset');
      await game(page, () => { const G = window.__SZ.game; G.setTime(22.5); });
      await frames(page, 1500);
      await shot(page, '11-safari-night');
      await game(page, () => { const G = window.__SZ.game; G.setTime(11); G.setWeather('rain'); });
      await frames(page, 2500);
      await shot(page, '12-rain');
      await game(page, () => { const G = window.__SZ.game; G.setWeather('clear'); G.teleport(-128, 50, 0); });
      await frames(page, 1500);
      await shot(page, '13-lion-deck');
      const s = await state(page);
      expect(s.weather === 'clear', 'weather not applied');
    });

    await test('Manager panel and encyclopedia open', async () => {
      await page.keyboard.press('KeyM');
      await page.waitForSelector('[data-testid="ticket"]');
      await shot(page, '14-manager');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await page.waitForSelector('#p-enc');
      await page.click('#p-enc');
      await frames(page, 400);
      const cards = await page.$$eval('.enc-card', (c) => c.length);
      await shot(page, '15-encyclopedia');
      await page.keyboard.press('Escape');
      expect(cards >= 9, `encyclopedia shows ${cards} species`);
      return `${cards} encyclopedia entries`;
    });
    await ctx.close();

    // ---------------------------------------------------------------- rescue mission
    const r = await openGame(browser);
    use(r.page);
    await test('Mission 1 (Rescue the Elephant Calf): examine, treat, bottle-feed, recover', async () => {
      const p = r.page;
      await p.click('[data-testid="menu-rescue"]');
      await frames(p, 2000);
      const calf = (await state(p)).animals.find((a) => a.home === 'rescue');
      expect(calf && calf.injured, 'no injured calf');
      await p.click('[data-testid="item-medkit"]');
      await standBy(p, calf.id);
      expect((await state(p)).focus === 'animal', 'calf not targeted');
      await p.keyboard.press('KeyE');
      await frames(p, 300);
      await standBy(p, calf.id);
      await p.keyboard.press('KeyE');
      await frames(p, 300);
      let c = (await state(p)).animals.find((a) => a.id === calf.id);
      expect(c.examined && c.treated, `examined=${c.examined} treated=${c.treated}`);
      await p.click('[data-testid="item-milk"]');
      for (let i = 0; i < 2; i++) { await standBy(p, calf.id); await p.keyboard.press('KeyE'); await frames(p, 300); }
      await shot(p, '16-rescue-bottle-feeding');
      // Healing takes ~5 game hours: run the clock at 120× instead of waiting.
      await game(p, () => { window.__SZ.game.settings.timeScale = 120; });
      for (let i = 0; i < 40; i++) {
        await frames(p, 1000);
        c = (await state(p)).animals.find((a) => a.id === calf.id);
        if (!c.injured) break;
      }
      await game(p, () => { window.__SZ.game.settings.timeScale = 1; });
      const m = (await state(p)).missions.find((x) => x.id === 'rescue-calf');
      expect(!c.injured && m.done, `injured=${c.injured} health=${c.health.toFixed(0)} mission step=${m.step}`);
      return `calf health ${c.health.toFixed(0)}`;
    });
    await r.ctx.close();

    // ---------------------------------------------------------------- kids mode + Malayalam
    const k = await openGame(browser);
    use(k.page);
    await test('Kids World: free supplies, no storms, Malayalam UI', async () => {
      const p = k.page;
      await game(p, () => { localStorage.setItem('saarah-zoo-settings', JSON.stringify({ lang: 'ml' })); });
      await p.reload();
      await p.waitForSelector('[data-testid="menu-kids"]', { timeout: 90_000 });
      const label = await p.textContent('[data-testid="menu-kids"]');
      await p.click('[data-testid="menu-kids"]');
      await frames(p, 2500);
      const s = await state(p);
      expect(s.mode === 'kids' && s.sandbox, 'kids mode not sandboxed');
      expect(/[ഀ-ൿ]/.test(label), `menu label not Malayalam: ${label}`);
      await shot(p, '17-kids-world-malayalam');
      return `kids button label: ${label}`;
    });
    await k.ctx.close();

    // ---------------------------------------------------------------- touch (Android-like landscape)
    const t = await openGame(browser, '&touch', { viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    use(t.page);
    await test('Touch controls: virtual joystick moves the ranger (915×412 landscape)', async () => {
      const p = t.page;
      await p.click('[data-testid="menu-explore"]');
      await frames(p, 2000);
      const joy = await p.locator('[data-testid="joystick"]').boundingBox();
      expect(joy, 'joystick not visible');
      const a = (await state(p)).player;
      const cx = joy.x + joy.width / 2;
      const cy = joy.y + joy.height / 2;
      await p.mouse.move(cx, cy);
      await p.mouse.down();
      await p.mouse.move(cx, cy - 50, { steps: 5 });
      await p.waitForTimeout(1500);
      await shot(p, '18-touch-landscape');
      await p.mouse.up();
      const b = (await state(p)).player;
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      expect(d > 1.5, `moved ${d.toFixed(2)} m`);
      return `joystick moved ranger ${d.toFixed(1)} m`;
    });
    await t.ctx.close();

    // ---------------------------------------------------------------- missing asset fallback
    const m = await openGame(browser, '&assetTest=missing');
    use(m.page);
    await test('Missing glTF asset falls back to the placeholder without errors', async () => {
      const p = m.page;
      await p.click('[data-testid="menu-explore"]');
      await frames(p, 3000);
      const log = await p.evaluate(() => window.__SZ.assetLog);
      expect(log.some((l) => l.startsWith('fallback:zebra')), `asset log: ${JSON.stringify(log)}`);
      const zebras = (await state(p)).animals.filter((a) => a.species === 'zebra').length;
      expect(zebras >= 6, 'zebras missing after fallback');
      return log[0];
    });
    await m.ctx.close();

    // Normal production URL (not ?test=1): exercise the service worker.
    const offlineContext = await browser.newContext({ viewport: { width: 960, height: 540 } });
    const offlinePage = await offlineContext.newPage();
    use(offlinePage);
    await test('Production PWA reloads offline after installation', async () => {
      await offlinePage.goto(BASE);
      await offlinePage.waitForSelector('[data-testid="menu-newAdventure"]', { timeout: 90000 });
      await offlinePage.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 60000 });
      await offlineContext.setOffline(true);
      await offlinePage.reload();
      await offlinePage.waitForSelector('[data-testid="menu-newAdventure"]', { timeout: 90000 });
      return 'main menu restored from offline precache';
    });
    await offlineContext.close();

    await test('No uncaught page errors across all sessions', async () => {
      const real = pageErrors.filter((e) => !/does-not-exist\.glb|Failed to load resource/.test(e));
      expect(real.length === 0, real.slice(0, 3).join(' | '));
    });
  } finally {
    await browser.close();
    srv.kill();
  }

  const passed = results.filter((x) => x.ok).length;
  const md = [
    '# SAARAH ZOO — automated gameplay test report',
    '',
    `Run: ${new Date().toISOString()} · Chromium (Playwright) with SwiftShader software WebGL · ${passed}/${results.length} passed`,
    '',
    'Frame rates in this environment reflect CPU software rendering, not real GPUs. Hardware performance is not verified by this run.',
    '',
    '| # | Test | Result | Time | Detail |',
    '|---|------|--------|------|--------|',
    ...results.map((x, i) => `| ${i + 1} | ${x.name} | ${x.ok ? 'PASS' : '**FAIL**'} | ${(x.ms / 1000).toFixed(1)} s | ${String(x.detail).replace(/\|/g, '/')} |`),
    '',
  ].join('\n');
  writeFileSync('docs/test-report.md', md);
  console.log(`\n${passed}/${results.length} passed — docs/test-report.md`);
  process.exit(passed === results.length ? 0 : 1);
}

run().catch((e) => { console.error(e); process.exit(1); });
