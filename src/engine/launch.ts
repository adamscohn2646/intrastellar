import type {
  AtmosphereConfig,
  AtmosphereSummary,
  LaunchAccessTier,
  LaunchEconomics,
} from './types.js';

// Empirical reference anchor points from user's pulp-sci-fi launch cost table
// (includes higher delta-v + growing structural mass penalty at high gravity)
const GRAVITY_COST_TABLE: Array<{ g: number; costPerKg: number }> = [
  { g: 0.05, costPerKg: 120 },
  { g: 0.2, costPerKg: 320 },
  { g: 0.5, costPerKg: 960 },
  { g: 1.0, costPerKg: 8_000 },
  { g: 2.0, costPerKg: 67_000 },
  { g: 3.0, costPerKg: 240_000 },
  { g: 4.0, costPerKg: 480_000 },
];

/**
 * Smooth log-linear interpolation of base launch cost ($/kg) from surface gravity (g).
 * Exact match at every table anchor (0.2g=$320, 0.5g=$960, 1.0g=$8k, 2.0g=$67k, 3.0g=$240k, 4.0g=$480k).
 */
export function interpolateGravityCostPerKg(gravityG: number): number {
  const g = Math.max(0.02, gravityG);
  const first = GRAVITY_COST_TABLE[0];
  if (g <= first.g) {
    return first.costPerKg * (g / first.g);
  }
  const last = GRAVITY_COST_TABLE[GRAVITY_COST_TABLE.length - 1];
  if (g >= last.g) {
    // Exponential continuation above 4g
    const slope = Math.log(last.costPerKg / GRAVITY_COST_TABLE[GRAVITY_COST_TABLE.length - 2].costPerKg);
    return last.costPerKg * Math.exp(slope * (g - last.g));
  }
  for (let i = 0; i < GRAVITY_COST_TABLE.length - 1; i++) {
    const a = GRAVITY_COST_TABLE[i];
    const b = GRAVITY_COST_TABLE[i + 1];
    if (g >= a.g && g <= b.g) {
      const t = (g - a.g) / (b.g - a.g);
      return Math.exp(Math.log(a.costPerKg) * (1 - t) + Math.log(b.costPerKg) * t);
    }
  }
  return 8_000;
}

/**
 * Atmospheric drag multiplier relative to 1.0 atm Earth sea level.
 * Vacuum avoids aerodynamic drag & fairing penalties (0.86x); thick atmospheres (>1.5 atm)
 * impose steep max-Q & structural drag penalties (up to 1.38x).
 */
export function computeAtmosphericDragMultiplier(pressureAtm: number): number {
  const p = Math.max(0, pressureAtm);
  if (p <= 0.01) return 0.86;
  if (p <= 1.0) {
    // Smooth rise from 0.86 at 0 atm to 1.00 at 1.0 atm
    return Number((0.86 + 0.14 * Math.pow(p, 0.75)).toFixed(3));
  }
  // Steepening penalty above 1.0 atm (2.0 atm -> ~1.19x, 2.5 atm -> ~1.27x)
  return Number(Math.min(1.42, 1.0 + 0.19 * Math.pow(p - 1.0, 0.92)).toFixed(3));
}

export function summarizeAtmosphere(
  atmosphere?: AtmosphereConfig,
  isHabitable = false
): AtmosphereSummary {
  if (!atmosphere || atmosphere.pressureAtm <= 0.005) {
    if (isHabitable) {
      // Fallback Earth-like breathable default if habitable world omitted explicit atmosphere
      return {
        hasAtmosphere: true,
        pressureAtm: 1.0,
        n2Pct: 78,
        o2Pct: 21,
        pO2Atm: 0.21,
        traceGasName: 'Argon & Water Vapor',
        traceGasPct: 1,
        breathability: 'shirt_sleeve',
        breathabilityLabel: 'Shirt-Sleeve Breathable',
        aerodynamicsNote: 'Standard 1 atm air—conventional parachutes and aerobraking.',
        skyZenithHex: '#2b6da6',
        skyMidHex: '#4a90c2',
        skyHorizonHex: '#87bdd6',
      };
    }
    return {
      hasAtmosphere: false,
      pressureAtm: 0,
      n2Pct: 0,
      o2Pct: 0,
      pO2Atm: 0,
      traceGasName: 'None (Vacuum)',
      traceGasPct: 0,
      breathability: 'vacuum',
      breathabilityLabel: 'Hard Vacuum (Suit Required)',
      aerodynamicsNote: 'Zero aerodynamic drag on launch; powered retro-propulsive landing required (no chutes).',
      skyZenithHex: '#050811',
      skyMidHex: '#070b16',
      skyHorizonHex: '#0d1424',
    };
  }

  const p = atmosphere.pressureAtm;
  const pO2 = p * (atmosphere.o2Pct / 100);
  let breathability: AtmosphereSummary['breathability'] = 'unbreathable';
  let breathabilityLabel = 'Unbreathable (Respirator / Suit)';

  if (atmosphere.o2Pct < 8 || atmosphere.n2Pct < 40) {
    breathability = 'unbreathable';
    breathabilityLabel = 'Unbreathable Non-Terran Mix';
  } else if (pO2 < 0.14 || p < 0.48) {
    breathability = 'unbreathable';
    breathabilityLabel = 'Too Thin — Hypoxic (Mask Required)';
  } else if (pO2 > 0.48 || p > 2.8) {
    breathability = 'hyperoxic_caution';
    breathabilityLabel = 'Hyperoxic / High-Pressure Hazard';
  } else if (p < 0.8) {
    breathability = 'adaptable_thin';
    breathabilityLabel = 'Thin Air — Human Adaptable (High-Altitude Feel)';
  } else if (p <= 1.35) {
    breathability = 'shirt_sleeve';
    breathabilityLabel = 'Shirt-Sleeve Breathable';
  } else {
    breathability = 'adaptable_dense';
    breathabilityLabel = 'Dense Heavy Air — Human Adaptable';
  }

  let aerodynamicsNote: string;
  if (p < 0.25) {
    aerodynamicsNote = 'Ultra-thin air: minimal launch drag, but parachutes are ineffective without retro-thrusters.';
  } else if (p < 0.8) {
    aerodynamicsNote = `Thin ${p.toFixed(2)} atm air: lower ascent drag and gentler max-Q, requiring oversized parachutes or fast landing flares.`;
  } else if (p <= 1.35) {
    aerodynamicsNote = `Moderate ${p.toFixed(2)} atm air: classic capsule aerobraking and parachute recovery.`;
  } else {
    aerodynamicsNote = `Thick ${p.toFixed(2)} atm air: heavy aerodynamic launch drag (+${Math.round((computeAtmosphericDragMultiplier(p) - 1) * 100)}% cost penalty), effortless parachutes & easy winged flight.`;
  }

  return {
    hasAtmosphere: true,
    pressureAtm: Number(p.toFixed(2)),
    n2Pct: Number(atmosphere.n2Pct.toFixed(1)),
    o2Pct: Number(atmosphere.o2Pct.toFixed(1)),
    pO2Atm: Number(pO2.toFixed(3)),
    traceGasName: atmosphere.traceGasName,
    traceGasPct: Number(atmosphere.traceGasPct.toFixed(1)),
    breathability,
    breathabilityLabel,
    aerodynamicsNote,
    skyZenithHex: atmosphere.skyZenithHex,
    skyMidHex: atmosphere.skyMidHex,
    skyHorizonHex: atmosphere.skyHorizonHex,
  };
}

/**
 * Compute launch access tier, $/kg with atmospheric drag, per-person + luggage ticket cost,
 * and Gemini / Apollo / Saturn V mission budgets.
 */
export function computeLaunchEconomics(
  surfaceGravityG: number,
  atmosphere: AtmosphereSummary
): LaunchEconomics {
  const baseGravityCostPerKgUSD = interpolateGravityCostPerKg(surfaceGravityG);
  const atmosphericDragMultiplier = computeAtmosphericDragMultiplier(atmosphere.pressureAtm);
  const effectiveCostPerKgUSD = Math.round(baseGravityCostPerKgUSD * atmosphericDragMultiplier);

  let accessTier: LaunchAccessTier;
  let accessLabel: string;
  let ticketEffectiveMassKg: number;
  let reentryProfile: string;

  if (surfaceGravityG <= 0.45) {
    accessTier = 'direct_ship';
    accessLabel = 'Direct Ship Landing & Liftoff';
    // Reusable shuttle / lander seat: ~115 kg person+luggage + ~135 kg cabin/life-support share
    ticketEffectiveMassKg = 250;
    reentryProfile = atmosphere.hasAtmosphere
      ? 'Reusable orbital ships can aerobrake, land, and relaunch directly from surface pads.'
      : 'Direct powered vertical landing and liftoff—cheap routine spacer traffic.';
  } else if (surfaceGravityG <= 0.8) {
    accessTier = 'light_booster';
    accessLabel = 'Booster-Assisted Shuttle';
    // Booster + shuttle seat allocation
    ticketEffectiveMassKg = 400;
    reentryProfile = atmosphere.hasAtmosphere
      ? 'Drop-tank or reusable single-booster ascent; parachute or winged reentry.'
      : 'Staged lander required; routine cargo uses orbital transfer tugs.';
  } else if (surfaceGravityG <= 1.35) {
    accessTier = 'rocket_capsule';
    accessLabel = 'Multi-Stage Rocket & Capsule';
    // Classic Earth-like capsule seat (~115 kg person+luggage + ~485 kg heatshield/capsule/chute overhead)
    ticketEffectiveMassKg = 600;
    reentryProfile = atmosphere.hasAtmosphere
      ? 'Expendable multi-stage rocket to orbit; ablative capsule & parachute splashdown/landing.'
      : 'Heavy multi-stage chemical lander required; surface trips are rare and costly.';
  } else if (surfaceGravityG <= 2.5) {
    accessTier = 'heavy_lift';
    accessLabel = 'Heavy-Lift Only (Rare Surface Trips)';
    ticketEffectiveMassKg = 750;
    reentryProfile = 'Severe structural mass penalty; almost all commerce stays at orbital stations.';
  } else {
    accessTier = 'near_impossible';
    accessLabel = 'Extreme Gravity Well (Effectively Locked)';
    ticketEffectiveMassKg = 900;
    reentryProfile =
      'Multi-billion-dollar multi-stage beasts just to lift a capsule; visits are virtually impossible—trade flows through a tiny permanent orbital delegation.';
  }

  return {
    accessTier,
    accessLabel,
    baseGravityCostPerKgUSD: Math.round(baseGravityCostPerKgUSD),
    atmosphericDragMultiplier,
    effectiveCostPerKgUSD,
    ticketPersonLuggageUSD: Math.round(effectiveCostPerKgUSD * ticketEffectiveMassKg),
    ticketEffectiveMassKg,
    gemini3_5tUSD: Math.round(effectiveCostPerKgUSD * 3_500),
    apollo30tUSD: Math.round(effectiveCostPerKgUSD * 30_000),
    saturnV140tUSD: Math.round(effectiveCostPerKgUSD * 140_000),
    reentryProfile,
  };
}

export function formatUSD(amount: number): string {
  if (amount >= 1_000_000_000) return `$${(amount / 1_000_000_000).toFixed(2)}B`;
  if (amount >= 1_000_000) return `$${(amount / 1_000_000).toFixed(1)}M`;
  if (amount >= 10_000) return `$${Math.round(amount / 1_000)}k`;
  return `$${Math.round(amount).toLocaleString()}`;
}
