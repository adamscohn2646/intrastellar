import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Crosshair, Download, Sun, X } from 'lucide-react';
import type { SkySnapshot } from '../../engine/types.js';
import {
  computeAutoFrameCamera,
  exportSkyPngDataUrl,
  renderSkyBackgroundToCanvas,
  type SkyExportForeground,
  type SkyExportOptions,
  type SkyExportStyle,
} from '../renderers/skyExportRenderer.js';

interface SkyExportModalProps {
  snapshot: SkySnapshot;
  onClose: () => void;
}

export const SkyExportModal: React.FC<SkyExportModalProps> = ({ snapshot, onClose }) => {
  const autoCam = useMemo(() => computeAutoFrameCamera(snapshot), [snapshot]);

  const [cameraAzimuthDeg, setCameraAzimuthDeg] = useState(autoCam.cameraAzimuthDeg);
  const [cameraPitchDeg, setCameraPitchDeg] = useState(autoCam.cameraPitchDeg);
  const [fovDeg, setFovDeg] = useState(60);
  const [scaleMultiplier, setScaleMultiplier] = useState(1.0);
  const [style, setStyle] = useState<SkyExportStyle>('painterly');
  const [foreground, setForeground] = useState<SkyExportForeground>('horizon_haze');
  const [exportedStatus, setExportedStatus] = useState<string | null>(null);

  const previewRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const previewOptions: SkyExportOptions = useMemo(
    () => ({
      size: 512,
      fovDeg,
      cameraAzimuthDeg,
      cameraPitchDeg,
      scaleMultiplier,
      style,
      foreground,
    }),
    [fovDeg, cameraAzimuthDeg, cameraPitchDeg, scaleMultiplier, style, foreground]
  );

  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas) return;
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    renderSkyBackgroundToCanvas(ctx, snapshot, previewOptions);
  }, [snapshot, previewOptions]);

  const handleAimAtSun = () => {
    const sun = snapshot.bodies.find((b) => b.kind === 'star');
    if (!sun) return;
    setCameraAzimuthDeg(Math.round(sun.azimuthDeg));
    setCameraPitchDeg(Math.max(4, Math.min(82, Math.round(sun.altitudeDeg - 4))));
  };

  const handleAutoFrame = () => {
    setCameraAzimuthDeg(autoCam.cameraAzimuthDeg);
    setCameraPitchDeg(autoCam.cameraPitchDeg);
  };

  const handleDownload1024 = () => {
    const fullOpts: SkyExportOptions = {
      ...previewOptions,
      size: 1024,
    };
    const dataUrl = exportSkyPngDataUrl(snapshot, fullOpts);
    const filename = `${snapshot.observerName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-day${snapshot.timeDays.toFixed(1)}-sky-1024x1024.png`;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = filename;
    a.click();
    setExportedStatus(`Exported ${filename} (1024×1024 PNG)`);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth: 820 }}
        onClick={(e) => e.stopPropagation()}
        data-testid="sky-export-modal"
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Camera size={16} color="#f5883b" />
            <strong>1:1 Sky Background Exporter (1024×1024 PNG)</strong>
          </div>
          <button type="button" className="btn icon-only" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 1.15fr) 1fr', gap: 16 }}>
          {/* Live 1:1 Pinhole Camera Preview */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div
              style={{
                width: '100%',
                aspectRatio: '1 / 1',
                borderRadius: 10,
                overflow: 'hidden',
                border: '2px solid #4d5651',
                boxShadow: '0 8px 24px rgba(0,0,0,0.55)',
                background: '#0e1518',
              }}
            >
              <canvas
                ref={previewRef}
                data-testid="sky-export-preview-canvas"
                style={{ width: '100%', height: '100%', display: 'block' }}
              />
            </div>
            <div className="mono" style={{ fontSize: 10, color: 'var(--text-2)', textAlign: 'center' }}>
              True pinhole lens preview • Clean text-free 1024×1024 PNG for image-generation backgrounds
            </div>
          </div>

          {/* Camera & Framing Controls */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
            <div
              style={{
                padding: '8px 10px',
                borderRadius: 6,
                background: 'var(--screen-0)',
                border: '1px solid var(--border)',
                fontSize: 11,
                color: 'var(--text-1)',
              }}
            >
              <strong>{snapshot.observerName}</strong> • Day {snapshot.timeDays.toFixed(1)} •{' '}
              {snapshot.skyState.replace('_', ' ')} • {snapshot.latitudeDeg}°N {snapshot.longitudeDeg}°
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn sm signal-amber"
                onClick={handleAutoFrame}
                data-testid="export-auto-frame-btn"
              >
                <Crosshair size={12} /> Auto-Frame {autoCam.targetName}
              </button>
              <button type="button" className="btn sm" onClick={handleAimAtSun}>
                <Sun size={12} /> Aim at Sun
              </button>
            </div>

            <div className="field-group">
              <label className="field-label">
                <span>Camera Bearing (Azimuth)</span>
                <strong>{cameraAzimuthDeg}°</strong>
              </label>
              <input
                type="range"
                min="0"
                max="360"
                step="1"
                className="field-range"
                value={cameraAzimuthDeg}
                onChange={(e) => setCameraAzimuthDeg(Number(e.target.value))}
              />
            </div>

            <div className="field-group">
              <label className="field-label">
                <span>Camera Tilt (Pitch)</span>
                <strong>+{cameraPitchDeg}°</strong>
              </label>
              <input
                type="range"
                min="0"
                max="85"
                step="1"
                className="field-range"
                value={cameraPitchDeg}
                onChange={(e) => setCameraPitchDeg(Number(e.target.value))}
              />
            </div>

            <div className="field-group">
              <label className="field-label">
                <span>Lens Field of View (Perspective)</span>
                <strong>{fovDeg}°</strong>
              </label>
              <input
                type="range"
                min="35"
                max="95"
                step="5"
                className="field-range"
                value={fovDeg}
                onChange={(e) => setFovDeg(Number(e.target.value))}
              />
            </div>

            <div className="field-row">
              <div className="field-group">
                <label className="field-label">
                  <span>Angular Scale</span>
                </label>
                <select
                  className="field-select"
                  value={scaleMultiplier}
                  onChange={(e) => setScaleMultiplier(Number(e.target.value))}
                >
                  <option value={1}>True Optical (1.0×)</option>
                  <option value={1.35}>Illustrated (1.35×)</option>
                </select>
              </div>
              <div className="field-group">
                <label className="field-label">
                  <span>Sky Style</span>
                </label>
                <select
                  className="field-select"
                  value={style}
                  onChange={(e) => setStyle(e.target.value as SkyExportStyle)}
                >
                  <option value="painterly">Painterly Gouache</option>
                  <option value="photographic">Clean Atmospheric</option>
                </select>
              </div>
            </div>

            <div className="field-group">
              <label className="field-label">
                <span>Foreground / Horizon</span>
              </label>
              <select
                className="field-select"
                value={foreground}
                onChange={(e) => setForeground(e.target.value as SkyExportForeground)}
              >
                <option value="horizon_haze">Clean Horizon Band</option>
                <option value="pure_sky">Pure Sky Only (No Ground)</option>
                <option value="town">Frontier Town Silhouette</option>
                <option value="starport">Starport Pad Silhouette</option>
              </select>
            </div>

            <button
              type="button"
              className="btn signal-orange"
              style={{ justifyContent: 'center', marginTop: 4 }}
              onClick={handleDownload1024}
              data-testid="download-sky-1024-btn"
            >
              <Download size={14} /> Download 1024×1024 PNG
            </button>

            {exportedStatus && (
              <div
                className="mono"
                style={{ fontSize: 11, color: 'var(--sig-green-hi)' }}
                data-testid="export-status-msg"
              >
                ✓ {exportedStatus}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
