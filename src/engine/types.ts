export type HabitabilityTier = 'none' | 'habitable' | 'intelligent';

export type PlanetKind = 'terrestrial' | 'super_earth' | 'gas_giant' | 'ice_giant' | 'dwarf';

export type ThermalZone = 'inner_hot' | 'habitable' | 'outer_cold';

export interface AsteroidBeltConfig {
  id: string;
  name: string;
  innerRadiusAU: number;
  outerRadiusAU: number;
  inclinationDeg: number;
  density: 'sparse' | 'moderate' | 'dense';
  composition: 'silicate' | 'metallic' | 'carbonaceous' | 'icy';
  color: string;
  notes?: string;
}

export interface AtmosphereConfig {
  pressureAtm: number; // 0 = vacuum; ~0.55-2.5 = human-adaptable band
  n2Pct: number;
  o2Pct: number;
  traceGasName: string;
  traceGasPct: number;
  skyZenithHex: string;
  skyMidHex: string;
  skyHorizonHex: string;
}

export type StationKind =
  | 'delegation'
  | 'mining'
  | 'shipyard'
  | 'transfer_hub'
  | 'research'
  | 'smuggler';

export interface SpaceStationConfig {
  id: string;
  name: string;
  kind: StationKind;
  hostType: 'planet' | 'moon' | 'belt' | 'star';
  hostId: string;
  orbitRadiusKm?: number;
  orbitRadiusAU?: number;
  angleDeg: number;
  population: number;
  faction?: string;
  notes?: string;
}

export interface RingConfig {
  innerRadiusPlanetary: number; // multiples of planet radius (e.g. 1.25)
  outerRadiusPlanetary: number; // multiples of planet radius (e.g. 2.2)
  color: string;
  opacity: number;
}

export interface StarConfig {
  id: string;
  name: string;
  spectralType: string;
  massSolar: number;
  radiusSolar: number;
  luminositySolar: number;
  temperatureK: number;
  color: string;
}

export interface MoonConfig {
  id: string;
  name: string;
  massEarth: number;
  radiusEarth: number;
  semiMajorAxisKm: number;
  eccentricity: number;
  inclinationDeg: number; // relative to parent planet's equatorial plane
  lonAscendingNodeDeg: number;
  argPeriapsisDeg: number;
  meanAnomalyAtEpochDeg: number;
  tidallyLocked: boolean;
  rotationPeriodHours: number; // used when tidallyLocked === false
  axialTiltDeg: number; // relative to orbital plane
  albedo: number;
  greenhouseK: number;
  surfaceWaterPct?: number; // 0..100 (0 = dry world, skips ocean tides)
  atmosphere?: AtmosphereConfig;
  habitability: HabitabilityTier;
  speciesName?: string;
  color: string;
  atmosphereTint?: string;
  notes?: string;
}

export interface PlanetConfig {
  id: string;
  name: string;
  kind: PlanetKind;
  massEarth: number;
  radiusEarth: number;
  semiMajorAxisAU: number;
  eccentricity: number;
  inclinationDeg: number; // relative to ecliptic
  lonAscendingNodeDeg: number;
  argPeriapsisDeg: number;
  meanAnomalyAtEpochDeg: number;
  axialTiltDeg: number;
  rotationPeriodHours: number;
  albedo: number;
  greenhouseK: number;
  surfaceWaterPct?: number; // 0..100 (0 = dry world, skips ocean tides)
  atmosphere?: AtmosphereConfig;
  habitability: HabitabilityTier;
  speciesName?: string;
  color: string;
  atmosphereTint?: string;
  rings?: RingConfig;
  notes?: string;
  moons: MoonConfig[];
}

export interface SystemConfig {
  version: number;
  name: string;
  description: string;
  epochName: string;
  star: StarConfig;
  planets: PlanetConfig[];
  asteroidBelts?: AsteroidBeltConfig[];
  stations?: SpaceStationConfig[];
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface HabitableZoneBounds {
  optimisticInnerAU: number;
  conservativeInnerAU: number;
  conservativeOuterAU: number;
  optimisticOuterAU: number;
}

export type LaunchAccessTier =
  | 'direct_ship'
  | 'light_booster'
  | 'rocket_capsule'
  | 'heavy_lift'
  | 'near_impossible';

export interface LaunchEconomics {
  accessTier: LaunchAccessTier;
  accessLabel: string;
  baseGravityCostPerKgUSD: number;
  atmosphericDragMultiplier: number;
  effectiveCostPerKgUSD: number;
  ticketPersonLuggageUSD: number; // 1 person + luggage (incl. cabin/capsule seat mass allocation)
  ticketEffectiveMassKg: number;
  gemini3_5tUSD: number;
  apollo30tUSD: number;
  saturnV140tUSD: number;
  reentryProfile: string;
}

export type BreathabilityTier =
  | 'vacuum'
  | 'unbreathable'
  | 'adaptable_thin'
  | 'shirt_sleeve'
  | 'adaptable_dense'
  | 'hyperoxic_caution';

export interface AtmosphereSummary {
  hasAtmosphere: boolean;
  pressureAtm: number;
  n2Pct: number;
  o2Pct: number;
  pO2Atm: number;
  traceGasName: string;
  traceGasPct: number;
  breathability: BreathabilityTier;
  breathabilityLabel: string;
  aerodynamicsNote: string;
  skyZenithHex: string;
  skyMidHex: string;
  skyHorizonHex: string;
}

export interface BodyMetrics {
  id: string;
  name: string;
  isMoon: boolean;
  parentId: string;
  surfaceGravityG: number;
  escapeVelocityKmS: number;
  densityGcm3: number;
  orbitalPeriodDays: number;
  orbitalVelocityKmS: number;
  periapsisKm: number;
  apoapsisKm: number;
  hillSphereKm: number;
  rocheLimitKm?: number; // for moons relative to parent planet
  effectiveRotationHours: number;
  solarDayHours: number;
  insolationEarthUnits: number;
  tidalHeatingWM2: number;
  equilibriumTempK: number;
  surfaceTempC: number;
  surfaceWaterPct: number;
  surfaceLandPct: number;
  inHabitableZone: boolean;
  thermalZone: ThermalZone;
  atmosphere: AtmosphereSummary;
  launch: LaunchEconomics;
}

export interface BodyState {
  id: string;
  name: string;
  kind: 'star' | PlanetKind | 'moon';
  parentId: string | null;
  radiusKm: number;
  massKg: number;
  positionKm: Vec3; // heliocentric 3D position in km
  localPositionKm: Vec3; // position relative to parent in km
  color: string;
  habitability: HabitabilityTier;
  rings?: RingConfig;
  axialTiltDeg: number;
}

export type StabilitySeverity = 'error' | 'warning' | 'info';

export interface StabilityIssue {
  severity: StabilitySeverity;
  code:
    | 'ORBIT_CROSSING'
    | 'ROCHE_BREACH'
    | 'HILL_SPHERE_BREACH'
    | 'HILL_SPHERE_MARGINAL'
    | 'MUTUAL_HILL_UNSTABLE'
    | 'MUTUAL_HILL_CROWDED'
    | 'RESONANCE_LOCK'
    | 'ASTEROID_BELT_OVERLAP';
  bodyIds: string[];
  parentId: string;
  message: string;
  suggestedValue?: {
    bodyId: string;
    field: 'semiMajorAxisAU' | 'semiMajorAxisKm';
    value: number;
  };
}

export interface ResonancePair {
  parentId: string;
  innerId: string;
  innerName: string;
  outerId: string;
  outerName: string;
  ratioLabel: string; // e.g. "2:1"
  actualRatio: number;
  errorPercent: number;
}

export interface StabilityReport {
  isStable: boolean; // true if 0 errors
  errorCount: number;
  warningCount: number;
  issues: StabilityIssue[];
  resonances: ResonancePair[];
}

export interface SkyBodyObservation {
  id: string;
  name: string;
  kind: 'star' | PlanetKind | 'moon';
  color: string;
  habitability: HabitabilityTier;
  azimuthDeg: number; // 0 = North, 90 = East, 180 = South, 270 = West
  altitudeDeg: number; // -90 to +90
  distanceKm: number;
  angularDiameterDeg: number;
  angularDiameterArcmin: number;
  illuminatedFraction: number; // 0..1 (1 for star)
  phaseAngleDeg: number; // 0 = full, 180 = new
  sunDirectionAngleDeg: number; // screen-space sunlit limb orientation
  apparentMagnitude: number;
  visibleDisc: boolean; // angularDiameterArcmin >= 1.5
  aboveHorizon: boolean;
  rings?: RingConfig;
  ringTiltDeg?: number;
}

export interface EclipseStatus {
  isEclipsed: boolean;
  type: 'none' | 'partial' | 'annular' | 'total';
  occulterId: string | null;
  occulterName: string | null;
  coverageFraction: number; // 0..1 of solar disc blocked
}

export interface SkySnapshot {
  observerId: string;
  observerName: string;
  timeDays: number;
  latitudeDeg: number;
  longitudeDeg: number; // 0° faces parent planet if tidally locked
  localSolarTimeHours: number; // 0..24 normalized solar clock
  sunAltitudeDeg: number;
  skyState: 'day' | 'golden' | 'civil_twilight' | 'nautical_twilight' | 'night' | 'eclipse_totality';
  atmosphere?: AtmosphereSummary;
  eclipse: EclipseStatus;
  bodies: SkyBodyObservation[];
}

export interface SeasonalSample {
  timeDays: number;
  yearFraction: number;
  insolationWM2: number;
  estimatedTempC: number;
  giantshineWM2: number;
  subsolarLatitudeDeg: number;
  inEclipse: boolean;
}

export interface TidalSample {
  timeDays: number;
  totalTidalIndex: number; // normalized where 1.0 = Earth's lunar tide amplitude
  dynamicTideIndex: number; // fluctuating component (excluding static locked bulge)
  giantLibrationIndex: number;
  otherMoonsIndex: number;
  solarIndex: number;
  dominantDriver: string;
}

export interface EclipseEvent {
  startDay: number;
  peakDay: number;
  endDay: number;
  durationHours: number;
  type: 'partial' | 'annular' | 'total';
  maxCoverage: number;
  occulterName: string;
}

export interface CulturalEvent {
  timeDays: number;
  category: 'king_tide' | 'eclipse_season' | 'conjunction' | 'bright_night' | 'extreme_season';
  title: string;
  summary: string;
  severity: 'notable' | 'major';
}

export interface AlmanacReport {
  bodyId: string;
  bodyName: string;
  isMoon: boolean;
  parentName: string;
  metrics: BodyMetrics;
  analysisWindowDays: number;
  calendar: {
    solarDayHours: number;
    orbitalPeriodDays: number;
    solarYearDays: number;
    localDaysPerYear: number;
    moonsOrCyclesPerYear: number;
  };
  seasons: {
    minTempC: number;
    maxTempC: number;
    tempSwingC: number;
    minInsolationWM2: number;
    maxInsolationWM2: number;
    samples: SeasonalSample[];
  };
  eclipses: {
    totalCountInWindow: number;
    totalEclipsesCount: number;
    longestDurationHours: number;
    eclipseSeasonsCount: number;
    events: EclipseEvent[];
  };
  tides: {
    hasSurfaceWater: boolean;
    surfaceWaterPct: number;
    staticBulgeIndex: number; // huge on tidally locked moons, 0 on unlocked
    meanDynamicIndex: number;
    peakDynamicIndex: number;
    kingTideThreshold: number;
    kingTideDays: number[];
    samples: TidalSample[];
  };
  culturalEvents: CulturalEvent[];
  worldbuildingNotes: string[];
}
