import { AU_KM, M_EARTH_KG, M_SUN_KG, R_EARTH_KM } from './constants.js';
import {
  computeDensityGcm3,
  computeFluidRocheLimitKm,
  computeHillSphereKm,
  computeOrbitalPeriodDays,
} from './physics.js';
import type {
  MoonConfig,
  PlanetConfig,
  ResonancePair,
  StabilityIssue,
  StabilityReport,
  SystemConfig,
} from './types.js';

const KNOWN_RESONANCES: Array<{ label: string; ratio: number }> = [
  { label: '4:3', ratio: 4 / 3 },
  { label: '3:2', ratio: 3 / 2 },
  { label: '5:3', ratio: 5 / 3 },
  { label: '2:1', ratio: 2 / 1 },
  { label: '5:2', ratio: 5 / 2 },
  { label: '3:1', ratio: 3 / 1 },
  { label: '4:1', ratio: 4 / 1 },
];

function detectResonance(pInner: number, pOuter: number): { label: string; actualRatio: number; errorPercent: number } | null {
  if (pInner <= 0 || pOuter <= pInner) return null;
  const ratio = pOuter / pInner;
  let best: { label: string; actualRatio: number; errorPercent: number } | null = null;

  for (const res of KNOWN_RESONANCES) {
    const err = Math.abs(ratio - res.ratio) / res.ratio;
    if (err <= 0.025 && (!best || err * 100 < best.errorPercent)) {
      best = {
        label: res.label,
        actualRatio: ratio,
        errorPercent: err * 100,
      };
    }
  }
  return best;
}

function mutualHillRadiusKm(
  a1Km: number,
  a2Km: number,
  m1Kg: number,
  m2Kg: number,
  centralMassKg: number
): number {
  const meanA = 0.5 * (a1Km + a2Km);
  return meanA * Math.cbrt((m1Kg + m2Kg) / (3 * centralMassKg));
}

/**
 * Validate orbital stability, collisions, Roche limits, Hill spheres, and mutual Hill spacing
 * across the solar system and every planet's moon system.
 */
export function validateSystemStability(system: SystemConfig): StabilityReport {
  const issues: StabilityIssue[] = [];
  const resonances: ResonancePair[] = [];
  const starMassKg = system.star.massSolar * M_SUN_KG;

  // 1. Check planets around star
  const sortedPlanets = [...system.planets].sort((a, b) => a.semiMajorAxisAU - b.semiMajorAxisAU);
  for (let i = 0; i < sortedPlanets.length - 1; i++) {
    const inner = sortedPlanets[i];
    const outer = sortedPlanets[i + 1];
    const a1Km = inner.semiMajorAxisAU * AU_KM;
    const a2Km = outer.semiMajorAxisAU * AU_KM;
    const apo1 = a1Km * (1 + inner.eccentricity);
    const peri2 = a2Km * (1 - outer.eccentricity);
    const m1 = inner.massEarth * M_EARTH_KG;
    const m2 = outer.massEarth * M_EARTH_KG;

    const p1 = computeOrbitalPeriodDays(a1Km, starMassKg, m1);
    const p2 = computeOrbitalPeriodDays(a2Km, starMassKg, m2);
    const res = detectResonance(p1, p2);
    if (res) {
      resonances.push({
        parentId: system.star.id,
        innerId: inner.id,
        innerName: inner.name,
        outerId: outer.id,
        outerName: outer.name,
        ratioLabel: res.label,
        actualRatio: res.actualRatio,
        errorPercent: res.errorPercent,
      });
    }

    const rHm = mutualHillRadiusKm(a1Km, a2Km, m1, m2, starMassKg);

    if (apo1 >= peri2) {
      const safeOuterAU = (apo1 * 1.05 + 6 * rHm) / ((1 - outer.eccentricity) * AU_KM);
      issues.push({
        severity: 'error',
        code: 'ORBIT_CROSSING',
        bodyIds: [inner.id, outer.id],
        parentId: system.star.id,
        message: `Planets ${inner.name} (apoapsis ${(apo1 / AU_KM).toFixed(3)} AU) and ${outer.name} (periapsis ${(peri2 / AU_KM).toFixed(3)} AU) have crossing orbits.`,
        suggestedValue: {
          bodyId: outer.id,
          field: 'semiMajorAxisAU',
          value: Number(safeOuterAU.toFixed(3)),
        },
      });
      continue;
    }

    const deltaHill = (a2Km - a1Km) / rHm;
    const clearanceHill = (peri2 - apo1) / rHm;
    if (deltaHill < 3.5 || clearanceHill < 2.5) {
      const safeOuterAU = (apo1 + 9 * rHm) / ((1 - outer.eccentricity) * AU_KM);
      issues.push({
        severity: 'error',
        code: 'MUTUAL_HILL_UNSTABLE',
        bodyIds: [inner.id, outer.id],
        parentId: system.star.id,
        message: `Planets ${inner.name} and ${outer.name} are dynamically unstable (${deltaHill.toFixed(1)} mutual Hill radii apart; need >= 3.5).`,
        suggestedValue: {
          bodyId: outer.id,
          field: 'semiMajorAxisAU',
          value: Number(safeOuterAU.toFixed(3)),
        },
      });
    } else if (deltaHill < 8.0 && !res) {
      issues.push({
        severity: 'warning',
        code: 'MUTUAL_HILL_CROWDED',
        bodyIds: [inner.id, outer.id],
        parentId: system.star.id,
        message: `Planets ${inner.name} and ${outer.name} are tightly packed (${deltaHill.toFixed(1)} mutual Hill radii; >= 8 recommended for multi-billion-year stability unless resonant).`,
      });
    } else if (res) {
      issues.push({
        severity: 'info',
        code: 'RESONANCE_LOCK',
        bodyIds: [inner.id, outer.id],
        parentId: system.star.id,
        message: `Planets ${inner.name} and ${outer.name} sit near a ${res.label} mean-motion resonance (${res.actualRatio.toFixed(3)}:1).`,
      });
    }
  }

  // 2. Check moons around each planet
  for (const planet of system.planets) {
    if (planet.moons.length === 0) continue;

    const planetMassKg = planet.massEarth * M_EARTH_KG;
    const planetRadiusKm = planet.radiusEarth * R_EARTH_KM;
    const planetDensity = computeDensityGcm3(planet.massEarth, planet.radiusEarth);
    const planetHillKm = computeHillSphereKm(
      planet.semiMajorAxisAU * AU_KM,
      planet.eccentricity,
      planetMassKg,
      starMassKg
    );
    const maxStableMoonApoKm = planetHillKm * 0.48; // prograde stability bound (~0.4895 R_H)
    const warnMoonApoKm = planetHillKm * 0.40;

    const sortedMoons = [...planet.moons].sort((a, b) => a.semiMajorAxisKm - b.semiMajorAxisKm);

    for (const moon of sortedMoons) {
      const moonDensity = computeDensityGcm3(moon.massEarth, moon.radiusEarth);
      const rocheKm = computeFluidRocheLimitKm(planetRadiusKm, planetDensity, moonDensity);
      const periKm = moon.semiMajorAxisKm * (1 - moon.eccentricity);
      const apoKm = moon.semiMajorAxisKm * (1 + moon.eccentricity);

      if (periKm <= rocheKm) {
        const safeA = Math.ceil((rocheKm * 1.15) / (1 - moon.eccentricity));
        issues.push({
          severity: 'error',
          code: 'ROCHE_BREACH',
          bodyIds: [moon.id],
          parentId: planet.id,
          message: `Moon ${moon.name} dips inside ${planet.name}'s Roche limit (${Math.round(periKm).toLocaleString()} km <= ${Math.round(rocheKm).toLocaleString()} km) and would be torn apart.`,
          suggestedValue: {
            bodyId: moon.id,
            field: 'semiMajorAxisKm',
            value: safeA,
          },
        });
      }

      if (apoKm > maxStableMoonApoKm) {
        const safeA = Math.floor((planetHillKm * 0.38) / (1 + moon.eccentricity));
        issues.push({
          severity: 'error',
          code: 'HILL_SPHERE_BREACH',
          bodyIds: [moon.id],
          parentId: planet.id,
          message: `Moon ${moon.name} extends beyond ${planet.name}'s stable Hill sphere zone (${Math.round(apoKm).toLocaleString()} km > ${Math.round(maxStableMoonApoKm).toLocaleString()} km) and would be stripped by the star.`,
          suggestedValue: {
            bodyId: moon.id,
            field: 'semiMajorAxisKm',
            value: safeA,
          },
        });
      } else if (apoKm > warnMoonApoKm) {
        issues.push({
          severity: 'warning',
          code: 'HILL_SPHERE_MARGINAL',
          bodyIds: [moon.id],
          parentId: planet.id,
          message: `Outer moon ${moon.name} orbits near the edge of ${planet.name}'s prograde stability boundary (${((apoKm / planetHillKm) * 100).toFixed(1)}% of Hill radius).`,
        });
      }
    }

    // Check pairwise moon spacing & resonances
    for (let i = 0; i < sortedMoons.length - 1; i++) {
      const inner: MoonConfig = sortedMoons[i];
      const outer: MoonConfig = sortedMoons[i + 1];
      const m1 = inner.massEarth * M_EARTH_KG;
      const m2 = outer.massEarth * M_EARTH_KG;
      const apo1 = inner.semiMajorAxisKm * (1 + inner.eccentricity);
      const peri2 = outer.semiMajorAxisKm * (1 - outer.eccentricity);

      const p1 = computeOrbitalPeriodDays(inner.semiMajorAxisKm, planetMassKg, m1);
      const p2 = computeOrbitalPeriodDays(outer.semiMajorAxisKm, planetMassKg, m2);
      const res = detectResonance(p1, p2);

      if (res) {
        resonances.push({
          parentId: planet.id,
          innerId: inner.id,
          innerName: inner.name,
          outerId: outer.id,
          outerName: outer.name,
          ratioLabel: res.label,
          actualRatio: res.actualRatio,
          errorPercent: res.errorPercent,
        });
      }

      const rHm = mutualHillRadiusKm(
        inner.semiMajorAxisKm,
        outer.semiMajorAxisKm,
        m1,
        m2,
        planetMassKg
      );

      if (apo1 >= peri2) {
        const safeA = Math.ceil((apo1 * 1.04 + 6 * rHm) / (1 - outer.eccentricity));
        issues.push({
          severity: 'error',
          code: 'ORBIT_CROSSING',
          bodyIds: [inner.id, outer.id],
          parentId: planet.id,
          message: `Moons ${inner.name} and ${outer.name} around ${planet.name} have crossing orbits (collision risk).`,
          suggestedValue: {
            bodyId: outer.id,
            field: 'semiMajorAxisKm',
            value: safeA,
          },
        });
        continue;
      }

      const deltaHill = (outer.semiMajorAxisKm - inner.semiMajorAxisKm) / rHm;
      const clearanceHill = (peri2 - apo1) / rHm;

      if (deltaHill < 3.5 || clearanceHill < 2.2) {
        const safeA = Math.ceil((apo1 + 7 * rHm) / (1 - outer.eccentricity));
        issues.push({
          severity: 'error',
          code: 'MUTUAL_HILL_UNSTABLE',
          bodyIds: [inner.id, outer.id],
          parentId: planet.id,
          message: `Moons ${inner.name} and ${outer.name} are too close for orbital stability (${deltaHill.toFixed(1)} mutual Hill radii).`,
          suggestedValue: {
            bodyId: outer.id,
            field: 'semiMajorAxisKm',
            value: safeA,
          },
        });
      } else if (deltaHill < 6.5 && !res) {
        issues.push({
          severity: 'warning',
          code: 'MUTUAL_HILL_CROWDED',
          bodyIds: [inner.id, outer.id],
          parentId: planet.id,
          message: `Moons ${inner.name} and ${outer.name} are closely spaced (${deltaHill.toFixed(1)} mutual Hill radii). Consider locking them into a resonance or widening separation.`,
        });
      } else if (res) {
        issues.push({
          severity: 'info',
          code: 'RESONANCE_LOCK',
          bodyIds: [inner.id, outer.id],
          parentId: planet.id,
          message: `Moons ${inner.name} and ${outer.name} are in a ${res.label} orbital resonance (ratio ${res.actualRatio.toFixed(3)}:1).`,
        });
      }
    }
  }

  // 3. Check asteroid belts for planet sweep overlaps
  for (const belt of system.asteroidBelts ?? []) {
    if (belt.innerRadiusAU >= belt.outerRadiusAU) {
      issues.push({
        severity: 'error',
        code: 'ASTEROID_BELT_OVERLAP',
        bodyIds: [belt.id],
        parentId: system.star.id,
        message: `Asteroid belt ${belt.name} has invalid bounds (inner ${belt.innerRadiusAU} AU >= outer ${belt.outerRadiusAU} AU).`,
      });
      continue;
    }
    for (const p of system.planets) {
      const pPeriAU = p.semiMajorAxisAU * (1 - p.eccentricity);
      const pApoAU = p.semiMajorAxisAU * (1 + p.eccentricity);
      if (pApoAU >= belt.innerRadiusAU && pPeriAU <= belt.outerRadiusAU) {
        issues.push({
          severity: 'warning',
          code: 'ASTEROID_BELT_OVERLAP',
          bodyIds: [belt.id, p.id],
          parentId: system.star.id,
          message: `Planet ${p.name} (${p.semiMajorAxisAU.toFixed(2)} AU) sweeps through asteroid belt ${belt.name} (${belt.innerRadiusAU.toFixed(2)}–${belt.outerRadiusAU.toFixed(2)} AU), which would carve resonances and trigger heavy impacts.`,
        });
      }
    }
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;

  return {
    isStable: errorCount === 0,
    errorCount,
    warningCount,
    issues,
    resonances,
  };
}
