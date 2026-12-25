import {
  AU_KM,
  DEG2RAD,
  M_EARTH_KG,
  M_SUN_KG,
  RAD2DEG,
  R_EARTH_KM,
  SOLAR_CONSTANT_WM2,
  STEFAN_BOLTZMANN,
} from './constants.js';
import { formatUSD } from './launch.js';
import {
  computeMoonMetrics,
  computeOrbitalPeriodDays,
  computePlanetMetrics,
  computeSystemState,
  findBodyConfig,
  rotateX,
  vecDot,
  vecLength,
  vecNormalize,
  vecSub,
} from './physics.js';
import { checkBodySolarEclipse } from './sky.js';
import type {
  AlmanacReport,
  CulturalEvent,
  EclipseEvent,
  SeasonalSample,
  SystemConfig,
  TidalSample,
} from './types.js';

// Reference Earth-Moon tidal factor: M_moon(Earth masses) / d_moon(km)^3
// Moon mass = 0.012300 M_earth, mean distance = 384,400 km
const EARTH_LUNAR_TIDE_REF = 0.0123 / Math.pow(384_400, 3);

/**
 * Compute full multi-cycle Almanac, Seasons, Eclipses, Multi-Moon Tides, and TTRPG Cultural Hooks
 * for any planet or moon in the system.
 */
export function computeAlmanac(system: SystemConfig, bodyId: string): AlmanacReport {
  const found = findBodyConfig(system, bodyId);
  if (!found) {
    throw new Error(`Body not found: ${bodyId}`);
  }

  const isMoon = found.type === 'moon';
  const metrics = isMoon
    ? computeMoonMetrics(found.moon, found.parent, system.star)
    : computePlanetMetrics(found.planet, system.star);

  const starMassKg = system.star.massSolar * M_SUN_KG;
  const hostPlanet = isMoon ? found.parent : found.planet;
  const solarYearDays = computeOrbitalPeriodDays(
    hostPlanet.semiMajorAxisAU * AU_KM,
    starMassKg,
    hostPlanet.massEarth * M_EARTH_KG
  );

  const analysisWindowDays = Math.min(Math.max(solarYearDays, 60), 1400);
  const localDaysPerYear = (solarYearDays * 24) / Math.max(0.1, metrics.solarDayHours);
  const moonsOrCyclesPerYear = isMoon
    ? solarYearDays / Math.max(0.1, metrics.orbitalPeriodDays)
    : found.planet.moons.length;

  // ---------------------------------------------------------------------------
  // 1. Seasonal Insolation & Temperature Sweep (180 points across 1 solar year)
  // ---------------------------------------------------------------------------
  const seasonalSteps = 180;
  const seasonalSamples: SeasonalSample[] = [];
  const effectiveTiltDeg = isMoon
    ? found.moon.tidallyLocked
      ? found.parent.axialTiltDeg
      : found.parent.axialTiltDeg + found.moon.axialTiltDeg
    : found.planet.axialTiltDeg;
  const northAxis = vecNormalize(rotateX({ x: 0, y: 0, z: 1 }, effectiveTiltDeg * DEG2RAD));
  const albedo = isMoon ? found.moon.albedo : found.planet.albedo;
  const greenhouseK = isMoon ? found.moon.greenhouseK : found.planet.greenhouseK;

  let minTempC = Infinity;
  let maxTempC = -Infinity;
  let minIns = Infinity;
  let maxIns = -Infinity;

  for (let i = 0; i <= seasonalSteps; i++) {
    const t = (i / seasonalSteps) * analysisWindowDays;
    const states = computeSystemState(system, t);
    const bodyState = states.get(bodyId)!;
    const starState = states.get(system.star.id)!;

    const toStar = vecSub(starState.positionKm, bodyState.positionKm);
    const distAU = vecLength(toStar) / AU_KM;
    const dirStar = vecNormalize(toStar);
    const subsolarLatitudeDeg = Math.asin(Math.max(-1, Math.min(1, vecDot(dirStar, northAxis)))) * RAD2DEG;

    const insolationWM2 = (system.star.luminositySolar / (distAU * distAU)) * SOLAR_CONSTANT_WM2;

    let giantshineWM2 = 0;
    if (isMoon) {
      const parentState = states.get(found.parent.id)!;
      const dMoonKm = Math.max(1, vecLength(vecSub(parentState.positionKm, bodyState.positionKm)));
      const pRadiusKm = found.parent.radiusEarth * R_EARTH_KM;
      const toParent = vecNormalize(vecSub(parentState.positionKm, bodyState.positionKm));
      const parentPhaseFactor = 0.5 * (1 - vecDot(toParent, dirStar));
      giantshineWM2 =
        insolationWM2 *
        found.parent.albedo *
        Math.pow(pRadiusKm / dMoonKm, 2) *
        Math.max(0.05, parentPhaseFactor);
    }

    const eclipse = checkBodySolarEclipse(system, bodyId, t, states);
    // Mid-latitude (35°N) seasonal temperature estimate combining orbital distance + axial tilt + tidal heat
    const latRad = 35 * DEG2RAD;
    const declRad = subsolarLatitudeDeg * DEG2RAD;
    // Daily mean cosine of zenith angle factor at mid-latitude
    const cosH0 = Math.max(-1, Math.min(1, -Math.tan(latRad) * Math.tan(declRad)));
    const H0 = Math.acos(cosH0);
    const seasonalGeoFactor =
      (H0 * Math.sin(latRad) * Math.sin(declRad) + Math.cos(latRad) * Math.cos(declRad) * Math.sin(H0)) /
      Math.PI;
    // Thermal inertia blends global equilibrium (65%) with local seasonal insolation (35%)
    const globalAbs = ((insolationWM2 + giantshineWM2) * (1 - albedo)) / 4 + metrics.tidalHeatingWM2;
    const localAbs =
      ((insolationWM2 * Math.max(0.08, seasonalGeoFactor) + giantshineWM2 * 0.25) * (1 - albedo)) +
      metrics.tidalHeatingWM2;
    const effectiveAbs = 0.65 * globalAbs + 0.35 * localAbs;
    const tempK = Math.pow(Math.max(1, effectiveAbs) / STEFAN_BOLTZMANN, 0.25) + greenhouseK;
    const estimatedTempC = tempK - 273.15;

    minTempC = Math.min(minTempC, estimatedTempC);
    maxTempC = Math.max(maxTempC, estimatedTempC);
    minIns = Math.min(minIns, insolationWM2);
    maxIns = Math.max(maxIns, insolationWM2);

    seasonalSamples.push({
      timeDays: Number(t.toFixed(2)),
      yearFraction: i / seasonalSteps,
      insolationWM2: Number(insolationWM2.toFixed(1)),
      estimatedTempC: Number(estimatedTempC.toFixed(1)),
      giantshineWM2: Number(giantshineWM2.toFixed(2)),
      subsolarLatitudeDeg: Number(subsolarLatitudeDeg.toFixed(1)),
      inEclipse: eclipse.isEclipsed,
    });
  }

  // ---------------------------------------------------------------------------
  // 2. Eclipse Schedule Scan (exact orbit-by-orbit superior conjunction targeting)
  // ---------------------------------------------------------------------------
  const eclipseEvents: EclipseEvent[] = [];
  if (isMoon) {
    const moonPeriod = metrics.orbitalPeriodDays;
    // Scan every moon orbit around superior conjunction (when moon is opposite the Sun behind parent)
    const numOrbits = Math.ceil(analysisWindowDays / moonPeriod);
    for (let k = 0; k < numOrbits; k++) {
      const orbitStart = k * moonPeriod;
      const orbitMid = orbitStart + moonPeriod * 0.5;
      if (orbitStart > analysisWindowDays) break;

      // Coarse 12-point sweep of this single orbit to locate minimum angular separation between parent & Sun
      // (actually we want moon-to-Sun vs moon-to-parent: when moon is behind parent, dot(toSun, toParent) is maximal!)
      let bestT = orbitMid;
      let bestAlign = -2;
      const coarseN = 12;
      for (let j = 0; j < coarseN; j++) {
        const t = orbitStart + (j / coarseN) * moonPeriod;
        if (t > analysisWindowDays) continue;
        const st = computeSystemState(system, t);
        const mPos = st.get(bodyId)!.positionKm;
        const pPos = st.get(found.parent.id)!.positionKm;
        const sPos = st.get(system.star.id)!.positionKm;
        const dSun = vecNormalize(vecSub(sPos, mPos));
        const dPar = vecNormalize(vecSub(pPos, mPos));
        const align = vecDot(dSun, dPar);
        if (align > bestAlign) {
          bestAlign = align;
          bestT = t;
        }
      }

      // Fine search around bestT (±0.14 * moonPeriod in 28 steps) to capture eclipses down to minutes
      const halfSpan = Math.min(0.6, moonPeriod * 0.14);
      const fineSteps = 28;
      const dt = (2 * halfSpan) / fineSteps;
      let active: {
        startDay: number;
        peakDay: number;
        endDay: number;
        maxCoverage: number;
        type: 'partial' | 'annular' | 'total';
        occulterName: string;
      } | null = null;

      for (let j = 0; j <= fineSteps; j++) {
        const t = bestT - halfSpan + j * dt;
        if (t < 0 || t > analysisWindowDays) continue;
        const ecl = checkBodySolarEclipse(system, bodyId, t);
        if (ecl.isEclipsed && ecl.type !== 'none' && ecl.occulterName) {
          if (!active) {
            let lo = Math.max(0, t - dt);
            let hi = t;
            for (let b = 0; b < 6; b++) {
              const mid = 0.5 * (lo + hi);
              if (checkBodySolarEclipse(system, bodyId, mid).isEclipsed) hi = mid;
              else lo = mid;
            }
            active = {
              startDay: hi,
              peakDay: t,
              endDay: t,
              maxCoverage: ecl.coverageFraction,
              type: ecl.type,
              occulterName: ecl.occulterName,
            };
          } else {
            active.endDay = t;
            if (ecl.coverageFraction > active.maxCoverage) {
              active.maxCoverage = ecl.coverageFraction;
              active.peakDay = t;
              active.type = ecl.type;
              active.occulterName = ecl.occulterName;
            }
          }
        } else if (active) {
          let lo = active.endDay;
          let hi = t;
          for (let b = 0; b < 6; b++) {
            const mid = 0.5 * (lo + hi);
            if (checkBodySolarEclipse(system, bodyId, mid).isEclipsed) lo = mid;
            else hi = mid;
          }
          active.endDay = lo;
          const durationHours = Math.max(0.05, (active.endDay - active.startDay) * 24);
          // Avoid duplicates across orbit boundary
          const prev = eclipseEvents[eclipseEvents.length - 1];
          if (!prev || active.startDay - prev.endDay > 0.2) {
            eclipseEvents.push({
              startDay: Number(active.startDay.toFixed(3)),
              peakDay: Number(active.peakDay.toFixed(3)),
              endDay: Number(active.endDay.toFixed(3)),
              durationHours: Number(durationHours.toFixed(2)),
              type: active.type,
              maxCoverage: Number(active.maxCoverage.toFixed(3)),
              occulterName: active.occulterName,
            });
          }
          active = null;
        }
      }
      if (active) {
        const durationHours = Math.max(0.05, (active.endDay - active.startDay) * 24);
        const prev = eclipseEvents[eclipseEvents.length - 1];
        if (!prev || active.startDay - prev.endDay > 0.2) {
          eclipseEvents.push({
            startDay: Number(active.startDay.toFixed(3)),
            peakDay: Number(active.peakDay.toFixed(3)),
            endDay: Number(active.endDay.toFixed(3)),
            durationHours: Number(durationHours.toFixed(2)),
            type: active.type,
            maxCoverage: Number(active.maxCoverage.toFixed(3)),
            occulterName: active.occulterName,
          });
        }
      }
    }
  }

  // Group eclipses into eclipse seasons (clusters separated by > 2.5 moon periods)
  const eclipseSeasonWindows: Array<{ startDay: number; endDay: number; count: number }> = [];
  if (eclipseEvents.length > 0 && isMoon) {
    const gapThreshold = Math.max(5, metrics.orbitalPeriodDays * 2.5);
    let current = {
      startDay: eclipseEvents[0].startDay,
      endDay: eclipseEvents[0].endDay,
      count: 1,
    };
    for (let i = 1; i < eclipseEvents.length; i++) {
      if (eclipseEvents[i].startDay - current.endDay <= gapThreshold) {
        current.endDay = eclipseEvents[i].endDay;
        current.count++;
      } else {
        eclipseSeasonWindows.push(current);
        current = {
          startDay: eclipseEvents[i].startDay,
          endDay: eclipseEvents[i].endDay,
          count: 1,
        };
      }
    }
    eclipseSeasonWindows.push(current);
  }

  // ---------------------------------------------------------------------------
  // 3. Multi-Moon + Gas-Giant + Solar Tidal Forecast (skipped on dry worlds with 0% surface water!)
  // ---------------------------------------------------------------------------
  const hasSurfaceWater = metrics.surfaceWaterPct > 0.5;
  const tidalWindowDays = isMoon
    ? Math.min(analysisWindowDays, Math.max(45, Math.min(180, metrics.orbitalPeriodDays * 16)))
    : Math.min(analysisWindowDays, 120);
  const tidalSteps = 200;
  const tidalSamples: TidalSample[] = [];

  const staticBulgeIndex =
    hasSurfaceWater && isMoon && found.moon.tidallyLocked
      ? found.parent.massEarth / Math.pow(found.moon.semiMajorAxisKm, 3) / EARTH_LUNAR_TIDE_REF
      : 0;

  let sumDynamic = 0;
  let peakDynamic = 0;

  if (hasSurfaceWater) {
    for (let i = 0; i <= tidalSteps; i++) {
      const t = (i / tidalSteps) * tidalWindowDays;
      const states = computeSystemState(system, t);
      const bodyState = states.get(bodyId)!;
      const starState = states.get(system.star.id)!;

      const refTarget = isMoon ? states.get(found.parent.id)! : starState;
      const refDir = vecNormalize(vecSub(refTarget.positionKm, bodyState.positionKm));

      let dynCosSum = 0;
      let dynSinSum = 0;
      let giantLibrationIndex = 0;
      let otherMoonsCos = 0;
      let otherMoonsSin = 0;
      let solarIndex = 0;
      let maxPerturberName = system.star.name;
      let maxPerturberVal = 0;

      const starVec = vecSub(starState.positionKm, bodyState.positionKm);
      const starDistKm = vecLength(starVec);
      const starMassEarth = (system.star.massSolar * M_SUN_KG) / M_EARTH_KG;
      solarIndex = starMassEarth / Math.pow(starDistKm, 3) / EARTH_LUNAR_TIDE_REF;
      const starDir = vecNormalize(starVec);
      const cosStar = Math.max(-1, Math.min(1, vecDot(refDir, starDir)));
      const starAngle = Math.acos(cosStar);
      dynCosSum += solarIndex * Math.cos(2 * starAngle);
      dynSinSum += solarIndex * Math.sin(2 * starAngle);
      if (solarIndex > maxPerturberVal) {
        maxPerturberVal = solarIndex;
        maxPerturberName = system.star.name;
      }

      if (isMoon) {
        const parentState = states.get(found.parent.id)!;
        const dParentKm = Math.max(1, vecLength(vecSub(parentState.positionKm, bodyState.positionKm)));
        const instantGiantTide =
          found.parent.massEarth / Math.pow(dParentKm, 3) / EARTH_LUNAR_TIDE_REF;

        if (found.moon.tidallyLocked) {
          giantLibrationIndex = Math.abs(instantGiantTide - staticBulgeIndex);
          dynCosSum += instantGiantTide - staticBulgeIndex;
        } else {
          giantLibrationIndex = instantGiantTide;
          dynCosSum += instantGiantTide;
        }
        if (giantLibrationIndex > maxPerturberVal) {
          maxPerturberVal = giantLibrationIndex;
          maxPerturberName = `${found.parent.name} ${found.moon.tidallyLocked ? '(eccentricity)' : '(rotation)'}`;
        }

        for (const sibling of found.parent.moons) {
          if (sibling.id === found.moon.id) continue;
          const sibState = states.get(sibling.id)!;
          const toSib = vecSub(sibState.positionKm, bodyState.positionKm);
          const dSibKm = Math.max(100, vecLength(toSib));
          const sibAmp = sibling.massEarth / Math.pow(dSibKm, 3) / EARTH_LUNAR_TIDE_REF;
          const sibDir = vecNormalize(toSib);
          const cosA = Math.max(-1, Math.min(1, vecDot(refDir, sibDir)));
          const angle = Math.acos(cosA);
          const c2 = sibAmp * Math.cos(2 * angle);
          const s2 = sibAmp * Math.sin(2 * angle);
          otherMoonsCos += c2;
          otherMoonsSin += s2;
          dynCosSum += c2;
          dynSinSum += s2;
          if (sibAmp > maxPerturberVal) {
            maxPerturberVal = sibAmp;
            maxPerturberName = sibling.name;
          }
        }
      } else {
        for (const moon of found.planet.moons) {
          const mState = states.get(moon.id)!;
          const toMoon = vecSub(mState.positionKm, bodyState.positionKm);
          const dMoonKm = Math.max(100, vecLength(toMoon));
          const moonAmp = moon.massEarth / Math.pow(dMoonKm, 3) / EARTH_LUNAR_TIDE_REF;
          const moonDir = vecNormalize(toMoon);
          const cosA = Math.max(-1, Math.min(1, vecDot(refDir, moonDir)));
          const angle = Math.acos(cosA);
          const c2 = moonAmp * Math.cos(2 * angle);
          const s2 = moonAmp * Math.sin(2 * angle);
          otherMoonsCos += c2;
          otherMoonsSin += s2;
          dynCosSum += c2;
          dynSinSum += s2;
          if (moonAmp > maxPerturberVal) {
            maxPerturberVal = moonAmp;
            maxPerturberName = moon.name;
          }
        }
      }

      const otherMoonsIndex = Math.hypot(otherMoonsCos, otherMoonsSin);
      const dynamicTideIndex = Math.hypot(dynCosSum, dynSinSum);
      const totalTidalIndex = staticBulgeIndex + dynamicTideIndex;

      sumDynamic += dynamicTideIndex;
      peakDynamic = Math.max(peakDynamic, dynamicTideIndex);

      tidalSamples.push({
        timeDays: Number(t.toFixed(2)),
        totalTidalIndex: Number(totalTidalIndex.toFixed(3)),
        dynamicTideIndex: Number(dynamicTideIndex.toFixed(3)),
        giantLibrationIndex: Number(giantLibrationIndex.toFixed(3)),
        otherMoonsIndex: Number(otherMoonsIndex.toFixed(3)),
        solarIndex: Number(solarIndex.toFixed(3)),
        dominantDriver: maxPerturberName,
      });
    }
  }

  const meanDynamicIndex = tidalSamples.length > 0 ? sumDynamic / tidalSamples.length : 0;
  const variance =
    tidalSamples.length > 0
      ? tidalSamples.reduce((acc, s) => acc + Math.pow(s.dynamicTideIndex - meanDynamicIndex, 2), 0) /
        tidalSamples.length
      : 0;
  const stdDynamic = Math.sqrt(variance);
  const kingTideThreshold =
    hasSurfaceWater && peakDynamic > 0
      ? Math.min(peakDynamic * 0.9, meanDynamicIndex + Math.max(0.04, 1.1 * stdDynamic))
      : 0;

  const kingTideDays: number[] = [];
  if (hasSurfaceWater) {
    for (let i = 1; i < tidalSamples.length - 1; i++) {
      const prev = tidalSamples[i - 1].dynamicTideIndex;
      const curr = tidalSamples[i].dynamicTideIndex;
      const next = tidalSamples[i + 1].dynamicTideIndex;
      if (curr >= kingTideThreshold && curr >= prev && curr > next) {
        if (
          kingTideDays.length === 0 ||
          tidalSamples[i].timeDays - kingTideDays[kingTideDays.length - 1] > 2
        ) {
          kingTideDays.push(tidalSamples[i].timeDays);
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 4. Conjunctions, Cultural Events & Worldbuilding Notes
  // ---------------------------------------------------------------------------
  const culturalEvents: CulturalEvent[] = [];

  for (const season of eclipseSeasonWindows.slice(0, 4)) {
    culturalEvents.push({
      timeDays: Number(season.startDay.toFixed(1)),
      category: 'eclipse_season',
      title: `Eclipse Season (${season.count} eclipses)`,
      summary: `Days ${season.startDay.toFixed(1)}–${season.endDay.toFixed(1)}: ${found.type === 'moon' ? found.parent.name : 'a neighbor'} casts regular shadows across the sub-giant hemisphere.`,
      severity: season.count >= 4 ? 'major' : 'notable',
    });
  }

  for (const ktDay of kingTideDays.slice(0, 5)) {
    const sample = tidalSamples.find((s) => s.timeDays === ktDay);
    culturalEvents.push({
      timeDays: ktDay,
      category: 'king_tide',
      title: `Conjunction King Tide (${sample ? sample.dynamicTideIndex.toFixed(2) : '?'}x Lunar)`,
      summary: `Peak coastal surge driven primarily by ${sample?.dominantDriver ?? 'multi-moon alignment'}.`,
      severity: sample && sample.dynamicTideIndex > meanDynamicIndex * 1.8 ? 'major' : 'notable',
    });
  }

  // Find notable multi-moon close approaches / conjunctions for moons
  if (isMoon && found.parent.moons.length >= 3) {
    const significantSiblings = found.parent.moons.filter(
      (m) => m.id !== found.moon.id && m.massEarth >= 0.02
    );
    if (significantSiblings.length >= 2) {
      let bestConjDay = 0;
      let bestAlignmentScore = Infinity;
      let bestPairNames = '';
      for (let i = 0; i <= 180; i++) {
        const t = (i / 180) * tidalWindowDays;
        const st = computeSystemState(system, t);
        const me = st.get(bodyId)!;
        const dirs = significantSiblings.map((s) => ({
          name: s.name,
          dir: vecNormalize(vecSub(st.get(s.id)!.positionKm, me.positionKm)),
        }));
        for (let a = 0; a < dirs.length; a++) {
          for (let b = a + 1; b < dirs.length; b++) {
            const sepDeg = Math.acos(Math.max(-1, Math.min(1, vecDot(dirs[a].dir, dirs[b].dir)))) * RAD2DEG;
            if (sepDeg < bestAlignmentScore) {
              bestAlignmentScore = sepDeg;
              bestConjDay = t;
              bestPairNames = `${dirs[a].name} & ${dirs[b].name}`;
            }
          }
        }
      }
      if (bestAlignmentScore < 6) {
        culturalEvents.push({
          timeDays: Number(bestConjDay.toFixed(1)),
          category: 'conjunction',
          title: `Tight Twin-Moon Conjunction (${bestAlignmentScore.toFixed(1)}°)`,
          summary: `${bestPairNames} align within ${bestAlignmentScore.toFixed(1)}° in the sky of ${metrics.name}.`,
          severity: bestAlignmentScore < 2 ? 'major' : 'notable',
        });
      }
    }
  }

  if (maxTempC - minTempC >= 25) {
    const peakSample = seasonalSamples.reduce((a, b) => (b.estimatedTempC > a.estimatedTempC ? b : a));
    culturalEvents.push({
      timeDays: peakSample.timeDays,
      category: 'extreme_season',
      title: `Peak Summer (${maxTempC.toFixed(0)}°C mid-lat)`,
      summary: `Annual temperature swing of ${(maxTempC - minTempC).toFixed(0)}°C driven by axial tilt (${effectiveTiltDeg.toFixed(1)}°) and orbital eccentricity.`,
      severity: maxTempC - minTempC >= 40 ? 'major' : 'notable',
    });
  }

  culturalEvents.sort((a, b) => a.timeDays - b.timeDays);

  // Worldbuilding narrative notes
  const worldbuildingNotes: string[] = [];
  if (isMoon && found.moon.tidallyLocked) {
    const parentDiameterDeg =
      2 *
      Math.atan2(found.parent.radiusEarth * R_EARTH_KM, found.moon.semiMajorAxisKm) *
      RAD2DEG;
    worldbuildingNotes.push(
      `Tidally locked to ${found.parent.name}: the gas giant hangs permanently in the sky of the near hemisphere spanning ${parentDiameterDeg.toFixed(1)}° (${(parentDiameterDeg / 0.52).toFixed(0)}x Earth's full Moon), while the far hemisphere never sees it.`
    );
    worldbuildingNotes.push(
      `A single solar "day" lasts ${(metrics.solarDayHours / 24).toFixed(2)} Earth days (${metrics.solarDayHours.toFixed(1)} hrs)—meaning multi-day nights lit by bright "giantshine" on the near side and pitch-dark starlit nights on the far side.`
    );
  } else {
    worldbuildingNotes.push(
      `Free rotation gives a ${metrics.solarDayHours.toFixed(1)}-hour solar day (${localDaysPerYear.toFixed(0)} local days per ${solarYearDays.toFixed(0)}-day year).`
    );
  }

  if (eclipseEvents.length > 0) {
    const maxDur = Math.max(...eclipseEvents.map((e) => e.durationHours));
    worldbuildingNotes.push(
      `${eclipseEvents.length} solar eclipses occur each year across ${eclipseSeasonWindows.length} distinct eclipse season(s), with totality lasting up to ${maxDur.toFixed(1)} hours.`
    );
  } else if (isMoon) {
    worldbuildingNotes.push(
      `High orbital inclination prevents regular eclipses behind ${found.parent.name} during most of the year.`
    );
  }

  if (!hasSurfaceWater) {
    worldbuildingNotes.push(
      `Dry surface (0% open ocean): no marine tidal cycles; crustal strain only.`
    );
  } else if (peakDynamic >= 0.8) {
    worldbuildingNotes.push(
      `${metrics.surfaceWaterPct}% ocean coverage with dynamic tides peaking at ${peakDynamic.toFixed(2)}x Earth's lunar tide (${kingTideDays.length} King Tide surges in ${tidalWindowDays.toFixed(0)} days), shaping coastal architecture and shipping calendars.`
    );
  } else if (staticBulgeIndex > 5) {
    worldbuildingNotes.push(
      `${found.type === 'moon' ? found.parent.name : 'Parent'} pulls a permanent ocean bulge (${staticBulgeIndex.toFixed(0)}x Lunar) across its ${metrics.surfaceWaterPct}% ocean surface, modulated by ${peakDynamic.toFixed(2)}x dynamic tides.`
    );
  }

  worldbuildingNotes.push(
    `Launch economics (${metrics.launch.accessLabel}): ${formatUSD(metrics.launch.effectiveCostPerKgUSD)}/kg (${metrics.launch.atmosphericDragMultiplier}x atmo drag) — passenger + luggage ticket ~${formatUSD(metrics.launch.ticketPersonLuggageUSD)}, Gemini 3.5t ~${formatUSD(metrics.launch.gemini3_5tUSD)}.`
  );

  if (metrics.atmosphere.hasAtmosphere) {
    worldbuildingNotes.push(
      `Atmosphere (${metrics.atmosphere.pressureAtm} atm: ${metrics.atmosphere.n2Pct}% N₂, ${metrics.atmosphere.o2Pct}% O₂, ${metrics.atmosphere.traceGasPct}% ${metrics.atmosphere.traceGasName}): ${metrics.atmosphere.breathabilityLabel}. ${metrics.atmosphere.aerodynamicsNote}`
    );
  } else {
    worldbuildingNotes.push(`Hard vacuum (0 atm): full pressure suits required and retro-propulsive landings only.`);
  }

  return {
    bodyId,
    bodyName: metrics.name,
    isMoon,
    parentName: isMoon ? found.parent.name : system.star.name,
    metrics,
    analysisWindowDays: Number(analysisWindowDays.toFixed(1)),
    calendar: {
      solarDayHours: Number(metrics.solarDayHours.toFixed(2)),
      orbitalPeriodDays: Number(metrics.orbitalPeriodDays.toFixed(3)),
      solarYearDays: Number(solarYearDays.toFixed(2)),
      localDaysPerYear: Number(localDaysPerYear.toFixed(1)),
      moonsOrCyclesPerYear: Number(moonsOrCyclesPerYear.toFixed(1)),
    },
    seasons: {
      minTempC: Number(minTempC.toFixed(1)),
      maxTempC: Number(maxTempC.toFixed(1)),
      tempSwingC: Number((maxTempC - minTempC).toFixed(1)),
      minInsolationWM2: Number(minIns.toFixed(1)),
      maxInsolationWM2: Number(maxIns.toFixed(1)),
      samples: seasonalSamples,
    },
    eclipses: {
      totalCountInWindow: eclipseEvents.length,
      totalEclipsesCount: eclipseEvents.filter((e) => e.type === 'total').length,
      longestDurationHours:
        eclipseEvents.length > 0
          ? Number(Math.max(...eclipseEvents.map((e) => e.durationHours)).toFixed(2))
          : 0,
      eclipseSeasonsCount: eclipseSeasonWindows.length,
      events: eclipseEvents,
    },
    tides: {
      hasSurfaceWater,
      surfaceWaterPct: metrics.surfaceWaterPct,
      staticBulgeIndex: Number(staticBulgeIndex.toFixed(2)),
      meanDynamicIndex: Number(meanDynamicIndex.toFixed(3)),
      peakDynamicIndex: Number(peakDynamic.toFixed(3)),
      kingTideThreshold: Number(kingTideThreshold.toFixed(3)),
      kingTideDays,
      samples: tidalSamples,
    },
    culturalEvents,
    worldbuildingNotes,
  };
}
