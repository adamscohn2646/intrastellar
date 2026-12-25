import { AU_KM, M_EARTH_KG, M_SUN_KG, R_EARTH_KM } from './constants.js';
import {
  computeDensityGcm3,
  computeFluidRocheLimitKm,
  computeHabitableZone,
  computeHillSphereKm,
} from './physics.js';
import type {
  AsteroidBeltConfig,
  HabitabilityTier,
  MoonConfig,
  PlanetConfig,
  PlanetKind,
  SpaceStationConfig,
  StationKind,
  SystemConfig,
} from './types.js';

export interface PresetMetadata {
  id: string;
  name: string;
  tagline: string;
  build: () => SystemConfig;
}

export interface RandomizerOptions {
  seed?: number;
  moonCount?: number; // 15..30
  habitableMoonCount?: number; // 2..5
  hzPlanetCount?: number; // 2..3
  innerPlanetCount?: number; // 0..3
  outerPlanetCount?: number; // 0..3
  includeAsteroidBelt?: boolean;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildMinorMoons(
  prefix: string,
  names: string[],
  startKm: number,
  endKm: number,
  seed: number,
  maxEcc = 0.015
): MoonConfig[] {
  const rng = mulberry32(seed);
  const count = names.length;
  if (count === 0) return [];
  const ratio = count > 1 ? Math.pow(endKm / startKm, 1 / (count - 1)) : 1;
  const palette = ['#94a3b8', '#cbd5e1', '#a8a29e', '#b4a597', '#8fa3b8', '#9ca3af', '#c4b5a5'];

  return names.map((name, idx) => {
    const a = Math.round(startKm * Math.pow(ratio, idx));
    // Realistic icy/rocky minor moons (Mimas / Phoebe / Amalthea / Himalia scale: ~100–350 km radius)
    const massEarth = Number((0.000008 + rng() * 0.000045).toFixed(6));
    const radiusEarth = Number(Math.max(0.018, Math.cbrt(massEarth / 0.35)).toFixed(3));
    const ecc = Number((0.002 + rng() * (maxEcc - 0.002)).toFixed(4));
    const inc = Number(((rng() - 0.5) * 9).toFixed(2));
    return {
      id: `${prefix}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      name,
      massEarth,
      radiusEarth,
      semiMajorAxisKm: a,
      eccentricity: ecc,
      inclinationDeg: inc,
      lonAscendingNodeDeg: Math.round(rng() * 360),
      argPeriapsisDeg: Math.round(rng() * 360),
      meanAnomalyAtEpochDeg: Math.round(rng() * 360),
      tidallyLocked: idx < Math.floor(count * 0.5),
      rotationPeriodHours: Number((9 + rng() * 44).toFixed(1)),
      axialTiltDeg: Number((rng() * 14).toFixed(1)),
      albedo: Number((0.14 + rng() * 0.48).toFixed(2)),
      greenhouseK: 0,
      habitability: 'none',
      color: palette[idx % palette.length],
      notes: idx < 3 ? 'Inner icy/rocky minor moon.' : 'Outer irregular moonlet.',
    };
  });
}

/**
 * Preset 1 (Default): Helios Crown — 3 planets in the habitable zone of an F9V star,
 * including a ringed gas giant with 22 moons (2 intelligent + 2 habitable frontier moons).
 */
export function buildHeliosCrownPreset(): SystemConfig {
  const innerShepherds: MoonConfig[] = [
    {
      id: 'aethelgard-pyra',
      name: 'Pyra',
      massEarth: 0.0012,
      radiusEarth: 0.13,
      semiMajorAxisKm: 235_000,
      eccentricity: 0.006,
      inclinationDeg: 0.2,
      lonAscendingNodeDeg: 18,
      argPeriapsisDeg: 45,
      meanAnomalyAtEpochDeg: 35,
      tidallyLocked: true,
      rotationPeriodHours: 24,
      axialTiltDeg: 0,
      albedo: 0.35,
      greenhouseK: 0,
      habitability: 'none',
      color: '#f59e0b',
      notes: 'Tidally heated volcanic inner moon, glowing amber near the ring edge.',
    },
    {
      id: 'aethelgard-cinder',
      name: 'Cinder',
      massEarth: 0.0005,
      radiusEarth: 0.09,
      semiMajorAxisKm: 292_000,
      eccentricity: 0.005,
      inclinationDeg: 0.35,
      lonAscendingNodeDeg: 112,
      argPeriapsisDeg: 15,
      meanAnomalyAtEpochDeg: 190,
      tidallyLocked: true,
      rotationPeriodHours: 24,
      axialTiltDeg: 0,
      albedo: 0.18,
      greenhouseK: 0,
      habitability: 'none',
      color: '#b45309',
      notes: 'Ring-shepherd basalt moonlet.',
    },
    {
      id: 'aethelgard-vesper',
      name: 'Vesper',
      massEarth: 0.0008,
      radiusEarth: 0.11,
      semiMajorAxisKm: 345_000,
      eccentricity: 0.005,
      inclinationDeg: 0.3,
      lonAscendingNodeDeg: 240,
      argPeriapsisDeg: 90,
      meanAnomalyAtEpochDeg: 295,
      tidallyLocked: true,
      rotationPeriodHours: 24,
      axialTiltDeg: 0,
      albedo: 0.28,
      greenhouseK: 0,
      habitability: 'none',
      color: '#d6b48c',
      notes: 'Inner rocky sentinel between the rings and Thalassa.',
    },
  ];

  // Four major habitable moons in a 1 : 2 : 4 : 8 resonant Laplace-like chain!
  // Period ratio 2:1 => semi-major axis ratio 2^(2/3) = 1.5874
  const majorMoons: MoonConfig[] = [
    {
      id: 'aethelgard-thalassa',
      name: 'Thalassa',
      massEarth: 0.145,
      radiusEarth: 0.618,
      semiMajorAxisKm: 540_000,
      eccentricity: 0.024,
      inclinationDeg: 0.35,
      lonAscendingNodeDeg: 10,
      argPeriapsisDeg: 20,
      meanAnomalyAtEpochDeg: 0,
      tidallyLocked: true,
      rotationPeriodHours: 64,
      axialTiltDeg: 0,
      albedo: 0.28,
      greenhouseK: 54,
      surfaceWaterPct: 82,
      atmosphere: {
        pressureAtm: 0.72,
        n2Pct: 72.5,
        o2Pct: 26.0,
        traceGasName: 'Argon & Ozone',
        traceGasPct: 1.5,
        skyZenithHex: '#1b4785',
        skyMidHex: '#3574b5',
        skyHorizonHex: '#7daed6',
      },
      habitability: 'intelligent',
      speciesName: 'Thalassans',
      color: '#38bdf8',
      atmosphereTint: '#1d4ed8',
      notes:
        'Low-gravity (0.38g) ocean-archipelago moon—small enough for direct ship landings & liftoffs! Thin O₂-enriched air under a crisp cobalt sky and dramatic multi-moon tides.',
    },
    {
      id: 'aethelgard-aurelia',
      name: 'Aurelia',
      massEarth: 0.465,
      radiusEarth: 0.815,
      semiMajorAxisKm: 857_000,
      eccentricity: 0.016,
      inclinationDeg: 0.45,
      lonAscendingNodeDeg: 75,
      argPeriapsisDeg: 130,
      meanAnomalyAtEpochDeg: 115,
      tidallyLocked: true,
      rotationPeriodHours: 128,
      axialTiltDeg: 0,
      albedo: 0.27,
      greenhouseK: 56,
      surfaceWaterPct: 58,
      atmosphere: {
        pressureAtm: 1.18,
        n2Pct: 76.0,
        o2Pct: 22.0,
        traceGasName: 'Argon & Turquoise Vapor',
        traceGasPct: 2.0,
        skyZenithHex: '#256ba3',
        skyMidHex: '#4695c4',
        skyHorizonHex: '#8bc8d8',
      },
      habitability: 'intelligent',
      speciesName: 'Aurelians',
      color: '#34d399',
      atmosphereTint: '#2563eb',
      notes:
        'Temperate 0.70g continental moon in 2:1 resonance with Thalassa. Booster-assisted launches, lush turquoise skies, and two Eclipse Seasons per year.',
    },
    {
      id: 'aethelgard-sylvanis',
      name: 'Sylvanis',
      massEarth: 0.26,
      radiusEarth: 0.71,
      semiMajorAxisKm: 1_360_000,
      eccentricity: 0.014,
      inclinationDeg: 0.6,
      lonAscendingNodeDeg: 160,
      argPeriapsisDeg: 210,
      meanAnomalyAtEpochDeg: 230,
      tidallyLocked: true,
      rotationPeriodHours: 256,
      axialTiltDeg: 0,
      albedo: 0.25,
      greenhouseK: 58,
      surfaceWaterPct: 44,
      atmosphere: {
        pressureAtm: 1.35,
        n2Pct: 77.5,
        o2Pct: 19.5,
        traceGasName: 'Biogenic Violet-Spore Haze',
        traceGasPct: 3.0,
        skyZenithHex: '#3d4c85',
        skyMidHex: '#697ca8',
        skyHorizonHex: '#b8a8c9',
      },
      habitability: 'habitable',
      color: '#4ade80',
      atmosphereTint: '#0d9488',
      notes:
        'Lush 0.52g jungle-wetland moon under a violet-tinted thick sky with no indigenous sapient species—prime frontier for rival expeditions.',
    },
    {
      id: 'aethelgard-boreas',
      name: 'Boreas',
      massEarth: 0.135,
      radiusEarth: 0.61,
      semiMajorAxisKm: 2_160_000,
      eccentricity: 0.018,
      inclinationDeg: 1.1,
      lonAscendingNodeDeg: 285,
      argPeriapsisDeg: 40,
      meanAnomalyAtEpochDeg: 310,
      tidallyLocked: true,
      rotationPeriodHours: 512,
      axialTiltDeg: 0,
      albedo: 0.33,
      greenhouseK: 48,
      surfaceWaterPct: 22,
      atmosphere: {
        pressureAtm: 0.68,
        n2Pct: 71.0,
        o2Pct: 27.0,
        traceGasName: 'Ice-Crystal Golden Haze',
        traceGasPct: 2.0,
        skyZenithHex: '#2c5a7a',
        skyMidHex: '#5c8a9e',
        skyHorizonHex: '#d9c698',
      },
      habitability: 'habitable',
      color: '#7dd3fc',
      atmosphereTint: '#0369a1',
      notes:
        'Cold 0.36g ship-landable frontier moon of frozen polar seas and dry tundra steppes.',
    },
  ];

  const outerNames = [
    'Orpheus',
    'Lyra',
    'Mire',
    'Kestrel',
    'Nyx',
    'Sable',
    'Calypso',
    'Draco',
    'Tethys',
    'Vespera',
    'Opal',
    'Rime',
    'Cairn',
    'Halcyon',
    'Umbra',
  ];
  const outerMoons = buildMinorMoons('aethelgard', outerNames, 3_480_000, 6_180_000, 104729, 0.01);

  return {
    version: 1,
    name: 'Helios Crown',
    description:
      'An F9V star hosting three planets inside its wide habitable zone—two terrestrial homeworlds and a ringed gas giant with 22 moons (2 intelligent + 2 habitable frontier moons).',
    epochName: 'Cycle 0.0 (Vernal Alignment)',
    star: {
      id: 'helios-a',
      name: 'Helios-A',
      spectralType: 'F9V',
      massSolar: 1.12,
      radiusSolar: 1.16,
      luminositySolar: 1.58,
      temperatureK: 6050,
      color: '#fef08a',
    },
    planets: [
      {
        id: 'vulcanis',
        name: 'Vulcanis',
        kind: 'dwarf',
        massEarth: 0.14,
        radiusEarth: 0.52,
        semiMajorAxisAU: 0.38,
        eccentricity: 0.08,
        inclinationDeg: 3.2,
        lonAscendingNodeDeg: 14,
        argPeriapsisDeg: 65,
        meanAnomalyAtEpochDeg: 115,
        axialTiltDeg: 2.0,
        rotationPeriodHours: 112.0,
        albedo: 0.11,
        greenhouseK: 0,
        surfaceWaterPct: 0,
        habitability: 'none',
        color: '#b45309',
        notes: 'Scorched airless iron-rich inner world—automated solar smelters and ore runners.',
        moons: [],
      },
      {
        id: 'sirocco',
        name: 'Sirocco',
        kind: 'terrestrial',
        massEarth: 0.46,
        radiusEarth: 0.78,
        semiMajorAxisAU: 0.64,
        eccentricity: 0.03,
        inclinationDeg: 1.8,
        lonAscendingNodeDeg: 102,
        argPeriapsisDeg: 155,
        meanAnomalyAtEpochDeg: 280,
        axialTiltDeg: 6.5,
        rotationPeriodHours: 58.0,
        albedo: 0.58,
        greenhouseK: 145,
        surfaceWaterPct: 0,
        atmosphere: {
          pressureAtm: 8.5,
          n2Pct: 12.0,
          o2Pct: 0.0,
          traceGasName: 'CO₂ & Sulfuric Clouds',
          traceGasPct: 88.0,
          skyZenithHex: '#8a5216',
          skyMidHex: '#c4812b',
          skyHorizonHex: '#e8b95b',
        },
        habitability: 'none',
        color: '#d97706',
        notes: 'Sulfur-veiled dry hothouse inside the habitable zone with high-altitude aerostat relay buoys.',
        moons: [],
      },
      {
        id: 'kaelor',
        name: 'Kaelor',
        kind: 'terrestrial',
        massEarth: 1.02,
        radiusEarth: 1.01,
        semiMajorAxisAU: 0.98,
        eccentricity: 0.04,
        inclinationDeg: 1.2,
        lonAscendingNodeDeg: 35,
        argPeriapsisDeg: 120,
        meanAnomalyAtEpochDeg: 40,
        axialTiltDeg: 19.5,
        rotationPeriodHours: 26.4,
        albedo: 0.34,
        greenhouseK: 26,
        surfaceWaterPct: 38,
        atmosphere: {
          pressureAtm: 0.92,
          n2Pct: 76.5,
          o2Pct: 21.5,
          traceGasName: 'Ochre Dust & Argon',
          traceGasPct: 2.0,
          skyZenithHex: '#2f6c78',
          skyMidHex: '#6c9899',
          skyHorizonHex: '#d8b589',
        },
        habitability: 'intelligent',
        speciesName: 'Kaelorians',
        color: '#f97316',
        atmosphereTint: '#3b82f6',
        notes: 'Earth-gravity (1.00g) arid canyon & inland-sea world: rockets up, parachute capsules down—most commerce stays at Kaelor Gate.',
        moons: [
          {
            id: 'kaelor-vex',
            name: 'Vex',
            massEarth: 0.008,
            radiusEarth: 0.21,
            semiMajorAxisKm: 280_000,
            eccentricity: 0.035,
            inclinationDeg: 3.5,
            lonAscendingNodeDeg: 60,
            argPeriapsisDeg: 20,
            meanAnomalyAtEpochDeg: 110,
            tidallyLocked: true,
            rotationPeriodHours: 400,
            axialTiltDeg: 0,
            albedo: 0.14,
            greenhouseK: 0,
            surfaceWaterPct: 0,
            habitability: 'none',
            color: '#cbd5e1',
          },
        ],
      },
      {
        id: 'veridia',
        name: 'Veridia',
        kind: 'super_earth',
        massEarth: 9.55,
        radiusEarth: 1.68,
        semiMajorAxisAU: 1.27,
        eccentricity: 0.025,
        inclinationDeg: 0.4,
        lonAscendingNodeDeg: 145,
        argPeriapsisDeg: 200,
        meanAnomalyAtEpochDeg: 170,
        axialTiltDeg: 23.5,
        rotationPeriodHours: 21.8,
        albedo: 0.3,
        greenhouseK: 33,
        surfaceWaterPct: 54,
        atmosphere: {
          pressureAtm: 2.15,
          n2Pct: 83.0,
          o2Pct: 14.5,
          traceGasName: 'Biogenic Jade-Amber Mist',
          traceGasPct: 2.5,
          skyZenithHex: '#1f5a52',
          skyMidHex: '#4b8a76',
          skyHorizonHex: '#c8b878',
        },
        habitability: 'intelligent',
        speciesName: 'Veridians',
        color: '#22c55e',
        atmosphereTint: '#1d4ed8',
        notes:
          'Crushing 3.38g super-Earth near the upper biological limit: multi-billion-dollar launches make visits practically impossible. Only a rare permanent delegation lives space-side at Veridian High Embassy, trading priceless high-g artifacts.',
        moons: [
          {
            id: 'veridia-lumen',
            name: 'Lumen',
            massEarth: 0.011,
            radiusEarth: 0.24,
            semiMajorAxisKm: 260_000,
            eccentricity: 0.025,
            inclinationDeg: 3.2,
            lonAscendingNodeDeg: 10,
            argPeriapsisDeg: 90,
            meanAnomalyAtEpochDeg: 45,
            tidallyLocked: true,
            rotationPeriodHours: 360,
            axialTiltDeg: 0,
            albedo: 0.22,
            greenhouseK: 0,
            surfaceWaterPct: 0,
            habitability: 'none',
            color: '#e2e8f0',
          },
          {
            id: 'veridia-shard',
            name: 'Shard',
            massEarth: 0.0005,
            radiusEarth: 0.09,
            semiMajorAxisKm: 720_000,
            eccentricity: 0.04,
            inclinationDeg: 5.8,
            lonAscendingNodeDeg: 190,
            argPeriapsisDeg: 45,
            meanAnomalyAtEpochDeg: 230,
            tidallyLocked: false,
            rotationPeriodHours: 14.5,
            axialTiltDeg: 8,
            albedo: 0.16,
            greenhouseK: 0,
            surfaceWaterPct: 0,
            habitability: 'none',
            color: '#94a3b8',
          },
        ],
      },
      {
        id: 'aethelgard',
        name: 'Aethelgard',
        kind: 'gas_giant',
        massEarth: 260,
        radiusEarth: 10.6,
        semiMajorAxisAU: 1.78,
        eccentricity: 0.03,
        inclinationDeg: 0.8,
        lonAscendingNodeDeg: 260,
        argPeriapsisDeg: 10,
        meanAnomalyAtEpochDeg: 0,
        axialTiltDeg: 17.0,
        rotationPeriodHours: 10.4,
        albedo: 0.44,
        greenhouseK: 0,
        habitability: 'none',
        color: '#eab308',
        rings: {
          innerRadiusPlanetary: 1.3,
          outerRadiusPlanetary: 2.15,
          color: '#fde68a',
          opacity: 0.55,
        },
        notes:
          'Golden ringed gas giant near the outer habitable zone. Its 17° axial tilt creates dramatic semi-annual Eclipse Seasons across its 22-moon system.',
        moons: [...innerShepherds, ...majorMoons, ...outerMoons],
      },
      {
        id: 'nereus',
        name: 'Nereus',
        kind: 'ice_giant',
        massEarth: 18.5,
        radiusEarth: 4.1,
        semiMajorAxisAU: 4.25,
        eccentricity: 0.045,
        inclinationDeg: 1.9,
        lonAscendingNodeDeg: 88,
        argPeriapsisDeg: 310,
        meanAnomalyAtEpochDeg: 260,
        axialTiltDeg: 28.0,
        rotationPeriodHours: 16.2,
        albedo: 0.41,
        greenhouseK: 0,
        habitability: 'none',
        color: '#38bdf8',
        notes: 'Outer azure ice giant anchoring the distant cold frontier.',
        moons: [
          {
            id: 'nereus-glacies',
            name: 'Glacies',
            massEarth: 0.018,
            radiusEarth: 0.27,
            semiMajorAxisKm: 420_000,
            eccentricity: 0.02,
            inclinationDeg: 1.5,
            lonAscendingNodeDeg: 40,
            argPeriapsisDeg: 80,
            meanAnomalyAtEpochDeg: 120,
            tidallyLocked: true,
            rotationPeriodHours: 150,
            axialTiltDeg: 0,
            albedo: 0.55,
            greenhouseK: 0,
            habitability: 'none',
            color: '#bae6fd',
          },
        ],
      },
      {
        id: 'erebus',
        name: 'Erebus',
        kind: 'dwarf',
        massEarth: 0.055,
        radiusEarth: 0.38,
        semiMajorAxisAU: 6.35,
        eccentricity: 0.07,
        inclinationDeg: 5.4,
        lonAscendingNodeDeg: 215,
        argPeriapsisDeg: 70,
        meanAnomalyAtEpochDeg: 35,
        axialTiltDeg: 42.0,
        rotationPeriodHours: 38.4,
        albedo: 0.48,
        greenhouseK: 0,
        habitability: 'none',
        color: '#94a3b8',
        notes: 'Frozen outer sentinel rock housing deep-space listening arrays and black-site vaults.',
        moons: [],
      },
    ],
    asteroidBelts: [
      {
        id: 'cinder-drift',
        name: 'The Cinder Drift',
        innerRadiusAU: 2.65,
        outerRadiusAU: 3.35,
        inclinationDeg: 2.2,
        density: 'dense',
        composition: 'metallic',
        color: '#c29b6c',
        notes: 'Dense iron-nickel asteroid belt between Aethelgard and Nereus—rich in salvage yards, pirate coves, and claim-jumpers.',
      },
      {
        id: 'frost-veil',
        name: 'The Frost Veil',
        innerRadiusAU: 7.6,
        outerRadiusAU: 9.1,
        inclinationDeg: 4.5,
        density: 'sparse',
        composition: 'icy',
        color: '#7dd3fc',
        notes: 'Outer cometary ice belt at the dark edge of the Helios Crown system.',
      },
    ],
    stations: [
      {
        id: 'st-veridian-embassy',
        name: 'Veridian High Embassy',
        kind: 'delegation',
        hostType: 'planet',
        hostId: 'veridia',
        orbitRadiusKm: 115_000,
        angleDeg: 45,
        population: 4_200,
        faction: 'Veridian Envoy Guild',
        notes: 'Permanent orbital delegation above the 3.38g gravity well; auction house for ultra-rare Veridian alloys & biotics.',
      },
      {
        id: 'st-kaelor-gate',
        name: 'Kaelor Gate',
        kind: 'transfer_hub',
        hostType: 'planet',
        hostId: 'kaelor',
        orbitRadiusKm: 65_000,
        angleDeg: 140,
        population: 38_000,
        faction: 'Kaelor Orbital Authority',
        notes: 'Primary rocket-and-capsule transfer ring above 1.00g Kaelor—most spaceborn workers never pay the $4.7M fare downwell.',
      },
      {
        id: 'st-crownworks',
        name: 'Crownworks Foundry',
        kind: 'shipyard',
        hostType: 'planet',
        hostId: 'aethelgard',
        orbitRadiusKm: 695_000,
        angleDeg: 215,
        population: 64_000,
        faction: 'Free Spacer Consortium',
        notes: 'Sprawling zero-g shipyard and cultural heart of the spacer population orbiting between Thalassa and Aurelia.',
      },
      {
        id: 'st-thalassa-downport',
        name: 'Thalassa Downport Beacon',
        kind: 'transfer_hub',
        hostType: 'moon',
        hostId: 'aethelgard-thalassa',
        orbitRadiusKm: 16_000,
        angleDeg: 30,
        population: 14_500,
        faction: 'Thalassan Maritime Board',
        notes: 'High-traffic orbital customs dock dispatching routine direct-landing shuttles down to 0.38g Thalassa.',
      },
      {
        id: 'st-rustjack',
        name: 'Rustjack Anchorage',
        kind: 'mining',
        hostType: 'belt',
        hostId: 'cinder-drift',
        orbitRadiusAU: 2.98,
        angleDeg: 310,
        population: 19_200,
        faction: 'Independent Belters',
        notes: 'Hollowed iron-nickel asteroid refinery, scrap market, and no-questions-asked refueling port in The Cinder Drift.',
      },
    ],
  };
}

/**
 * Preset 2: Kestrel Reach — Orange K1V star with 2 HZ planets, including a massive super-Jupiter
 * hosting 18 moons (3 habitable, including one unlocked fast-rotating outer exomoon).
 */
export function buildKestrelReachPreset(): SystemConfig {
  const inner = buildMinorMoons('behemoth', ['Spark', 'Ember', 'Anvil'], 265_000, 415_000, 2021, 0.008);
  const majors: MoonConfig[] = [
    {
      id: 'behemoth-solis',
      name: 'Solis',
      massEarth: 0.55,
      radiusEarth: 0.85,
      semiMajorAxisKm: 630_000,
      eccentricity: 0.026,
      inclinationDeg: 0.2,
      lonAscendingNodeDeg: 12,
      argPeriapsisDeg: 45,
      meanAnomalyAtEpochDeg: 10,
      tidallyLocked: true,
      rotationPeriodHours: 65,
      axialTiltDeg: 0,
      albedo: 0.28,
      greenhouseK: 30,
      habitability: 'intelligent',
      speciesName: 'Solari',
      color: '#fb923c',
      atmosphereTint: '#1e40af',
      notes: 'Tidal-flexed warm volcanic archipelago moon with towering storm tides.',
    },
    {
      id: 'behemoth-maris',
      name: 'Maris',
      massEarth: 0.82,
      radiusEarth: 0.96,
      semiMajorAxisKm: 1_000_000,
      eccentricity: 0.018,
      inclinationDeg: 0.5,
      lonAscendingNodeDeg: 95,
      argPeriapsisDeg: 120,
      meanAnomalyAtEpochDeg: 140,
      tidallyLocked: true,
      rotationPeriodHours: 130,
      axialTiltDeg: 0,
      albedo: 0.3,
      greenhouseK: 34,
      habitability: 'intelligent',
      speciesName: 'Marinians',
      color: '#2dd4bf',
      atmosphereTint: '#0f766e',
      notes: 'Deep-ocean moon in 2:1 resonance with Solis.',
    },
    {
      id: 'behemoth-verdan',
      name: 'Verdan',
      massEarth: 0.62,
      radiusEarth: 0.88,
      semiMajorAxisKm: 1_588_000,
      eccentricity: 0.014,
      inclinationDeg: 1.2,
      lonAscendingNodeDeg: 210,
      argPeriapsisDeg: 260,
      meanAnomalyAtEpochDeg: 255,
      tidallyLocked: false,
      rotationPeriodHours: 31.5,
      axialTiltDeg: 11,
      albedo: 0.27,
      greenhouseK: 36,
      habitability: 'habitable',
      color: '#4ade80',
      atmosphereTint: '#15803d',
      notes: 'Rare unlocked spinning moon: the gas giant rises and sets across its skies every 31.5 hours!',
    },
  ];
  const outer = buildMinorMoons(
    'behemoth',
    ['Tarn', 'Vail', 'Cinder', 'Pebble', 'Kite', 'Glimmer', 'Wisp', 'Haze', 'Drift', 'Rune', 'Silt', 'Flint'],
    2_620_000,
    4_250_000,
    99123,
    0.008
  );

  return {
    version: 1,
    name: 'Kestrel Reach',
    description:
      'A long-lived amber K1V dwarf with an inner terrestrial world and a crimson super-Jupiter hosting 18 moons—including an unlocked spinning habitable exomoon.',
    epochName: 'Amber Epoch 0',
    star: {
      id: 'kestrel',
      name: 'Kestrel',
      spectralType: 'K1V',
      massSolar: 0.84,
      radiusSolar: 0.82,
      luminositySolar: 0.56,
      temperatureK: 5150,
      color: '#fdba74',
    },
    planets: [
      {
        id: 'pyrite',
        name: 'Pyrite',
        kind: 'dwarf',
        massEarth: 0.09,
        radiusEarth: 0.44,
        semiMajorAxisAU: 0.29,
        eccentricity: 0.06,
        inclinationDeg: 2.4,
        lonAscendingNodeDeg: 50,
        argPeriapsisDeg: 10,
        meanAnomalyAtEpochDeg: 210,
        axialTiltDeg: 3.0,
        rotationPeriodHours: 96.0,
        albedo: 0.14,
        greenhouseK: 0,
        habitability: 'none',
        color: '#b45309',
        notes: 'Blistered close-in mining cinder rich in heavy rare-earth ores.',
        moons: [],
      },
      {
        id: 'ashara',
        name: 'Ashara',
        kind: 'terrestrial',
        massEarth: 0.94,
        radiusEarth: 0.98,
        semiMajorAxisAU: 0.62,
        eccentricity: 0.03,
        inclinationDeg: 0.8,
        lonAscendingNodeDeg: 20,
        argPeriapsisDeg: 80,
        meanAnomalyAtEpochDeg: 75,
        axialTiltDeg: 15.0,
        rotationPeriodHours: 29.0,
        albedo: 0.32,
        greenhouseK: 28,
        habitability: 'intelligent',
        speciesName: 'Asharans',
        color: '#f59e0b',
        atmosphereTint: '#2563eb',
        notes: 'Sun-baked steppe and river-delta world bathed in warm amber sunlight.',
        moons: [],
      },
      {
        id: 'behemoth',
        name: 'Behemoth',
        kind: 'gas_giant',
        massEarth: 380,
        radiusEarth: 11.4,
        semiMajorAxisAU: 0.96,
        eccentricity: 0.025,
        inclinationDeg: 0.4,
        lonAscendingNodeDeg: 180,
        argPeriapsisDeg: 15,
        meanAnomalyAtEpochDeg: 0,
        axialTiltDeg: 12.5,
        rotationPeriodHours: 9.6,
        albedo: 0.42,
        greenhouseK: 0,
        habitability: 'none',
        color: '#ef4444',
        rings: {
          innerRadiusPlanetary: 1.25,
          outerRadiusPlanetary: 1.9,
          color: '#fca5a5',
          opacity: 0.45,
        },
        notes: 'Crimson super-Jupiter with 18 moons and fierce orbital tides.',
        moons: [...inner, ...majors, ...outer],
      },
      {
        id: 'umbral',
        name: 'Umbral',
        kind: 'ice_giant',
        massEarth: 14.2,
        radiusEarth: 3.8,
        semiMajorAxisAU: 2.65,
        eccentricity: 0.04,
        inclinationDeg: 2.1,
        lonAscendingNodeDeg: 140,
        argPeriapsisDeg: 220,
        meanAnomalyAtEpochDeg: 300,
        axialTiltDeg: 31.0,
        rotationPeriodHours: 17.5,
        albedo: 0.39,
        greenhouseK: 0,
        habitability: 'none',
        color: '#60a5fa',
        notes: 'Cold outer hydrogen-helium refueling depot.',
        moons: [],
      },
    ],
    asteroidBelts: [
      {
        id: 'kestrel-shoals',
        name: 'Kestrel Shoals',
        innerRadiusAU: 1.62,
        outerRadiusAU: 2.08,
        inclinationDeg: 1.8,
        density: 'moderate',
        composition: 'silicate',
        color: '#b89f82',
        notes: 'Rocky debris shoal carved by Behemoth’s resonances.',
      },
    ],
  };
}

/**
 * Preset 3: Ouroboros — Wide F6V star with 3 HZ worlds and a 28-moon ringed Leviathan.
 */
export function buildOuroborosPreset(): SystemConfig {
  const inner = buildMinorMoons('leviathan', ['Aegis', 'Forge', 'Brim', 'Slag'], 255_000, 395_000, 4040, 0.006);
  const majors: MoonConfig[] = [
    {
      id: 'leviathan-pelagos',
      name: 'Pelagos',
      massEarth: 0.48,
      radiusEarth: 0.81,
      semiMajorAxisKm: 590_000,
      eccentricity: 0.024,
      inclinationDeg: 0.25,
      lonAscendingNodeDeg: 15,
      argPeriapsisDeg: 30,
      meanAnomalyAtEpochDeg: 0,
      tidallyLocked: true,
      rotationPeriodHours: 64,
      axialTiltDeg: 0,
      albedo: 0.3,
      greenhouseK: 34,
      habitability: 'intelligent',
      speciesName: 'Pelagians',
      color: '#06b6d4',
      atmosphereTint: '#0284c7',
      notes: 'Floating-reef ocean world with towering tidal bores.',
    },
    {
      id: 'leviathan-elysium',
      name: 'Elysium',
      massEarth: 0.85,
      radiusEarth: 0.96,
      semiMajorAxisKm: 936_000,
      eccentricity: 0.015,
      inclinationDeg: 0.4,
      lonAscendingNodeDeg: 120,
      argPeriapsisDeg: 90,
      meanAnomalyAtEpochDeg: 110,
      tidallyLocked: true,
      rotationPeriodHours: 128,
      axialTiltDeg: 0,
      albedo: 0.28,
      greenhouseK: 36,
      habitability: 'intelligent',
      speciesName: 'Elysians',
      color: '#10b981',
      atmosphereTint: '#2563eb',
      notes: 'Cradle of moonfaring civilization in 2:1 resonance with Pelagos.',
    },
    {
      id: 'leviathan-mycelia',
      name: 'Mycelia',
      massEarth: 0.56,
      radiusEarth: 0.86,
      semiMajorAxisKm: 1_485_000,
      eccentricity: 0.017,
      inclinationDeg: 0.7,
      lonAscendingNodeDeg: 200,
      argPeriapsisDeg: 145,
      meanAnomalyAtEpochDeg: 220,
      tidallyLocked: true,
      rotationPeriodHours: 256,
      axialTiltDeg: 0,
      albedo: 0.25,
      greenhouseK: 39,
      habitability: 'habitable',
      color: '#a855f7',
      atmosphereTint: '#4f46e5',
      notes: 'Spore-forest biosphere under violet atmospheric haze.',
    },
    {
      id: 'leviathan-cairn',
      name: 'Cairn',
      massEarth: 0.38,
      radiusEarth: 0.76,
      semiMajorAxisKm: 2_358_000,
      eccentricity: 0.018,
      inclinationDeg: 1.0,
      lonAscendingNodeDeg: 310,
      argPeriapsisDeg: 10,
      meanAnomalyAtEpochDeg: 300,
      tidallyLocked: true,
      rotationPeriodHours: 512,
      axialTiltDeg: 0,
      albedo: 0.34,
      greenhouseK: 35,
      habitability: 'habitable',
      color: '#84cc16',
      atmosphereTint: '#0d9488',
      notes: 'Highland moss & glacial fjord world.',
    },
  ];
  const outerNames = [
    'Mote', 'Crag', 'Veil', 'Skiff', 'Nadir', 'Spire', 'Loom', 'Quell', 'Echo', 'Cove',
    'Rift', 'Skerry', 'Gale', 'Frost', 'Glint', 'Pillar', 'Shade', 'Barrow', 'Crest', 'Brine',
  ];
  const outer = buildMinorMoons('leviathan', outerNames, 3_680_000, 7_850_000, 77711, 0.008);

  return {
    version: 1,
    name: 'Ouroboros',
    description:
      'A luminous F6V star with a wide habitable belt: two terrestrial planets plus a 28-moon indigo gas giant (4 habitable moons).',
    epochName: 'Grand Conjunction 0',
    star: {
      id: 'ouroboros-prime',
      name: 'Ouroboros Prime',
      spectralType: 'F6V',
      massSolar: 1.24,
      radiusSolar: 1.28,
      luminositySolar: 2.25,
      temperatureK: 6320,
      color: '#fef9c3',
    },
    planets: [
      {
        id: 'scorch',
        name: 'Scorch',
        kind: 'terrestrial',
        massEarth: 0.35,
        radiusEarth: 0.72,
        semiMajorAxisAU: 0.56,
        eccentricity: 0.05,
        inclinationDeg: 2.6,
        lonAscendingNodeDeg: 85,
        argPeriapsisDeg: 20,
        meanAnomalyAtEpochDeg: 140,
        axialTiltDeg: 5.0,
        rotationPeriodHours: 74.0,
        albedo: 0.22,
        greenhouseK: 40,
        habitability: 'none',
        color: '#dc2626',
        notes: 'Sun-blasted obsidian desert world inside the habitable belt.',
        moons: [],
      },
      {
        id: 'tarsis',
        name: 'Tarsis',
        kind: 'terrestrial',
        massEarth: 0.92,
        radiusEarth: 0.97,
        semiMajorAxisAU: 1.16,
        eccentricity: 0.032,
        inclinationDeg: 1.0,
        lonAscendingNodeDeg: 40,
        argPeriapsisDeg: 110,
        meanAnomalyAtEpochDeg: 25,
        axialTiltDeg: 22.0,
        rotationPeriodHours: 24.5,
        albedo: 0.33,
        greenhouseK: 27,
        habitability: 'intelligent',
        speciesName: 'Tarsians',
        color: '#fb7185',
        atmosphereTint: '#2563eb',
        notes: 'Red-mesa sunlit world with vast inland oceans.',
        moons: [],
      },
      {
        id: 'corallia',
        name: 'Corallia',
        kind: 'super_earth',
        massEarth: 1.45,
        radiusEarth: 1.14,
        semiMajorAxisAU: 1.54,
        eccentricity: 0.02,
        inclinationDeg: 0.5,
        lonAscendingNodeDeg: 130,
        argPeriapsisDeg: 240,
        meanAnomalyAtEpochDeg: 155,
        axialTiltDeg: 18.0,
        rotationPeriodHours: 20.4,
        albedo: 0.31,
        greenhouseK: 32,
        habitability: 'habitable',
        color: '#34d399',
        atmosphereTint: '#0284c7',
        notes: 'High-gravity reef planet teeming with unintelligent marine life.',
        moons: [],
      },
      {
        id: 'leviathan',
        name: 'Leviathan',
        kind: 'gas_giant',
        massEarth: 310,
        radiusEarth: 11.1,
        semiMajorAxisAU: 2.18,
        eccentricity: 0.026,
        inclinationDeg: 0.6,
        lonAscendingNodeDeg: 250,
        argPeriapsisDeg: 5,
        meanAnomalyAtEpochDeg: 0,
        axialTiltDeg: 21.0,
        rotationPeriodHours: 10.1,
        albedo: 0.45,
        greenhouseK: 0,
        habitability: 'none',
        color: '#6366f1',
        rings: {
          innerRadiusPlanetary: 1.32,
          outerRadiusPlanetary: 2.3,
          color: '#c7d2fe',
          opacity: 0.58,
        },
        notes: 'Indigo ringed titan surrounded by 28 moons, four of them habitable.',
        moons: [...inner, ...majors, ...outer],
      },
      {
        id: 'boros',
        name: 'Boros',
        kind: 'ice_giant',
        massEarth: 22.0,
        radiusEarth: 4.4,
        semiMajorAxisAU: 5.2,
        eccentricity: 0.035,
        inclinationDeg: 1.6,
        lonAscendingNodeDeg: 310,
        argPeriapsisDeg: 145,
        meanAnomalyAtEpochDeg: 55,
        axialTiltDeg: 24.0,
        rotationPeriodHours: 15.8,
        albedo: 0.44,
        greenhouseK: 0,
        habitability: 'none',
        color: '#818cf8',
        notes: 'Distant violet ice giant at the outer rim of the Ouroboros expanse.',
        moons: [],
      },
    ],
    asteroidBelts: [
      {
        id: 'serpent-ring',
        name: 'The Serpent Ring',
        innerRadiusAU: 3.3,
        outerRadiusAU: 4.15,
        inclinationDeg: 2.8,
        density: 'dense',
        composition: 'carbonaceous',
        color: '#a89a8c',
        notes: 'Vast dark-stone asteroid belt swarming with independent mining rigs.',
      },
    ],
  };
}

/**
 * Preset 4: Our Solar System (Sol) — Real-world astronomical reference with all 8 planets,
 * major moons (Luna, Galilean Laplace chain, Saturn's major moons, Uranian moons, Triton),
 * the Main Asteroid Belt, and the Kuiper Belt.
 */
export function buildSolSystemPreset(): SystemConfig {
  const jupiterOuter = buildMinorMoons(
    'jupiter',
    ['Dia', 'Themisto', 'Leda', 'Himalia', 'Lysithea', 'Elara', 'Carpo', 'Ananke', 'Carme', 'Pasiphae'],
    2_950_000,
    19_200_000,
    1610,
    0.04
  );

  return {
    version: 1,
    name: 'Sol System',
    description:
      'Our home solar system: G2V star Sol, all 8 planets, Luna, Jupiter’s resonant Galilean moons, Saturn’s ringed Titan system, the Main Asteroid Belt, and the Kuiper Belt.',
    epochName: 'J2000 Reference Epoch',
    star: {
      id: 'sol',
      name: 'Sol',
      spectralType: 'G2V',
      massSolar: 1.0,
      radiusSolar: 1.0,
      luminositySolar: 1.0,
      temperatureK: 5778,
      color: '#fff7d6',
    },
    planets: [
      {
        id: 'mercury',
        name: 'Mercury',
        kind: 'terrestrial',
        massEarth: 0.0553,
        radiusEarth: 0.3829,
        semiMajorAxisAU: 0.3871,
        eccentricity: 0.2056,
        inclinationDeg: 7.0,
        lonAscendingNodeDeg: 48.3,
        argPeriapsisDeg: 29.1,
        meanAnomalyAtEpochDeg: 174.8,
        axialTiltDeg: 0.03,
        rotationPeriodHours: 1407.6,
        albedo: 0.088,
        greenhouseK: 0,
        habitability: 'none',
        color: '#a8a29e',
        notes: 'Innermost cratered iron-core planet in a 3:2 spin-orbit resonance with the Sun.',
        moons: [],
      },
      {
        id: 'venus',
        name: 'Venus',
        kind: 'terrestrial',
        massEarth: 0.815,
        radiusEarth: 0.9499,
        semiMajorAxisAU: 0.7233,
        eccentricity: 0.0068,
        inclinationDeg: 3.39,
        lonAscendingNodeDeg: 76.7,
        argPeriapsisDeg: 54.9,
        meanAnomalyAtEpochDeg: 50.1,
        axialTiltDeg: 177.36,
        rotationPeriodHours: -5832.5,
        albedo: 0.76,
        greenhouseK: 510,
        habitability: 'none',
        color: '#e6c88c',
        notes: 'Retrograde-spinning runaway greenhouse world veiled in sulfuric acid clouds.',
        moons: [],
      },
      {
        id: 'earth',
        name: 'Earth',
        kind: 'terrestrial',
        massEarth: 1.0,
        radiusEarth: 1.0,
        semiMajorAxisAU: 1.0,
        eccentricity: 0.0167,
        inclinationDeg: 0.0,
        lonAscendingNodeDeg: 0.0,
        argPeriapsisDeg: 102.9,
        meanAnomalyAtEpochDeg: 100.5,
        axialTiltDeg: 23.44,
        rotationPeriodHours: 23.9345,
        albedo: 0.306,
        greenhouseK: 33,
        surfaceWaterPct: 71,
        atmosphere: {
          pressureAtm: 1.0,
          n2Pct: 78.1,
          o2Pct: 20.9,
          traceGasName: 'Argon & Water Vapor',
          traceGasPct: 1.0,
          skyZenithHex: '#215d96',
          skyMidHex: '#458cc0',
          skyHorizonHex: '#9bcce0',
        },
        habitability: 'intelligent',
        speciesName: 'Humans',
        color: '#3b82f6',
        atmosphereTint: '#2563eb',
        notes: 'Reference habitable biosphere with a 24h solar day, 365.25d year, and 1.00x lunar tide benchmark.',
        moons: [
          {
            id: 'earth-luna',
            name: 'Luna',
            massEarth: 0.0123,
            radiusEarth: 0.2727,
            semiMajorAxisKm: 384_400,
            eccentricity: 0.0549,
            inclinationDeg: 5.145,
            lonAscendingNodeDeg: 125.1,
            argPeriapsisDeg: 318.1,
            meanAnomalyAtEpochDeg: 135.3,
            tidallyLocked: true,
            rotationPeriodHours: 655.7,
            axialTiltDeg: 1.54,
            albedo: 0.136,
            greenhouseK: 0,
            surfaceWaterPct: 0,
            habitability: 'none',
            color: '#d4d4d8',
            notes: 'Earth’s large tidally locked moon (~0.52° apparent disc, matching the Sun for total solar eclipses).',
          },
        ],
      },
      {
        id: 'mars',
        name: 'Mars',
        kind: 'terrestrial',
        massEarth: 0.1074,
        radiusEarth: 0.532,
        semiMajorAxisAU: 1.5237,
        eccentricity: 0.0934,
        inclinationDeg: 1.85,
        lonAscendingNodeDeg: 49.6,
        argPeriapsisDeg: 286.5,
        meanAnomalyAtEpochDeg: 19.4,
        axialTiltDeg: 25.19,
        rotationPeriodHours: 24.6229,
        albedo: 0.25,
        greenhouseK: 5,
        surfaceWaterPct: 0,
        atmosphere: {
          pressureAtm: 0.006,
          n2Pct: 2.7,
          o2Pct: 0.1,
          traceGasName: 'CO₂ & Iron-Oxide Dust',
          traceGasPct: 97.2,
          skyZenithHex: '#4f352a',
          skyMidHex: '#945b42',
          skyHorizonHex: '#d89b72',
        },
        habitability: 'none',
        color: '#d95b38',
        notes: 'Cold rusty desert planet (0.38g, 0% open oceans) with a thin CO₂ dust sky.',
        moons: [
          {
            id: 'mars-deimos',
            name: 'Deimos',
            massEarth: 0.00000000025,
            radiusEarth: 0.001,
            semiMajorAxisKm: 23_463,
            eccentricity: 0.0003,
            inclinationDeg: 0.93,
            lonAscendingNodeDeg: 45,
            argPeriapsisDeg: 120,
            meanAnomalyAtEpochDeg: 80,
            tidallyLocked: true,
            rotationPeriodHours: 30.3,
            axialTiltDeg: 0,
            albedo: 0.07,
            greenhouseK: 0,
            habitability: 'none',
            color: '#a8a29e',
            notes: 'Small outer Martian moonlet.',
          },
        ],
      },
      {
        id: 'jupiter',
        name: 'Jupiter',
        kind: 'gas_giant',
        massEarth: 317.83,
        radiusEarth: 11.209,
        semiMajorAxisAU: 5.2044,
        eccentricity: 0.0489,
        inclinationDeg: 1.303,
        lonAscendingNodeDeg: 100.5,
        argPeriapsisDeg: 273.9,
        meanAnomalyAtEpochDeg: 20.0,
        axialTiltDeg: 3.13,
        rotationPeriodHours: 9.925,
        albedo: 0.343,
        greenhouseK: 0,
        habitability: 'none',
        color: '#d99b66',
        notes: 'Largest planet in the Sol System, anchoring the famous 1:2:4 Io–Europa–Ganymede Laplace resonance.',
        moons: [
          {
            id: 'jupiter-io',
            name: 'Io',
            massEarth: 0.01496,
            radiusEarth: 0.2859,
            semiMajorAxisKm: 421_700,
            eccentricity: 0.0041,
            inclinationDeg: 0.05,
            lonAscendingNodeDeg: 43.9,
            argPeriapsisDeg: 84.1,
            meanAnomalyAtEpochDeg: 342.0,
            tidallyLocked: true,
            rotationPeriodHours: 42.5,
            axialTiltDeg: 0,
            albedo: 0.63,
            greenhouseK: 0,
            habitability: 'none',
            color: '#facc15',
            notes: 'Most volcanically active world in the Solar System, flexed by its 1:2 resonance with Europa.',
          },
          {
            id: 'jupiter-europa',
            name: 'Europa',
            massEarth: 0.00804,
            radiusEarth: 0.245,
            semiMajorAxisKm: 671_034,
            eccentricity: 0.009,
            inclinationDeg: 0.47,
            lonAscendingNodeDeg: 219.1,
            argPeriapsisDeg: 88.9,
            meanAnomalyAtEpochDeg: 171.0,
            tidallyLocked: true,
            rotationPeriodHours: 85.2,
            axialTiltDeg: 0,
            albedo: 0.67,
            greenhouseK: 0,
            habitability: 'none',
            color: '#e2e8f0',
            notes: 'Ice-crusted moon hiding a global tidally warmed subsurface ocean.',
          },
          {
            id: 'jupiter-ganymede',
            name: 'Ganymede',
            massEarth: 0.0248,
            radiusEarth: 0.4135,
            semiMajorAxisKm: 1_070_412,
            eccentricity: 0.0013,
            inclinationDeg: 0.2,
            lonAscendingNodeDeg: 63.6,
            argPeriapsisDeg: 192.4,
            meanAnomalyAtEpochDeg: 317.5,
            tidallyLocked: true,
            rotationPeriodHours: 171.7,
            axialTiltDeg: 0,
            albedo: 0.43,
            greenhouseK: 0,
            habitability: 'none',
            color: '#b8a99a',
            notes: 'Largest moon in the Solar System—bigger than Mercury and possessing its own magnetosphere.',
          },
          {
            id: 'jupiter-callisto',
            name: 'Callisto',
            massEarth: 0.018,
            radiusEarth: 0.3783,
            semiMajorAxisKm: 1_882_709,
            eccentricity: 0.0074,
            inclinationDeg: 0.19,
            lonAscendingNodeDeg: 298.8,
            argPeriapsisDeg: 52.6,
            meanAnomalyAtEpochDeg: 181.4,
            tidallyLocked: true,
            rotationPeriodHours: 400.5,
            axialTiltDeg: 0,
            albedo: 0.22,
            greenhouseK: 0,
            habitability: 'none',
            color: '#8c8379',
            notes: 'Heavily cratered outer Galilean moon beyond Jupiter’s strongest radiation belts.',
          },
          ...jupiterOuter,
        ],
      },
      {
        id: 'saturn',
        name: 'Saturn',
        kind: 'gas_giant',
        massEarth: 95.16,
        radiusEarth: 9.449,
        semiMajorAxisAU: 9.5826,
        eccentricity: 0.0565,
        inclinationDeg: 2.485,
        lonAscendingNodeDeg: 113.7,
        argPeriapsisDeg: 339.4,
        meanAnomalyAtEpochDeg: 317.0,
        axialTiltDeg: 26.73,
        rotationPeriodHours: 10.656,
        albedo: 0.342,
        greenhouseK: 0,
        habitability: 'none',
        color: '#e5c784',
        rings: {
          innerRadiusPlanetary: 1.24,
          outerRadiusPlanetary: 2.27,
          color: '#f3e5bd',
          opacity: 0.72,
        },
        notes: 'Iconic ringed gas giant tilted 26.7° with a rich icy moon system led by haze-shrouded Titan.',
        moons: [
          {
            id: 'saturn-mimas',
            name: 'Mimas',
            massEarth: 0.0000063,
            radiusEarth: 0.031,
            semiMajorAxisKm: 185_539,
            eccentricity: 0.0196,
            inclinationDeg: 1.57,
            lonAscendingNodeDeg: 173,
            argPeriapsisDeg: 332,
            meanAnomalyAtEpochDeg: 14,
            tidallyLocked: true,
            rotationPeriodHours: 22.6,
            axialTiltDeg: 0,
            albedo: 0.6,
            greenhouseK: 0,
            habitability: 'none',
            color: '#cbd5e1',
          },
          {
            id: 'saturn-enceladus',
            name: 'Enceladus',
            massEarth: 0.000018,
            radiusEarth: 0.0396,
            semiMajorAxisKm: 237_948,
            eccentricity: 0.0047,
            inclinationDeg: 0.02,
            lonAscendingNodeDeg: 342,
            argPeriapsisDeg: 118,
            meanAnomalyAtEpochDeg: 199,
            tidallyLocked: true,
            rotationPeriodHours: 32.9,
            axialTiltDeg: 0,
            albedo: 0.81,
            greenhouseK: 0,
            habitability: 'none',
            color: '#f8fafc',
            notes: 'Bright cryo-volcanic moon venting icy plumes from a subsurface sea.',
          },
          {
            id: 'saturn-tethys',
            name: 'Tethys',
            massEarth: 0.000103,
            radiusEarth: 0.083,
            semiMajorAxisKm: 294_619,
            eccentricity: 0.0001,
            inclinationDeg: 1.12,
            lonAscendingNodeDeg: 259,
            argPeriapsisDeg: 45,
            meanAnomalyAtEpochDeg: 89,
            tidallyLocked: true,
            rotationPeriodHours: 45.3,
            axialTiltDeg: 0,
            albedo: 0.8,
            greenhouseK: 0,
            habitability: 'none',
            color: '#e2e8f0',
          },
          {
            id: 'saturn-dione',
            name: 'Dione',
            massEarth: 0.000183,
            radiusEarth: 0.088,
            semiMajorAxisKm: 377_396,
            eccentricity: 0.0022,
            inclinationDeg: 0.02,
            lonAscendingNodeDeg: 169,
            argPeriapsisDeg: 284,
            meanAnomalyAtEpochDeg: 215,
            tidallyLocked: true,
            rotationPeriodHours: 65.7,
            axialTiltDeg: 0,
            albedo: 0.63,
            greenhouseK: 0,
            habitability: 'none',
            color: '#cbd5e1',
          },
          {
            id: 'saturn-rhea',
            name: 'Rhea',
            massEarth: 0.000386,
            radiusEarth: 0.12,
            semiMajorAxisKm: 527_108,
            eccentricity: 0.0013,
            inclinationDeg: 0.35,
            lonAscendingNodeDeg: 351,
            argPeriapsisDeg: 241,
            meanAnomalyAtEpochDeg: 32,
            tidallyLocked: true,
            rotationPeriodHours: 108.4,
            axialTiltDeg: 0,
            albedo: 0.65,
            greenhouseK: 0,
            habitability: 'none',
            color: '#cbd5e1',
          },
          {
            id: 'saturn-titan',
            name: 'Titan',
            massEarth: 0.0225,
            radiusEarth: 0.404,
            semiMajorAxisKm: 1_221_870,
            eccentricity: 0.0288,
            inclinationDeg: 0.35,
            lonAscendingNodeDeg: 28,
            argPeriapsisDeg: 180,
            meanAnomalyAtEpochDeg: 163,
            tidallyLocked: true,
            rotationPeriodHours: 382.7,
            axialTiltDeg: 0,
            albedo: 0.22,
            greenhouseK: 12,
            habitability: 'none',
            color: '#eab308',
            notes: 'Dense golden nitrogen-methane atmosphere with liquid hydrocarbon seas beneath Saturn’s rings.',
          },
          {
            id: 'saturn-iapetus',
            name: 'Iapetus',
            massEarth: 0.000302,
            radiusEarth: 0.115,
            semiMajorAxisKm: 3_560_820,
            eccentricity: 0.0286,
            inclinationDeg: 15.47,
            lonAscendingNodeDeg: 139,
            argPeriapsisDeg: 271,
            meanAnomalyAtEpochDeg: 76,
            tidallyLocked: true,
            rotationPeriodHours: 1903.7,
            axialTiltDeg: 0,
            albedo: 0.3,
            greenhouseK: 0,
            habitability: 'none',
            color: '#a8a29e',
            notes: 'Two-toned outer moon tilted 15.5°, offering dramatic views of Saturn’s rings.',
          },
        ],
      },
      {
        id: 'uranus',
        name: 'Uranus',
        kind: 'ice_giant',
        massEarth: 14.536,
        radiusEarth: 4.007,
        semiMajorAxisAU: 19.201,
        eccentricity: 0.0457,
        inclinationDeg: 0.773,
        lonAscendingNodeDeg: 74.0,
        argPeriapsisDeg: 96.9,
        meanAnomalyAtEpochDeg: 142.2,
        axialTiltDeg: 97.77,
        rotationPeriodHours: -17.24,
        albedo: 0.3,
        greenhouseK: 0,
        habitability: 'none',
        color: '#7dd3fc',
        rings: {
          innerRadiusPlanetary: 1.64,
          outerRadiusPlanetary: 2.0,
          color: '#bae6fd',
          opacity: 0.28,
        },
        notes: 'Pale cyan ice giant rolling sideways on a 97.8° axial tilt.',
        moons: [
          {
            id: 'uranus-miranda',
            name: 'Miranda',
            massEarth: 0.000011,
            radiusEarth: 0.037,
            semiMajorAxisKm: 129_390,
            eccentricity: 0.0013,
            inclinationDeg: 4.23,
            lonAscendingNodeDeg: 326,
            argPeriapsisDeg: 68,
            meanAnomalyAtEpochDeg: 40,
            tidallyLocked: true,
            rotationPeriodHours: 33.9,
            axialTiltDeg: 0,
            albedo: 0.32,
            greenhouseK: 0,
            habitability: 'none',
            color: '#cbd5e1',
          },
          {
            id: 'uranus-ariel',
            name: 'Ariel',
            massEarth: 0.000209,
            radiusEarth: 0.091,
            semiMajorAxisKm: 191_020,
            eccentricity: 0.0012,
            inclinationDeg: 0.26,
            lonAscendingNodeDeg: 22,
            argPeriapsisDeg: 115,
            meanAnomalyAtEpochDeg: 155,
            tidallyLocked: true,
            rotationPeriodHours: 60.5,
            axialTiltDeg: 0,
            albedo: 0.39,
            greenhouseK: 0,
            habitability: 'none',
            color: '#e2e8f0',
          },
          {
            id: 'uranus-umbriel',
            name: 'Umbriel',
            massEarth: 0.000214,
            radiusEarth: 0.092,
            semiMajorAxisKm: 266_000,
            eccentricity: 0.0039,
            inclinationDeg: 0.13,
            lonAscendingNodeDeg: 33,
            argPeriapsisDeg: 84,
            meanAnomalyAtEpochDeg: 260,
            tidallyLocked: true,
            rotationPeriodHours: 99.5,
            axialTiltDeg: 0,
            albedo: 0.21,
            greenhouseK: 0,
            habitability: 'none',
            color: '#94a3b8',
          },
          {
            id: 'uranus-titania',
            name: 'Titania',
            massEarth: 0.00057,
            radiusEarth: 0.124,
            semiMajorAxisKm: 435_910,
            eccentricity: 0.0011,
            inclinationDeg: 0.34,
            lonAscendingNodeDeg: 99,
            argPeriapsisDeg: 284,
            meanAnomalyAtEpochDeg: 25,
            tidallyLocked: true,
            rotationPeriodHours: 208.9,
            axialTiltDeg: 0,
            albedo: 0.27,
            greenhouseK: 0,
            habitability: 'none',
            color: '#cbd5e1',
          },
          {
            id: 'uranus-oberon',
            name: 'Oberon',
            massEarth: 0.000515,
            radiusEarth: 0.119,
            semiMajorAxisKm: 583_520,
            eccentricity: 0.0014,
            inclinationDeg: 0.06,
            lonAscendingNodeDeg: 279,
            argPeriapsisDeg: 104,
            meanAnomalyAtEpochDeg: 295,
            tidallyLocked: true,
            rotationPeriodHours: 323.1,
            axialTiltDeg: 0,
            albedo: 0.23,
            greenhouseK: 0,
            habitability: 'none',
            color: '#b4a597',
          },
        ],
      },
      {
        id: 'neptune',
        name: 'Neptune',
        kind: 'ice_giant',
        massEarth: 17.147,
        radiusEarth: 3.883,
        semiMajorAxisAU: 30.047,
        eccentricity: 0.0113,
        inclinationDeg: 1.77,
        lonAscendingNodeDeg: 131.8,
        argPeriapsisDeg: 273.2,
        meanAnomalyAtEpochDeg: 256.2,
        axialTiltDeg: 28.32,
        rotationPeriodHours: 16.11,
        albedo: 0.29,
        greenhouseK: 0,
        habitability: 'none',
        color: '#3b82f6',
        notes: 'Deep cobalt outer ice giant swept by supersonic winds.',
        moons: [
          {
            id: 'neptune-triton',
            name: 'Triton',
            massEarth: 0.00359,
            radiusEarth: 0.212,
            semiMajorAxisKm: 354_759,
            eccentricity: 0.000016,
            inclinationDeg: 156.8,
            lonAscendingNodeDeg: 177,
            argPeriapsisDeg: 66,
            meanAnomalyAtEpochDeg: 112,
            tidallyLocked: true,
            rotationPeriodHours: 141.0,
            axialTiltDeg: 0,
            albedo: 0.76,
            greenhouseK: 0,
            habitability: 'none',
            color: '#e0e7ff',
            notes: 'Captured Kuiper-belt moon in a retrograde inclined orbit with nitrogen geysers.',
          },
        ],
      },
    ],
    asteroidBelts: [
      {
        id: 'sol-main-belt',
        name: 'Main Asteroid Belt',
        innerRadiusAU: 2.2,
        outerRadiusAU: 3.2,
        inclinationDeg: 2.5,
        density: 'moderate',
        composition: 'carbonaceous',
        color: '#b49a7e',
        notes: 'Rocky and metallic belt between Mars and Jupiter containing Ceres, Vesta, Pallas, and Hygiea.',
      },
      {
        id: 'sol-kuiper-belt',
        name: 'Kuiper Belt',
        innerRadiusAU: 31.5,
        outerRadiusAU: 48.0,
        inclinationDeg: 6.0,
        density: 'sparse',
        composition: 'icy',
        color: '#93c5fd',
        notes: 'Vast icy frontier beyond Neptune home to Pluto, Eris, Makemake, and Haumea.',
      },
    ],
    stations: [
      {
        id: 'st-iss',
        name: 'LEO Orbital Station',
        kind: 'research',
        hostType: 'planet',
        hostId: 'earth',
        orbitRadiusKm: 45_000,
        angleDeg: 90,
        population: 7,
        faction: 'International',
        notes: 'Low-Earth orbital research outpost.',
      },
    ],
  };
}

export const STARTER_PRESETS: PresetMetadata[] = [
  {
    id: 'helios-crown',
    name: 'Helios Crown',
    tagline: '7 planets (2 inner hot, 3 HZ, 2 outer cold) • 22-moon Gas Giant • 2 Asteroid Belts',
    build: buildHeliosCrownPreset,
  },
  {
    id: 'kestrel-reach',
    name: 'Kestrel Reach',
    tagline: 'Amber K-dwarf • 4 planets + Kestrel Shoals belt • 18 moons incl. unlocked exomoon',
    build: buildKestrelReachPreset,
  },
  {
    id: 'ouroboros',
    name: 'Ouroboros',
    tagline: 'Bright F-star • 5 planets + Serpent Ring belt • 28-moon Indigo Leviathan',
    build: buildOuroborosPreset,
  },
  {
    id: 'sol-system',
    name: 'Sol System (Our Solar System)',
    tagline: 'G2V Sol • All 8 real planets • Luna, Galilean moons, Saturn & Titan • Main & Kuiper Belts',
    build: buildSolSystemPreset,
  },
];

const SYSTEM_SYLLABLES = [
  'Ael', 'Vor', 'Thal', 'Cael', 'Oru', 'Syr', 'Kyr', 'Val', 'Ny', 'Ery', 'Zeph', 'Hal',
  'Sol', 'Mar', 'Vex', 'Lyr', 'Drak', 'Pel', 'Kor', 'Fen', 'Is', 'Ar', 'Bel', 'Tor',
  'Cal', 'Mir', 'Ser', 'Tov', 'Quen', 'Ryn', 'Oph', 'Vey', 'Lum', 'Kae',
];
const SUFFIXES = ['ia', 'is', 'on', 'os', 'ar', 'en', 'us', 'ea', 'or', 'an', 'um', 'al'];

function makeName(rng: () => number, used: Set<string>): string {
  for (let attempt = 0; attempt < 60; attempt++) {
    const s1 = SYSTEM_SYLLABLES[Math.floor(rng() * SYSTEM_SYLLABLES.length)];
    const s2 = SUFFIXES[Math.floor(rng() * SUFFIXES.length)];
    const candidate = `${s1}${s2}`;
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
  }
  const fallback = `Body-${used.size + 1}`;
  used.add(fallback);
  return fallback;
}

/**
 * Physics-aware procedural system generator that guarantees 100% orbital stability
 * (zero collisions, Roche-safe, Hill-sphere-safe, and mutually Hill-spaced).
 */
export function generateRandomSystem(options: RandomizerOptions = {}): SystemConfig {
  const seed = options.seed ?? Math.floor(Math.random() * 1_000_000);
  const rng = mulberry32(seed);
  const moonCount = Math.max(15, Math.min(30, options.moonCount ?? 15 + Math.floor(rng() * 16)));
  const habitableMoonCount = Math.max(
    2,
    Math.min(5, options.habitableMoonCount ?? 3 + Math.floor(rng() * 2))
  );
  const hzPlanetCount = Math.max(2, Math.min(3, options.hzPlanetCount ?? (rng() > 0.3 ? 3 : 2)));
  const innerPlanetCount = Math.max(
    0,
    Math.min(3, options.innerPlanetCount ?? 1 + Math.floor(rng() * 2))
  );
  const outerPlanetCount = Math.max(
    0,
    Math.min(3, options.outerPlanetCount ?? 1 + Math.floor(rng() * 2))
  );
  const includeAsteroidBelt = options.includeAsteroidBelt ?? true;

  const usedNames = new Set<string>();
  const starName = `${makeName(rng, usedNames)}-Prime`;

  // Pick a star capable of housing 2-3 HZ worlds with generous Hill spheres
  const massSolar = Number((hzPlanetCount === 3 ? 1.08 + rng() * 0.2 : 0.92 + rng() * 0.3).toFixed(2));
  const luminositySolar = Number(Math.pow(massSolar, 3.8).toFixed(2));
  const radiusSolar = Number(Math.pow(massSolar, 0.8).toFixed(2));
  const temperatureK = Math.round(5780 * Math.pow(massSolar, 0.52));
  const spectralType =
    temperatureK >= 6200 ? 'F7V' : temperatureK >= 5950 ? 'F9V' : temperatureK >= 5600 ? 'G1V' : 'K0V';
  const starColor =
    temperatureK >= 6100 ? '#fef9c3' : temperatureK >= 5750 ? '#fef08a' : '#fed7aa';

  const star = {
    id: starName.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    name: starName,
    spectralType,
    massSolar,
    radiusSolar,
    luminositySolar,
    temperatureK,
    color: starColor,
  };

  const hz = computeHabitableZone(star);
  const planets: PlanetConfig[] = [];

  // 0. Inner scorching non-habitable worlds (mission targets: smelters, relays, prison rocks)
  const innermostHzAU = hzPlanetCount === 3 ? hz.optimisticInnerAU * 1.02 : hz.conservativeInnerAU * 0.94;
  if (innerPlanetCount > 0) {
    const minInnerAU = Math.max(0.22, innermostHzAU * 0.28);
    const maxInnerAU = innermostHzAU * 0.68;
    const stepRatio =
      innerPlanetCount > 1 ? Math.pow(maxInnerAU / minInnerAU, 1 / (innerPlanetCount - 1)) : 1;
    const innerColors = ['#b45309', '#d97706', '#dc2626'];
    for (let i = 0; i < innerPlanetCount; i++) {
      const a = Number(
        (innerPlanetCount === 1 ? (minInnerAU + maxInnerAU) * 0.5 : minInnerAU * Math.pow(stepRatio, i)).toFixed(3)
      );
      const name = makeName(rng, usedNames);
      const isDwarf = i === 0;
      planets.push({
        id: name.toLowerCase(),
        name,
        kind: isDwarf ? 'dwarf' : 'terrestrial',
        massEarth: Number((isDwarf ? 0.06 + rng() * 0.14 : 0.3 + rng() * 0.45).toFixed(2)),
        radiusEarth: Number((isDwarf ? 0.38 + rng() * 0.16 : 0.68 + rng() * 0.18).toFixed(2)),
        semiMajorAxisAU: a,
        eccentricity: Number((0.02 + rng() * 0.04).toFixed(3)),
        inclinationDeg: Number((1.0 + rng() * 2.5).toFixed(2)),
        lonAscendingNodeDeg: Math.round(rng() * 360),
        argPeriapsisDeg: Math.round(rng() * 360),
        meanAnomalyAtEpochDeg: Math.round(rng() * 360),
        axialTiltDeg: Number((2 + rng() * 10).toFixed(1)),
        rotationPeriodHours: Number((45 + rng() * 90).toFixed(1)),
        albedo: Number((0.12 + rng() * 0.35).toFixed(2)),
        greenhouseK: isDwarf ? 0 : Math.round(50 + rng() * 90),
        habitability: 'none',
        color: innerColors[i % innerColors.length],
        notes: isDwarf
          ? 'Scorched inner iron-rich cinder—automated solar smelters and ore depots.'
          : 'Sun-blasted inner greenhouse world with orbital relay platforms.',
        moons: [],
      });
    }
  }

  // Place terrestrial planets in inner/mid HZ and Gas Giant near outer HZ
  const giantMassEarth = Math.round(230 + rng() * 140);
  const giantRadiusEarth = Number((10.0 + rng() * 1.5).toFixed(2));
  const giantAU = Number((hz.conservativeOuterAU * (0.9 + rng() * 0.08)).toFixed(3));
  const giantEcc = Number((0.015 + rng() * 0.025).toFixed(3));

  if (hzPlanetCount === 3) {
    const p1AU = Number((hz.optimisticInnerAU * 1.02).toFixed(3));
    const p2AU = Number((p1AU + (giantAU - p1AU) * 0.36).toFixed(3));
    const p1Name = makeName(rng, usedNames);
    const p2Name = makeName(rng, usedNames);

    planets.push({
      id: p1Name.toLowerCase(),
      name: p1Name,
      kind: 'terrestrial',
      massEarth: Number((0.75 + rng() * 0.4).toFixed(2)),
      radiusEarth: Number((0.9 + rng() * 0.14).toFixed(2)),
      semiMajorAxisAU: p1AU,
      eccentricity: Number((0.015 + rng() * 0.025).toFixed(3)),
      inclinationDeg: Number((rng() * 1.8).toFixed(2)),
      lonAscendingNodeDeg: Math.round(rng() * 360),
      argPeriapsisDeg: Math.round(rng() * 360),
      meanAnomalyAtEpochDeg: Math.round(rng() * 360),
      axialTiltDeg: Number((10 + rng() * 18).toFixed(1)),
      rotationPeriodHours: Number((18 + rng() * 14).toFixed(1)),
      albedo: 0.33,
      greenhouseK: 26,
      habitability: 'intelligent',
      speciesName: `${p1Name}ans`,
      color: '#f97316',
      atmosphereTint: '#2563eb',
      notes: 'Inner habitable-zone terrestrial world.',
      moons: [],
    });

    planets.push({
      id: p2Name.toLowerCase(),
      name: p2Name,
      kind: 'super_earth',
      massEarth: Number((1.05 + rng() * 0.45).toFixed(2)),
      radiusEarth: Number((1.02 + rng() * 0.14).toFixed(2)),
      semiMajorAxisAU: p2AU,
      eccentricity: Number((0.01 + rng() * 0.02).toFixed(3)),
      inclinationDeg: Number((rng() * 1.4).toFixed(2)),
      lonAscendingNodeDeg: Math.round(rng() * 360),
      argPeriapsisDeg: Math.round(rng() * 360),
      meanAnomalyAtEpochDeg: Math.round(rng() * 360),
      axialTiltDeg: Number((12 + rng() * 20).toFixed(1)),
      rotationPeriodHours: Number((19 + rng() * 12).toFixed(1)),
      albedo: 0.3,
      greenhouseK: 32,
      habitability: rng() > 0.35 ? 'intelligent' : 'habitable',
      speciesName: `${p2Name}ians`,
      color: '#22c55e',
      atmosphereTint: '#1d4ed8',
      notes: 'Mid habitable-zone world with lush oceans.',
      moons: [],
    });
  } else {
    const p1AU = Number((hz.conservativeInnerAU * 0.94).toFixed(3));
    const p1Name = makeName(rng, usedNames);
    planets.push({
      id: p1Name.toLowerCase(),
      name: p1Name,
      kind: 'terrestrial',
      massEarth: Number((0.85 + rng() * 0.45).toFixed(2)),
      radiusEarth: Number((0.94 + rng() * 0.14).toFixed(2)),
      semiMajorAxisAU: p1AU,
      eccentricity: Number((0.015 + rng() * 0.025).toFixed(3)),
      inclinationDeg: Number((rng() * 1.5).toFixed(2)),
      lonAscendingNodeDeg: Math.round(rng() * 360),
      argPeriapsisDeg: Math.round(rng() * 360),
      meanAnomalyAtEpochDeg: Math.round(rng() * 360),
      axialTiltDeg: Number((14 + rng() * 16).toFixed(1)),
      rotationPeriodHours: Number((20 + rng() * 10).toFixed(1)),
      albedo: 0.31,
      greenhouseK: 30,
      habitability: 'intelligent',
      speciesName: `${p1Name}ans`,
      color: '#22c55e',
      atmosphereTint: '#2563eb',
      notes: 'Primary terrestrial homeworld in the habitable zone.',
      moons: [],
    });
  }

  // Build the Gas Giant and its 15..30 strictly stable moons
  const giantName = makeName(rng, usedNames);
  const giantMassKg = giantMassEarth * M_EARTH_KG;
  const giantRadiusKm = giantRadiusEarth * R_EARTH_KM;
  const giantDensity = computeDensityGcm3(giantMassEarth, giantRadiusEarth);
  const giantHillKm = computeHillSphereKm(
    giantAU * AU_KM,
    giantEcc,
    giantMassKg,
    massSolar * M_SUN_KG
  );

  // Conservative Roche limit for low-density icy moonlet (density ~1.6 g/cm3)
  const rocheKm = computeFluidRocheLimitKm(giantRadiusKm, giantDensity, 1.6);
  const safeInnerKm = Math.max(rocheKm * 1.25, giantRadiusKm * 2.95);
  const safeOuterKm = giantHillKm * 0.44;

  const moons: MoonConfig[] = [];
  const innerMinorCount = 2 + Math.floor(rng() * 2); // 2 or 3 inner moons
  const outerMinorCount = Math.max(1, moonCount - innerMinorCount - habitableMoonCount);

  // 1. Inner minor moons (small masses so they stay well-spaced from first major moon)
  let cursorKm = safeInnerKm;
  for (let i = 0; i < innerMinorCount; i++) {
    const mName = makeName(rng, usedNames);
    const mMass = Number((0.00005 + rng() * 0.00018).toFixed(6));
    const mRad = Number(Math.max(0.04, Math.cbrt(mMass / 0.45)).toFixed(3));
    const ecc = Number((0.002 + rng() * 0.004).toFixed(4));
    moons.push({
      id: `${giantName.toLowerCase()}-${mName.toLowerCase()}`,
      name: mName,
      massEarth: mMass,
      radiusEarth: mRad,
      semiMajorAxisKm: Math.round(cursorKm),
      eccentricity: ecc,
      inclinationDeg: Number((rng() * 0.6).toFixed(2)),
      lonAscendingNodeDeg: Math.round(rng() * 360),
      argPeriapsisDeg: Math.round(rng() * 360),
      meanAnomalyAtEpochDeg: Math.round(rng() * 360),
      tidallyLocked: true,
      rotationPeriodHours: 24,
      axialTiltDeg: 0,
      albedo: Number((0.18 + rng() * 0.25).toFixed(2)),
      greenhouseK: 0,
      habitability: 'none',
      color: i === 0 ? '#f59e0b' : '#b4a597',
      notes: 'Inner minor moon near the ring plane.',
    });
    cursorKm *= 1.18;
  }

  // 2. Major habitable / intelligent moons in resonant chain (guaranteed >= 4.8 mutual Hill radii)
  const habColors = ['#38bdf8', '#34d399', '#4ade80', '#2dd4bf', '#7dd3fc'];
  // Leave clear mutual-Hill separation from last inner minor moon
  cursorKm = Math.max(cursorKm * 1.32, safeInnerKm * 1.85);

  // Scale major moon masses cleanly so 2-5 major moons fit well inside the Hill sphere
  const massCap = habitableMoonCount >= 5 ? 0.28 : habitableMoonCount === 4 ? 0.42 : 0.65;
  const maxHabOuterKm = safeOuterKm * 0.54;
  const maxStepRatio =
    habitableMoonCount > 1
      ? Math.pow(maxHabOuterKm / cursorKm, 1 / (habitableMoonCount - 1))
      : 1.5874;
  const preferredRatio = maxStepRatio >= 1.5874 ? 1.5874 : maxStepRatio >= 1.3104 ? 1.3104 : Math.max(1.26, maxStepRatio);

  for (let i = 0; i < habitableMoonCount; i++) {
    const mName = makeName(rng, usedNames);
    const tier: HabitabilityTier = i < 2 ? 'intelligent' : 'habitable';
    const mMass = Number((0.15 + rng() * (massCap - 0.15)).toFixed(2));
    const mRad = Number(Math.pow(mMass, 0.29).toFixed(2));
    const ecc = Number((0.006 + rng() * 0.01).toFixed(4));
    const unlocked = i === habitableMoonCount - 1 && rng() > 0.65;

    if (i > 0) {
      const prev = moons[moons.length - 1];
      const prevRhmFactor = Math.cbrt(((prev.massEarth + mMass) * M_EARTH_KG) / (3 * giantMassKg));
      const minSafeStep = (1 + 2.4 * prevRhmFactor) / Math.max(0.1, 1 - 2.4 * prevRhmFactor); // >= 4.8 R_Hm
      cursorKm = Math.max(prev.semiMajorAxisKm * preferredRatio, prev.semiMajorAxisKm * minSafeStep);
    }

    moons.push({
      id: `${giantName.toLowerCase()}-${mName.toLowerCase()}`,
      name: mName,
      massEarth: mMass,
      radiusEarth: mRad,
      semiMajorAxisKm: Math.round(cursorKm),
      eccentricity: ecc,
      inclinationDeg: Number((0.2 + rng() * 0.85).toFixed(2)),
      lonAscendingNodeDeg: Math.round(rng() * 360),
      argPeriapsisDeg: Math.round(rng() * 360),
      meanAnomalyAtEpochDeg: Math.round((i * 115 + rng() * 30) % 360),
      tidallyLocked: !unlocked,
      rotationPeriodHours: unlocked ? Number((22 + rng() * 18).toFixed(1)) : 96,
      axialTiltDeg: unlocked ? Number((5 + rng() * 12).toFixed(1)) : 0,
      albedo: Number((0.26 + rng() * 0.09).toFixed(2)),
      greenhouseK: Math.round(42 + rng() * 14),
      habitability: tier,
      speciesName: tier === 'intelligent' ? `${mName}ans` : undefined,
      color: habColors[i % habColors.length],
      atmosphereTint: '#1d4ed8',
      notes:
        tier === 'intelligent'
          ? `Habitable resonant moon home to the ${mName}ans.`
          : 'Uninhabited habitable frontier moon rich in native life.',
    });
  }

  // 3. Outer minor moons placed strictly inside [outerStartKm, safeOuterKm]
  const lastMajor = moons[moons.length - 1];
  const lastMajorRhm =
    lastMajor.semiMajorAxisKm * Math.cbrt((lastMajor.massEarth * M_EARTH_KG) / (3 * giantMassKg));
  const outerStartKm = Math.min(
    safeOuterKm * 0.78,
    Math.max(lastMajor.semiMajorAxisKm * 1.24, lastMajor.semiMajorAxisKm + 5.8 * lastMajorRhm)
  );
  const outerEndKm = safeOuterKm;

  const outerNames: string[] = [];
  for (let i = 0; i < outerMinorCount; i++) {
    outerNames.push(makeName(rng, usedNames));
  }
  const outerMoons = buildMinorMoons(
    giantName.toLowerCase(),
    outerNames,
    outerStartKm,
    outerEndKm,
    seed + 7919,
    0.0025
  );
  // Ensure tiny minor-moon masses & low ecc so even 24 outer moons stay strictly stable & bound
  for (const m of outerMoons) {
    m.massEarth = Number((0.000001 + rng() * 0.000008).toFixed(7));
    m.radiusEarth = Number(Math.max(0.014, Math.cbrt(m.massEarth / 0.35)).toFixed(3));
    m.eccentricity = Number((0.001 + rng() * 0.002).toFixed(4));
  }
  moons.push(...outerMoons);

  const giantColors = ['#eab308', '#d97706', '#6366f1', '#ec4899', '#14b8a6', '#f97316'];
  const giantColor = giantColors[Math.floor(rng() * giantColors.length)];

  planets.push({
    id: giantName.toLowerCase(),
    name: giantName,
    kind: 'gas_giant',
    massEarth: giantMassEarth,
    radiusEarth: giantRadiusEarth,
    semiMajorAxisAU: giantAU,
    eccentricity: giantEcc,
    inclinationDeg: Number((rng() * 1.2).toFixed(2)),
    lonAscendingNodeDeg: Math.round(rng() * 360),
    argPeriapsisDeg: Math.round(rng() * 360),
    meanAnomalyAtEpochDeg: 0,
    axialTiltDeg: Number((10 + rng() * 15).toFixed(1)),
    rotationPeriodHours: Number((9.2 + rng() * 3.5).toFixed(1)),
    albedo: 0.43,
    greenhouseK: 0,
    habitability: 'none',
    color: giantColor,
    rings: {
      innerRadiusPlanetary: 1.28,
      outerRadiusPlanetary: Number((1.95 + rng() * 0.45).toFixed(2)),
      color: '#fde68a',
      opacity: 0.52,
    },
    notes: `Procedurally generated gas giant with ${moons.length} stable moons (${habitableMoonCount} habitable).`,
    moons,
  });

  // 4. Optional Asteroid Belt + Outer Cold Mission Worlds
  const asteroidBelts: AsteroidBeltConfig[] = [];
  let outerCursorAU = giantAU * 1.95;

  if (includeAsteroidBelt) {
    const beltInner = Number((giantAU * 1.48).toFixed(2));
    const beltOuter = Number((giantAU * 1.88).toFixed(2));
    const beltComps: AsteroidBeltConfig['composition'][] = ['metallic', 'silicate', 'carbonaceous'];
    const comp = beltComps[Math.floor(rng() * beltComps.length)];
    const beltName = `The ${makeName(rng, usedNames)} Drift`;
    asteroidBelts.push({
      id: beltName.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      name: beltName,
      innerRadiusAU: beltInner,
      outerRadiusAU: beltOuter,
      inclinationDeg: Number((1.5 + rng() * 2.5).toFixed(1)),
      density: rng() > 0.45 ? 'dense' : 'moderate',
      composition: comp,
      color: comp === 'metallic' ? '#c29b6c' : comp === 'silicate' ? '#b89f82' : '#94a3b8',
      notes: `Main ${comp} asteroid belt outside ${giantName}’s orbit—prime territory for prospectors and outlaws.`,
    });
    outerCursorAU = beltOuter * 1.32;
  }

  const outerColors = ['#38bdf8', '#818cf8', '#94a3b8'];
  for (let i = 0; i < outerPlanetCount; i++) {
    const name = makeName(rng, usedNames);
    const isIceGiant = i === 0;
    const a = Number(outerCursorAU.toFixed(2));
    planets.push({
      id: name.toLowerCase(),
      name,
      kind: isIceGiant ? 'ice_giant' : 'dwarf',
      massEarth: Number((isIceGiant ? 12 + rng() * 14 : 0.03 + rng() * 0.1).toFixed(2)),
      radiusEarth: Number((isIceGiant ? 3.5 + rng() * 1.2 : 0.3 + rng() * 0.18).toFixed(2)),
      semiMajorAxisAU: a,
      eccentricity: Number((0.025 + rng() * 0.045).toFixed(3)),
      inclinationDeg: Number((1.5 + rng() * 3.8).toFixed(2)),
      lonAscendingNodeDeg: Math.round(rng() * 360),
      argPeriapsisDeg: Math.round(rng() * 360),
      meanAnomalyAtEpochDeg: Math.round(rng() * 360),
      axialTiltDeg: Number((18 + rng() * 28).toFixed(1)),
      rotationPeriodHours: Number((14 + rng() * 24).toFixed(1)),
      albedo: Number((0.36 + rng() * 0.2).toFixed(2)),
      greenhouseK: 0,
      habitability: 'none',
      color: outerColors[i % outerColors.length],
      notes: isIceGiant
        ? 'Outer cold ice giant—fuel harvesting platforms and distant patrol buoys.'
        : 'Frozen outer dwarf world hosting clandestine listening posts and deep-system vaults.',
      moons: [],
    });
    outerCursorAU *= 1.55;
  }

  return {
    version: 1,
    name: `${starName.split('-')[0]} Expanse`,
    description: `Procedurally generated stable system (seed #${seed}): ${planets.length} planets (${hzPlanetCount} in HZ), a ${moons.length}-moon gas giant, and ${asteroidBelts.length} asteroid belt(s).`,
    epochName: `Seed #${seed} Epoch`,
    star,
    planets,
    asteroidBelts,
  };
}

/**
 * Helper to create a new planet in a guaranteed-stable non-colliding slot inside the inner hot zone
 * or outer cold zone of an existing system.
 */
export function createSafeNonHzPlanet(
  system: SystemConfig,
  zone: 'inner_hot' | 'outer_cold',
  kind?: PlanetKind
): PlanetConfig {
  const hz = computeHabitableZone(system.star);
  const sorted = [...system.planets].sort((a, b) => a.semiMajorAxisAU - b.semiMajorAxisAU);
  const used = new Set<string>(system.planets.map((p) => p.name));
  const rng = mulberry32(Date.now() % 999983);
  const name = makeName(rng, used);

  let semiMajorAxisAU: number;
  if (zone === 'inner_hot') {
    const innermost = sorted[0]?.semiMajorAxisAU ?? hz.optimisticInnerAU;
    // Try fitting inside the innermost planet, or in the widest inner gap below HZ
    const candidateIn = Number(Math.max(0.16, innermost * 0.56).toFixed(3));
    if (innermost > 0.32 && candidateIn < innermost * 0.72) {
      semiMajorAxisAU = candidateIn;
    } else {
      // Find widest gap below HZ optimistic inner edge
      const innerList = [0.15, ...sorted.map((p) => p.semiMajorAxisAU).filter((a) => a < hz.optimisticInnerAU), hz.optimisticInnerAU];
      let bestMid = 0.25;
      let bestRatio = 0;
      for (let i = 0; i < innerList.length - 1; i++) {
        const r = innerList[i + 1] / innerList[i];
        if (r > bestRatio) {
          bestRatio = r;
          bestMid = Math.sqrt(innerList[i] * innerList[i + 1]);
        }
      }
      semiMajorAxisAU = Number(bestMid.toFixed(3));
    }
  } else {
    const outermostPlanetAU = sorted[sorted.length - 1]?.semiMajorAxisAU ?? hz.optimisticOuterAU;
    const outermostBeltAU = Math.max(0, ...(system.asteroidBelts ?? []).map((b) => b.outerRadiusAU));
    const anchor = Math.max(outermostPlanetAU, outermostBeltAU, hz.optimisticOuterAU);
    semiMajorAxisAU = Number((anchor * 1.48).toFixed(2));
  }

  const resolvedKind: PlanetKind =
    kind ?? (zone === 'inner_hot' ? 'dwarf' : semiMajorAxisAU > 5 ? 'dwarf' : 'ice_giant');

  const isIceGiant = resolvedKind === 'ice_giant';
  const isGasGiant = resolvedKind === 'gas_giant';
  const isDwarf = resolvedKind === 'dwarf';

  return {
    id: `${name.toLowerCase()}-${Date.now().toString(36).slice(-3)}`,
    name,
    kind: resolvedKind,
    massEarth: isGasGiant ? 120 : isIceGiant ? 16.5 : isDwarf ? 0.08 : 0.52,
    radiusEarth: isGasGiant ? 9.4 : isIceGiant ? 3.9 : isDwarf ? 0.42 : 0.82,
    semiMajorAxisAU,
    eccentricity: zone === 'inner_hot' ? 0.04 : 0.035,
    inclinationDeg: zone === 'inner_hot' ? 2.4 : 3.1,
    lonAscendingNodeDeg: Math.round(rng() * 360),
    argPeriapsisDeg: Math.round(rng() * 360),
    meanAnomalyAtEpochDeg: Math.round(rng() * 360),
    axialTiltDeg: isIceGiant ? 26 : 8,
    rotationPeriodHours: isIceGiant ? 16 : 64,
    albedo: zone === 'inner_hot' ? 0.18 : 0.44,
    greenhouseK: zone === 'inner_hot' && !isDwarf ? 80 : 0,
    habitability: 'none',
    color: zone === 'inner_hot' ? '#d97706' : isIceGiant ? '#60a5fa' : '#94a3b8',
    notes:
      zone === 'inner_hot'
        ? 'Uninhabitable inner scorching world—ideal for mining relays or solar-forge missions.'
        : 'Uninhabitable outer cold frontier world—ideal for listening posts, fuel depots, or hidden vaults.',
    moons: [],
  };
}

/**
 * Helper to place a new Asteroid Belt into the widest clear orbital gap (or beyond the outermost planet).
 */
export function createSafeAsteroidBelt(system: SystemConfig): AsteroidBeltConfig {
  const sorted = [...system.planets].sort((a, b) => a.semiMajorAxisAU - b.semiMajorAxisAU);
  const existing = system.asteroidBelts ?? [];
  const usedNames = new Set(existing.map((b) => b.name));
  const rng = mulberry32((Date.now() + existing.length * 131) % 999983);
  const baseName = `The ${makeName(rng, usedNames)} Belt`;

  // Search for a clean wide gap between consecutive planets not already occupied by a belt
  let chosenInner = 0;
  let chosenOuter = 0;
  let bestScore = 0;

  for (let i = 0; i < sorted.length - 1; i++) {
    const a1 = sorted[i].semiMajorAxisAU * (1 + sorted[i].eccentricity);
    const a2 = sorted[i + 1].semiMajorAxisAU * (1 - sorted[i + 1].eccentricity);
    const ratio = a2 / a1;
    if (ratio >= 1.65) {
      const inner = Number((a1 + (a2 - a1) * 0.28).toFixed(2));
      const outer = Number((a1 + (a2 - a1) * 0.72).toFixed(2));
      const overlapsBelt = existing.some((b) => !(outer < b.innerRadiusAU || inner > b.outerRadiusAU));
      if (!overlapsBelt && ratio > bestScore) {
        bestScore = ratio;
        chosenInner = inner;
        chosenOuter = outer;
      }
    }
  }

  if (bestScore === 0) {
    const maxEdge = Math.max(
      2.5,
      ...sorted.map((p) => p.semiMajorAxisAU * (1 + p.eccentricity)),
      ...existing.map((b) => b.outerRadiusAU)
    );
    chosenInner = Number((maxEdge * 1.24).toFixed(2));
    chosenOuter = Number((maxEdge * 1.54).toFixed(2));
  }

  const isOuterIcy = chosenInner > 5.0;
  return {
    id: `${baseName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36).slice(-3)}`,
    name: baseName,
    innerRadiusAU: chosenInner,
    outerRadiusAU: chosenOuter,
    inclinationDeg: isOuterIcy ? 4.0 : 2.1,
    density: isOuterIcy ? 'sparse' : 'moderate',
    composition: isOuterIcy ? 'icy' : 'metallic',
    color: isOuterIcy ? '#7dd3fc' : '#c29b6c',
    notes: isOuterIcy
      ? 'Outer icy debris belt at the cold rim of the solar system.'
      : 'Mineral-rich asteroid belt carved by planetary resonances.',
  };
}

/**
 * Helper to create a new Space Station attached to a selected planet, moon, or asteroid belt.
 */
export function createDefaultStation(
  system: SystemConfig,
  selectedBodyId: string,
  kind: StationKind = 'transfer_hub'
): SpaceStationConfig {
  const existingCount = (system.stations ?? []).length;
  const rng = mulberry32((Date.now() + existingCount * 97) % 999983);
  const used = new Set((system.stations ?? []).map((s) => s.name));
  const baseName = `${makeName(rng, used)} Station`;

  // Check if selectedBodyId is a planet or moon
  for (const p of system.planets) {
    if (p.id === selectedBodyId) {
      return {
        id: `st-${Date.now().toString(36)}`,
        name: `${p.name} Orbital ${existingCount + 1}`,
        kind,
        hostType: 'planet',
        hostId: p.id,
        orbitRadiusKm: p.kind === 'gas_giant' ? 460_000 : 75_000,
        angleDeg: Math.round(rng() * 360),
        population: 12_500,
        faction: 'Independent Spacer Guild',
        notes: `Orbital ${kind.replace('_', ' ')} servicing traffic around ${p.name}.`,
      };
    }
    for (const m of p.moons) {
      if (m.id === selectedBodyId) {
        return {
          id: `st-${Date.now().toString(36)}`,
          name: `${m.name} High Dock`,
          kind,
          hostType: 'moon',
          hostId: m.id,
          orbitRadiusKm: 18_000,
          angleDeg: Math.round(rng() * 360),
          population: 8_400,
          faction: 'Orbital Transit Co-op',
          notes: `Low-orbit transfer station above ${m.name}.`,
        };
      }
    }
  }

  const belt = (system.asteroidBelts ?? [])[0];
  if (belt) {
    return {
      id: `st-${Date.now().toString(36)}`,
      name: baseName,
      kind: 'mining',
      hostType: 'belt',
      hostId: belt.id,
      orbitRadiusAU: Number(((belt.innerRadiusAU + belt.outerRadiusAU) * 0.5).toFixed(2)),
      angleDeg: Math.round(rng() * 360),
      population: 9_600,
      faction: 'Belter Syndicate',
      notes: `Mining & refinery outpost operating inside ${belt.name}.`,
    };
  }

  const fallbackPlanet = system.planets[0];
  return {
    id: `st-${Date.now().toString(36)}`,
    name: baseName,
    kind,
    hostType: 'planet',
    hostId: fallbackPlanet.id,
    orbitRadiusKm: 80_000,
    angleDeg: 90,
    population: 10_000,
    faction: 'Free Spacers',
    notes: `Orbital outpost around ${fallbackPlanet.name}.`,
  };
}
