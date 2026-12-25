import { DEG2RAD } from '../../engine/constants.js';
import type { SkyBodyObservation, SkySnapshot, Vec3 } from '../../engine/types.js';

export type SkyExportStyle = 'painterly' | 'photographic';
export type SkyExportForeground = 'pure_sky' | 'horizon_haze' | 'town' | 'starport';

export interface SkyExportOptions {
  size: number; // e.g. 1024
  fovDeg: number; // 35..100 (default 60)
  cameraAzimuthDeg: number; // 0..360
  cameraPitchDeg: number; // -10..85
  scaleMultiplier: number; // 1.0 = exact true optical angular size
  style: SkyExportStyle;
  foreground: SkyExportForeground;
}

export interface CameraBasis {
  forward: Vec3;
  right: Vec3;
  up: Vec3;
  focalPx: number;
  size: number;
}

export interface ProjectedSkyPoint {
  x: number;
  y: number;
  inFront: boolean;
  depth: number;
  radiusPx: number;
  screenSunAngleRad: number; // screen angle from body toward sunlit direction (+X = 0, +Y down)
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z);
  return len > 1e-9 ? { x: v.x / len, y: v.y / len, z: v.z / len } : { x: 0, y: 0, z: 1 };
}

/**
 * Unit sky vector in observer ENU frame (East=+X, North=+Y, Zenith=+Z).
 */
export function skyDirFromAzAlt(azimuthDeg: number, altitudeDeg: number): Vec3 {
  const az = azimuthDeg * DEG2RAD;
  const alt = altitudeDeg * DEG2RAD;
  const cosAlt = Math.cos(alt);
  return {
    x: cosAlt * Math.sin(az),
    y: cosAlt * Math.cos(az),
    z: Math.sin(alt),
  };
}

/**
 * Build a zero-roll rectilinear pinhole camera basis aimed at (azimuthDeg, pitchDeg).
 */
export function buildCameraBasis(
  azimuthDeg: number,
  pitchDeg: number,
  fovDeg: number,
  size: number
): CameraBasis {
  const clampedPitch = Math.max(-25, Math.min(89, pitchDeg));
  const clampedFov = Math.max(25, Math.min(115, fovDeg));
  const forward = skyDirFromAzAlt(azimuthDeg, clampedPitch);
  const worldUp: Vec3 = { x: 0, y: 0, z: 1 };
  // right = normalize(forward x worldUp)
  const rightRaw = cross(forward, worldUp);
  const right =
    Math.hypot(rightRaw.x, rightRaw.y, rightRaw.z) > 1e-5
      ? normalize(rightRaw)
      : { x: Math.cos(azimuthDeg * DEG2RAD), y: -Math.sin(azimuthDeg * DEG2RAD), z: 0 };
  const up = normalize(cross(right, forward));
  const focalPx = (size * 0.5) / Math.tan((clampedFov * 0.5) * DEG2RAD);
  return { forward, right, up, focalPx, size };
}

/**
 * Project a celestial body into pinhole camera pixel coordinates with true optical angular radius
 * and accurate screen-space sunlit direction.
 */
export function projectBodyToCamera(
  body: SkyBodyObservation,
  sunDir: Vec3,
  cam: CameraBasis,
  scaleMultiplier = 1.0
): ProjectedSkyPoint {
  const dir = skyDirFromAzAlt(body.azimuthDeg, body.altitudeDeg);
  const depth = dot(dir, cam.forward);
  const inFront = depth > 0.08;
  const rx = dot(dir, cam.right);
  const ry = dot(dir, cam.up);

  const half = cam.size * 0.5;
  const invZ = inFront ? 1 / depth : 1;
  const x = half + cam.focalPx * rx * invZ;
  const y = half - cam.focalPx * ry * invZ;

  // True optical angular radius in pinhole projection: r_px = f * tan(alpha) / depth
  const angRadiusRad = (body.angularDiameterDeg * 0.5) * DEG2RAD;
  const radiusPx = cam.focalPx * Math.tan(angRadiusRad) * Math.min(1.4, invZ) * scaleMultiplier;

  // Compute exact direction on the image plane from body toward the Sun (tangent to celestial sphere)
  const dotSun = dot(sunDir, dir);
  const tangentRaw: Vec3 = {
    x: sunDir.x - dir.x * dotSun,
    y: sunDir.y - dir.y * dotSun,
    z: sunDir.z - dir.z * dotSun,
  };
  const tangent = normalize(tangentRaw);
  const screenSunX = dot(tangent, cam.right);
  const screenSunY = -dot(tangent, cam.up); // canvas Y points downward
  const screenSunAngleRad = Math.atan2(screenSunY, screenSunX);

  return { x, y, inFront, depth, radiusPx, screenSunAngleRad };
}

/**
 * Auto-selects the ideal camera aim (azimuth, pitch) to hero-frame the gas giant (or largest
 * visible world / Sun) cleanly in a 1:1 square frame.
 */
export function computeAutoFrameCamera(snapshot: SkySnapshot): {
  cameraAzimuthDeg: number;
  cameraPitchDeg: number;
  targetName: string;
} {
  const visible = snapshot.bodies.filter((b) => b.aboveHorizon);
  const giant = visible.find((b) => b.kind === 'gas_giant' || b.kind === 'ice_giant');
  const hero =
    giant ??
    visible.find((b) => b.kind === 'moon' && b.visibleDisc) ??
    visible.find((b) => b.kind === 'star') ??
    visible[0];

  if (!hero) {
    return { cameraAzimuthDeg: 180, cameraPitchDeg: 22, targetName: 'Horizon' };
  }

  // Aim slightly below the hero so it sits in the upper-middle aesthetic third (like Image 1!)
  const pitch = Math.max(8, Math.min(82, hero.altitudeDeg - 8));
  return {
    cameraAzimuthDeg: Math.round(hero.azimuthDeg),
    cameraPitchDeg: Math.round(pitch),
    targetName: hero.name,
  };
}

// Deterministic sky brushstroke table for painterly oil/gouache mode
const EXPORT_STROKES = Array.from({ length: 84 }, (_, i) => {
  const h = (n: number) => {
    const v = Math.sin(i * n + 2.71) * 43758.5453;
    return v - Math.floor(v);
  };
  return {
    u: h(19.17),
    v: h(37.41),
    len: 0.06 + h(59.13) * 0.14,
    thick: 0.012 + h(73.9) * 0.026,
    angle: -0.45 + h(97.3) * 0.9,
    light: h(113.7) > 0.48,
    alpha: 0.03 + h(137.1) * 0.045,
  };
});

// Deterministic background stars in 3D sphere for true perspective projection
const EXPORT_STARS = Array.from({ length: 520 }, (_, i) => {
  const h = (n: number) => {
    const v = Math.sin(i * n + 0.91) * 43758.5453;
    return v - Math.floor(v);
  };
  const az = h(12.9898) * 360;
  const alt = Math.asin(h(78.233)) * (180 / Math.PI); // uniform over upper hemisphere
  const mag = h(41.73);
  return {
    dir: skyDirFromAzAlt(az, alt),
    alpha: 0.25 + mag * 0.72,
    size: mag > 0.88 ? 2.1 : mag > 0.65 ? 1.4 : 0.9,
    warm: h(93.17) > 0.65,
  };
});

/**
 * Renders a completely clean, text-free, perspective-accurate 1:1 sky background (e.g. 1024x1024)
 * onto the provided Canvas 2D context — ready for AI image generation or game backgrounds.
 */
export function renderSkyBackgroundToCanvas(
  ctx: CanvasRenderingContext2D,
  snapshot: SkySnapshot,
  options: SkyExportOptions
): void {
  const { size, fovDeg, cameraAzimuthDeg, cameraPitchDeg, scaleMultiplier, style, foreground } = options;
  const cam = buildCameraBasis(cameraAzimuthDeg, cameraPitchDeg, fovDeg, size);

  const sunObs = snapshot.bodies.find((b) => b.kind === 'star');
  const sunDir = sunObs
    ? skyDirFromAzAlt(sunObs.azimuthDeg, sunObs.altitudeDeg)
    : { x: 0, y: 1, z: -0.5 };

  const atmo = snapshot.atmosphere;
  const isVacuum = atmo ? !atmo.hasAtmosphere : false;
  const dayZenith = atmo?.skyZenithHex ?? '#215d96';
  const dayMid = atmo?.skyMidHex ?? '#458cc0';
  const dayHorizon = atmo?.skyHorizonHex ?? '#9bcce0';

  const hexToRgba = (hex: string, alpha: number) => {
    const clean = hex.replace('#', '');
    const num = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16);
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  };

  // Rich atmospheric palette driven by real solar elevation, pressure, trace coloring gases & eclipse state
  const palettes: Record<
    SkySnapshot['skyState'],
    { zenith: string; mid: string; horizon: string; haze: string; dayFactor: number }
  > = {
    day: {
      zenith: dayZenith,
      mid: dayMid,
      horizon: dayHorizon,
      haze: hexToRgba(dayHorizon, 0.28),
      dayFactor: isVacuum ? 0.0 : 1.0,
    },
    golden: {
      zenith: dayZenith,
      mid: '#9f6a5e',
      horizon: '#eda75d',
      haze: 'rgba(235, 166, 94, 0.26)',
      dayFactor: isVacuum ? 0.0 : 0.65,
    },
    civil_twilight: {
      zenith: '#1d284c',
      mid: '#5f4f78',
      horizon: '#cf7c56',
      haze: 'rgba(196, 118, 86, 0.22)',
      dayFactor: isVacuum ? 0.0 : 0.35,
    },
    nautical_twilight: {
      zenith: '#0f192f',
      mid: '#233355',
      horizon: '#4c5772',
      haze: 'rgba(72, 86, 116, 0.2)',
      dayFactor: isVacuum ? 0.0 : 0.14,
    },
    night: {
      zenith: isVacuum ? '#03050a' : '#070c18',
      mid: isVacuum ? '#050811' : '#0f1a2f',
      horizon: isVacuum ? '#090e1a' : '#1e2c44',
      haze: 'rgba(26, 42, 68, 0.18)',
      dayFactor: 0.0,
    },
    eclipse_totality: {
      zenith: '#090e1d',
      mid: '#20243d',
      horizon: isVacuum ? '#090e1a' : '#b85a32',
      haze: 'rgba(184, 90, 50, 0.24)',
      dayFactor: isVacuum ? 0.0 : 0.1,
    },
  };
  const pal = palettes[snapshot.skyState];

  // Find true horizon Y coordinate at center of frame (ray where world z = 0)
  // For ray d(v) = forward + ((half - v) / focalPx) * up:
  // d.z = forward.z + ((half - v) / focalPx) * up.z = 0 => v_horizon = half + focalPx * (forward.z / up.z)
  const horizonY =
    Math.abs(cam.up.z) > 1e-4
      ? size * 0.5 + cam.focalPx * (cam.forward.z / cam.up.z)
      : size * 2;
  const clampedGradBottom = Math.max(size * 0.25, Math.min(size * 1.4, horizonY));
  const gradTop = clampedGradBottom - cam.focalPx * 1.15;

  // 1. Atmospheric Sky Gradient aligned to true perspective horizon
  const skyGrad = ctx.createLinearGradient(0, gradTop, 0, clampedGradBottom);
  skyGrad.addColorStop(0, pal.zenith);
  skyGrad.addColorStop(0.55, pal.mid);
  skyGrad.addColorStop(1, pal.horizon);
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, size, size);

  // 2. Directional solar atmospheric scattering glow (even if Sun is slightly off-frame!)
  const sunDepth = dot(sunDir, cam.forward);
  if (sunObs && sunObs.altitudeDeg > -10 && sunDepth > -0.25) {
    const sunProjX = size * 0.5 + cam.focalPx * (dot(sunDir, cam.right) / Math.max(0.25, sunDepth));
    const sunProjY = size * 0.5 - cam.focalPx * (dot(sunDir, cam.up) / Math.max(0.25, sunDepth));
    const glowR = size * 0.72;
    const sunScatter = ctx.createRadialGradient(sunProjX, sunProjY, 4, sunProjX, sunProjY, glowR);
    if (snapshot.skyState === 'eclipse_totality') {
      sunScatter.addColorStop(0, 'rgba(248, 224, 186, 0.32)');
      sunScatter.addColorStop(0.35, 'rgba(180, 96, 56, 0.12)');
      sunScatter.addColorStop(1, 'rgba(0,0,0,0)');
    } else if (pal.dayFactor > 0.5) {
      sunScatter.addColorStop(0, 'rgba(255, 250, 224, 0.42)');
      sunScatter.addColorStop(0.4, 'rgba(255, 232, 182, 0.14)');
      sunScatter.addColorStop(1, 'rgba(255, 232, 182, 0)');
    } else {
      sunScatter.addColorStop(0, 'rgba(245, 166, 92, 0.38)');
      sunScatter.addColorStop(0.45, 'rgba(210, 112, 76, 0.14)');
      sunScatter.addColorStop(1, 'rgba(0,0,0,0)');
    }
    ctx.fillStyle = sunScatter;
    ctx.fillRect(0, 0, size, size);
  }

  // 3. Optional Painterly Oil/Gouache Sky Brushwork (echoing Image 1)
  if (style === 'painterly') {
    for (const s of EXPORT_STROKES) {
      ctx.save();
      ctx.translate(s.u * size, s.v * Math.min(size, Math.max(size * 0.6, horizonY)));
      ctx.rotate(s.angle);
      ctx.fillStyle = s.light
        ? `rgba(248, 240, 218, ${s.alpha})`
        : `rgba(22, 54, 92, ${s.alpha})`;
      ctx.fillRect(-s.len * size * 0.5, -s.thick * size * 0.5, s.len * size, s.thick * size);
      ctx.restore();
    }
  }

  // 4. Perspective Starfield (visible at night, twilight, and solar eclipse totality)
  const starVis =
    snapshot.skyState === 'night' || snapshot.skyState === 'eclipse_totality'
      ? 1.0
      : snapshot.skyState === 'nautical_twilight'
      ? 0.72
      : snapshot.skyState === 'civil_twilight'
      ? 0.26
      : 0.02;

  if (starVis > 0.04) {
    for (const st of EXPORT_STARS) {
      const d = dot(st.dir, cam.forward);
      if (d <= 0.1) continue;
      const x = size * 0.5 + cam.focalPx * (dot(st.dir, cam.right) / d);
      const y = size * 0.5 - cam.focalPx * (dot(st.dir, cam.up) / d);
      if (x < -4 || x > size + 4 || y < -4 || y > Math.min(size + 4, horizonY)) continue;
      ctx.fillStyle = st.warm
        ? `rgba(255, 240, 206, ${(st.alpha * starVis).toFixed(2)})`
        : `rgba(224, 238, 255, ${(st.alpha * starVis).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(x, y, st.size * (size / 1024), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 5. Celestial Bodies sorted farthest-to-nearest so occultations/eclipses composite naturally
  const visibleBodies = snapshot.bodies
    .filter((b) => b.aboveHorizon)
    .sort((a, b) => b.distanceKm - a.distanceKm);

  for (const body of visibleBodies) {
    const proj = projectBodyToCamera(body, sunDir, cam, scaleMultiplier);
    if (!proj.inFront) continue;
    const margin = Math.max(80, proj.radiusPx * 3);
    if (proj.x < -margin || proj.x > size + margin || proj.y < -margin || proj.y > size + margin) {
      continue;
    }

    if (body.kind === 'star') {
      const r = Math.max(3 * (size / 1024), proj.radiusPx);
      const eclipsed = snapshot.eclipse.isEclipsed;
      const glowR = eclipsed && snapshot.eclipse.type === 'total' ? r * 6.5 : r * 5.2;
      const glow = ctx.createRadialGradient(proj.x, proj.y, r * 0.35, proj.x, proj.y, glowR);
      if (eclipsed && snapshot.eclipse.type === 'total') {
        glow.addColorStop(0, 'rgba(255, 250, 236, 0.96)');
        glow.addColorStop(0.28, 'rgba(240, 162, 94, 0.55)');
        glow.addColorStop(0.6, 'rgba(186, 128, 242, 0.22)');
        glow.addColorStop(1, 'rgba(0,0,0,0)');
      } else {
        glow.addColorStop(0, '#ffffff');
        glow.addColorStop(0.25, body.color);
        glow.addColorStop(0.55, 'rgba(255, 226, 152, 0.34)');
        glow.addColorStop(1, 'rgba(255, 226, 152, 0)');
      }
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(proj.x, proj.y, glowR, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fffef4';
      ctx.beginPath();
      ctx.arc(proj.x, proj.y, r, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }

    // Non-star planets & moons
    const r = proj.radiusPx;
    if (r < 1.6 && body.apparentMagnitude < 4.5) {
      // Pinpoint star-like moon/planet
      const pr = Math.max(1.2, Math.min(3.0, (4.5 - body.apparentMagnitude) * 0.4)) * (size / 1024);
      ctx.fillStyle = body.color;
      ctx.globalAlpha = pal.dayFactor > 0.6 ? 0.35 : 0.92;
      ctx.beginPath();
      ctx.arc(proj.x, proj.y, pr, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      continue;
    }

    if (r < 1.6) continue;

    // Rings behind gas giant
    if (body.rings) {
      ctx.save();
      ctx.translate(proj.x, proj.y);
      const tiltSin = Math.max(0.14, Math.abs(Math.sin((body.ringTiltDeg ?? 18) * DEG2RAD)));
      ctx.strokeStyle = body.rings.color;
      ctx.globalAlpha = body.rings.opacity * (0.4 + 0.6 * body.illuminatedFraction) * (pal.dayFactor > 0.5 ? 0.8 : 0.95);
      ctx.lineWidth = Math.max(2, r * 0.22);
      ctx.beginPath();
      ctx.ellipse(
        0,
        0,
        r * body.rings.outerRadiusPlanetary * 0.92,
        r * body.rings.outerRadiusPlanetary * 0.92 * tiltSin,
        -0.24,
        0,
        Math.PI * 2
      );
      ctx.stroke();
      ctx.restore();
    }

    // Disc interior clipped to circle
    ctx.save();
    ctx.beginPath();
    ctx.arc(proj.x, proj.y, r, 0, Math.PI * 2);
    ctx.clip();

    ctx.save();
    ctx.translate(proj.x, proj.y);
    if (body.kind === 'gas_giant') {
      ctx.rotate(-0.34);
      const baseGrad = ctx.createLinearGradient(-r, -r, r, r);
      baseGrad.addColorStop(0, '#f3f1e5');
      baseGrad.addColorStop(0.42, '#bdd0de');
      baseGrad.addColorStop(0.75, body.color);
      baseGrad.addColorStop(1, '#5b82a5');
      ctx.fillStyle = baseGrad;
      ctx.fillRect(-r, -r, r * 2, r * 2);

      const bandSpecs = [
        { yOff: -0.72, h: 0.22, color: 'rgba(247, 243, 228, 0.82)', amp: 0.08 },
        { yOff: -0.44, h: 0.18, color: 'rgba(128, 168, 200, 0.74)', amp: 0.12 },
        { yOff: -0.16, h: 0.24, color: 'rgba(236, 226, 198, 0.86)', amp: 0.11 },
        { yOff: 0.16, h: 0.22, color: 'rgba(84, 134, 176, 0.78)', amp: 0.14 },
        { yOff: 0.44, h: 0.18, color: 'rgba(224, 212, 184, 0.76)', amp: 0.1 },
        { yOff: 0.7, h: 0.24, color: 'rgba(66, 110, 152, 0.72)', amp: 0.07 },
      ];
      for (const b of bandSpecs) {
        const y0 = b.yOff * r;
        const bh = b.h * r;
        ctx.beginPath();
        ctx.moveTo(-r * 1.25, y0);
        ctx.bezierCurveTo(-r * 0.4, y0 - r * b.amp, r * 0.4, y0 + r * b.amp * 1.25, r * 1.25, y0 - r * b.amp * 0.35);
        ctx.lineTo(r * 1.25, y0 + bh);
        ctx.bezierCurveTo(r * 0.4, y0 + bh + r * b.amp, -r * 0.4, y0 + bh - r * b.amp, -r * 1.25, y0 + bh);
        ctx.closePath();
        ctx.fillStyle = b.color;
        ctx.fill();
      }

      if (r >= 24) {
        ctx.fillStyle = 'rgba(248, 236, 202, 0.56)';
        ctx.beginPath();
        ctx.ellipse(r * 0.2, r * 0.1, r * 0.2, r * 0.085, 0.12, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      const mGrad = ctx.createRadialGradient(-r * 0.25, -r * 0.25, r * 0.1, 0, 0, r);
      mGrad.addColorStop(0, '#f8f3e4');
      mGrad.addColorStop(0.65, body.color);
      mGrad.addColorStop(1, '#587894');
      ctx.fillStyle = mGrad;
      ctx.fillRect(-r, -r, r * 2, r * 2);

      if (r >= 6) {
        ctx.fillStyle = 'rgba(255, 250, 238, 0.34)';
        ctx.beginPath();
        ctx.ellipse(0, -r * 0.16, r * 0.8, r * 0.22, -0.25, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // True phase shadow oriented strictly toward 3D Sun direction
    ctx.save();
    ctx.translate(proj.x, proj.y);
    ctx.rotate(proj.screenSunAngleRad);

    const f = body.illuminatedFraction;
    if (f < 0.988) {
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.03, Math.PI / 2, (3 * Math.PI) / 2);
      const termRx = Math.abs(2 * f - 1) * r;
      if (f >= 0.5) {
        ctx.ellipse(0, 0, termRx, r * 1.03, 0, (3 * Math.PI) / 2, Math.PI / 2, true);
      } else {
        ctx.ellipse(0, 0, termRx, r * 1.03, 0, (3 * Math.PI) / 2, Math.PI / 2, false);
      }
      ctx.closePath();

      // Daytime atmospheric aerial perspective blends unlit side into this world's real sky color!
      ctx.fillStyle =
        pal.dayFactor > 0.45
          ? hexToRgba(dayMid, 0.8)
          : pal.dayFactor > 0.1
          ? 'rgba(26, 38, 64, 0.86)'
          : 'rgba(8, 13, 24, 0.94)';
      ctx.fill();
    }

    // Soft ambient atmospheric scatter veil scaled by atmospheric pressure
    if (pal.dayFactor > 0.3) {
      const pressureVeil = Math.min(0.28, 0.12 + (atmo?.pressureAtm ?? 1) * 0.07);
      ctx.fillStyle = hexToRgba(dayMid, Number((pressureVeil * pal.dayFactor).toFixed(2)));
      ctx.fillRect(-r, -r, r * 2, r * 2);
    }
    ctx.restore();
    ctx.restore();
  }

  // 6. Optional Foreground Ground / Horizon Strip (when horizon sits inside the 1:1 frame)
  if (foreground !== 'pure_sky' && horizonY < size) {
    const hY = Math.max(0, horizonY);
    if (foreground === 'horizon_haze') {
      const gGrad = ctx.createLinearGradient(0, hY - size * 0.04, 0, size);
      gGrad.addColorStop(0, 'rgba(0,0,0,0)');
      gGrad.addColorStop(0.25, pal.horizon);
      gGrad.addColorStop(0.32, pal.dayFactor > 0.45 ? '#3b583a' : '#161f24');
      gGrad.addColorStop(1, pal.dayFactor > 0.45 ? '#203122' : '#0b1014');
      ctx.fillStyle = gGrad;
      ctx.fillRect(0, hY - size * 0.04, size, size - hY + size * 0.04);
    } else if (foreground === 'town') {
      const gGrad = ctx.createLinearGradient(0, hY, 0, size);
      gGrad.addColorStop(0, pal.dayFactor > 0.45 ? '#3a5738' : '#182022');
      gGrad.addColorStop(1, pal.dayFactor > 0.45 ? '#1f2e21' : '#0c1113');
      ctx.fillStyle = gGrad;
      ctx.fillRect(0, hY, size, size - hY);

      ctx.fillStyle = pal.dayFactor > 0.45 ? '#3c5a3c' : '#162021';
      ctx.beginPath();
      ctx.moveTo(0, hY);
      for (let x = 0; x <= size; x += size / 24) {
        const bump = (size * 0.012) + Math.sin(x * 0.03) * (size * 0.008) + Math.cos(x * 0.07) * (size * 0.006);
        ctx.lineTo(x, hY - bump);
      }
      ctx.lineTo(size, hY);
      ctx.closePath();
      ctx.fill();

      const roofColor = pal.dayFactor > 0.45 ? '#6d4b37' : '#221e21';
      const wallColor = pal.dayFactor > 0.45 ? '#c7be9e' : '#141a1e';
      const winLit = pal.dayFactor < 0.5 ? '#f5b841' : 'rgba(235, 224, 196, 0.55)';
      [0.08, 0.28, 0.56, 0.78].forEach((frac, idx) => {
        const hx = frac * size;
        const hw = size * (0.09 + (idx % 2) * 0.025);
        const hh = size * (0.055 + (idx % 2) * 0.015);
        const rh = size * 0.035;
        ctx.fillStyle = wallColor;
        ctx.fillRect(hx, hY - hh + 4, hw, hh);
        ctx.fillStyle = roofColor;
        ctx.beginPath();
        ctx.moveTo(hx - 6, hY - hh + 5);
        ctx.lineTo(hx + hw * 0.5, hY - hh - rh + 5);
        ctx.lineTo(hx + hw + 6, hY - hh + 5);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = winLit;
        ctx.fillRect(hx + hw * 0.22, hY - hh + hh * 0.35, hw * 0.18, hh * 0.32);
        ctx.fillRect(hx + hw * 0.58, hY - hh + hh * 0.35, hw * 0.18, hh * 0.32);
      });
    } else if (foreground === 'starport') {
      const gGrad = ctx.createLinearGradient(0, hY, 0, size);
      gGrad.addColorStop(0, pal.dayFactor > 0.45 ? '#354149' : '#151c22');
      gGrad.addColorStop(1, '#0d1216');
      ctx.fillStyle = gGrad;
      ctx.fillRect(0, hY, size, size - hY);

      const sil = pal.dayFactor > 0.45 ? '#2d373f' : '#11171c';
      ctx.fillStyle = sil;
      ctx.fillRect(size * 0.04, hY - size * 0.09, size * 0.16, size * 0.09);
      ctx.fillRect(size * 0.82, hY - size * 0.13, size * 0.055, size * 0.13);
      ctx.fillStyle = '#f5c842';
      ctx.fillRect(size * 0.828, hY - size * 0.115, size * 0.038, size * 0.015);

      const sx = size * 0.64;
      ctx.fillStyle = sil;
      ctx.beginPath();
      ctx.moveTo(sx - size * 0.08, hY);
      ctx.lineTo(sx - size * 0.04, hY - size * 0.045);
      ctx.lineTo(sx + size * 0.04, hY - size * 0.045);
      ctx.lineTo(sx + size * 0.08, hY);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#e86f22';
      ctx.fillRect(sx - size * 0.03, hY - size * 0.028, size * 0.012, size * 0.008);
    }
  }
}

/**
 * Generates an exact 1024x1024 PNG data URL using an offscreen HTMLCanvasElement.
 */
export function exportSkyPngDataUrl(snapshot: SkySnapshot, options: SkyExportOptions): string {
  const offscreen = document.createElement('canvas');
  offscreen.width = options.size;
  offscreen.height = options.size;
  const ctx = offscreen.getContext('2d');
  if (!ctx) throw new Error('Could not initialize 2D canvas context for sky export');
  renderSkyBackgroundToCanvas(ctx, snapshot, options);
  return offscreen.toDataURL('image/png');
}
