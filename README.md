# IntraStellar

Single-solar-system orbital, surface-sky, and worldbuilding simulator designed for near-future pulp sci-fi tabletop RPGs.

## Features
- **Interactive 2.5D Orrery:** Solar System & Gas Giant Moon views with Habitable Zone bands, Roche/Hill stability rings, real-time solar shadow cones, Keplerian-animated Asteroid Belts, and Orbital Stations.
- **Surface Sky Planetarium & `1024×1024` Background Exporter:** Stand on any planet or moon at any latitude/longitude, inspect tidal-locked skies and eclipse seasons, and export clean text-free pinhole-perspective `1024×1024` PNG sky backgrounds for AI image generation.
- **Almanac & Near-Future Economics:** Multi-year seasonal climate, eclipse schedules, multi-moon tidal forecasts (automatically skipped on dry worlds), N₂/O₂ atmosphere chemistry & sky tints, and gravity + drag rocket launch cost calculators (cost/kg, passenger + luggage ticket, Gemini / Apollo / Saturn V budgets).
- **Presets & Guaranteed-Stable Randomizer:** Includes *Helios Crown*, *Kestrel Reach*, *Ouroboros*, *Sol System (Our Solar System)*, and a physics-validated procedural system generator.
- **Live JSON Sync & Handout Mode:** Syncs live with `system.json` when running locally (`npm run dev`), persists cleanly to browser storage when hosted statically on GitHub Pages, and includes a 1-click **Handout Mode** for clean player screenshots.

## Local Development
```bash
npm install
npm run dev      # Starts live-reloading dev server at http://127.0.0.1:5173/
npm test         # Runs full physics, stability, sky, almanac, and CLI test suite
npm run build    # Type-checks and builds static bundle in dist/
```

## CLI Worldbuilding Tools
```bash
npm run cli -- summary
npm run cli -- validate
npm run cli -- analyze veridia
npm run cli -- sky aethelgard-thalassa --day 152.6 --lat 0 --lon 0
npm run cli -- preset helios-crown
npm run cli -- randomize --moons 22 --habitable 4 --planets 3
```

## License
This project is licensed under the **Creative Commons Attribution-NonCommercial 4.0 International (`CC-BY-NC-4.0`)** license. See [LICENSE](./LICENSE) for details.

