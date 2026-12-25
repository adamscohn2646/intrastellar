import {
  AU_KM,
  DAY_SEC,
  DEG2RAD,
  G_KM,
  M_EARTH_KG,
  M_SUN_KG,
  R_EARTH_KM,
  R_SUN_KM,
  SOLAR_CONSTANT_WM2,
  STEFAN_BOLTZMANN,
} from './constants.js';
import { computeLaunchEconomics, summarizeAtmosphere } from './launch.js';
import type {
  BodyMetrics,
  BodyState,
  HabitableZoneBounds,
  MoonConfig,
  PlanetConfig,
  StarConfig,
  SystemConfig,
  Vec3,
} from './types.js';

export function vecAdd(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function vecSub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function vecScale(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

export function vecDot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function vecCross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function vecLength(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

export function vecNormalize(v: Vec3): Vec3 {
  const len = vecLength(v);
  if (len === 0) return { x: 0, y: 0, z: 0 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

export function rotateX(v: Vec3, angleRad: number): Vec3 {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return {
    x: v.x,
    y: v.y * c - v.z * s,
    z: v.y * s + v.z * c,
  };
}

export function rotateZ(v: Vec3, angleRad: number): Vec3 {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return {
    x: v.x * c - v.y * s,
    y: v.x * s + v.y * c,
    z: v.z,
  };
}

/**
 * Kopparapu et al. (2013) approximate Habitable Zone bounds in AU.
 */
export function computeHabitableZone(star: StarConfig): HabitableZoneBounds {
  const tStar = Math.max(2600, Math.min(7200, star.temperatureK)) - 5780;
  const sEff = (s0: number, a: number, b: number, c: number, d: number) =>
    s0 + a * tStar + b * tStar ** 2 + c * tStar ** 3 + d * tStar ** 4;

  const sRecentVenus = sEff(1.776, 2.136e-4, 2.533e-8, -1.332e-11, -3.097e-15);
  const sRunaway = sEff(1.107, 1.332e-4, 1.58e-8, -8.308e-12, -1.931e-15);
  const sMaxGreenhouse = sEff(0.356, 6.171e-5, 1.698e-9, -3.198e-12, -5.575e-16);
  const sEarlyMars = sEff(0.32, 5.547e-5, 1.526e-9, -2.874e-12, -5.011e-16);

  return {
    optimisticInnerAU: Math.sqrt(star.luminositySolar / sRecentVenus),
    conservativeInnerAU: Math.sqrt(star.luminositySolar / sRunaway),
    conservativeOuterAU: Math.sqrt(star.luminositySolar / sMaxGreenhouse),
    optimisticOuterAU: Math.sqrt(star.luminositySolar / sEarlyMars),
  };
}

/**
 * Solve Kepler's equation M = E - e sin(E) via Newton-Raphson.
 */
export function solveKepler(meanAnomalyRad: number, eccentricity: number): number {
  const twoPi = 2 * Math.PI;
  let M = ((meanAnomalyRad % twoPi) + twoPi) % twoPi;
  if (M > Math.PI) M -= twoPi;

  const e = Math.max(0, Math.min(0.95, eccentricity));
  let E = e < 0.8 ? M + e * Math.sin(M) : Math.sign(M || 1) * Math.PI;

  for (let i = 0; i < 12; i++) {
    const f = E - e * Math.sin(E) - M;
    const fp = 1 - e * Math.cos(E);
    const delta = f / fp;
    E -= delta;
    if (Math.abs(delta) < 1e-12) break;
  }
  return E;
}

/**
 * Orbital period in Earth days from semi-major axis (km) and combined mass (kg).
 */
export function computeOrbitalPeriodDays(semiMajorAxisKm: number, centralMassKg: number, bodyMassKg: number): number {
  const mu = G_KM * (centralMassKg + bodyMassKg);
  const periodSec = 2 * Math.PI * Math.sqrt(Math.pow(semiMajorAxisKm, 3) / mu);
  return periodSec / DAY_SEC;
}

/**
 * 3D Keplerian position in the parent's reference frame (km).
 */
export function computeKeplerPositionKm(
  semiMajorAxisKm: number,
  eccentricity: number,
  inclinationDeg: number,
  lonAscendingNodeDeg: number,
  argPeriapsisDeg: number,
  meanAnomalyAtEpochDeg: number,
  orbitalPeriodDays: number,
  timeDays: number
): Vec3 {
  const n = (2 * Math.PI) / orbitalPeriodDays;
  const M = meanAnomalyAtEpochDeg * DEG2RAD + n * timeDays;
  const E = solveKepler(M, eccentricity);

  const cosE = Math.cos(E);
  const sinE = Math.sin(E);
  const sqrtOneMinusE2 = Math.sqrt(Math.max(0, 1 - eccentricity * eccentricity));

  // Perifocal coordinates
  const xOrb = semiMajorAxisKm * (cosE - eccentricity);
  const yOrb = semiMajorAxisKm * sqrtOneMinusE2 * sinE;

  // Rotate by argument of periapsis (w), inclination (i), longitude of ascending node (Omega)
  const w = argPeriapsisDeg * DEG2RAD;
  const inc = inclinationDeg * DEG2RAD;
  const Om = lonAscendingNodeDeg * DEG2RAD;

  const cosW = Math.cos(w);
  const sinW = Math.sin(w);
  const cosI = Math.cos(inc);
  const sinI = Math.sin(inc);
  const cosO = Math.cos(Om);
  const sinO = Math.sin(Om);

  const x =
    (cosO * cosW - sinO * sinW * cosI) * xOrb +
    (-cosO * sinW - sinO * cosW * cosI) * yOrb;
  const y =
    (sinO * cosW + cosO * sinW * cosI) * xOrb +
    (-sinO * sinW + cosO * cosW * cosI) * yOrb;
  const z = sinW * sinI * xOrb + cosW * sinI * yOrb;

  return { x, y, z };
}

export function computeDensityGcm3(massEarth: number, radiusEarth: number): number {
  const massG = massEarth * M_EARTH_KG * 1000;
  const radiusCm = radiusEarth * R_EARTH_KM * 1e5;
  const volCm3 = (4 / 3) * Math.PI * Math.pow(radiusCm, 3);
  return massG / volCm3;
}

export function computeHillSphereKm(
  semiMajorAxisKm: number,
  eccentricity: number,
  bodyMassKg: number,
  parentMassKg: number
): number {
  return semiMajorAxisKm * (1 - eccentricity) * Math.cbrt(bodyMassKg / (3 * parentMassKg));
}

export function computeFluidRocheLimitKm(
  parentRadiusKm: number,
  parentDensityGcm3: number,
  moonDensityGcm3: number
): number {
  return 2.44 * parentRadiusKm * Math.cbrt(parentDensityGcm3 / Math.max(0.1, moonDensityGcm3));
}

/**
 * Rough tidal heating flux (W/m^2) for a moon orbiting a planet using Peale-Cassen-Reynolds scaling.
 * Calibrated so Io (~2.0 W/m^2) and habitable resonant exomoons (~0.05-3 W/m^2) are physically sensible.
 */
export function estimateMoonTidalHeatingWM2(
  moon: MoonConfig,
  parent: PlanetConfig,
  orbitalPeriodDays: number
): number {
  if (moon.eccentricity <= 1e-5) return 0;
  const k2OverQ = 0.0025; // rocky/ocean world effective Love/dissipation ratio
  const n = (2 * Math.PI) / (orbitalPeriodDays * DAY_SEC); // rad/s
  const R = moon.radiusEarth * R_EARTH_KM * 1000; // m
  const a = moon.semiMajorAxisKm * 1000; // m
  const Mparent = parent.massEarth * M_EARTH_KG;
  const G = 6.67430e-11;

  // E_dot = (21/2) * (k2/Q) * (G * M_p^2 * R^5 * n * e^2) / a^6
  const powerWatts =
    (21 / 2) *
    k2OverQ *
    ((G * Mparent * Mparent * Math.pow(R, 5) * n * moon.eccentricity * moon.eccentricity) /
      Math.pow(a, 6));
  const surfaceArea = 4 * Math.PI * R * R;
  return Math.min(250, powerWatts / surfaceArea);
}

export function computePlanetMetrics(planet: PlanetConfig, star: StarConfig): BodyMetrics {
  const starMassKg = star.massSolar * M_SUN_KG;
  const planetMassKg = planet.massEarth * M_EARTH_KG;
  const aKm = planet.semiMajorAxisAU * AU_KM;
  const periodDays = computeOrbitalPeriodDays(aKm, starMassKg, planetMassKg);
  const hz = computeHabitableZone(star);

  const surfaceGravityG = planet.massEarth / (planet.radiusEarth * planet.radiusEarth);
  const radiusKm = planet.radiusEarth * R_EARTH_KM;
  const escapeVelocityKmS = Math.sqrt((2 * G_KM * planetMassKg) / radiusKm);
  const densityGcm3 = computeDensityGcm3(planet.massEarth, planet.radiusEarth);
  const orbitalVelocityKmS = (2 * Math.PI * aKm) / (periodDays * DAY_SEC);
  const hillSphereKm = computeHillSphereKm(aKm, planet.eccentricity, planetMassKg, starMassKg);

  const insolationEarthUnits =
    star.luminositySolar / (planet.semiMajorAxisAU * planet.semiMajorAxisAU);
  const absorbedFlux = (insolationEarthUnits * SOLAR_CONSTANT_WM2 * (1 - planet.albedo)) / 4;
  const equilibriumTempK = Math.pow(Math.max(1, absorbedFlux) / STEFAN_BOLTZMANN, 0.25);
  const surfaceTempC = equilibriumTempK + planet.greenhouseK - 273.15;

  const rotH = planet.rotationPeriodHours;
  const yearHours = periodDays * 24;
  const solarDayHours =
    Math.abs(rotH) < 1e-4
      ? 24
      : Math.abs(1 / (1 / rotH - 1 / yearHours));

  const inHabitableZone =
    planet.semiMajorAxisAU >= hz.optimisticInnerAU &&
    planet.semiMajorAxisAU <= hz.optimisticOuterAU;
  const thermalZone =
    planet.semiMajorAxisAU < hz.optimisticInnerAU
      ? 'inner_hot'
      : planet.semiMajorAxisAU > hz.optimisticOuterAU
      ? 'outer_cold'
      : 'habitable';

  const surfaceWaterPct = Math.max(
    0,
    Math.min(100, planet.surfaceWaterPct ?? (planet.habitability !== 'none' ? 65 : 0))
  );
  const atmosphere = summarizeAtmosphere(planet.atmosphere, planet.habitability !== 'none');
  const launch = computeLaunchEconomics(surfaceGravityG, atmosphere);

  return {
    id: planet.id,
    name: planet.name,
    isMoon: false,
    parentId: star.id,
    surfaceGravityG,
    escapeVelocityKmS,
    densityGcm3,
    orbitalPeriodDays: periodDays,
    orbitalVelocityKmS,
    periapsisKm: aKm * (1 - planet.eccentricity),
    apoapsisKm: aKm * (1 + planet.eccentricity),
    hillSphereKm,
    effectiveRotationHours: rotH,
    solarDayHours: Number.isFinite(solarDayHours) ? solarDayHours : yearHours,
    insolationEarthUnits,
    tidalHeatingWM2: 0,
    equilibriumTempK,
    surfaceTempC,
    surfaceWaterPct,
    surfaceLandPct: Number((100 - surfaceWaterPct).toFixed(1)),
    inHabitableZone,
    thermalZone,
    atmosphere,
    launch,
  };
}

export function computeMoonMetrics(
  moon: MoonConfig,
  parent: PlanetConfig,
  star: StarConfig
): BodyMetrics {
  const parentMassKg = parent.massEarth * M_EARTH_KG;
  const moonMassKg = moon.massEarth * M_EARTH_KG;
  const periodDays = computeOrbitalPeriodDays(moon.semiMajorAxisKm, parentMassKg, moonMassKg);
  const parentPeriodDays = computeOrbitalPeriodDays(
    parent.semiMajorAxisAU * AU_KM,
    star.massSolar * M_SUN_KG,
    parentMassKg
  );
  const hz = computeHabitableZone(star);

  const surfaceGravityG = moon.massEarth / (moon.radiusEarth * moon.radiusEarth);
  const radiusKm = moon.radiusEarth * R_EARTH_KM;
  const escapeVelocityKmS = Math.sqrt((2 * G_KM * moonMassKg) / radiusKm);
  const densityGcm3 = computeDensityGcm3(moon.massEarth, moon.radiusEarth);
  const parentDensity = computeDensityGcm3(parent.massEarth, parent.radiusEarth);
  const rocheLimitKm = computeFluidRocheLimitKm(
    parent.radiusEarth * R_EARTH_KM,
    parentDensity,
    densityGcm3
  );
  const hillSphereKm = computeHillSphereKm(
    moon.semiMajorAxisKm,
    moon.eccentricity,
    moonMassKg,
    parentMassKg
  );
  const orbitalVelocityKmS = (2 * Math.PI * moon.semiMajorAxisKm) / (periodDays * DAY_SEC);

  const insolationEarthUnits =
    star.luminositySolar / (parent.semiMajorAxisAU * parent.semiMajorAxisAU);
  const tidalHeatingWM2 = estimateMoonTidalHeatingWM2(moon, parent, periodDays);
  // Add modest giantshine (~reflected sunlight from gas giant)
  const parentRadiusKm = parent.radiusEarth * R_EARTH_KM;
  const giantshineWM2 =
    insolationEarthUnits *
    SOLAR_CONSTANT_WM2 *
    parent.albedo *
    Math.pow(parentRadiusKm / moon.semiMajorAxisKm, 2) *
    0.25;

  const absorbedFlux =
    (insolationEarthUnits * SOLAR_CONSTANT_WM2 * (1 - moon.albedo)) / 4 +
    (giantshineWM2 * (1 - moon.albedo)) / 4 +
    tidalHeatingWM2;
  const equilibriumTempK = Math.pow(Math.max(1, absorbedFlux) / STEFAN_BOLTZMANN, 0.25);
  const surfaceTempC = equilibriumTempK + moon.greenhouseK - 273.15;

  const effectiveRotationHours = moon.tidallyLocked ? periodDays * 24 : moon.rotationPeriodHours;
  const yearHours = parentPeriodDays * 24;
  const solarDayHours = Math.abs(1 / (1 / effectiveRotationHours - 1 / yearHours));

  const inHabitableZone =
    (parent.semiMajorAxisAU >= hz.optimisticInnerAU &&
      parent.semiMajorAxisAU <= hz.optimisticOuterAU) ||
    (surfaceTempC >= -10 && surfaceTempC <= 45);
  const thermalZone =
    inHabitableZone
      ? 'habitable'
      : parent.semiMajorAxisAU < hz.optimisticInnerAU
      ? 'inner_hot'
      : 'outer_cold';

  const surfaceWaterPct = Math.max(
    0,
    Math.min(100, moon.surfaceWaterPct ?? (moon.habitability !== 'none' ? 60 : 0))
  );
  const atmosphere = summarizeAtmosphere(moon.atmosphere, moon.habitability !== 'none');
  const launch = computeLaunchEconomics(surfaceGravityG, atmosphere);

  return {
    id: moon.id,
    name: moon.name,
    isMoon: true,
    parentId: parent.id,
    surfaceGravityG,
    escapeVelocityKmS,
    densityGcm3,
    orbitalPeriodDays: periodDays,
    orbitalVelocityKmS,
    periapsisKm: moon.semiMajorAxisKm * (1 - moon.eccentricity),
    apoapsisKm: moon.semiMajorAxisKm * (1 + moon.eccentricity),
    hillSphereKm,
    rocheLimitKm,
    effectiveRotationHours,
    solarDayHours: Number.isFinite(solarDayHours) ? solarDayHours : effectiveRotationHours,
    insolationEarthUnits,
    tidalHeatingWM2,
    equilibriumTempK,
    surfaceTempC,
    surfaceWaterPct,
    surfaceLandPct: Number((100 - surfaceWaterPct).toFixed(1)),
    inHabitableZone,
    thermalZone,
    atmosphere,
    launch,
  };
}

export function computeAllMetrics(system: SystemConfig): Map<string, BodyMetrics> {
  const map = new Map<string, BodyMetrics>();
  for (const planet of system.planets) {
    map.set(planet.id, computePlanetMetrics(planet, system.star));
    for (const moon of planet.moons) {
      map.set(moon.id, computeMoonMetrics(moon, planet, system.star));
    }
  }
  return map;
}

/**
 * Compute full heliocentric 3D state of every body in the system at timeDays.
 */
export function computeSystemState(system: SystemConfig, timeDays: number): Map<string, BodyState> {
  const states = new Map<string, BodyState>();
  const starMassKg = system.star.massSolar * M_SUN_KG;

  states.set(system.star.id, {
    id: system.star.id,
    name: system.star.name,
    kind: 'star',
    parentId: null,
    radiusKm: system.star.radiusSolar * R_SUN_KM,
    massKg: starMassKg,
    positionKm: { x: 0, y: 0, z: 0 },
    localPositionKm: { x: 0, y: 0, z: 0 },
    color: system.star.color,
    habitability: 'none',
    axialTiltDeg: 0,
  });

  for (const planet of system.planets) {
    const planetMassKg = planet.massEarth * M_EARTH_KG;
    const planetAKm = planet.semiMajorAxisAU * AU_KM;
    const planetPeriodDays = computeOrbitalPeriodDays(planetAKm, starMassKg, planetMassKg);
    const planetPosKm = computeKeplerPositionKm(
      planetAKm,
      planet.eccentricity,
      planet.inclinationDeg,
      planet.lonAscendingNodeDeg,
      planet.argPeriapsisDeg,
      planet.meanAnomalyAtEpochDeg,
      planetPeriodDays,
      timeDays
    );

    states.set(planet.id, {
      id: planet.id,
      name: planet.name,
      kind: planet.kind,
      parentId: system.star.id,
      radiusKm: planet.radiusEarth * R_EARTH_KM,
      massKg: planetMassKg,
      positionKm: planetPosKm,
      localPositionKm: planetPosKm,
      color: planet.color,
      habitability: planet.habitability,
      rings: planet.rings,
      axialTiltDeg: planet.axialTiltDeg,
    });

    // Regular moons orbit in the planet's tilted equatorial plane (rotated around X by planet axialTiltDeg)
    const parentObliquityRad = planet.axialTiltDeg * DEG2RAD;

    for (const moon of planet.moons) {
      const moonMassKg = moon.massEarth * M_EARTH_KG;
      const moonPeriodDays = computeOrbitalPeriodDays(
        moon.semiMajorAxisKm,
        planetMassKg,
        moonMassKg
      );
      const moonEqPos = computeKeplerPositionKm(
        moon.semiMajorAxisKm,
        moon.eccentricity,
        moon.inclinationDeg,
        moon.lonAscendingNodeDeg,
        moon.argPeriapsisDeg,
        moon.meanAnomalyAtEpochDeg,
        moonPeriodDays,
        timeDays
      );
      const moonLocalPos = rotateX(moonEqPos, parentObliquityRad);
      const moonHelioPos = vecAdd(planetPosKm, moonLocalPos);

      states.set(moon.id, {
        id: moon.id,
        name: moon.name,
        kind: 'moon',
        parentId: planet.id,
        radiusKm: moon.radiusEarth * R_EARTH_KM,
        massKg: moonMassKg,
        positionKm: moonHelioPos,
        localPositionKm: moonLocalPos,
        color: moon.color,
        habitability: moon.habitability,
        axialTiltDeg: moon.tidallyLocked ? planet.axialTiltDeg : moon.axialTiltDeg,
      });
    }
  }

  return states;
}

export function findBodyConfig(
  system: SystemConfig,
  bodyId: string
):
  | { type: 'planet'; planet: PlanetConfig }
  | { type: 'moon'; moon: MoonConfig; parent: PlanetConfig }
  | null {
  for (const planet of system.planets) {
    if (planet.id === bodyId) return { type: 'planet', planet };
    for (const moon of planet.moons) {
      if (moon.id === bodyId) return { type: 'moon', moon, parent: planet };
    }
  }
  return null;
}

export function getPrimaryGasGiant(system: SystemConfig): PlanetConfig | null {
  const giants = system.planets.filter((p) => p.kind === 'gas_giant' || p.kind === 'ice_giant');
  if (giants.length === 0) return null;
  return giants.sort((a, b) => b.moons.length - a.moons.length || b.massEarth - a.massEarth)[0];
}
