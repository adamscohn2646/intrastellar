import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, Layers, Maximize2, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { AU_KM, DEG2RAD, M_EARTH_KG, M_SUN_KG, R_EARTH_KM } from '../../engine/constants.js';
import {
  computeDensityGcm3,
  computeFluidRocheLimitKm,
  computeHabitableZone,
  computeHillSphereKm,
  computeKeplerPositionKm,
  computeOrbitalPeriodDays,
  computeSystemState,
  getPrimaryGasGiant,
  rotateX,
  vecLength,
  vecNormalize,
} from '../../engine/physics.js';
import type { PlanetConfig, SystemConfig, Vec3 } from '../../engine/types.js';

interface OrreryCanvasProps {
  system: SystemConfig;
  timeDays: number;
  selectedBodyId: string;
  handoutMode?: boolean;
  onSelectBody: (bodyId: string) => void;
  onOpenSky: (bodyId: string) => void;
}

interface HitTarget {
  id: string;
  x: number;
  y: number;
  r: number;
}

export const OrreryCanvas: React.FC<OrreryCanvasProps> = ({
  system,
  timeDays,
  selectedBodyId,
  handoutMode = false,
  onSelectBody,
  onOpenSky,
}) => {
  const primaryGiant = useMemo(() => getPrimaryGasGiant(system), [system]);
  const [scope, setScope] = useState<'solar' | 'moons'>(() => (primaryGiant ? 'moons' : 'solar'));
  const [focusedPlanetId, setFocusedPlanetId] = useState<string>(
    () => primaryGiant?.id ?? system.planets[0]?.id ?? ''
  );
  const [radialMode, setRadialMode] = useState<'compressed' | 'linear'>('compressed');
  const [showShadow, setShowShadow] = useState(true);
  const [showBoundaries, setShowBoundaries] = useState(true);
  const [showBelts, setShowBelts] = useState(true);
  const [showStations, setShowStations] = useState(true);
  const [showAllLabels, setShowAllLabels] = useState(false);

  const [zoom, setZoom] = useState(1);
  const [tiltDeg, setTiltDeg] = useState(26);
  const [yawDeg, setYawDeg] = useState(-20);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hitTargetsRef = useRef<HitTarget[]>([]);
  const dragRef = useRef<{ active: boolean; x: number; y: number; moved: boolean }>({
    active: false,
    x: 0,
    y: 0,
    moved: false,
  });

  useEffect(() => {
    const exists = system.planets.some((p) => p.id === focusedPlanetId);
    if (!exists) {
      const nextGiant = getPrimaryGasGiant(system) ?? system.planets[0];
      if (nextGiant) setFocusedPlanetId(nextGiant.id);
    }
  }, [system, focusedPlanetId]);

  const focusedPlanet: PlanetConfig | undefined = useMemo(
    () => system.planets.find((p) => p.id === focusedPlanetId) ?? primaryGiant ?? system.planets[0],
    [system, focusedPlanetId, primaryGiant]
  );

  const orbitPaths = useMemo(() => {
    const paths = new Map<string, Vec3[]>();
    const starMassKg = system.star.massSolar * M_SUN_KG;
    const steps = 96;

    for (const p of system.planets) {
      const aKm = p.semiMajorAxisAU * AU_KM;
      const pMassKg = p.massEarth * M_EARTH_KG;
      const period = computeOrbitalPeriodDays(aKm, starMassKg, pMassKg);
      const pts: Vec3[] = [];
      for (let i = 0; i <= steps; i++) {
        pts.push(
          computeKeplerPositionKm(
            aKm,
            p.eccentricity,
            p.inclinationDeg,
            p.lonAscendingNodeDeg,
            p.argPeriapsisDeg,
            p.meanAnomalyAtEpochDeg,
            period,
            (i / steps) * period
          )
        );
      }
      paths.set(p.id, pts);

      const tiltRad = p.axialTiltDeg * DEG2RAD;
      for (const m of p.moons) {
        const mMassKg = m.massEarth * M_EARTH_KG;
        const mPeriod = computeOrbitalPeriodDays(m.semiMajorAxisKm, pMassKg, mMassKg);
        const mPts: Vec3[] = [];
        for (let i = 0; i <= steps; i++) {
          const eq = computeKeplerPositionKm(
            m.semiMajorAxisKm,
            m.eccentricity,
            m.inclinationDeg,
            m.lonAscendingNodeDeg,
            m.argPeriapsisDeg,
            m.meanAnomalyAtEpochDeg,
            mPeriod,
            (i / steps) * mPeriod
          );
          mPts.push(rotateX(eq, tiltRad));
        }
        paths.set(m.id, mPts);
      }
    }
    return paths;
  }, [system]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(300, Math.floor(rect.width));
    const height = Math.max(240, Math.floor(rect.height));
    if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    // Warm deep petrol-slate shipboard Nav-Scope screen background
    const bgGrad = ctx.createRadialGradient(
      width * 0.5,
      height * 0.5,
      16,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.72
    );
    bgGrad.addColorStop(0, '#182529');
    bgGrad.addColorStop(0.65, '#10181b');
    bgGrad.addColorStop(1, '#090e10');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    const cx = width * 0.5;
    const cy = height * 0.52;
    const scopeR = Math.min(width, height) * 0.45;
    const maxScreenR = Math.min(width, height) * 0.42 * zoom;

    // Subtle analog oscilloscope reticle & outer degree protractor ticks
    ctx.save();
    ctx.strokeStyle = 'rgba(236, 227, 207, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - scopeR, cy);
    ctx.lineTo(cx + scopeR, cy);
    ctx.moveTo(cx, cy - scopeR);
    ctx.lineTo(cx, cy + scopeR);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, scopeR, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(236, 227, 207, 0.14)';
    ctx.stroke();

    for (let deg = 0; deg < 360; deg += 15) {
      const rad = deg * DEG2RAD;
      const major = deg % 45 === 0;
      const r0 = scopeR - (major ? 8 : 4);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(rad) * r0, cy + Math.sin(rad) * r0);
      ctx.lineTo(cx + Math.cos(rad) * scopeR, cy + Math.sin(rad) * scopeR);
      ctx.strokeStyle = major ? 'rgba(230, 177, 40, 0.38)' : 'rgba(236, 227, 207, 0.14)';
      ctx.stroke();
    }
    ctx.restore();

    const yawRad = yawDeg * DEG2RAD;
    const tiltRad = tiltDeg * DEG2RAD;
    const cosY = Math.cos(yawRad);
    const sinY = Math.sin(yawRad);
    const cosT = Math.cos(tiltRad);
    const sinT = Math.sin(tiltRad);

    const compressDist = (r: number, maxR: number) => {
      if (maxR <= 0) return 0;
      const u = Math.max(0, r / maxR);
      return radialMode === 'compressed' ? Math.pow(u, 0.58) * maxScreenR : u * maxScreenR;
    };

    const projectVec = (v: Vec3, maxR: number): { x: number; y: number; depth: number } => {
      const r = vecLength(v);
      const scale = r > 0 ? compressDist(r, maxR) / r : 0;
      const sx = v.x * scale;
      const sy = v.y * scale;
      const sz = v.z * scale;

      const rx = sx * cosY - sy * sinY;
      const ry = sx * sinY + sy * cosY;
      const py = ry * cosT - sz * sinT;
      const depth = ry * sinT + sz * cosT;
      return { x: cx + rx, y: cy - py, depth };
    };

    const drawRingPlaneCircle = (
      radiusKm: number,
      maxR: number,
      planeTiltDeg: number,
      strokeStyle: string,
      dash: number[] = [],
      fillStyle?: string
    ) => {
      const pTilt = planeTiltDeg * DEG2RAD;
      ctx.save();
      ctx.beginPath();
      const segs = 96;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const pt = rotateX({ x: Math.cos(a) * radiusKm, y: Math.sin(a) * radiusKm, z: 0 }, pTilt);
        const p = projectVec(pt, maxR);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.closePath();
      if (fillStyle) {
        ctx.fillStyle = fillStyle;
        ctx.fill();
      }
      if (strokeStyle) {
        ctx.setLineDash(dash);
        ctx.strokeStyle = strokeStyle;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.restore();
    };

    const states = computeSystemState(system, timeDays);
    const hitTargets: HitTarget[] = [];

    if (scope === 'solar') {
      const hz = computeHabitableZone(system.star);
      const belts = system.asteroidBelts ?? [];
      const maxAU = Math.max(
        hz.optimisticOuterAU * 1.15,
        ...system.planets.map((p) => p.semiMajorAxisAU * (1 + p.eccentricity) * 1.08),
        ...belts.map((b) => b.outerRadiusAU * 1.06)
      );
      const maxR = maxAU * AU_KM;

      if (showBoundaries) {
        const drawAnnulus = (innerAU: number, outerAU: number, color: string) => {
          ctx.save();
          ctx.beginPath();
          const segs = 96;
          for (let i = 0; i <= segs; i++) {
            const a = (i / segs) * Math.PI * 2;
            const p = projectVec(
              { x: Math.cos(a) * outerAU * AU_KM, y: Math.sin(a) * outerAU * AU_KM, z: 0 },
              maxR
            );
            if (i === 0) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
          }
          for (let i = segs; i >= 0; i--) {
            const a = (i / segs) * Math.PI * 2;
            const p = projectVec(
              { x: Math.cos(a) * innerAU * AU_KM, y: Math.sin(a) * innerAU * AU_KM, z: 0 },
              maxR
            );
            ctx.lineTo(p.x, p.y);
          }
          ctx.closePath();
          ctx.fillStyle = color;
          ctx.fill();
          ctx.restore();
        };

        drawAnnulus(hz.optimisticInnerAU, hz.optimisticOuterAU, 'rgba(86, 207, 126, 0.08)');
        drawAnnulus(hz.conservativeInnerAU, hz.conservativeOuterAU, 'rgba(86, 207, 126, 0.13)');
        drawRingPlaneCircle(
          hz.conservativeInnerAU * AU_KM,
          maxR,
          0,
          'rgba(86, 207, 126, 0.36)',
          [5, 4]
        );
        drawRingPlaneCircle(
          hz.conservativeOuterAU * AU_KM,
          maxR,
          0,
          'rgba(86, 207, 126, 0.36)',
          [5, 4]
        );
      }

      // Draw Asteroid Belts with Keplerian-drifting particles
      if (showBelts && belts.length > 0) {
        const starMassKg = system.star.massSolar * M_SUN_KG;
        for (let bIdx = 0; bIdx < belts.length; bIdx++) {
          const belt = belts[bIdx];
          const inKm = belt.innerRadiusAU * AU_KM;
          const outKm = belt.outerRadiusAU * AU_KM;
          const beltTiltRad = (belt.inclinationDeg || 0) * DEG2RAD;

          // Subtle dust torus annulus
          ctx.save();
          ctx.beginPath();
          const segs = 96;
          for (let i = 0; i <= segs; i++) {
            const a = (i / segs) * Math.PI * 2;
            const pt = rotateX({ x: Math.cos(a) * outKm, y: Math.sin(a) * outKm, z: 0 }, beltTiltRad);
            const p = projectVec(pt, maxR);
            if (i === 0) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
          }
          for (let i = segs; i >= 0; i--) {
            const a = (i / segs) * Math.PI * 2;
            const pt = rotateX({ x: Math.cos(a) * inKm, y: Math.sin(a) * inKm, z: 0 }, beltTiltRad);
            const p = projectVec(pt, maxR);
            ctx.lineTo(p.x, p.y);
          }
          ctx.closePath();
          ctx.fillStyle = belt.color;
          ctx.globalAlpha = belt.density === 'dense' ? 0.12 : belt.density === 'moderate' ? 0.08 : 0.055;
          ctx.fill();
          ctx.restore();

          // Deterministic Keplerian asteroid particles
          const count = belt.density === 'dense' ? 240 : belt.density === 'moderate' ? 165 : 105;
          for (let k = 0; k < count; k++) {
            const h1 = Math.sin((k + 1) * 12.9898 + bIdx * 78.233) * 43758.5453;
            const r1 = h1 - Math.floor(h1);
            const h2 = Math.sin((k + 1) * 78.233 + bIdx * 31.415) * 43758.5453;
            const r2 = h2 - Math.floor(h2);
            const h3 = Math.sin((k + 1) * 43.171 + bIdx * 19.73) * 43758.5453;
            const r3 = h3 - Math.floor(h3);

            const rockR = inKm + r1 * (outKm - inKm);
            const rockPeriod = computeOrbitalPeriodDays(rockR, starMassKg, 0);
            const theta = r2 * Math.PI * 2 + ((2 * Math.PI) / rockPeriod) * timeDays;
            const zOff = (r3 - 0.5) * (outKm - inKm) * 0.14;
            const pt = rotateX(
              { x: Math.cos(theta) * rockR, y: Math.sin(theta) * rockR, z: zOff },
              beltTiltRad
            );
            const p = projectVec(pt, maxR);

            ctx.fillStyle = belt.color;
            ctx.globalAlpha = 0.35 + r3 * 0.5;
            const sz = r3 > 0.85 ? 1.8 : 1.1;
            ctx.fillRect(p.x - sz * 0.5, p.y - sz * 0.5, sz, sz);
          }
          ctx.globalAlpha = 1;

          // Belt label near upper-right edge
          const labelAngle = 0.55 + bIdx * 1.1;
          const labelPt = rotateX(
            { x: Math.cos(labelAngle) * outKm, y: Math.sin(labelAngle) * outKm, z: 0 },
            beltTiltRad
          );
          const lp = projectVec(labelPt, maxR);
          ctx.fillStyle = belt.color;
          ctx.globalAlpha = 0.85;
          ctx.font = '600 10px "IBM Plex Mono", monospace';
          ctx.fillText(belt.name.toUpperCase(), lp.x + 6, lp.y);
          ctx.globalAlpha = 1;
        }
      }

      for (const p of system.planets) {
        const pts = orbitPaths.get(p.id) ?? [];
        const isSel = p.id === selectedBodyId;
        ctx.beginPath();
        pts.forEach((pt, idx) => {
          const proj = projectVec(pt, maxR);
          if (idx === 0) ctx.moveTo(proj.x, proj.y);
          else ctx.lineTo(proj.x, proj.y);
        });
        ctx.strokeStyle = isSel
          ? 'rgba(245, 136, 59, 0.92)'
          : p.habitability !== 'none'
          ? 'rgba(86, 207, 126, 0.5)'
          : p.kind === 'gas_giant'
          ? 'rgba(230, 177, 40, 0.6)'
          : 'rgba(236, 227, 207, 0.25)';
        ctx.lineWidth = isSel ? 2 : 1.1;
        ctx.stroke();
      }

      // Draw Star
      const starP = projectVec({ x: 0, y: 0, z: 0 }, maxR);
      const starGlow = ctx.createRadialGradient(starP.x, starP.y, 2, starP.x, starP.y, 38);
      starGlow.addColorStop(0, '#fffdf2');
      starGlow.addColorStop(0.32, 'rgba(245, 200, 92, 0.58)');
      starGlow.addColorStop(1, 'rgba(232, 111, 34, 0)');
      ctx.fillStyle = starGlow;
      ctx.beginPath();
      ctx.arc(starP.x, starP.y, 38, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = system.star.color;
      ctx.beginPath();
      ctx.arc(starP.x, starP.y, 9, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#f6e7c1';
      ctx.font = '700 11px "Chakra Petch", sans-serif';
      ctx.fillText(`${system.star.name.toUpperCase()} (${system.star.spectralType})`, starP.x + 13, starP.y + 4);

      const drawItems = system.planets.map((p) => {
        const st = states.get(p.id)!;
        const proj = projectVec(st.positionKm, maxR);
        return { p, proj };
      });
      drawItems.sort((a, b) => a.proj.depth - b.proj.depth);

      for (const { p, proj } of drawItems) {
        const isSel = p.id === selectedBodyId;
        const rPx =
          p.kind === 'gas_giant'
            ? 11.5
            : p.kind === 'ice_giant'
            ? 7.5
            : p.kind === 'dwarf'
            ? 4.0
            : 5.8;

        if (p.rings) {
          ctx.save();
          ctx.translate(proj.x, proj.y);
          ctx.rotate(-0.25);
          ctx.strokeStyle = p.rings.color;
          ctx.globalAlpha = 0.72;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.ellipse(0, 0, rPx * 1.9, rPx * 0.65, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        if (isSel) {
          ctx.strokeStyle = '#f5883b';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(proj.x, proj.y, rPx + 6, 0, Math.PI * 2);
          ctx.stroke();
        }

        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(proj.x, proj.y, rPx, 0, Math.PI * 2);
        ctx.fill();

        const moonTag =
          p.moons.length > 0 ? ` (${p.moons.length} ${p.moons.length === 1 ? 'moon' : 'moons'})` : '';
        ctx.fillStyle = isSel ? '#fff9eb' : '#e4dac4';
        ctx.font = `${isSel ? '700' : '600'} 11px "Space Grotesk", sans-serif`;
        ctx.fillText(`${p.name}${moonTag}`, proj.x + rPx + 7, proj.y + 4);

        hitTargets.push({ id: p.id, x: proj.x, y: proj.y, r: Math.max(12, rPx + 6) });
      }

      // Draw Orbital Space Stations in Solar System view
      if (showStations && (system.stations ?? []).length > 0) {
        const starMassKg = system.star.massSolar * M_SUN_KG;
        for (const st of system.stations ?? []) {
          let sPos: Vec3 | null = null;
          if (st.hostType === 'belt') {
            const rKm = (st.orbitRadiusAU ?? 2.8) * AU_KM;
            const period = computeOrbitalPeriodDays(rKm, starMassKg, 0);
            const ang = st.angleDeg * DEG2RAD + ((2 * Math.PI) / period) * timeDays;
            sPos = { x: Math.cos(ang) * rKm, y: Math.sin(ang) * rKm, z: 0 };
          } else if (st.hostType === 'planet') {
            const host = states.get(st.hostId);
            if (host) {
              // Slight visual offset outside host planet dot
              const ang = st.angleDeg * DEG2RAD + timeDays * 0.25;
              const offKm = maxR * 0.015;
              sPos = {
                x: host.positionKm.x + Math.cos(ang) * offKm,
                y: host.positionKm.y + Math.sin(ang) * offKm,
                z: host.positionKm.z,
              };
            }
          }
          if (!sPos) continue;
          const sp = projectVec(sPos, maxR);
          ctx.save();
          ctx.translate(sp.x, sp.y);
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = st.kind === 'delegation' ? '#f5c842' : '#c574f5';
          ctx.strokeStyle = '#141918';
          ctx.lineWidth = 1;
          ctx.fillRect(-3.5, -3.5, 7, 7);
          ctx.strokeRect(-3.5, -3.5, 7, 7);
          ctx.restore();

          ctx.fillStyle = st.kind === 'delegation' ? '#fde68a' : '#dfb0ff';
          ctx.font = '600 10px "IBM Plex Mono", monospace';
          ctx.fillText(`◆ ${st.name}`, sp.x + 7, sp.y - 4);
        }
      }
    } else if (focusedPlanet) {
      const starMassKg = system.star.massSolar * M_SUN_KG;
      const planetMassKg = focusedPlanet.massEarth * M_EARTH_KG;
      const planetRadiusKm = focusedPlanet.radiusEarth * R_EARTH_KM;
      const planetDensity = computeDensityGcm3(focusedPlanet.massEarth, focusedPlanet.radiusEarth);
      const rocheKm = computeFluidRocheLimitKm(planetRadiusKm, planetDensity, 2.5);
      const hillKm = computeHillSphereKm(
        focusedPlanet.semiMajorAxisAU * AU_KM,
        focusedPlanet.eccentricity,
        planetMassKg,
        starMassKg
      );
      const stableHillKm = hillKm * 0.45;

      const maxMoonApo =
        focusedPlanet.moons.length > 0
          ? Math.max(...focusedPlanet.moons.map((m) => m.semiMajorAxisKm * (1 + m.eccentricity)))
          : planetRadiusKm * 15;
      const maxR = Math.max(maxMoonApo * 1.12, stableHillKm * 0.85);

      if (showBoundaries) {
        drawRingPlaneCircle(
          rocheKm,
          maxR,
          focusedPlanet.axialTiltDeg,
          'rgba(238, 92, 75, 0.55)',
          [3, 4]
        );
        drawRingPlaneCircle(
          stableHillKm,
          maxR,
          focusedPlanet.axialTiltDeg,
          'rgba(197, 116, 245, 0.4)',
          [6, 5]
        );
      }

      const planetState = states.get(focusedPlanet.id)!;
      const antiSunDir = vecNormalize(planetState.positionKm);

      if (showShadow) {
        const perp = vecNormalize({ x: -antiSunDir.y, y: antiSunDir.x, z: 0 });
        const shadowLen = maxR * 0.95;
        const pOrigin = projectVec({ x: 0, y: 0, z: 0 }, maxR);
        const pFar = projectVec(
          {
            x: antiSunDir.x * shadowLen,
            y: antiSunDir.y * shadowLen,
            z: antiSunDir.z * shadowLen,
          },
          maxR
        );
        const pSide1 = projectVec(
          {
            x: antiSunDir.x * shadowLen + perp.x * planetRadiusKm * 2.5,
            y: antiSunDir.y * shadowLen + perp.y * planetRadiusKm * 2.5,
            z: antiSunDir.z * shadowLen,
          },
          maxR
        );
        const pSide2 = projectVec(
          {
            x: antiSunDir.x * shadowLen - perp.x * planetRadiusKm * 2.5,
            y: antiSunDir.y * shadowLen - perp.y * planetRadiusKm * 2.5,
            z: antiSunDir.z * shadowLen,
          },
          maxR
        );

        const shadGrad = ctx.createLinearGradient(pOrigin.x, pOrigin.y, pFar.x, pFar.y);
        shadGrad.addColorStop(0, 'rgba(5, 8, 10, 0.82)');
        shadGrad.addColorStop(1, 'rgba(5, 8, 10, 0.08)');
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(pOrigin.x, pOrigin.y);
        ctx.lineTo(pSide1.x, pSide1.y);
        ctx.lineTo(pSide2.x, pSide2.y);
        ctx.closePath();
        ctx.fillStyle = shadGrad;
        ctx.fill();

        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(232, 111, 34, 0.42)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(pOrigin.x, pOrigin.y);
        ctx.lineTo(pFar.x, pFar.y);
        ctx.stroke();
        ctx.restore();

        const sunDirVec = { x: -antiSunDir.x * maxR * 0.9, y: -antiSunDir.y * maxR * 0.9, z: 0 };
        const sunHint = projectVec(sunDirVec, maxR);
        ctx.fillStyle = '#f5c842';
        ctx.font = '600 10px "IBM Plex Mono", monospace';
        ctx.fillText(`☀ VECTOR: ${system.star.name.toUpperCase()}`, sunHint.x - 46, sunHint.y);
      }

      for (const m of focusedPlanet.moons) {
        const pts = orbitPaths.get(m.id) ?? [];
        const isSel = m.id === selectedBodyId;
        const isHab = m.habitability !== 'none';
        ctx.beginPath();
        pts.forEach((pt, idx) => {
          const proj = projectVec(pt, maxR);
          if (idx === 0) ctx.moveTo(proj.x, proj.y);
          else ctx.lineTo(proj.x, proj.y);
        });
        ctx.strokeStyle = isSel
          ? 'rgba(245, 136, 59, 0.95)'
          : m.habitability === 'intelligent'
          ? 'rgba(86, 207, 126, 0.68)'
          : isHab
          ? 'rgba(89, 164, 224, 0.56)'
          : 'rgba(236, 227, 207, 0.15)';
        ctx.lineWidth = isSel ? 2.1 : isHab ? 1.4 : 0.75;
        ctx.stroke();
      }

      const centerP = projectVec({ x: 0, y: 0, z: 0 }, maxR);
      const giantPx = Math.max(16, Math.min(27, 20 * zoom));

      if (focusedPlanet.rings) {
        ctx.save();
        ctx.translate(centerP.x, centerP.y);
        ctx.strokeStyle = focusedPlanet.rings.color;
        ctx.globalAlpha = focusedPlanet.rings.opacity;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.ellipse(
          0,
          0,
          giantPx * focusedPlanet.rings.outerRadiusPlanetary * 0.95,
          giantPx * focusedPlanet.rings.outerRadiusPlanetary * 0.95 * Math.max(0.2, Math.cos(tiltRad)),
          -0.12,
          0,
          Math.PI * 2
        );
        ctx.stroke();
        ctx.restore();
      }

      // Painterly banded gas giant core
      ctx.save();
      ctx.beginPath();
      ctx.arc(centerP.x, centerP.y, giantPx, 0, Math.PI * 2);
      ctx.clip();
      const gGrad = ctx.createRadialGradient(
        centerP.x - giantPx * 0.3,
        centerP.y - giantPx * 0.3,
        2,
        centerP.x,
        centerP.y,
        giantPx
      );
      gGrad.addColorStop(0, '#f7f1de');
      gGrad.addColorStop(0.5, focusedPlanet.color);
      gGrad.addColorStop(1, '#314454');
      ctx.fillStyle = gGrad;
      ctx.fillRect(centerP.x - giantPx, centerP.y - giantPx, giantPx * 2, giantPx * 2);
      ctx.fillStyle = 'rgba(248, 242, 224, 0.28)';
      ctx.fillRect(centerP.x - giantPx, centerP.y - giantPx * 0.35, giantPx * 2, giantPx * 0.22);
      ctx.fillStyle = 'rgba(72, 114, 152, 0.28)';
      ctx.fillRect(centerP.x - giantPx, centerP.y + giantPx * 0.1, giantPx * 2, giantPx * 0.22);
      ctx.restore();

      if (focusedPlanet.id === selectedBodyId) {
        ctx.strokeStyle = '#f5883b';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(centerP.x, centerP.y, giantPx + 5, 0, Math.PI * 2);
        ctx.stroke();
      }
      hitTargets.push({ id: focusedPlanet.id, x: centerP.x, y: centerP.y, r: giantPx + 4 });

      const moonItems = focusedPlanet.moons.map((m) => {
        const st = states.get(m.id)!;
        const proj = projectVec(st.localPositionKm, maxR);
        return { m, proj };
      });
      moonItems.sort((a, b) => a.proj.depth - b.proj.depth);

      for (const { m, proj } of moonItems) {
        const isSel = m.id === selectedBodyId;
        const isHab = m.habitability !== 'none';
        const rPx = isHab ? 5.8 : m.radiusEarth >= 0.1 ? 3.5 : 2.3;

        if (isSel) {
          ctx.strokeStyle = '#f5883b';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(proj.x, proj.y, rPx + 5, 0, Math.PI * 2);
          ctx.stroke();
        } else if (m.habitability === 'intelligent') {
          ctx.strokeStyle = 'rgba(86, 207, 126, 0.65)';
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.arc(proj.x, proj.y, rPx + 3, 0, Math.PI * 2);
          ctx.stroke();
        }

        ctx.fillStyle = m.color;
        ctx.beginPath();
        ctx.arc(proj.x, proj.y, rPx, 0, Math.PI * 2);
        ctx.fill();

        if (isSel || isHab || showAllLabels) {
          ctx.fillStyle = isSel ? '#fff9eb' : isHab ? '#ece3cf' : '#9ca59d';
          ctx.font = `${isSel || isHab ? '700' : '400'} ${isHab ? 11 : 10}px "Space Grotesk", sans-serif`;
          ctx.fillText(m.name, proj.x + rPx + 6, proj.y + 3.5);
        }

        hitTargets.push({ id: m.id, x: proj.x, y: proj.y, r: Math.max(9, rPx + 5) });
      }

      // Draw Orbital Stations inside this planet's Moon System view!
      if (showStations && (system.stations ?? []).length > 0) {
        const planetMassKg = focusedPlanet.massEarth * M_EARTH_KG;
        const pTiltRad = focusedPlanet.axialTiltDeg * DEG2RAD;
        for (const st of system.stations ?? []) {
          let localPos: Vec3 | null = null;
          if (st.hostType === 'planet' && st.hostId === focusedPlanet.id) {
            const rKm = st.orbitRadiusKm ?? 450_000;
            const period = computeOrbitalPeriodDays(rKm, planetMassKg, 0);
            const ang = st.angleDeg * DEG2RAD + ((2 * Math.PI) / period) * timeDays;
            localPos = rotateX({ x: Math.cos(ang) * rKm, y: Math.sin(ang) * rKm, z: 0 }, pTiltRad);
          } else if (st.hostType === 'moon') {
            const moonMatch = focusedPlanet.moons.find((m) => m.id === st.hostId);
            if (moonMatch) {
              const mState = states.get(moonMatch.id);
              if (mState) {
                const ang = st.angleDeg * DEG2RAD + timeDays * 0.8;
                const off = maxR * 0.02;
                localPos = {
                  x: mState.localPositionKm.x + Math.cos(ang) * off,
                  y: mState.localPositionKm.y + Math.sin(ang) * off,
                  z: mState.localPositionKm.z,
                };
              }
            }
          }
          if (!localPos) continue;
          const sp = projectVec(localPos, maxR);
          ctx.save();
          ctx.translate(sp.x, sp.y);
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = st.kind === 'delegation' ? '#f5c842' : '#c574f5';
          ctx.strokeStyle = '#141918';
          ctx.lineWidth = 1;
          ctx.fillRect(-3.8, -3.8, 7.6, 7.6);
          ctx.strokeRect(-3.8, -3.8, 7.6, 7.6);
          ctx.restore();

          ctx.fillStyle = st.kind === 'delegation' ? '#fde68a' : '#dfb0ff';
          ctx.font = '600 10px "IBM Plex Mono", monospace';
          ctx.fillText(`◆ ${st.name}`, sp.x + 8, sp.y - 4);
        }
      }
    }

    hitTargetsRef.current = hitTargets;
    ctx.restore();
  }, [
    system,
    timeDays,
    scope,
    focusedPlanet,
    selectedBodyId,
    radialMode,
    showShadow,
    showBoundaries,
    showBelts,
    showStations,
    showAllLabels,
    zoom,
    tiltDeg,
    yawDeg,
    orbitPaths,
  ]);

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    dragRef.current = { active: true, x: e.clientX, y: e.clientY, moved: false };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) dragRef.current.moved = true;
    dragRef.current.x = e.clientX;
    dragRef.current.y = e.clientY;
    setYawDeg((y) => (y + dx * 0.45) % 360);
    setTiltDeg((t) => Math.max(0, Math.min(78, t + dy * 0.35)));
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    if (wasMoved) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    let closest: HitTarget | null = null;
    let minD = Infinity;
    for (const t of hitTargetsRef.current) {
      const d = Math.hypot(t.x - mx, t.y - my);
      if (d <= t.r && d < minD) {
        minD = d;
        closest = t;
      }
    }
    if (closest) {
      onSelectBody(closest.id);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setZoom((z) => Math.max(0.45, Math.min(4.5, z * factor)));
  };

  return (
    <>
      {!handoutMode && (
        <div className="stage-toolbar">
          <div className="toolbar-group">
            <div className="view-tabs">
              <button
                type="button"
                className={`view-tab ${scope === 'solar' ? 'active' : ''}`}
                onClick={() => setScope('solar')}
                data-testid="orrery-scope-solar"
              >
                Solar System
              </button>
              <button
                type="button"
                className={`view-tab ${scope === 'moons' ? 'active' : ''}`}
                onClick={() => setScope('moons')}
                data-testid="orrery-scope-moons"
              >
                {focusedPlanet?.name ?? 'Gas Giant'} Moons ({focusedPlanet?.moons.length ?? 0})
              </button>
            </div>

            {scope === 'moons' && system.planets.filter((p) => p.moons.length > 0).length > 1 && (
              <select
                className="field-select"
                style={{ width: 'auto', padding: '4px 8px' }}
                value={focusedPlanet?.id ?? ''}
                onChange={(e) => setFocusedPlanetId(e.target.value)}
              >
                {system.planets
                  .filter((p) => p.moons.length > 0)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.moons.length} {p.moons.length === 1 ? 'moon' : 'moons'})
                    </option>
                  ))}
              </select>
            )}
          </div>

          <div className="toolbar-group">
            <button
              type="button"
              className={`btn sm ${radialMode === 'compressed' ? 'active' : ''}`}
              onClick={() => setRadialMode((m) => (m === 'compressed' ? 'linear' : 'compressed'))}
              title="Toggle radial compression for wide moon orbits"
            >
              <Maximize2 size={12} />
              {radialMode === 'compressed' ? 'Expanded Scale' : 'Linear Scale'}
            </button>
            <button
              type="button"
              className={`btn sm ${showBoundaries ? 'active' : ''}`}
              onClick={() => setShowBoundaries((v) => !v)}
            >
              <Layers size={12} />
              {scope === 'solar' ? 'Habitable Zone' : 'Roche / Hill'}
            </button>
            {scope === 'solar' && (
              <button
                type="button"
                className={`btn sm ${showBelts ? 'active' : ''}`}
                onClick={() => setShowBelts((v) => !v)}
                data-testid="toggle-belts-btn"
              >
                Asteroid Belts ({(system.asteroidBelts ?? []).length})
              </button>
            )}
            <button
              type="button"
              className={`btn sm ${showStations ? 'active' : ''}`}
              onClick={() => setShowStations((v) => !v)}
              data-testid="toggle-stations-btn"
            >
              Stations ({(system.stations ?? []).length})
            </button>
            {scope === 'moons' && (
              <>
                <button
                  type="button"
                  className={`btn sm ${showShadow ? 'active' : ''}`}
                  onClick={() => setShowShadow((v) => !v)}
                >
                  Shadow Cone
                </button>
                <button
                  type="button"
                  className={`btn sm ${showAllLabels ? 'active' : ''}`}
                  onClick={() => setShowAllLabels((v) => !v)}
                >
                  All Labels
                </button>
              </>
            )}
            <button type="button" className="btn sm icon-only" onClick={() => setZoom((z) => Math.min(4.5, z * 1.2))}>
              <ZoomIn size={13} />
            </button>
            <button type="button" className="btn sm icon-only" onClick={() => setZoom((z) => Math.max(0.45, z / 1.2))}>
              <ZoomOut size={13} />
            </button>
            <button
              type="button"
              className="btn sm icon-only"
              onClick={() => {
                setZoom(1);
                setTiltDeg(26);
                setYawDeg(-20);
              }}
              title="Reset camera"
            >
              <RotateCcw size={13} />
            </button>
          </div>
        </div>
      )}

      <div className="viewport-frame">
        <div className="viewport-bezel">
          <span className="viewport-rivet tl" />
          <span className="viewport-rivet tr" />
          <span className="viewport-rivet bl" />
          <span className="viewport-rivet br" />

          {handoutMode && (
            <div className="handout-stamp" data-testid="handout-stamp">
              <div className="handout-stamp-kicker">NAV-SCOPE CHART // {system.star.spectralType}</div>
              <div className="handout-stamp-title">
                {scope === 'solar' ? system.name : `${focusedPlanet?.name ?? system.name} SYSTEM`}
              </div>
              <div className="handout-stamp-meta">
                EPOCH DAY {timeDays.toFixed(1)} • {scope === 'solar' ? `${system.planets.length} WORLDS` : `${focusedPlanet?.moons.length ?? 0} MOONS`}
              </div>
            </div>
          )}

          <div className="canvas-wrap">
            <canvas
              ref={canvasRef}
              data-testid="orrery-canvas"
              style={{ cursor: 'grab' }}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={() => {
                dragRef.current.active = false;
              }}
              onWheel={handleWheel}
            />

            {!handoutMode && (
              <>
                <div className="canvas-hud bottom-left">
                  Drag to tilt/orbit • Scroll to zoom • Click any world to target
                  {scope === 'moons' && (
                    <div style={{ marginTop: 3, color: 'var(--text-2)' }}>
                      <span style={{ color: '#ee5c4b' }}>--</span> Roche Limit &nbsp;
                      <span style={{ color: '#c574f5' }}>--</span> Hill Zone &nbsp;
                      <span style={{ color: '#56cf7e' }}>●</span> Intelligent &nbsp;
                      <span style={{ color: '#59a4e0' }}>●</span> Habitable
                    </div>
                  )}
                  {scope === 'solar' && (
                    <div style={{ marginTop: 3, color: 'var(--text-2)' }}>
                      <span style={{ color: '#56cf7e' }}>■</span> Habitable Zone (Conservative &amp; Optimistic)
                    </div>
                  )}
                </div>

                <div className="canvas-hud top-right" style={{ pointerEvents: 'auto' }}>
                  <button
                    type="button"
                    className="btn sm signal-orange"
                    onClick={() => onOpenSky(selectedBodyId)}
                  >
                    <Eye size={12} /> View Sky from Selected World
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );
};
