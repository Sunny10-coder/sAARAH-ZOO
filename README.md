# SAARAH ZOO — Explore. Care. Discover.

A 3D wildlife-park simulator for the browser, built with Babylon.js and TypeScript. This is the **first playable vertical slice**. It runs offline as a PWA on desktop and on Android/touch devices, with no accounts, subscriptions or paid services.

> **Visual status:** every 3D model, texture and sound in this build is a **procedural placeholder** made in code. The slice proves the gameplay and systems. It does **not** meet the art direction of the concept images. See [ASSET_LICENSES.md](ASSET_LICENSES.md) and [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md).

## What you can play

| Area | What's there |
|------|--------------|
| **African Safari** | Elephants, giraffes, zebras and rhinos in a 170 × 200 m savannah, with a watering hole, a waterfall, feeders and a drivable safari jeep |
| **Lion Kopje** | A lion pride behind glass, a viewing deck, and a feeder chute operated from outside the fence |
| **Children's Discovery Farm** | Goats, sheep, rabbits and ducks, a duck pond, a barn, troughs, and hand-feeding |
| **Wildlife Rescue Nursery** | An injured elephant calf to examine, treat and bottle-feed |
| **Visitor Plaza** | Entrance gate, lodge, Food & Supply Store, paths and lamps |

- **9 species, 36+ animals**, each with needs (hunger, thirst, energy, social, fun, health, stress), utility-AI behaviour, herding, fleeing, night sleep, shelter-seeking in rain, breeding with inherited genes, and family trees.
- **3 complete missions:** *Rescue the Elephant Calf*, *Safari Supper* and *Discovery Farm Makeover*.
- **Modes:** New Adventure, Build Your Zoo (sandbox), Explore, Animal Rescue, Kids World (free supplies, no storms, spoken names, quiz, parental break reminder).
- **Cameras:** third-person, first-person, jeep chase and driver's seat, photo mode with zoom and species detection, an animal-follow camera, and "see as the animal" (control an animal from its eye height).
- **Construction:** fences, glass, paths, trees, rocks, troughs, feeders, shelters, benches, kiosks and toilets, on a grid. Includes rotate, delete with a refund, and undo/redo.
- **Manager:** ticket price, staff (keepers, cleaners, vets), habitat table, income and expenses, sandbox toggle, and time speed (1×, 2×, 5×, 10×).
- **Weather and day/night:** clear, cloudy, rain and storms with lightning; golden hour, dusk and moonlit nights.
- **Encyclopedia** with IUCN status, range, diet and facts for every species; a 3-question quiz.
- **English and Malayalam** (UI, species names, missions). Spoken narration uses the device's own speech voices.
- **Saves:** autosave plus 3 slots in IndexedDB, and export/import as a JSON file.
- **Graphics presets** (Low, Medium, High, Ultra) and dynamic resolution. WebGL 2 by default; WebGPU is experimental and opt-in.

## Controls

| Action | Keyboard / mouse | Touch |
|--------|------------------|-------|
| Move | W A S D | Left joystick |
| Look | Mouse (click the view to capture it) or arrow keys | Drag on the view |
| Run | Shift | 🏃 |
| Interact (feed, refill, clean, shop, meet) | E | ✋ |
| Choose the item in your hand | 1–7, or click a supply chip | Tap a supply chip |
| Enter / leave the jeep | F | 🚙 |
| First / third person | V | 🎥 |
| Photo mode (wheel to zoom; Space or click for the shutter) | P | 📷 |
| Build mode (R rotate, X delete, Ctrl+Z / Ctrl+Y) | B | 🔨 |
| Zoo manager / quiz / help | M / Q / F1 | — |
| Pause, save, load, export | Esc | — |

## Install and run

Requires Node.js 20 or later (tested with 22.23).

```bash
npm install
```

```bash
npm run dev
```

The dev server prints a local URL. To produce and serve the production build:

```bash
npm run build
```

```bash
npm run preview
```

Then open http://localhost:4173.

### Tests

```bash
npm run test:unit
```

Runs 11 simulation unit tests (Vitest).

```bash
npm run build && npm run test:e2e
```

Runs 21 Playwright gameplay tests against the production build. They write `docs/test-report.md` and `docs/screenshots/`. Playwright and Chromium must be installed. If they are not available globally:

```bash
npm i -D playwright && npx playwright install chromium
```

### Test hook

Adding `?test=1` to the URL exposes `window.__SZ` (state, teleport, time and weather). The e2e tests use it to read state and to cross the map quickly; every gameplay action in the tests still goes through real keyboard, mouse or touch input. Other URL flags:

- `&touch` forces the touch UI.
- `&renderer=webgpu` tries WebGPU.
- `&assetTest=missing` proves the fallback when a glTF asset is missing.

## Deploying (Cloudflare Pages-compatible, not deployed)

`npm run build` produces a fully static `dist/` folder with relative paths, a service worker and a `_headers` file. It works on Cloudflare Pages (build command `npm run build`, output directory `dist`) or on any static host. **Nothing has been deployed.** Publishing to a public environment needs the owner's authorisation.

## Upgrading the art

`public/assets/manifest.json` maps a species id to a licensed `.glb` file:

```json
{ "zebra": { "file": "zebra.glb", "scale": 1, "license": "CC0", "source": "https://…" } }
```

When an entry is present, the game loads that model in place of the placeholder. A missing or broken file falls back to the placeholder automatically. Record every asset you add in [ASSET_LICENSES.md](ASSET_LICENSES.md).

## Project layout

```
src/sim/      engine-free rules: species, AI, missions, economy, layout, tuning (unit-tested)
src/world/    terrain, colliders, procedural textures, scene, animal models
src/player/   input (keyboard/mouse/touch), safari jeep
src/build/    construction system with undo/redo
src/save/     IndexedDB saves, export/import, migration
src/ui/       DOM HUD, menus, panels, i18n (English/Malayalam)
src/audio/    Web Audio ambience, synthesised calls, speech narration
src/core/     quality presets, settings, optional glTF loader
src/game.ts   orchestrator; src/main.ts boots the engine
tests/        unit (Vitest) and e2e (Playwright) suites
docs/         test report and in-engine screenshots
```

## v0.2 wildlife upgrade preview

This branch improves the original procedural wildlife, facial details, elephant trunk/ear motion, building facades, mobile resolution stability and the offline service-worker precache. The original 9 species and 3 missions are retained. Optional animated safari models can be installed locally using `npm run assets:install`, then `npm run build`. This is explicit, free and requires network access only during asset acquisition; the production build serves the local models. Models are optional and do not replace injury/feeding/sleep poses without corresponding animation clips. See `ASSET_LICENSES.md`. No deployment is performed. The build and tests on this branch must be run before release; the existing screenshots and test report are for v0.1.

The visual crowd layer displays walking visitor figures and distinct keeper, vet and cleaner uniforms along the park's public paths, with quality-dependent limits. Economic counts and staff task effects remain authoritative in the simulation; pedestrians are visual representatives, not collision actors or autonomous workers.
