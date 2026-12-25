---
name: intrastellar-worldbuilder
description: >-
  Edit, validate, and analyze the IntraStellar solar system world file (system.json) from natural
  language requests. Use whenever the user asks to add/remove/modify planets, gas giant moons,
  orbits, resonances, axial tilts, masses, habitability, eclipses, tides, skies, or calendars in
  their tabletop RPG solar system.
---

# IntraStellar Conversational Worldbuilder

You manage `system.json` at the root of the IntraStellar workspace. The running IntraStellar web app (`npm run dev`, default `http://127.0.0.1:5173`) watches `system.json` and hot-reloads automatically whenever you edit it.

## Workflow

1. **Inspect current state:** Read `system.json` or run `npm run cli -- summary` to see current star, planets, moons, habitable zone bounds, and stability status.
2. **Apply requested changes to `system.json`:**
   - Follow the exact schema defined in `src/engine/types.ts`:
     - `star`: `massSolar`, `radiusSolar`, `luminositySolar`, `temperatureK`, `spectralType`, `color`
     - `planets[]`: `id`, `name`, `kind` (`dwarf | terrestrial | super_earth | gas_giant | ice_giant`), `massEarth`, `radiusEarth`, `semiMajorAxisAU`, `eccentricity`, `inclinationDeg`, `lonAscendingNodeDeg`, `argPeriapsisDeg`, `meanAnomalyAtEpochDeg`, `axialTiltDeg`, `rotationPeriodHours`, `albedo`, `greenhouseK`, `surfaceWaterPct` (`0–100`, `0` skips ocean tides), `atmosphere` (`pressureAtm`, `n2Pct`, `o2Pct`, `traceGasName`, `traceGasPct`, `skyZenithHex`, `skyMidHex`, `skyHorizonHex`), `habitability` (`none | habitable | intelligent`), `speciesName`, `color`, optional `rings`, and `moons[]`.
     - `asteroidBelts[]` (optional): `id`, `name`, `innerRadiusAU`, `outerRadiusAU`, `inclinationDeg`, `density` (`sparse | moderate | dense`), `composition` (`silicate | metallic | carbonaceous | icy`), `color`, `notes`.
     - `stations[]` (optional): `id`, `name`, `kind` (`delegation | mining | shipyard | transfer_hub | research | smuggler`), `hostType` (`planet | moon | belt | star`), `hostId`, `orbitRadiusKm` or `orbitRadiusAU`, `angleDeg`, `population`, `faction`, `notes`.
     - `moons[]`: same fields except `semiMajorAxisKm` (in km from parent planet) and `tidallyLocked` (boolean)
   - For **orbital resonances**, use Kepler's 3rd law: to place an outer body in period ratio `R` (e.g., `2:1` -> `R = 2`, `3:2` -> `R = 1.5`) relative to an inner body at `a_inner`, set `a_outer = a_inner * R^(2/3)`.
   - For **eclipse seasons** on moons, adjust the parent gas giant's `axialTiltDeg` (0° = eclipses every orbit year-round; 12°–25° = two distinct eclipse seasons per year).
   - For **stronger tidal cycles**, increase a moon's `eccentricity` (breathing libration tide) or add/enlarge a resonant sibling moon.
3. **Always validate stability after every edit:**
   ```bash
   npm run cli -- validate
   ```
   - Never leave `errorCount > 0` (orbit crossings, Roche breaches, Hill sphere escapes, or unstable mutual Hill crowding). If the validator reports an error, use its `Suggested fix` or rebalance orbits until `Status: STABLE (0 errors)`.
4. **Analyze worldbuilding fallout:**
   - Run `npm run cli -- analyze <bodyId>` on any affected habitable planet or moon to report exact changes to gravity, day/year length, temperatures, eclipse seasons, King Tides, and conjunctions.
   - Run `npm run cli -- sky <bodyId> --day <d> --lat <lat> --lon <lon>` when the user asks what the sky looks like at a specific place and date.
5. **Quick Presets & Randomizer:**
   - Load curated starters: `npm run cli -- preset helios-crown|kestrel-reach|ouroboros|sol-system`
   - Generate a guaranteed-stable random system: `npm run cli -- randomize --moons <15-30> --habitable <2-5> --planets <2-3> [--seed <n>]`

## Reporting Style
After editing and validating `system.json`, concisely report:
- Exact parameters changed
- Stability status & active orbital resonances
- Concrete gameplay / cultural consequences (day/year length, eclipse seasons, tide surges, sky views)
- Remind the user that their open IntraStellar simulator updated live.
