import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Download, Eclipse, MapPin } from 'lucide-react';
import { computeAlmanac } from '../../engine/almanac.js';
import { findBodyConfig } from '../../engine/physics.js';
import { computeSkySnapshot } from '../../engine/sky.js';
import type { SkyBodyObservation, SkySnapshot, SystemConfig } from '../../engine/types.js';
import { SkyExportModal } from './SkyExportModal.js';

interface SkyDomeCanvasProps {
  system: SystemConfig;
  observerId: string;
  timeDays: number;
  handoutMode?: boolean;
  onJumpToTime: (day: number) => void;
}

type HorizonStyle = 'town' | 'starport' | 'clean';

// Deterministic background starfield
const BG_STARS = Array.from({ length: 190 }, (_, i) => {
  const s1 = Math.sin(i * 12.9898) * 43758.5453;
  const s2 = Math.sin(i * 78.233) * 43758.5453;
  const s3 = Math.sin(i * 39.425) * 43758.5453;
  const r1 = s1 - Math.floor(s1);
  const r2 = s2 - Math.floor(s2);
  const r3 = s3 - Math.floor(s3);
  return {
    az: r1 * 360,
    alt: r2 * 87 + 2,
    alpha: 0.3 + r3 * 0.65,
    size: r3 > 0.86 ? 1.8 : 1.0,
    warm: r3 > 0.72,
  };
});

// Deterministic painterly sky brushstroke patches (evoking Image 1 oil/gouache sky)
const BRUSH_STROKES = Array.from({ length: 54 }, (_, i) => {
  const h = (n: number) => {
    const v = Math.sin(i * n + 1.37) * 43758.5453;
    return v - Math.floor(v);
  };
  return {
    u: h(17.13),
    v: h(31.71) * 0.88,
    len: 36 + h(53.29) * 84,
    thick: 7 + h(71.9) * 16,
    angle: -0.35 + h(97.4) * 0.7,
    light: h(113.1) > 0.48,
    alpha: 0.035 + h(131.7) * 0.05,
  };
});

function formatSolarClock(hours: number): string {
  const h = Math.floor(hours) % 24;
  const m = Math.floor((hours - Math.floor(hours)) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export const SkyDomeCanvas: React.FC<SkyDomeCanvasProps> = ({
  system,
  observerId,
  timeDays,
  handoutMode = false,
  onJumpToTime,
}) => {
  const [projection, setProjection] = useState<'panorama' | 'dome'>('panorama');
  const [horizonStyle, setHorizonStyle] = useState<HorizonStyle>('town');
  const [latitudeDeg, setLatitudeDeg] = useState(15);
  const [longitudeDeg, setLongitudeDeg] = useState(0);
  const [exaggerateDiscs, setExaggerateDiscs] = useState(true);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const bodyCfg = useMemo(() => findBodyConfig(system, observerId), [system, observerId]);
  const isLockedMoon = bodyCfg?.type === 'moon' && bodyCfg.moon.tidallyLocked;

  const snapshot: SkySnapshot = useMemo(
    () => computeSkySnapshot(system, observerId, timeDays, latitudeDeg, longitudeDeg),
    [system, observerId, timeDays, latitudeDeg, longitudeDeg]
  );

  // Find next total eclipse peak day (falling back to any eclipse) for 1-click "Jump to Eclipse"
  const nextEclipseDay = useMemo(() => {
    if (bodyCfg?.type !== 'moon') return null;
    const alm = computeAlmanac(system, observerId);
    if (alm.eclipses.events.length === 0) return null;
    const totals = alm.eclipses.events.filter((e) => e.type === 'total');
    const pool = totals.length > 0 ? totals : alm.eclipses.events;
    const upcoming = pool.find((e) => e.peakDay > timeDays + 0.05);
    return (upcoming ?? pool[0]).peakDay;
  }, [system, observerId, bodyCfg, timeDays]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(320, Math.floor(rect.width));
    const height = Math.max(240, Math.floor(rect.height));
    if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    const atmo = snapshot.atmosphere;
    const isVacuum = atmo ? !atmo.hasAtmosphere : false;
    const dayTop = atmo?.skyZenithHex ?? '#2b6da6';
    const dayMid = atmo?.skyMidHex ?? '#4a90c2';
    const dayHor = atmo?.skyHorizonHex ?? '#87bdd6';

    const hexToRgba = (hex: string, alpha: number) => {
      const clean = hex.replace('#', '');
      const num = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16);
      const r = (num >> 16) & 255;
      const g = (num >> 8) & 255;
      const b = num & 255;
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    };

    // Rich painterly palette dynamically driven by each world's real atmospheric chemistry!
    const skyColors: Record<
      SkySnapshot['skyState'],
      { top: string; mid: string; hor: string; scatter: string; dayFactor: number }
    > = {
      day: {
        top: dayTop,
        mid: dayMid,
        hor: dayHor,
        scatter: hexToRgba(dayMid, 0.72),
        dayFactor: isVacuum ? 0.0 : 1.0,
      },
      golden: {
        top: dayTop,
        mid: '#9f6b5e',
        hor: '#e5a35d',
        scatter: 'rgba(130, 88, 76, 0.58)',
        dayFactor: isVacuum ? 0.0 : 0.65,
      },
      civil_twilight: {
        top: '#243054',
        mid: '#645279',
        hor: '#cb7b57',
        scatter: 'rgba(72, 60, 96, 0.52)',
        dayFactor: isVacuum ? 0.0 : 0.35,
      },
      nautical_twilight: {
        top: '#121c33',
        mid: '#283657',
        hor: '#4f556e',
        scatter: 'rgba(32, 44, 72, 0.45)',
        dayFactor: isVacuum ? 0.0 : 0.15,
      },
      night: {
        top: isVacuum ? '#04060c' : '#0c1322',
        mid: isVacuum ? '#070a14' : '#152036',
        hor: isVacuum ? '#0b101d' : '#233049',
        scatter: 'rgba(15, 23, 38, 0.25)',
        dayFactor: 0.0,
      },
      eclipse_totality: {
        top: '#0d1324',
        mid: '#272943',
        hor: isVacuum ? '#0c1220' : '#b25934',
        scatter: 'rgba(26, 28, 46, 0.45)',
        dayFactor: isVacuum ? 0.0 : 0.1,
      },
    };
    const pal = skyColors[snapshot.skyState];

    const starVisibility =
      snapshot.skyState === 'night' || snapshot.skyState === 'eclipse_totality'
        ? 1
        : snapshot.skyState === 'nautical_twilight'
        ? 0.75
        : snapshot.skyState === 'civil_twilight'
        ? 0.32
        : 0.05;

    // Paint stylized swirling gas giant or moon with real atmospheric daytime aerial perspective!
    const drawPainterlyBody = (x: number, y: number, r: number, obs: SkyBodyObservation) => {
      // Rings behind gas giant
      if (obs.rings) {
        ctx.save();
        ctx.translate(x, y);
        const tiltFactor = Math.max(
          0.14,
          Math.abs(Math.sin(((obs.ringTiltDeg ?? 18) * Math.PI) / 180))
        );
        ctx.strokeStyle = obs.rings.color;
        ctx.globalAlpha = obs.rings.opacity * (0.4 + 0.6 * obs.illuminatedFraction);
        ctx.lineWidth = Math.max(1.8, r * 0.22);
        ctx.beginPath();
        ctx.ellipse(
          0,
          0,
          r * obs.rings.outerRadiusPlanetary * 0.92,
          r * obs.rings.outerRadiusPlanetary * 0.92 * tiltFactor,
          -0.22,
          0,
          Math.PI * 2
        );
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.clip();

      // Base shadowed / unlit hemisphere: blends into daytime sky blue (like Image 1!) instead of pitch black
      ctx.fillStyle = pal.dayFactor > 0.35 ? pal.mid : '#101826';
      ctx.fillRect(x - r, y - r, r * 2, r * 2);

      // Paint full sphere texture first, then carve realistic terminator shadow
      ctx.save();
      ctx.translate(x, y);
      if (obs.kind === 'gas_giant') {
        ctx.rotate(-0.32); // painterly diagonal cloud belts matching Image 1!
        const baseGrad = ctx.createLinearGradient(-r, -r, r, r);
        baseGrad.addColorStop(0, '#eef1e6');
        baseGrad.addColorStop(0.45, '#b8cddb');
        baseGrad.addColorStop(0.75, obs.color);
        baseGrad.addColorStop(1, '#5d84a6');
        ctx.fillStyle = baseGrad;
        ctx.fillRect(-r, -r, r * 2, r * 2);

        // Swirling gouache cloud bands across the giant's face
        const bandSpecs = [
          { yOff: -0.68, h: 0.22, color: 'rgba(244, 240, 224, 0.78)', amp: 0.08 },
          { yOff: -0.38, h: 0.18, color: 'rgba(130, 168, 198, 0.72)', amp: 0.11 },
          { yOff: -0.1, h: 0.24, color: 'rgba(235, 224, 196, 0.85)', amp: 0.1 },
          { yOff: 0.22, h: 0.2, color: 'rgba(90, 138, 178, 0.78)', amp: 0.13 },
          { yOff: 0.48, h: 0.18, color: 'rgba(222, 210, 182, 0.72)', amp: 0.09 },
          { yOff: 0.72, h: 0.22, color: 'rgba(72, 114, 154, 0.7)', amp: 0.07 },
        ];
        for (const b of bandSpecs) {
          ctx.beginPath();
          const y0 = b.yOff * r;
          const bh = b.h * r;
          ctx.moveTo(-r * 1.2, y0);
          ctx.bezierCurveTo(
            -r * 0.4,
            y0 - r * b.amp,
            r * 0.4,
            y0 + r * b.amp * 1.2,
            r * 1.2,
            y0 - r * b.amp * 0.4
          );
          ctx.lineTo(r * 1.2, y0 + bh);
          ctx.bezierCurveTo(
            r * 0.4,
            y0 + bh + r * b.amp,
            -r * 0.4,
            y0 + bh - r * b.amp,
            -r * 1.2,
            y0 + bh
          );
          ctx.closePath();
          ctx.fillStyle = b.color;
          ctx.fill();
        }

        // Subtle oval storm vortex
        if (r >= 16) {
          ctx.fillStyle = 'rgba(246, 232, 196, 0.55)';
          ctx.beginPath();
          ctx.ellipse(r * 0.18, r * 0.12, r * 0.19, r * 0.08, 0.1, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        // Neighboring moon: softly painted pastel disc with subtle swirl
        const mGrad = ctx.createRadialGradient(-r * 0.25, -r * 0.25, r * 0.1, 0, 0, r);
        mGrad.addColorStop(0, '#f7f1e1');
        mGrad.addColorStop(0.65, obs.color);
        mGrad.addColorStop(1, '#587894');
        ctx.fillStyle = mGrad;
        ctx.fillRect(-r, -r, r * 2, r * 2);

        if (r >= 5) {
          ctx.fillStyle = 'rgba(255, 250, 238, 0.32)';
          ctx.beginPath();
          ctx.ellipse(0, -r * 0.18, r * 0.78, r * 0.22, -0.25, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();

      // Now paint phase shadow on the unlit portion!
      ctx.save();
      ctx.translate(x, y);
      const sunAng = (-obs.sunDirectionAngleDeg * Math.PI) / 180;
      ctx.rotate(sunAng);

      const f = obs.illuminatedFraction; // 0 = new, 1 = full
      if (f < 0.985) {
        ctx.beginPath();
        // Unlit semicircle on -X side
        ctx.arc(0, 0, r * 1.02, Math.PI / 2, (3 * Math.PI) / 2);
        const termRx = Math.abs(2 * f - 1) * r;
        if (f >= 0.5) {
          // Gibbous: shadow is a thin sliver on -X side
          ctx.ellipse(0, 0, termRx, r * 1.02, 0, (3 * Math.PI) / 2, Math.PI / 2, true);
        } else {
          // Crescent: shadow covers past center onto +X side
          ctx.ellipse(0, 0, termRx, r * 1.02, 0, (3 * Math.PI) / 2, Math.PI / 2, false);
        }
        ctx.closePath();

        // Daytime shadow mixes this world's actual atmospheric scattering color!
        ctx.fillStyle =
          pal.dayFactor > 0.45
            ? hexToRgba(dayMid, 0.78)
            : pal.dayFactor > 0.1
            ? 'rgba(24, 34, 58, 0.82)'
            : 'rgba(10, 15, 26, 0.92)';
        ctx.fill();
      }

      // Soft daytime atmospheric haze wash scaled by real atmospheric pressure
      if (pal.dayFactor > 0.3) {
        const pressureBoost = Math.min(0.28, 0.12 + (atmo?.pressureAtm ?? 1) * 0.07);
        ctx.fillStyle = hexToRgba(dayMid, Number((pressureBoost * pal.dayFactor).toFixed(2)));
        ctx.fillRect(-r, -r, r * 2, r * 2);
      }
      ctx.restore();

      ctx.restore();

      // Delicate sunlit rim highlight
      ctx.strokeStyle =
        pal.dayFactor > 0.35 ? 'rgba(248, 244, 232, 0.28)' : 'rgba(226, 214, 189, 0.24)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();
    };

    const drawSun = (x: number, y: number, r: number, color: string) => {
      const eclipsed = snapshot.eclipse.isEclipsed;
      const glowR = eclipsed && snapshot.eclipse.type === 'total' ? r * 4.8 : r * 4.0;
      const glow = ctx.createRadialGradient(x, y, r * 0.35, x, y, glowR);
      if (eclipsed && snapshot.eclipse.type === 'total') {
        glow.addColorStop(0, 'rgba(255, 248, 232, 0.96)');
        glow.addColorStop(0.32, 'rgba(232, 148, 86, 0.55)');
        glow.addColorStop(0.65, 'rgba(197, 116, 245, 0.25)');
        glow.addColorStop(1, 'rgba(52, 122, 184, 0)');
      } else {
        glow.addColorStop(0, '#fffdf2');
        glow.addColorStop(0.3, color);
        glow.addColorStop(0.62, 'rgba(245, 198, 92, 0.32)');
        glow.addColorStop(1, 'rgba(245, 198, 92, 0)');
      }
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x, y, glowR, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fffcf0';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    };

    const drawHorizonForeground = (horizonY: number) => {
      const groundH = height - horizonY;
      const gGrad = ctx.createLinearGradient(0, horizonY, 0, height);
      if (pal.dayFactor > 0.45) {
        gGrad.addColorStop(0, '#3a5738');
        gGrad.addColorStop(1, '#223124');
      } else {
        gGrad.addColorStop(0, '#182022');
        gGrad.addColorStop(1, '#0e1314');
      }
      ctx.fillStyle = gGrad;
      ctx.fillRect(0, horizonY, width, groundH);

      if (horizonStyle === 'clean') return;

      if (horizonStyle === 'town') {
        // Painted retro-suburban frontier cottages & trees inspired by Image 1!
        const silColor = pal.dayFactor > 0.45 ? '#2c3d34' : '#13191d';
        const roofColor = pal.dayFactor > 0.45 ? '#6d4b37' : '#221e21';
        const winLit = pal.dayFactor < 0.5 ? '#f5b841' : 'rgba(235, 224, 196, 0.55)';

        // Distant tree canopy hills
        ctx.fillStyle = pal.dayFactor > 0.45 ? '#3e5c3e' : '#172122';
        ctx.beginPath();
        ctx.moveTo(0, horizonY);
        for (let x = 0; x <= width; x += 28) {
          const bump = 6 + Math.sin(x * 0.04) * 5 + Math.cos(x * 0.11) * 4;
          ctx.lineTo(x, horizonY - bump);
        }
        ctx.lineTo(width, horizonY);
        ctx.closePath();
        ctx.fill();

        // Houses along the horizon
        const houses = [0.06, 0.17, 0.34, 0.58, 0.72, 0.87];
        houses.forEach((frac, idx) => {
          const hx = frac * width;
          const hw = 34 + (idx % 3) * 10;
          const hh = 20 + (idx % 2) * 8;
          const roofH = 12 + (idx % 2) * 4;

          // Wall
          ctx.fillStyle = pal.dayFactor > 0.45 ? '#c7be9e' : silColor;
          ctx.fillRect(hx, horizonY - hh + 4, hw, hh);
          // Roof gable
          ctx.fillStyle = roofColor;
          ctx.beginPath();
          ctx.moveTo(hx - 4, horizonY - hh + 5);
          ctx.lineTo(hx + hw * 0.5, horizonY - hh - roofH + 5);
          ctx.lineTo(hx + hw + 4, horizonY - hh + 5);
          ctx.closePath();
          ctx.fill();
          // Chimney
          ctx.fillRect(hx + hw * 0.7, horizonY - hh - roofH + 4, 5, 10);
          // Warm glowing window
          ctx.fillStyle = winLit;
          ctx.fillRect(hx + hw * 0.25, horizonY - hh + 10, 6, 7);
          ctx.fillRect(hx + hw * 0.56, horizonY - hh + 10, 6, 7);
        });
      } else if (horizonStyle === 'starport') {
        // Blocky retro-futuristic starport tarmac, gantries & parked fighters (Images 3 & 4!)
        const metalSil = pal.dayFactor > 0.45 ? '#354149' : '#151c22';
        ctx.fillStyle = metalSil;
        ctx.fillRect(0, horizonY - 2, width, 6);

        // Hangar silhouette left
        ctx.fillRect(width * 0.05, horizonY - 34, 72, 34);
        ctx.fillRect(width * 0.08, horizonY - 46, 12, 12);

        // Retro wedge shuttle silhouettes (matching Images 3 & 4!)
        const ships = [0.24, 0.78];
        ships.forEach((frac) => {
          const sx = frac * width;
          ctx.fillStyle = metalSil;
          ctx.beginPath();
          ctx.moveTo(sx - 30, horizonY - 4);
          ctx.lineTo(sx - 18, horizonY - 18);
          ctx.lineTo(sx + 18, horizonY - 18);
          ctx.lineTo(sx + 32, horizonY - 4);
          ctx.closePath();
          ctx.fill();
          // Tail fin
          ctx.beginPath();
          ctx.moveTo(sx - 4, horizonY - 18);
          ctx.lineTo(sx + 2, horizonY - 36);
          ctx.lineTo(sx + 10, horizonY - 18);
          ctx.closePath();
          ctx.fill();
          // Glowing signal beacon
          ctx.fillStyle = '#e86f22';
          ctx.fillRect(sx - 14, horizonY - 12, 4, 3);
          ctx.fillStyle = '#c574f5';
          ctx.fillRect(sx + 12, horizonY - 12, 4, 3);
        });

        // Control tower right
        ctx.fillStyle = metalSil;
        ctx.fillRect(width * 0.89, horizonY - 52, 22, 52);
        ctx.fillStyle = '#f5c842';
        ctx.fillRect(width * 0.89 + 3, horizonY - 46, 16, 6);
      }
    };

    if (projection === 'panorama') {
      const horizonY = height * 0.84;
      const topPad = 0;
      const skyH = horizonY - topPad;

      // Sky gradient
      const grad = ctx.createLinearGradient(0, topPad, 0, horizonY);
      grad.addColorStop(0, pal.top);
      grad.addColorStop(0.58, pal.mid);
      grad.addColorStop(1, pal.hor);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, horizonY);

      // Painterly oil/gouache sky brushwork texture (Image 1!)
      for (const stroke of BRUSH_STROKES) {
        ctx.save();
        ctx.translate(stroke.u * width, stroke.v * horizonY);
        ctx.rotate(stroke.angle);
        ctx.fillStyle = stroke.light
          ? `rgba(244, 236, 214, ${stroke.alpha})`
          : `rgba(24, 52, 86, ${stroke.alpha})`;
        ctx.fillRect(-stroke.len * 0.5, -stroke.thick * 0.5, stroke.len, stroke.thick);
        ctx.restore();
      }

      // Background stars
      if (starVisibility > 0.04) {
        for (const s of BG_STARS) {
          const sx = (s.az / 360) * width;
          const sy = horizonY - (s.alt / 90) * skyH;
          ctx.fillStyle = s.warm
            ? `rgba(254, 236, 198, ${(s.alpha * starVisibility).toFixed(2)})`
            : `rgba(226, 238, 250, ${(s.alpha * starVisibility).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, s.size, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Subtle viewport reticle grid (muted in handout mode for pure scenic framing)
      if (!handoutMode) {
        ctx.strokeStyle =
          pal.dayFactor > 0.45 ? 'rgba(255, 250, 235, 0.16)' : 'rgba(236, 227, 207, 0.13)';
        ctx.lineWidth = 1;
        for (const alt of [30, 60]) {
          const y = horizonY - (alt / 90) * skyH;
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(width, y);
          ctx.stroke();
          ctx.fillStyle =
            pal.dayFactor > 0.45 ? 'rgba(255, 250, 235, 0.72)' : 'rgba(236, 227, 207, 0.55)';
          ctx.font = '10px "IBM Plex Mono", monospace';
          ctx.fillText(`+${alt}°`, 8, y - 4);
        }
      }

      // Pixels per degree
      const pxPerDeg = skyH / 90;

      // Render celestial bodies farthest-to-nearest so occultations paint naturally
      const visible = snapshot.bodies
        .filter((b) => b.aboveHorizon)
        .sort((a, b) => b.distanceKm - a.distanceKm);

      for (const b of visible) {
        const x = (b.azimuthDeg / 360) * width;
        const y = horizonY - (b.altitudeDeg / 90) * skyH;
        const trueR = b.angularDiameterDeg * 0.5 * pxPerDeg;

        if (b.kind === 'star') {
          const r = Math.max(exaggerateDiscs ? 7 : 3, trueR * (exaggerateDiscs ? 2.2 : 1));
          drawSun(x, y, r, b.color);
          if (!handoutMode) {
            ctx.fillStyle = '#fff9e0';
            ctx.font = '600 11px "Space Grotesk", sans-serif';
            ctx.fillText(b.name, x + r + 6, y + 4);
          }
        } else if (b.visibleDisc || b.kind === 'gas_giant') {
          const r =
            b.kind === 'gas_giant'
              ? Math.max(14, Math.min(96, trueR * (exaggerateDiscs ? 1.75 : 1)))
              : Math.max(4.5, Math.min(30, trueR * (exaggerateDiscs ? 3.8 : 1)));
          drawPainterlyBody(x, y, r, b);
          if (!handoutMode) {
            ctx.fillStyle = pal.dayFactor > 0.45 ? '#fffdf5' : '#f3ecdc';
            ctx.font = `${b.kind === 'gas_giant' || b.habitability !== 'none' ? '700' : '500'} 11px "Space Grotesk", sans-serif`;
            ctx.fillText(
              `${b.name} (${b.angularDiameterDeg >= 0.5 ? `${b.angularDiameterDeg.toFixed(1)}°` : `${b.angularDiameterArcmin.toFixed(0)}'`})`,
              x + r + 7,
              y + 4
            );
          }
        } else if (b.apparentMagnitude < 4.5) {
          const r = Math.max(1.8, Math.min(3.5, (4.5 - b.apparentMagnitude) * 0.35));
          ctx.fillStyle = b.color;
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
          if (!handoutMode && (b.apparentMagnitude < 1.0 || b.habitability !== 'none')) {
            ctx.fillStyle = 'rgba(243, 236, 220, 0.82)';
            ctx.font = '10px "Space Grotesk", sans-serif';
            ctx.fillText(b.name, x + r + 4, y + 3);
          }
        }
      }

      // Foreground horizon silhouette (paints cleanly over setting discs!)
      drawHorizonForeground(horizonY);

      // Cardinal ticks along ground bar
      if (!handoutMode) {
        ctx.strokeStyle = 'rgba(232, 111, 34, 0.65)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(0, horizonY);
        ctx.lineTo(width, horizonY);
        ctx.stroke();

        const cardinals = [
          { az: 0, label: 'N 000°' },
          { az: 90, label: 'E 090°' },
          { az: 180, label: 'S 180°' },
          { az: 270, label: 'W 270°' },
        ];
        for (const c of cardinals) {
          const cxPos = (c.az / 360) * width + (c.az === 0 ? 10 : 0);
          ctx.fillStyle = '#ece3cf';
          ctx.font = '600 10px "IBM Plex Mono", monospace';
          ctx.fillText(c.label, cxPos + 4, horizonY + 16);
        }
      }
    } else {
      // All-Sky Bubble Canopy Astrolabe (Image 2 bubble cockpit nod!)
      ctx.fillStyle = '#121819';
      ctx.fillRect(0, 0, width, height);

      const cx = width * 0.5;
      const cy = height * 0.5;
      const domeR = Math.min(width, height) * 0.42;

      const domeGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, domeR);
      domeGrad.addColorStop(0, pal.top);
      domeGrad.addColorStop(0.65, pal.mid);
      domeGrad.addColorStop(1, pal.hor);

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, domeR, 0, Math.PI * 2);
      ctx.fillStyle = domeGrad;
      ctx.fill();
      ctx.clip();

      if (starVisibility > 0.05) {
        for (const s of BG_STARS) {
          const r = ((90 - s.alt) / 90) * domeR;
          const rad = (s.az * Math.PI) / 180;
          const sx = cx + Math.sin(rad) * r;
          const sy = cy - Math.cos(rad) * r;
          ctx.fillStyle = `rgba(243, 236, 220, ${(s.alpha * starVisibility).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, s.size, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Altitude reticle rings
      ctx.strokeStyle = 'rgba(236, 227, 207, 0.2)';
      ctx.lineWidth = 1;
      for (const alt of [30, 60]) {
        ctx.beginPath();
        ctx.arc(cx, cy, ((90 - alt) / 90) * domeR, 0, Math.PI * 2);
        ctx.stroke();
      }

      const pxPerDeg = domeR / 90;
      const visible = snapshot.bodies
        .filter((b) => b.aboveHorizon)
        .sort((a, b) => b.distanceKm - a.distanceKm);

      for (const b of visible) {
        const rDist = ((90 - Math.max(0, b.altitudeDeg)) / 90) * domeR;
        const rad = (b.azimuthDeg * Math.PI) / 180;
        const x = cx + Math.sin(rad) * rDist;
        const y = cy - Math.cos(rad) * rDist;
        const trueR = b.angularDiameterDeg * 0.5 * pxPerDeg;

        if (b.kind === 'star') {
          const r = Math.max(exaggerateDiscs ? 7 : 3, trueR * (exaggerateDiscs ? 2.2 : 1));
          drawSun(x, y, r, b.color);
          ctx.fillStyle = '#fff9e0';
          ctx.font = '600 11px "Space Grotesk", sans-serif';
          ctx.fillText(b.name, x + r + 5, y + 4);
        } else if (b.visibleDisc || b.kind === 'gas_giant') {
          const r =
            b.kind === 'gas_giant'
              ? Math.max(11, Math.min(72, trueR * (exaggerateDiscs ? 1.55 : 1)))
              : Math.max(4, Math.min(22, trueR * (exaggerateDiscs ? 3.4 : 1)));
          drawPainterlyBody(x, y, r, b);
          ctx.fillStyle = '#f3ecdc';
          ctx.font = '600 10px "Space Grotesk", sans-serif';
          ctx.fillText(b.name, x + r + 5, y + 3);
        } else if (b.apparentMagnitude < 4.5) {
          ctx.fillStyle = b.color;
          ctx.beginPath();
          ctx.arc(x, y, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.restore();

      // Cast-metal bubble canopy ring bezel
      ctx.strokeStyle = '#565f59';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(cx, cy, domeR + 2, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(232, 111, 34, 0.7)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, domeR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#ece3cf';
      ctx.font = '700 11px "IBM Plex Mono", monospace';
      ctx.fillText('N', cx - 4, cy - domeR - 10);
      ctx.fillText('S', cx - 4, cy + domeR + 18);
      ctx.fillText('E', cx + domeR + 10, cy + 4);
      ctx.fillText('W', cx - domeR - 20, cy + 4);
    }

    ctx.restore();
  }, [snapshot, projection, horizonStyle, exaggerateDiscs, handoutMode]);

  const aboveHorizon = snapshot.bodies.filter((b) => b.aboveHorizon);

  return (
    <div className="sky-layout" data-testid="sky-view">
      {!handoutMode && (
        <div className="stage-toolbar">
          <div className="toolbar-group">
            <div className="view-tabs">
              <button
                type="button"
                className={`view-tab ${projection === 'panorama' ? 'active' : ''}`}
                onClick={() => setProjection('panorama')}
              >
                360° Horizon
              </button>
              <button
                type="button"
                className={`view-tab ${projection === 'dome' ? 'active' : ''}`}
                onClick={() => setProjection('dome')}
              >
                <Compass size={13} /> All-Sky Dome
              </button>
            </div>

            {projection === 'panorama' && (
              <select
                className="field-select"
                style={{ width: 'auto', padding: '4px 8px', fontSize: 11 }}
                value={horizonStyle}
                onChange={(e) => setHorizonStyle(e.target.value as HorizonStyle)}
                aria-label="Horizon foreground style"
              >
                <option value="town">Horizon: Frontier Town</option>
                <option value="starport">Horizon: Starport Pad</option>
                <option value="clean">Horizon: Clean</option>
              </select>
            )}

            <span className="system-title-pill mono">
              Solar {formatSolarClock(snapshot.localSolarTimeHours)} •{' '}
              {snapshot.atmosphere && !snapshot.atmosphere.hasAtmosphere
                ? 'vacuum sky'
                : snapshot.skyState.replace('_', ' ')}
              {snapshot.atmosphere?.hasAtmosphere ? ` • ${snapshot.atmosphere.pressureAtm} atm` : ''}
            </span>

            {snapshot.eclipse.isEclipsed && (
              <span className="eclipse-banner" data-testid="eclipse-banner">
                <Eclipse size={13} />
                {snapshot.eclipse.type.toUpperCase()} ECLIPSE ({(snapshot.eclipse.coverageFraction * 100).toFixed(0)}% by{' '}
                {snapshot.eclipse.occulterName})
              </span>
            )}
          </div>

          <div className="toolbar-group">
            <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'var(--text-1)' }}>
              Lat <strong className="mono" style={{ color: 'var(--sig-amber)' }}>{latitudeDeg}°</strong>
              <input
                type="range"
                min="-85"
                max="85"
                step="5"
                value={latitudeDeg}
                onChange={(e) => setLatitudeDeg(Number(e.target.value))}
                style={{ width: 72 }}
                data-testid="sky-lat-slider"
              />
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'var(--text-1)' }}>
              Lon <strong className="mono" style={{ color: 'var(--sig-amber)' }}>{longitudeDeg}°</strong>
              <input
                type="range"
                min="-180"
                max="180"
                step="10"
                value={longitudeDeg}
                onChange={(e) => setLongitudeDeg(Number(e.target.value))}
                style={{ width: 78 }}
                data-testid="sky-lon-slider"
              />
            </label>

            {isLockedMoon && (
              <>
                <button
                  type="button"
                  className={`btn sm ${longitudeDeg === 0 ? 'signal-amber' : ''}`}
                  onClick={() => {
                    setLatitudeDeg(15);
                    setLongitudeDeg(0);
                  }}
                  data-testid="pin-near-side"
                >
                  <MapPin size={11} /> Near Side
                </button>
                <button
                  type="button"
                  className={`btn sm ${longitudeDeg === 90 ? 'signal-amber' : ''}`}
                  onClick={() => {
                    setLatitudeDeg(10);
                    setLongitudeDeg(90);
                  }}
                >
                  Terminator
                </button>
                <button
                  type="button"
                  className={`btn sm ${longitudeDeg === 180 ? 'signal-amber' : ''}`}
                  onClick={() => {
                    setLatitudeDeg(15);
                    setLongitudeDeg(180);
                  }}
                  data-testid="pin-far-side"
                >
                  Far Side
                </button>
              </>
            )}

            {nextEclipseDay !== null && (
              <button
                type="button"
                className="btn sm signal-red"
                onClick={() => {
                  setLatitudeDeg(0);
                  setLongitudeDeg(0);
                  onJumpToTime(nextEclipseDay);
                }}
                data-testid="jump-to-eclipse-btn"
              >
                <Eclipse size={12} /> Jump to Eclipse (Day {nextEclipseDay.toFixed(1)})
              </button>
            )}

            <button
              type="button"
              className={`btn sm ${exaggerateDiscs ? 'active' : ''}`}
              onClick={() => setExaggerateDiscs((v) => !v)}
            >
              {exaggerateDiscs ? 'Enhanced Discs' : 'True Scale'}
            </button>

            <button
              type="button"
              className="btn sm signal-orange"
              onClick={() => setExportModalOpen(true)}
              data-testid="open-sky-export-btn"
              title="Export clean 1024×1024 perspective sky PNG for image generation"
            >
              <Download size={12} /> Export 1024×1024
            </button>
          </div>
        </div>
      )}

      <div className="sky-canvas-pane">
        <div className="viewport-frame">
          <div className="viewport-bezel">
            <span className="viewport-rivet tl" />
            <span className="viewport-rivet tr" />
            <span className="viewport-rivet bl" />
            <span className="viewport-rivet br" />

            {handoutMode && (
              <div className="handout-stamp" data-testid="handout-stamp">
                <div className="handout-stamp-kicker">SURFACE OPTIC LOG // {system.name}</div>
                <div className="handout-stamp-title">{snapshot.observerName} SKY</div>
                <div className="handout-stamp-meta">
                  DAY {timeDays.toFixed(1)} • SOLAR {formatSolarClock(snapshot.localSolarTimeHours)} •{' '}
                  {latitudeDeg >= 0 ? `${latitudeDeg}°N` : `${-latitudeDeg}°S`} {longitudeDeg}°
                  {snapshot.eclipse.isEclipsed ? ` • ${snapshot.eclipse.type.toUpperCase()} ECLIPSE` : ''}
                </div>
              </div>
            )}

            <canvas
              ref={canvasRef}
              data-testid="sky-canvas"
              style={{ width: '100%', height: '100%', display: 'block' }}
            />

            {!handoutMode && (
              <div className="canvas-hud bottom-left">
                Standing on <strong>{snapshot.observerName}</strong> at{' '}
                {latitudeDeg >= 0 ? `${latitudeDeg}°N` : `${-latitudeDeg}°S`},{' '}
                {longitudeDeg === 0
                  ? '0° (Sub-Giant Meridian)'
                  : longitudeDeg === 180 || longitudeDeg === -180
                  ? '180° (Anti-Giant / Far Side)'
                  : `${Math.abs(longitudeDeg)}°${longitudeDeg > 0 ? 'E' : 'W'}`}{' '}
                • {aboveHorizon.length} bodies above horizon
              </div>
            )}
          </div>
        </div>
      </div>

      {!handoutMode && (
        <div className="sky-telemetry-pane">
          <div className="sidebar-title" style={{ marginBottom: 6 }}>
            Visible Celestial Bodies ({aboveHorizon.length} above horizon)
          </div>
          <table className="data-table" data-testid="sky-telemetry-table">
            <thead>
              <tr>
                <th>Body</th>
                <th>Type</th>
                <th>Altitude</th>
                <th>Azimuth</th>
                <th>Apparent Size</th>
                <th>Phase (Lit)</th>
                <th>Distance</th>
              </tr>
            </thead>
            <tbody>
              {aboveHorizon.map((b) => (
                <tr key={b.id}>
                  <td className="name-col">
                    <span
                      className="body-swatch"
                      style={{ background: b.color, display: 'inline-block', marginRight: 7 }}
                    />
                    {b.name}
                  </td>
                  <td>{b.kind.replace('_', ' ')}</td>
                  <td>{b.altitudeDeg.toFixed(1)}°</td>
                  <td>{b.azimuthDeg.toFixed(0)}°</td>
                  <td>
                    {b.angularDiameterDeg >= 0.25
                      ? `${b.angularDiameterDeg.toFixed(2)}°`
                      : `${b.angularDiameterArcmin.toFixed(1)}'`}
                    {b.visibleDisc ? ' (disc)' : ''}
                  </td>
                  <td>{b.kind === 'star' ? 'Self-lit' : `${Math.round(b.illuminatedFraction * 100)}%`}</td>
                  <td>
                    {b.distanceKm > 5_000_000
                      ? `${(b.distanceKm / 149_597_870.7).toFixed(2)} AU`
                      : `${Math.round(b.distanceKm).toLocaleString()} km`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {exportModalOpen && (
        <SkyExportModal snapshot={snapshot} onClose={() => setExportModalOpen(false)} />
      )}
    </div>
  );
};
