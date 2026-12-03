# SAARAH ZOO — automated gameplay test report

Run: 2026-12-03T08:35:46.525Z · Chromium (Playwright) with SwiftShader software WebGL · 21/21 passed

Frame rates in this environment reflect CPU software rendering, not real GPUs. Hardware performance is not verified by this run.

| # | Test | Result | Time | Detail |
|---|------|--------|------|--------|
| 1 | Main menu renders with all modes | PASS | 5.2 s | renderer=webgl2; Continue Game / New Adventure / Build Your Zoo / Explore Zoo / Animal Rescue / Kids World / Wildlife Encyclopedia / Settings |
| 2 | New Adventure starts gameplay | PASS | 6.9 s | 36 animals, 9 species: elephant, giraffe, zebra, rhino, lion, goat, sheep, rabbit, duck |
| 3 | Player walks with WASD (third person) and collides with world bounds | PASS | 3.9 s | walked 4.2 m; edge clamp z=-222.0 |
| 4 | V toggles first-person camera | PASS | 2.2 s |  |
| 5 | Animals move on their own (AI wander/graze) | PASS | 4.3 s | 33/36 animals moved in 4 s |
| 6 | Store: walk up, press E, buy supplies | PASS | 6.4 s | charged $49.57 for hay, greens, vet kit |
| 7 | Hand-feeding a goat raises its hunger meter; wrong food is refused | PASS | 5.9 s | goat hunger 40 → 65 |
| 8 | Dung cleaning advances habitat cleanliness | PASS | 1.6 s |  |
| 9 | Safari jeep: F to enter, drive with W, F to exit | PASS | 8.7 s | drove 25.9 m |
| 10 | Build mode: place by mouse click, undo (Ctrl+Z), redo (Ctrl+Y) | PASS | 7.1 s | builds 0 → 1 → 0 → 1 |
| 11 | Mission 3 (Farm Makeover) completes through construction and cleaning | PASS | 2.0 s |  |
| 12 | Mission 2 (Safari Supper) completes: refill, hand-feed ×3, drive, photograph a giraffe | PASS | 12.1 s | photos taken: 1 |
| 13 | Save to slot 1, move away, load restores position and inventory | PASS | 9.5 s | restored (-20.0, -150.0), 8 builds |
| 14 | Save survives a page reload (IndexedDB) via Continue | PASS | 7.1 s | 2 missions done after reload |
| 15 | Day/night and weather render (screenshots) | PASS | 11.9 s |  |
| 16 | Manager panel and encyclopedia open | PASS | 5.2 s | 9 encyclopedia entries |
| 17 | Mission 1 (Rescue the Elephant Calf): examine, treat, bottle-feed, recover | PASS | 20.0 s | calf health 88 |
| 18 | Kids World: free supplies, no storms, Malayalam UI | PASS | 10.5 s | kids button label: കുട്ടികളുടെ ലോകം |
| 19 | Touch controls: virtual joystick moves the ranger (915×412 landscape) | PASS | 10.5 s | joystick moved ranger 11.0 m |
| 20 | Missing glTF asset falls back to the placeholder without errors | PASS | 7.4 s | fallback:zebra:Unable to load from assets/does-not-exist.glb: RuntimeError: Unexpected magic: 1868833084 |
| 21 | No uncaught page errors across all sessions | PASS | 0.0 s |  |
