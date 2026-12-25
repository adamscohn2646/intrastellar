import fs from 'node:fs';
import path from 'node:path';
import {
  computeAlmanac,
  computeAllMetrics,
  computeHabitableZone,
  computeSkySnapshot,
  generateRandomSystem,
  STARTER_PRESETS,
  validateSystemStability,
} from '../engine/index.js';
import type { SystemConfig } from '../engine/types.js';

const DEFAULT_SYSTEM_PATH = path.resolve(process.cwd(), 'system.json');

function loadSystem(filePath = DEFAULT_SYSTEM_PATH): SystemConfig {
  const raw = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(raw) as SystemConfig;
}

function saveSystem(system: SystemConfig, filePath = DEFAULT_SYSTEM_PATH): void {
  fs.writeFileSync(filePath, JSON.stringify(system, null, 2) + '\n', 'utf-8');
}

function getArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

function main() {
  const [, , command = 'summary', ...args] = process.argv;
  const filePath = getArg(args, '--file') ?? DEFAULT_SYSTEM_PATH;
  const jsonOutput = args.includes('--json');

  if (command === 'preset') {
    const presetId = args[0] ?? 'helios-crown';
    const preset = STARTER_PRESETS.find((p) => p.id === presetId);
    if (!preset) {
      console.error(`Unknown preset "${presetId}". Available: ${STARTER_PRESETS.map((p) => p.id).join(', ')}`);
      process.exit(1);
    }
    const sys = preset.build();
    saveSystem(sys, filePath);
    const report = validateSystemStability(sys);
    console.log(`Loaded preset "${preset.name}" into ${filePath}`);
    console.log(`Stability: ${report.isStable ? 'STABLE' : 'UNSTABLE'} (${report.errorCount} errors, ${report.warningCount} warnings, ${report.resonances.length} resonances)`);
    return;
  }

  if (command === 'randomize') {
    const seedArg = getArg(args, '--seed');
    const moonsArg = getArg(args, '--moons');
    const habArg = getArg(args, '--habitable');
    const planetsArg = getArg(args, '--planets');
    const innerArg = getArg(args, '--inner');
    const outerArg = getArg(args, '--outer');
    const noBelt = args.includes('--no-belt');

    const sys = generateRandomSystem({
      seed: seedArg ? Number(seedArg) : undefined,
      moonCount: moonsArg ? Number(moonsArg) : undefined,
      habitableMoonCount: habArg ? Number(habArg) : undefined,
      hzPlanetCount: planetsArg ? Number(planetsArg) : undefined,
      innerPlanetCount: innerArg ? Number(innerArg) : undefined,
      outerPlanetCount: outerArg ? Number(outerArg) : undefined,
      includeAsteroidBelt: !noBelt,
    });
    saveSystem(sys, filePath);
    const report = validateSystemStability(sys);
    console.log(`Generated "${sys.name}" into ${filePath}`);
    console.log(`Stability: ${report.isStable ? 'STABLE' : 'UNSTABLE'} (${report.errorCount} errors, ${report.warningCount} warnings)`);
    return;
  }

  const system = loadSystem(filePath);

  if (command === 'validate') {
    const report = validateSystemStability(system);
    if (jsonOutput) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(`System: ${system.name}`);
      console.log(`Status: ${report.isStable ? 'STABLE' : 'UNSTABLE'} (${report.errorCount} errors, ${report.warningCount} warnings)`);
      if (report.resonances.length > 0) {
        console.log('\nResonances:');
        for (const r of report.resonances) {
          console.log(`  - ${r.innerName} <-> ${r.outerName}: ${r.ratioLabel} (actual ${r.actualRatio.toFixed(3)}:1)`);
        }
      }
      if (report.issues.length > 0) {
        console.log('\nFindings:');
        for (const issue of report.issues) {
          console.log(`  [${issue.severity.toUpperCase()}] ${issue.code}: ${issue.message}`);
          if (issue.suggestedValue) {
            console.log(`      Suggested fix: set ${issue.suggestedValue.bodyId}.${issue.suggestedValue.field} = ${issue.suggestedValue.value}`);
          }
        }
      }
    }
    if (!report.isStable) process.exit(2);
    return;
  }

  if (command === 'summary') {
    const hz = computeHabitableZone(system.star);
    const metrics = computeAllMetrics(system);
    const stability = validateSystemStability(system);

    if (jsonOutput) {
      console.log(
        JSON.stringify(
          {
            name: system.name,
            habitableZone: hz,
            stability,
            bodies: Array.from(metrics.values()),
          },
          null,
          2
        )
      );
      return;
    }

    console.log(`=== ${system.name} ===`);
    console.log(`${system.description}`);
    console.log(
      `Star: ${system.star.name} (${system.star.spectralType}, ${system.star.massSolar} M_sun, ${system.star.luminositySolar} L_sun)`
    );
    console.log(
      `Habitable Zone: conservative ${hz.conservativeInnerAU.toFixed(2)}–${hz.conservativeOuterAU.toFixed(2)} AU (optimistic ${hz.optimisticInnerAU.toFixed(2)}–${hz.optimisticOuterAU.toFixed(2)} AU)`
    );
    console.log(`Stability: ${stability.isStable ? 'STABLE' : 'UNSTABLE'} (${stability.errorCount} errors, ${stability.warningCount} warnings)\n`);

    for (const p of system.planets) {
      const m = metrics.get(p.id)!;
      console.log(
        `Planet ${p.name} [${p.id}] (${p.kind}, ${m.thermalZone}, ${p.habitability}) — ${p.semiMajorAxisAU} AU, P=${m.orbitalPeriodDays.toFixed(1)}d, g=${m.surfaceGravityG.toFixed(2)}g, T=${m.surfaceTempC.toFixed(0)}°C, moons=${p.moons.length}`
      );
      for (const moon of p.moons) {
        if (moon.habitability !== 'none' || p.moons.length <= 5) {
          const mm = metrics.get(moon.id)!;
          console.log(
            `   └─ Moon ${moon.name} [${moon.id}] (${moon.habitability}) — a=${moon.semiMajorAxisKm.toLocaleString()} km, P=${mm.orbitalPeriodDays.toFixed(2)}d, g=${mm.surfaceGravityG.toFixed(2)}g, T=${mm.surfaceTempC.toFixed(0)}°C`
          );
        }
      }
    }
    if ((system.asteroidBelts ?? []).length > 0) {
      console.log('\nAsteroid Belts:');
      for (const b of system.asteroidBelts ?? []) {
        console.log(
          `  - ${b.name} [${b.id}]: ${b.innerRadiusAU}–${b.outerRadiusAU} AU (${b.density} ${b.composition})`
        );
      }
    }
    return;
  }

  if (command === 'analyze') {
    const bodyId = args[0];
    if (!bodyId) {
      console.error('Usage: npm run cli -- analyze <bodyId> [--json]');
      process.exit(1);
    }
    const almanac = computeAlmanac(system, bodyId);
    if (jsonOutput) {
      console.log(JSON.stringify(almanac, null, 2));
      return;
    }
    console.log(`=== Almanac: ${almanac.bodyName} (orbiting ${almanac.parentName}) ===`);
    console.log(
      `Gravity: ${almanac.metrics.surfaceGravityG.toFixed(2)}g | Day: ${almanac.calendar.solarDayHours}h | Orbit: ${almanac.calendar.orbitalPeriodDays}d | Year: ${almanac.calendar.solarYearDays}d`
    );
    console.log(
      `Launch (${almanac.metrics.launch.accessLabel}): $${almanac.metrics.launch.effectiveCostPerKgUSD.toLocaleString()}/kg (${almanac.metrics.launch.atmosphericDragMultiplier}x drag) | Ticket: $${almanac.metrics.launch.ticketPersonLuggageUSD.toLocaleString()} | Gemini: $${almanac.metrics.launch.gemini3_5tUSD.toLocaleString()}`
    );
    console.log(
      `Atmosphere: ${almanac.metrics.atmosphere.hasAtmosphere ? `${almanac.metrics.atmosphere.pressureAtm} atm (${almanac.metrics.atmosphere.n2Pct}% N2 / ${almanac.metrics.atmosphere.o2Pct}% O2 / ${almanac.metrics.atmosphere.traceGasName})` : 'Vacuum'} | Surface: ${almanac.metrics.surfaceWaterPct}% Sea / ${almanac.metrics.surfaceLandPct}% Land`
    );
    console.log(
      `Seasons (mid-lat): ${almanac.seasons.minTempC}°C to ${almanac.seasons.maxTempC}°C (swing ${almanac.seasons.tempSwingC}°C)`
    );
    console.log(
      `Eclipses: ${almanac.eclipses.totalCountInWindow}/year (${almanac.eclipses.totalEclipsesCount} total) across ${almanac.eclipses.eclipseSeasonsCount} season(s), max duration ${almanac.eclipses.longestDurationHours}h`
    );
    console.log(
      almanac.tides.hasSurfaceWater
        ? `Tides: static bulge ${almanac.tides.staticBulgeIndex}x Lunar, dynamic mean ${almanac.tides.meanDynamicIndex}x / peak ${almanac.tides.peakDynamicIndex}x Lunar (${almanac.tides.kingTideDays.length} King Tides)`
        : `Tides: Skipped (dry world — 0% surface water)`
    );
    console.log('\nWorldbuilding Notes:');
    for (const note of almanac.worldbuildingNotes) {
      console.log(`  • ${note}`);
    }
    if (almanac.culturalEvents.length > 0) {
      console.log('\nNotable Events:');
      for (const ev of almanac.culturalEvents.slice(0, 8)) {
        console.log(`  [Day ${ev.timeDays}] ${ev.title} — ${ev.summary}`);
      }
    }
    return;
  }

  if (command === 'sky') {
    const bodyId = args[0];
    if (!bodyId) {
      console.error('Usage: npm run cli -- sky <bodyId> [--day 0] [--lat 0] [--lon 0] [--json]');
      process.exit(1);
    }
    const day = Number(getArg(args, '--day') ?? 0);
    const lat = Number(getArg(args, '--lat') ?? 0);
    const lon = Number(getArg(args, '--lon') ?? 0);
    const snap = computeSkySnapshot(system, bodyId, day, lat, lon);
    if (jsonOutput) {
      console.log(JSON.stringify(snap, null, 2));
      return;
    }
    console.log(
      `=== Sky from ${snap.observerName} (Day ${snap.timeDays}, Lat ${snap.latitudeDeg}°, Lon ${snap.longitudeDeg}°) ===`
    );
    console.log(
      `Sky State: ${snap.skyState} | Local Solar Time: ${snap.localSolarTimeHours.toFixed(1)}h | Sun Alt: ${snap.sunAltitudeDeg.toFixed(1)}°`
    );
    if (snap.eclipse.isEclipsed) {
      console.log(
        `*** SOLAR ECLIPSE (${snap.eclipse.type.toUpperCase()}): ${(snap.eclipse.coverageFraction * 100).toFixed(1)}% covered by ${snap.eclipse.occulterName} ***`
      );
    }
    const visible = snap.bodies.filter((b) => b.aboveHorizon);
    console.log(`\nBodies Above Horizon (${visible.length}):`);
    for (const b of visible.slice(0, 15)) {
      console.log(
        `  - ${b.name.padEnd(14)} Alt ${b.altitudeDeg.toFixed(1).padStart(5)}°  Az ${b.azimuthDeg.toFixed(0).padStart(3)}°  Size ${b.angularDiameterDeg >= 0.1 ? `${b.angularDiameterDeg.toFixed(2)}°` : `${b.angularDiameterArcmin.toFixed(1)}'` }  Lit ${(b.illuminatedFraction * 100).toFixed(0)}%${b.visibleDisc ? ' [DISC]' : ''}`
      );
    }
    return;
  }

  console.error(`Unknown command "${command}". Try: summary | validate | analyze | sky | preset | randomize`);
  process.exit(1);
}

main();
