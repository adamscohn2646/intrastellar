import { AU_KM, DEG2RAD, M_EARTH_KG, M_SUN_KG, RAD2DEG, R_EARTH_KM } from './constants.js';
import { summarizeAtmosphere } from './launch.js';
import {
  computeOrbitalPeriodDays,
  computeSystemState,
  findBodyConfig,
  rotateX,
  vecAdd,
  vecCross,
  vecDot,
  vecLength,
  vecNormalize,
  vecScale,
  vecSub,
} from './physics.js';
import type {
  BodyState,
  EclipseStatus,
  SkyBodyObservation,
  SkySnapshot,
  SystemConfig,
  Vec3,
} from './types.js';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Exact fraction of circle 1 (radius r1) covered by circle 2 (radius r2) at center separation d.
 */
function circleOverlapFraction(r1: number, r2: number, d: number): number {
  if (r1 <= 0 || r2 <= 0) return 0;
  if (d >= r1 + r2) return 0;
  if (d <= Math.abs(r1 - r2)) {
    if (r2 >= r1) return 1;
    return (r2 * r2) / (r1 * r1);
  }
  const r1Sq = r1 * r1;
  const r2Sq = r2 * r2;
  const alpha = Math.acos(clamp((d * d + r1Sq - r2Sq) / (2 * d * r1), -1, 1));
  const beta = Math.acos(clamp((d * d + r2Sq - r1Sq) / (2 * d * r2), -1, 1));
  const overlapArea =
    r1Sq * alpha +
    r2Sq * beta -
    0.5 * Math.sqrt(Math.max(0, (-d + r1 + r2) * (d + r1 - r2) * (d - r1 + r2) * (d + r1 + r2)));
  return clamp(overlapArea / (Math.PI * r1Sq), 0, 1);
}

interface ObserverFrame {
  zenith: Vec3;
  north: Vec3;
  east: Vec3;
  surfacePosKm: Vec3;
  localSolarTimeHours: number;
}

function buildObserverFrame(
  system: SystemConfig,
  observerId: string,
  states: Map<string, BodyState>,
  timeDays: number,
  latitudeDeg: number,
  longitudeDeg: number
): ObserverFrame {
  const cfg = findBodyConfig(system, observerId);
  const obsState = states.get(observerId);
  const starState = states.get(system.star.id);
  if (!cfg || !obsState || !starState) {
    throw new Error(`Unknown observer body: ${observerId}`);
  }

  let northAxis: Vec3;
  let primeMeridian: Vec3;

  if (cfg.type === 'planet') {
    const tiltRad = cfg.planet.axialTiltDeg * DEG2RAD;
    northAxis = vecNormalize(rotateX({ x: 0, y: 0, z: 1 }, tiltRad));
    const eqX: Vec3 = { x: 1, y: 0, z: 0 };
    const eqY = vecNormalize(rotateX({ x: 0, y: 1, z: 0 }, tiltRad));
    const rotH = Math.abs(cfg.planet.rotationPeriodHours) > 1e-4 ? cfg.planet.rotationPeriodHours : 24;
    const rotRad = ((timeDays * 24) / rotH) * 2 * Math.PI;
    primeMeridian = vecNormalize(
      vecAdd(vecScale(eqX, Math.cos(rotRad)), vecScale(eqY, Math.sin(rotRad)))
    );
  } else {
    // Moon
    const { moon, parent } = cfg;
    const parentTiltRad = parent.axialTiltDeg * DEG2RAD;
    const parentMassKg = parent.massEarth * M_EARTH_KG;
    const moonMassKg = moon.massEarth * M_EARTH_KG;
    const moonPeriodDays = computeOrbitalPeriodDays(moon.semiMajorAxisKm, parentMassKg, moonMassKg);

    if (moon.tidallyLocked) {
      // North axis aligned with parent's tilted equatorial normal; lon=0 faces mean parent direction
      // This naturally produces optical libration in longitude & latitude when e > 0 or i > 0!
      northAxis = vecNormalize(rotateX({ x: 0, y: 0, z: 1 }, parentTiltRad));
      const meanLonRad =
        (moon.lonAscendingNodeDeg + moon.argPeriapsisDeg + moon.meanAnomalyAtEpochDeg) * DEG2RAD +
        ((2 * Math.PI) / moonPeriodDays) * timeDays;
      // Vector from moon toward parent at mean longitude is (-cos(lambda), -sin(lambda), 0) in parent equatorial plane
      const toParentEq: Vec3 = {
        x: -Math.cos(meanLonRad),
        y: -Math.sin(meanLonRad),
        z: 0,
      };
      primeMeridian = vecNormalize(rotateX(toParentEq, parentTiltRad));
    } else {
      const totalTiltRad = (parent.axialTiltDeg + moon.axialTiltDeg) * DEG2RAD;
      northAxis = vecNormalize(rotateX({ x: 0, y: 0, z: 1 }, totalTiltRad));
      const eqX: Vec3 = { x: 1, y: 0, z: 0 };
      const eqY = vecNormalize(rotateX({ x: 0, y: 1, z: 0 }, totalTiltRad));
      const rotH = Math.abs(moon.rotationPeriodHours) > 1e-4 ? moon.rotationPeriodHours : 24;
      const rotRad = ((timeDays * 24) / rotH) * 2 * Math.PI;
      primeMeridian = vecNormalize(
        vecAdd(vecScale(eqX, Math.cos(rotRad)), vecScale(eqY, Math.sin(rotRad)))
      );
    }
  }

  const eastEq = vecNormalize(vecCross(northAxis, primeMeridian));
  const latRad = clamp(latitudeDeg, -89.9, 89.9) * DEG2RAD;
  const lonRad = longitudeDeg * DEG2RAD;

  // Local zenith on sphere
  const eqDir = vecNormalize(
    vecAdd(vecScale(primeMeridian, Math.cos(lonRad)), vecScale(eastEq, Math.sin(lonRad)))
  );
  const zenith = vecNormalize(
    vecAdd(vecScale(eqDir, Math.cos(latRad)), vecScale(northAxis, Math.sin(latRad)))
  );

  // Local East = normalize(northAxis x zenith), Local North = normalize(zenith x East)
  let east = vecCross(northAxis, zenith);
  if (vecLength(east) < 1e-6) {
    east = eastEq;
  } else {
    east = vecNormalize(east);
  }
  const north = vecNormalize(vecCross(zenith, east));

  // Local solar time: angle between observer meridian (eqDir) and Sun projection onto equatorial plane
  const toSun = vecNormalize(vecSub(starState.positionKm, obsState.positionKm));
  const sunEqProj = vecSub(toSun, vecScale(northAxis, vecDot(toSun, northAxis)));
  let localSolarTimeHours = 12;
  if (vecLength(sunEqProj) > 1e-6) {
    const sunEqDir = vecNormalize(sunEqProj);
    const localEastAtEq = vecNormalize(vecCross(northAxis, eqDir));
    const cosH = vecDot(eqDir, sunEqDir);
    const sinH = vecDot(localEastAtEq, sunEqDir);
    // When sun is along eqDir (hour angle 0), it is local noon (12:00).
    // When sun is toward east (+sinH), it is morning (<12:00).
    const hourAngleRad = Math.atan2(-sinH, cosH);
    localSolarTimeHours = (((12 + (hourAngleRad * 12) / Math.PI) % 24) + 24) % 24;
  }

  const surfacePosKm = vecAdd(obsState.positionKm, vecScale(zenith, obsState.radiusKm));
  return { zenith, north, east, surfacePosKm, localSolarTimeHours };
}

/**
 * Compute apparent magnitude estimate for visual prioritization in the sky dome.
 */
function estimateApparentMagnitude(
  body: BodyState,
  distFromObsKm: number,
  distFromStarAU: number,
  starLuminositySolar: number,
  illuminatedFraction: number,
  albedo: number
): number {
  if (body.kind === 'star') {
    const distAU = Math.max(1e-4, distFromObsKm / AU_KM);
    return -26.74 - 2.5 * Math.log10(starLuminositySolar / (distAU * distAU));
  }
  // Reflected light scaling referenced to full Moon (-12.74 at 384,400 km, R=1737 km, albedo=0.12, 1 AU)
  const relRadius = body.radiusKm / 1737.4;
  const relDistObs = 384_400 / Math.max(1, distFromObsKm);
  const relAlbedo = Math.max(0.05, albedo) / 0.12;
  const relFlux =
    (starLuminositySolar / Math.max(1e-4, distFromStarAU * distFromStarAU)) *
    relRadius *
    relRadius *
    relDistObs *
    relDistObs *
    relAlbedo *
    Math.max(0.01, illuminatedFraction);
  return -12.74 - 2.5 * Math.log10(Math.max(1e-12, relFlux));
}

/**
 * Compute full surface sky snapshot from any planet or moon at (lat, lon, timeDays).
 */
export function computeSkySnapshot(
  system: SystemConfig,
  observerId: string,
  timeDays: number,
  latitudeDeg: number,
  longitudeDeg: number,
  precomputedStates?: Map<string, BodyState>
): SkySnapshot {
  const states = precomputedStates ?? computeSystemState(system, timeDays);
  const obsState = states.get(observerId);
  const starState = states.get(system.star.id);
  if (!obsState || !starState) {
    throw new Error(`Invalid observer ${observerId}`);
  }

  const frame = buildObserverFrame(
    system,
    observerId,
    states,
    timeDays,
    latitudeDeg,
    longitudeDeg
  );

  // Build quick albedo lookup
  const albedoMap = new Map<string, number>();
  for (const p of system.planets) {
    albedoMap.set(p.id, p.albedo);
    for (const m of p.moons) albedoMap.set(m.id, m.albedo);
  }

  const toSunVec = vecSub(starState.positionKm, frame.surfacePosKm);
  const distToSunKm = vecLength(toSunVec);
  const dirToSun = vecNormalize(toSunVec);
  const sunAngRadiusRad = Math.atan2(starState.radiusKm, distToSunKm);

  let bestEclipse: EclipseStatus = {
    isEclipsed: false,
    type: 'none',
    occulterId: null,
    occulterName: null,
    coverageFraction: 0,
  };

  const observations: SkyBodyObservation[] = [];

  for (const [id, body] of states.entries()) {
    if (id === observerId) continue;

    const rel = vecSub(body.positionKm, frame.surfacePosKm);
    const distKm = Math.max(1, vecLength(rel));
    const dir = vecScale(rel, 1 / distKm);

    const upComp = clamp(vecDot(dir, frame.zenith), -1, 1);
    const northComp = vecDot(dir, frame.north);
    const eastComp = vecDot(dir, frame.east);

    const altitudeDeg = Math.asin(upComp) * RAD2DEG;
    const azimuthDeg = ((Math.atan2(eastComp, northComp) * RAD2DEG) % 360 + 360) % 360;
    const angRadiusRad = Math.atan2(body.radiusKm, distKm);
    const angularDiameterDeg = 2 * angRadiusRad * RAD2DEG;
    const angularDiameterArcmin = angularDiameterDeg * 60;

    let phaseAngleDeg = 0;
    let illuminatedFraction = 1;
    let sunDirectionAngleDeg = 0;

    if (body.kind !== 'star') {
      const bodyToStar = vecNormalize(vecSub(starState.positionKm, body.positionKm));
      const bodyToObs = vecNormalize(vecSub(frame.surfacePosKm, body.positionKm));
      const cosPhase = clamp(vecDot(bodyToStar, bodyToObs), -1, 1);
      phaseAngleDeg = Math.acos(cosPhase) * RAD2DEG;
      illuminatedFraction = 0.5 * (1 + cosPhase);

      // Compute direction on sky plane from body toward the Sun (for accurate crescent orientation)
      const localRight = vecNormalize(vecCross(dir, frame.zenith));
      const localUp = vecNormalize(vecCross(localRight, dir));
      const sunDotRight = vecDot(dirToSun, localRight);
      const sunDotUp = vecDot(dirToSun, localUp);
      sunDirectionAngleDeg = Math.atan2(sunDotUp, sunDotRight) * RAD2DEG;

      // Eclipse check: is this body blocking the Sun?
      if (distKm < distToSunKm) {
        const cosSep = clamp(vecDot(dir, dirToSun), -1, 1);
        const sepRad = Math.acos(cosSep);
        if (sepRad < sunAngRadiusRad + angRadiusRad) {
          const coverage = circleOverlapFraction(sunAngRadiusRad, angRadiusRad, sepRad);
          if (coverage > bestEclipse.coverageFraction) {
            let eType: EclipseStatus['type'] = 'partial';
            if (angRadiusRad >= sunAngRadiusRad && sepRad <= angRadiusRad - sunAngRadiusRad) {
              eType = 'total';
            } else if (angRadiusRad < sunAngRadiusRad && sepRad <= sunAngRadiusRad - angRadiusRad) {
              eType = 'annular';
            }
            bestEclipse = {
              isEclipsed: coverage > 0.001,
              type: coverage > 0.001 ? eType : 'none',
              occulterId: body.id,
              occulterName: body.name,
              coverageFraction: coverage,
            };
          }
        }
      }
    }

    const distFromStarAU = vecLength(vecSub(body.positionKm, starState.positionKm)) / AU_KM;
    const apparentMagnitude = estimateApparentMagnitude(
      body,
      distKm,
      distFromStarAU,
      system.star.luminositySolar,
      illuminatedFraction,
      albedoMap.get(body.id) ?? 0.3
    );

    // Ring tilt angle as viewed from observer
    let ringTiltDeg: number | undefined;
    if (body.rings) {
      const ringNormal = vecNormalize(rotateX({ x: 0, y: 0, z: 1 }, body.axialTiltDeg * DEG2RAD));
      const sinTilt = clamp(vecDot(vecScale(dir, -1), ringNormal), -1, 1);
      ringTiltDeg = Math.asin(sinTilt) * RAD2DEG;
    }

    observations.push({
      id: body.id,
      name: body.name,
      kind: body.kind,
      color: body.color,
      habitability: body.habitability,
      azimuthDeg,
      altitudeDeg,
      distanceKm: distKm,
      angularDiameterDeg,
      angularDiameterArcmin,
      illuminatedFraction,
      phaseAngleDeg,
      sunDirectionAngleDeg,
      apparentMagnitude,
      visibleDisc: angularDiameterArcmin >= 1.5,
      aboveHorizon: altitudeDeg + angularDiameterDeg * 0.5 >= -0.5,
      rings: body.rings,
      ringTiltDeg,
    });
  }

  // Sort by apparent size (largest discs first), then brightness
  observations.sort((a, b) => b.angularDiameterDeg - a.angularDiameterDeg || a.apparentMagnitude - b.apparentMagnitude);

  const sunObs = observations.find((o) => o.kind === 'star');
  const sunAltitudeDeg = sunObs ? sunObs.altitudeDeg : -90;

  const obsCfg = findBodyConfig(system, observerId);
  const atmosphere = obsCfg
    ? obsCfg.type === 'planet'
      ? summarizeAtmosphere(obsCfg.planet.atmosphere, obsCfg.planet.habitability !== 'none')
      : summarizeAtmosphere(obsCfg.moon.atmosphere, obsCfg.moon.habitability !== 'none')
    : undefined;

  let skyState: SkySnapshot['skyState'] = 'night';
  if (atmosphere && !atmosphere.hasAtmosphere) {
    // Airless worlds always have a black starry sky (unless eclipsed)
    skyState = bestEclipse.type === 'total' && sunAltitudeDeg > -2 ? 'eclipse_totality' : 'night';
  } else if (bestEclipse.type === 'total' && sunAltitudeDeg > -2) {
    skyState = 'eclipse_totality';
  } else if (sunAltitudeDeg >= 8) {
    skyState = 'day';
  } else if (sunAltitudeDeg >= 0) {
    skyState = 'golden';
  } else if (sunAltitudeDeg >= -6) {
    skyState = 'civil_twilight';
  } else if (sunAltitudeDeg >= -12) {
    skyState = 'nautical_twilight';
  }

  return {
    observerId,
    observerName: obsState.name,
    timeDays,
    latitudeDeg,
    longitudeDeg,
    localSolarTimeHours: frame.localSolarTimeHours,
    sunAltitudeDeg,
    skyState,
    atmosphere,
    eclipse: bestEclipse,
    bodies: observations,
  };
}

/**
 * Lightweight solar eclipse check at the center of a body (used for fast year-long eclipse scans).
 */
export function checkBodySolarEclipse(
  system: SystemConfig,
  bodyId: string,
  timeDays: number,
  precomputedStates?: Map<string, BodyState>
): EclipseStatus {
  const states = precomputedStates ?? computeSystemState(system, timeDays);
  const obs = states.get(bodyId);
  const star = states.get(system.star.id);
  if (!obs || !star) {
    return { isEclipsed: false, type: 'none', occulterId: null, occulterName: null, coverageFraction: 0 };
  }

  const toSun = vecSub(star.positionKm, obs.positionKm);
  const distSun = vecLength(toSun);
  const dirSun = vecScale(toSun, 1 / distSun);
  const rSun = Math.atan2(star.radiusKm, distSun);

  let best: EclipseStatus = {
    isEclipsed: false,
    type: 'none',
    occulterId: null,
    occulterName: null,
    coverageFraction: 0,
  };

  for (const [id, other] of states.entries()) {
    if (id === bodyId || id === system.star.id) continue;
    const toOther = vecSub(other.positionKm, obs.positionKm);
    const distOther = vecLength(toOther);
    if (distOther >= distSun || distOther <= 1) continue;
    const dirOther = vecScale(toOther, 1 / distOther);
    const cosSep = clamp(vecDot(dirOther, dirSun), -1, 1);
    if (cosSep < 0.9) continue; // fast reject (>25 deg away from Sun)

    const sep = Math.acos(cosSep);
    const rOther = Math.atan2(other.radiusKm, distOther);
    if (sep < rSun + rOther) {
      const cov = circleOverlapFraction(rSun, rOther, sep);
      if (cov > best.coverageFraction) {
        let eType: EclipseStatus['type'] = 'partial';
        if (rOther >= rSun && sep <= rOther - rSun) eType = 'total';
        else if (rOther < rSun && sep <= rSun - rOther) eType = 'annular';
        best = {
          isEclipsed: cov > 0.005,
          type: cov > 0.005 ? eType : 'none',
          occulterId: other.id,
          occulterName: other.name,
          coverageFraction: cov,
        };
      }
    }
  }
  return best;
}
