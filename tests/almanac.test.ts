import { describe, expect, it } from 'vitest';
import { computeAlmanac } from '../src/engine/almanac.js';
import { buildHeliosCrownPreset } from '../src/engine/presets.js';

describe('Almanac, Eclipse Seasons, and Multi-Moon Tidal Analyzer', () => {
  it('detects two distinct semi-annual Eclipse Seasons on Aurelia driven by Aethelgard axial tilt', () => {
    const sys = buildHeliosCrownPreset();
    const almanac = computeAlmanac(sys, 'aethelgard-aurelia');

    expect(almanac.eclipses.totalCountInWindow).toBeGreaterThanOrEqual(16);
    expect(almanac.eclipses.eclipseSeasonsCount).toBe(2);
    expect(almanac.eclipses.longestDurationHours).toBeGreaterThan(2);
    expect(almanac.eclipses.longestDurationHours).toBeLessThan(6);
  });

  it('increases eclipse frequency dramatically when gas giant axial tilt is reduced to 0°', () => {
    const tilted = buildHeliosCrownPreset();
    const flat = buildHeliosCrownPreset();
    flat.planets.find((p) => p.id === 'aethelgard')!.axialTiltDeg = 0;

    const tiltedAlmanac = computeAlmanac(tilted, 'aethelgard-aurelia');
    const flatAlmanac = computeAlmanac(flat, 'aethelgard-aurelia');

    expect(flatAlmanac.eclipses.totalCountInWindow).toBeGreaterThan(
      tiltedAlmanac.eclipses.totalCountInWindow * 3
    );
  });

  it('captures multi-moon tidal forcing and King Tide surges on resonant moons', () => {
    const sys = buildHeliosCrownPreset();
    const almanac = computeAlmanac(sys, 'aethelgard-aurelia');

    expect(almanac.tides.staticBulgeIndex).toBeGreaterThan(1000);
    expect(almanac.tides.peakDynamicIndex).toBeGreaterThan(almanac.tides.meanDynamicIndex);
    expect(almanac.tides.kingTideDays.length).toBeGreaterThan(0);
    expect(almanac.tides.samples.some((s) => s.otherMoonsIndex > 10)).toBe(true);
    expect(almanac.worldbuildingNotes.length).toBeGreaterThanOrEqual(3);
  });

  it('computes seasonal temperature swing and calendar for a terrestrial planet (Veridia)', () => {
    const sys = buildHeliosCrownPreset();
    const almanac = computeAlmanac(sys, 'veridia');

    expect(almanac.isMoon).toBe(false);
    expect(almanac.calendar.solarDayHours).toBeCloseTo(21.8, 0);
    expect(almanac.seasons.tempSwingC).toBeGreaterThan(5);
    expect(almanac.seasons.samples.length).toBeGreaterThan(100);
  });
});
