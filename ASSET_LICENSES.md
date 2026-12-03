# Asset inventory and licences

**Status: every asset in this build is a temporary placeholder generated in code by this project.** No third-party art, audio, fonts or models are bundled. Nothing was downloaded or purchased.

These placeholders do **not** meet the final visual target in the concept images. They exist so the gameplay is complete and testable.

| Asset | Where it comes from | Licence | Status |
|-------|---------------------|---------|--------|
| Animal models (elephant, giraffe, zebra, rhino, lion, goat, sheep, rabbit, duck) | Procedural primitives in `src/world/animalModels.ts` | Project code | **Temporary** — replace with rigged glTF via `public/assets/manifest.json` |
| Ranger figure | Procedural, `buildRanger` in `animalModels.ts` | Project code | **Temporary** |
| Safari jeep | Procedural, `src/player/vehicle.ts` | Project code | **Temporary** |
| Buildings, fences, deck, rocks, trees, grass, flowers | Procedural, `src/world/world.ts` | Project code | **Temporary** |
| Terrain, ground, coat, water and waterfall textures | `DynamicTexture`/noise generators in `src/world/textures.ts` | Project code | **Temporary** |
| Sky | Babylon.js `SkyMaterial` (`@babylonjs/materials`) | Apache-2.0 (library) | Library feature; keep or replace |
| Ambience, animal calls, UI sounds | Web Audio synthesis in `src/audio/audio.ts` | Project code | **Temporary** — replace with recorded, licensed audio |
| Spoken narration | The player's device speech synthesis (`speechSynthesis`) | Device/OS voices; nothing bundled | Malayalam needs an `ml-IN` voice on the device |
| UI icons | Unicode emoji rendered by the system font | System fonts | Temporary; consider a licensed icon set |
| App icon (`public/icon.svg`) | Hand-written SVG | Project code | Temporary |
| Fonts | System font stack (`Trebuchet MS`, `Segoe UI`, `system-ui`) | System fonts, nothing bundled | — |

## Libraries (npm)

| Package | Licence |
|---------|---------|
| @babylonjs/core, @babylonjs/loaders, @babylonjs/materials 9.38.1 | Apache-2.0 |
| vite 8, vitest 5, typescript 7 (dev only) | MIT / Apache-2.0 |
| playwright (test only, not bundled) | Apache-2.0 |

## Adding a real asset

1. Use only assets whose licence you have checked on the source page, such as CC0 (Poly Haven, Kenney, Quaternius) or CC-BY with attribution.
2. Add a row below with the source URL, author, licence, the date you verified it, and any required attribution text.
3. Reference the file from `public/assets/manifest.json`.

| Asset | Source URL | Author | Licence | Verified on | Attribution |
|-------|-----------|--------|---------|-------------|-------------|
| — none yet — | | | | | |
