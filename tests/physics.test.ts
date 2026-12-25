import { describe, expect, it } from 'vitest';
import { AU_KM, M_EARTH_KG, M_SUN_KG } from '../src/engine/constants.js';
import {
  computeAllMetrics,
  computeHabitableZone,
  computeKeplerPositionKm,
  computeOrbitalPeriodDays,
  computeSystemState,
  solveKepler,
  vecLength,
} from '../src/engine/physics.js';
import { buildHeliosCrownPreset } from '../src/engine/presets.js';

describe('Physics & Orbital Mechanics Engine', () => {
  it('solves Kepler equation accurately across eccentricities', () => {
    for (const e of [0, 0.05, 0.25, 0.65, 0.85]) {
      for (const M of [-2.4, -0.7, 0, 0.9, 2.8, 5.1]) {
        const E = solveKepler(M, e);
        const reconstructed = E - e * Math.sin(E);
        const normM = ((((M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) > Math.PI
          ? (((M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - 2 * Math.PI
          : ((M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI));
        expect(Math.abs(reconstructed - normM)).toBeLessThan(1e-10);
      }
    }
  });

  it('matches Earth orbital period at 1 AU around 1 Solar mass', () => {
    const period = computeOrbitalPeriodDays(AU_KM, M_SUN_KG, M_EARTH_KG);
    expect(period).toBeCloseTo(365.256, 1);
  });

  it('reproduces periapsis and apoapsis distances accurately for eccentric orbits', () => {
    const a = 1_000_000;
    const e = 0.2;
    const period = 10;
    const pPeri = computeKeplerPositionKm(a, e, 0, 0, 0, 0, period, 0);
    const pApo = computeKeplerPositionKm(a, e, 0, 0, 0, 0, period, period / 2);
    expect(vecLength(pPeri)).toBeCloseTo(a * (1 - e), 4);
    expect(vecLength(pApo)).toBeCloseTo(a * (1 + e), 4);
  });

  it('computes sensible Kopparapu habitable zone bounds for Sun-like and F-type stars', () => {
    const sunHz = computeHabitableZone({
      id: 'sun',
      name: 'Sun',
      spectralType: 'G2V',
      massSolar: 1,
      radiusSolar: 1,
      luminositySolar: 1,
      temperatureK: 5780,
      color: '#fff',
    });
    expect(sunHz.conservativeInnerAU).toBeGreaterThan(0.9);
    expect(sunHz.conservativeInnerAU).toBeLessThan(1.0);
    expect(sunHz.conservativeOuterAU).toBeGreaterThan(1.6);
    expect(sunHz.conservativeOuterAU).toBeLessThan(1.75);
  });

  it('computes derived gravity, Hill sphere, and Roche limits for Helios Crown', () => {
    const sys = buildHeliosCrownPreset();
    const metrics = computeAllMetrics(sys);
    const thalassa = metrics.get('aethelgard-thalassa')!;
    const aethelgard = metrics.get('aethelgard')!;

    expect(thalassa.surfaceGravityG).toBeCloseTo(0.145 / (0.618 * 0.618), 3);
    expect(thalassa.rocheLimitKm).toBeGreaterThan(100_000);
    expect(thalassa.periapsisKm).toBeGreaterThan(thalassa.rocheLimitKm!);
    expect(aethelgard.hillSphereKm).toBeGreaterThan(14_000_000);

    const states = computeSystemState(sys, 100);
    expect(states.size).toBe(1 + sys.planets.length + sys.planets.reduce((s, p) => s + p.moons.length, 0));
  });
});
