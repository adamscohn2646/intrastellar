import { describe, expect, it } from 'vitest';
import { computeAlmanac } from '../src/engine/almanac.js';
import { buildHeliosCrownPreset } from '../src/engine/presets.js';
import { computeSkySnapshot } from '../src/engine/sky.js';

describe('Surface Sky View Engine', () => {
  it('places the gas giant near zenith on the Near Side and below horizon on the Far Side for a tidally locked moon', () => {
    const sys = buildHeliosCrownPreset();
    const nearSky = computeSkySnapshot(sys, 'aethelgard-thalassa', 0, 0, 0);
    const farSky = computeSkySnapshot(sys, 'aethelgard-thalassa', 0, 0, 180);

    const giantNear = nearSky.bodies.find((b) => b.id === 'aethelgard')!;
    const giantFar = farSky.bodies.find((b) => b.id === 'aethelgard')!;

    expect(giantNear.aboveHorizon).toBe(true);
    expect(giantNear.altitudeDeg).toBeGreaterThan(80);
    expect(giantNear.angularDiameterDeg).toBeGreaterThan(12); // huge gas giant disc!
    expect(giantFar.aboveHorizon).toBe(false);
    expect(giantFar.altitudeDeg).toBeLessThan(-75);
  });

  it('shifts gas giant altitude smoothly with observer latitude', () => {
    const sys = buildHeliosCrownPreset();
    const eqSky = computeSkySnapshot(sys, 'aethelgard-aurelia', 0, 0, 0);
    const midLatSky = computeSkySnapshot(sys, 'aethelgard-aurelia', 0, 45, 0);
    const poleSky = computeSkySnapshot(sys, 'aethelgard-aurelia', 0, 85, 0);

    const altEq = eqSky.bodies.find((b) => b.id === 'aethelgard')!.altitudeDeg;
    const altMid = midLatSky.bodies.find((b) => b.id === 'aethelgard')!.altitudeDeg;
    const altPole = poleSky.bodies.find((b) => b.id === 'aethelgard')!.altitudeDeg;

    expect(altEq).toBeGreaterThan(altMid);
    expect(altMid).toBeGreaterThan(altPole);
    expect(altMid).toBeCloseTo(45, 0);
  });

  it('renders total solar eclipse geometry and eclipse_totality sky state at predicted eclipse peak', () => {
    const sys = buildHeliosCrownPreset();
    const almanac = computeAlmanac(sys, 'aethelgard-aurelia');
    const totalEvent = almanac.eclipses.events.find((e) => e.type === 'total');
    expect(totalEvent).toBeDefined();

    const snap = computeSkySnapshot(sys, 'aethelgard-aurelia', totalEvent!.peakDay, 0, 0);
    expect(snap.eclipse.isEclipsed).toBe(true);
    expect(snap.eclipse.type).toBe('total');
    expect(snap.eclipse.occulterId).toBe('aethelgard');
    expect(snap.eclipse.coverageFraction).toBeCloseTo(1, 2);
    expect(snap.skyState).toBe('eclipse_totality');
  });

  it('works cleanly when standing on a terrestrial planet (Veridia)', () => {
    const sys = buildHeliosCrownPreset();
    const snap = computeSkySnapshot(sys, 'veridia', 12, 30, 0);
    expect(snap.observerName).toBe('Veridia');
    expect(snap.bodies.some((b) => b.id === 'helios-a')).toBe(true);
    expect(snap.bodies.some((b) => b.id === 'aethelgard')).toBe(true);
    expect(snap.bodies.some((b) => b.id === 'veridia-lumen')).toBe(true);
  });
});
