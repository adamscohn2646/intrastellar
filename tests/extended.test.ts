import { describe, expect, it } from 'vitest';
import {
  computeAtmosphericDragMultiplier,
  interpolateGravityCostPerKg,
} from '../src/engine/launch.js';
import { computeAllMetrics } from '../src/engine/physics.js';
import {
  buildHeliosCrownPreset,
  buildSolSystemPreset,
  createSafeAsteroidBelt,
  createSafeNonHzPlanet,
  generateRandomSystem,
} from '../src/engine/presets.js';
import { computeAlmanac } from '../src/engine/almanac.js';
import { computeSkySnapshot } from '../src/engine/sky.js';
import { validateSystemStability } from '../src/engine/stability.js';
import {
  buildCameraBasis,
  computeAutoFrameCamera,
  projectBodyToCamera,
  skyDirFromAzAlt,
} from '../src/ui/renderers/skyExportRenderer.js';

describe('Non-HZ Planets, Asteroid Belts & 1024x1024 Pinhole Sky Export', () => {
  it('classifies inner hot, habitable, and outer cold thermal zones cleanly in Helios Crown', () => {
    const sys = buildHeliosCrownPreset();
    const metrics = computeAllMetrics(sys);

    expect(metrics.get('vulcanis')!.thermalZone).toBe('inner_hot');
    expect(metrics.get('sirocco')!.thermalZone).toBe('inner_hot');
    expect(metrics.get('veridia')!.thermalZone).toBe('habitable');
    expect(metrics.get('aethelgard')!.thermalZone).toBe('habitable');
    expect(metrics.get('nereus')!.thermalZone).toBe('outer_cold');
    expect(metrics.get('erebus')!.thermalZone).toBe('outer_cold');
    expect((sys.asteroidBelts ?? []).length).toBe(2);
  });

  it('adds safe non-HZ inner and outer planets and safe asteroid belts without destabilizing the system', () => {
    const sys = buildHeliosCrownPreset();

    const newInner = createSafeNonHzPlanet(sys, 'inner_hot');
    sys.planets.push(newInner);
    const newOuter = createSafeNonHzPlanet(sys, 'outer_cold');
    sys.planets.push(newOuter);
    sys.planets.sort((a, b) => a.semiMajorAxisAU - b.semiMajorAxisAU);

    const newBelt = createSafeAsteroidBelt(sys);
    sys.asteroidBelts = [...(sys.asteroidBelts ?? []), newBelt];

    const report = validateSystemStability(sys);
    expect(report.isStable, JSON.stringify(report.issues)).toBe(true);
    expect(report.errorCount).toBe(0);
  });

  it('detects asteroid belt overlap when a planet sweeps through a belt', () => {
    const sys = buildHeliosCrownPreset();
    sys.asteroidBelts!.push({
      id: 'bad-belt',
      name: 'Collision Belt',
      innerRadiusAU: 1.15,
      outerRadiusAU: 1.4,
      inclinationDeg: 0,
      density: 'dense',
      composition: 'silicate',
      color: '#aaa',
    });
    const report = validateSystemStability(sys);
    expect(report.issues.some((i) => i.code === 'ASTEROID_BELT_OVERLAP')).toBe(true);
  });

  it('generates randomized systems with configurable inner/outer planets and asteroid belts', () => {
    const sys = generateRandomSystem({
      seed: 9090,
      moonCount: 20,
      habitableMoonCount: 3,
      hzPlanetCount: 3,
      innerPlanetCount: 2,
      outerPlanetCount: 2,
      includeAsteroidBelt: true,
    });
    expect(sys.planets.length).toBe(7); // 2 inner + 3 HZ + 2 outer
    expect((sys.asteroidBelts ?? []).length).toBe(1);
    const report = validateSystemStability(sys);
    expect(report.isStable).toBe(true);
  });

  it('projects a 14° gas giant to physically accurate optical pixel radius on a 1024x1024 pinhole frame', () => {
    const sys = buildHeliosCrownPreset();
    const snap = computeSkySnapshot(sys, 'aethelgard-thalassa', 1.8, 15, 0);
    const auto = computeAutoFrameCamera(snap);
    expect(auto.targetName).toBe('Aethelgard');

    const cam = buildCameraBasis(auto.cameraAzimuthDeg, auto.cameraPitchDeg, 60, 1024);
    const giant = snap.bodies.find((b) => b.id === 'aethelgard')!;
    const sun = snap.bodies.find((b) => b.kind === 'star')!;
    const sunDir = skyDirFromAzAlt(sun.azimuthDeg, sun.altitudeDeg);

    const proj = projectBodyToCamera(giant, sunDir, cam, 1.0);
    expect(proj.inFront).toBe(true);
    // Center X should sit right near horizontal center (512 px)
    expect(proj.x).toBeGreaterThan(460);
    expect(proj.x).toBeLessThan(564);
    // True optical radius for ~14.2° disc in 60° FOV @ 1024px:
    // f = 512 / tan(30°) = 886.8 px; r = 886.8 * tan(7.1°) ≈ 110 px -> diameter ~220 px (~21.5% of frame!)
    expect(proj.radiusPx).toBeGreaterThan(95);
    expect(proj.radiusPx).toBeLessThan(145);
  });

  it('validates Our Solar System (Sol System) preset against real astronomical benchmarks', () => {
    const sol = buildSolSystemPreset();
    const report = validateSystemStability(sol);
    expect(report.isStable, JSON.stringify(report.issues)).toBe(true);
    expect(report.errorCount).toBe(0);
    expect(sol.planets.length).toBe(8);
    expect((sol.asteroidBelts ?? []).length).toBe(2);

    // Real 1:2:4 Galilean Laplace resonance detected automatically!
    expect(
      report.resonances.some(
        (r) => r.innerName === 'Io' && r.outerName === 'Europa' && r.ratioLabel === '2:1'
      )
    ).toBe(true);
    expect(
      report.resonances.some(
        (r) => r.innerName === 'Europa' && r.outerName === 'Ganymede' && r.ratioLabel === '2:1'
      )
    ).toBe(true);

    // Real Earth calibration benchmark
    const earthAlmanac = computeAlmanac(sol, 'earth');
    expect(earthAlmanac.metrics.surfaceGravityG).toBeCloseTo(1.0, 2);
    expect(earthAlmanac.calendar.solarDayHours).toBeCloseTo(24.0, 1);
    expect(earthAlmanac.calendar.solarYearDays).toBeCloseTo(365.25, 0);
    expect(earthAlmanac.tides.peakDynamicIndex).toBeGreaterThan(1.0);
    expect(earthAlmanac.tides.peakDynamicIndex).toBeLessThan(2.2);
  });

  it('matches all gravity launch cost anchors and applies atmospheric drag & ticket pricing', () => {
    expect(interpolateGravityCostPerKg(0.2)).toBeCloseTo(320, 1);
    expect(interpolateGravityCostPerKg(0.5)).toBeCloseTo(960, 1);
    expect(interpolateGravityCostPerKg(1.0)).toBeCloseTo(8_000, 1);
    expect(interpolateGravityCostPerKg(2.0)).toBeCloseTo(67_000, 1);
    expect(interpolateGravityCostPerKg(3.0)).toBeCloseTo(240_000, 1);
    expect(interpolateGravityCostPerKg(4.0)).toBeCloseTo(480_000, 1);

    expect(computeAtmosphericDragMultiplier(0)).toBeLessThan(0.9);
    expect(computeAtmosphericDragMultiplier(1.0)).toBeCloseTo(1.0, 2);
    expect(computeAtmosphericDragMultiplier(2.15)).toBeGreaterThan(1.18);

    const sys = buildHeliosCrownPreset();
    const metrics = computeAllMetrics(sys);

    // Veridia = 3.38g near-impossible heavy world, dense 2.15 atm jade-amber air
    const veridia = metrics.get('veridia')!;
    expect(veridia.surfaceGravityG).toBeGreaterThan(3.0);
    expect(veridia.surfaceGravityG).toBeLessThan(4.0);
    expect(veridia.launch.accessTier).toBe('near_impossible');
    expect(veridia.launch.gemini3_5tUSD).toBeGreaterThan(1_000_000_000);
    expect(veridia.atmosphere.skyZenithHex).toBe('#1f5a52');

    // Kaelor = ~1.0g Earth-like rocket & capsule
    const kaelor = metrics.get('kaelor')!;
    expect(kaelor.surfaceGravityG).toBeCloseTo(1.0, 1);
    expect(kaelor.launch.accessTier).toBe('rocket_capsule');

    // Thalassa = ~0.38g Mars-class direct ship landing & liftoff
    const thalassa = metrics.get('aethelgard-thalassa')!;
    expect(thalassa.surfaceGravityG).toBeLessThan(0.45);
    expect(thalassa.launch.accessTier).toBe('direct_ship');
    expect(thalassa.launch.ticketPersonLuggageUSD).toBeLessThan(250_000);

    // Aurelia = ~0.70g light booster
    const aurelia = metrics.get('aethelgard-aurelia')!;
    expect(aurelia.surfaceGravityG).toBeCloseTo(0.7, 1);
    expect(aurelia.launch.accessTier).toBe('light_booster');

    // 5 starter orbital stations present
    expect((sys.stations ?? []).length).toBe(5);
  });

  it('skips ocean tidal calculations on dry worlds (0% water) and propagates custom sky tint & vacuum skies', () => {
    const sys = buildHeliosCrownPreset();
    const dryAlmanac = computeAlmanac(sys, 'vulcanis');
    expect(dryAlmanac.tides.hasSurfaceWater).toBe(false);
    expect(dryAlmanac.tides.samples.length).toBe(0);
    expect(dryAlmanac.tides.peakDynamicIndex).toBe(0);

    const wetAlmanac = computeAlmanac(sys, 'aethelgard-thalassa');
    expect(wetAlmanac.tides.hasSurfaceWater).toBe(true);
    expect(wetAlmanac.tides.surfaceWaterPct).toBe(82);
    expect(wetAlmanac.tides.samples.length).toBeGreaterThan(100);

    // Vacuum sky on Vulcanis stays starry night even at high noon
    const vacSky = computeSkySnapshot(sys, 'vulcanis', 0, 0, 0);
    expect(vacSky.atmosphere?.hasAtmosphere).toBe(false);
    expect(vacSky.skyState).toBe('night');

    // Veridia carries its custom jade-amber atmosphere palette into SkySnapshot
    const verSky = computeSkySnapshot(sys, 'veridia', 0, 0, 0);
    expect(verSky.atmosphere?.hasAtmosphere).toBe(true);
    expect(verSky.atmosphere?.skyMidHex).toBe('#4b8a76');
  });
});
