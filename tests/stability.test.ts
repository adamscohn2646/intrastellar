import { describe, expect, it } from 'vitest';
import {
  buildHeliosCrownPreset,
  generateRandomSystem,
  STARTER_PRESETS,
} from '../src/engine/presets.js';
import { validateSystemStability } from '../src/engine/stability.js';

describe('Orbital Stability & Collision Validator', () => {
  it('verifies all curated starter presets are 100% dynamically stable', () => {
    for (const preset of STARTER_PRESETS) {
      const sys = preset.build();
      const report = validateSystemStability(sys);
      expect(report.isStable, `Preset ${preset.name} failed stability: ${JSON.stringify(report.issues)}`).toBe(true);
      expect(report.errorCount).toBe(0);
    }
  });

  it('verifies Helios Crown detects its resonant moon chain', () => {
    const sys = buildHeliosCrownPreset();
    const report = validateSystemStability(sys);
    expect(report.isStable).toBe(true);
    expect(report.warningCount).toBe(0);
    expect(report.resonances.some((r) => r.innerName === 'Thalassa' && r.outerName === 'Aurelia' && r.ratioLabel === '2:1')).toBe(true);
    expect(report.resonances.some((r) => r.innerName === 'Aurelia' && r.outerName === 'Sylvanis' && r.ratioLabel === '2:1')).toBe(true);
  });

  it('detects orbit crossings / collisions between moons and suggests a safe fix', () => {
    const sys = buildHeliosCrownPreset();
    const giant = sys.planets.find((p) => p.id === 'aethelgard')!;
    const thalassa = giant.moons.find((m) => m.id === 'aethelgard-thalassa')!;
    // Push Thalassa's eccentricity high enough to cross Aurelia's orbit
    thalassa.eccentricity = 0.65;

    const report = validateSystemStability(sys);
    expect(report.isStable).toBe(false);
    const crossing = report.issues.find((i) => i.code === 'ORBIT_CROSSING');
    expect(crossing).toBeDefined();
    expect(crossing!.suggestedValue).toBeDefined();
  });

  it('detects Roche limit breaches when a moon is dragged too close to the gas giant', () => {
    const sys = buildHeliosCrownPreset();
    const giant = sys.planets.find((p) => p.id === 'aethelgard')!;
    giant.moons[0].semiMajorAxisKm = 95_000;

    const report = validateSystemStability(sys);
    expect(report.isStable).toBe(false);
    expect(report.issues.some((i) => i.code === 'ROCHE_BREACH')).toBe(true);
  });

  it('detects Hill sphere escape when an outer moon orbits too far from the gas giant', () => {
    const sys = buildHeliosCrownPreset();
    const giant = sys.planets.find((p) => p.id === 'aethelgard')!;
    giant.moons[giant.moons.length - 1].semiMajorAxisKm = 12_000_000;

    const report = validateSystemStability(sys);
    expect(report.isStable).toBe(false);
    expect(report.issues.some((i) => i.code === 'HILL_SPHERE_BREACH')).toBe(true);
  });

  it('guarantees 100% stability across 25 randomized systems spanning 15–30 moons', () => {
    for (let i = 0; i < 25; i++) {
      const moonCount = 15 + (i % 16); // covers every count from 15 to 30
      const habitableMoonCount = 2 + (i % 4);
      const hzPlanetCount = i % 2 === 0 ? 3 : 2;
      const sys = generateRandomSystem({
        seed: 1000 + i * 37,
        moonCount,
        habitableMoonCount,
        hzPlanetCount,
      });
      const giant = sys.planets.find((p) => p.kind === 'gas_giant')!;
      expect(giant.moons.length).toBe(moonCount);
      expect(giant.moons.filter((m) => m.habitability !== 'none').length).toBe(habitableMoonCount);

      const report = validateSystemStability(sys);
      expect(
        report.isStable,
        `Seed ${1000 + i * 37} (${moonCount} moons) failed stability: ${JSON.stringify(
          report.issues.filter((x) => x.severity === 'error')
        )}`
      ).toBe(true);
    }
  });
});
