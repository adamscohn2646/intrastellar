import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Camera,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  Orbit,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Shuffle,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { computeAllMetrics, getPrimaryGasGiant } from '../engine/physics.js';
import {
  createDefaultStation,
  createSafeAsteroidBelt,
  createSafeNonHzPlanet,
  generateRandomSystem,
  STARTER_PRESETS,
} from '../engine/presets.js';
import { validateSystemStability } from '../engine/stability.js';
import type { SystemConfig } from '../engine/types.js';
import { AlmanacView } from './components/AlmanacView.js';
import { OrreryCanvas } from './components/OrreryCanvas.js';
import { QuickInspector } from './components/QuickInspector.js';
import { SkyDomeCanvas } from './components/SkyDomeCanvas.js';
import { StabilityBadge } from './components/StabilityBadge.js';
import { useSystemFile } from './hooks/useSystemFile.js';

type ActiveTab = 'orrery' | 'sky' | 'almanac';

const SPEED_OPTIONS = [
  { label: '1 hr/s', daysPerSec: 1 / 24 },
  { label: '6 hr/s', daysPerSec: 0.25 },
  { label: '1 d/s', daysPerSec: 1 },
  { label: '5 d/s', daysPerSec: 5 },
  { label: '25 d/s', daysPerSec: 25 },
];

export const App: React.FC = () => {
  const { system, syncStatus, errorMessage, updateSystem } = useSystemFile();
  const [activeTab, setActiveTab] = useState<ActiveTab>('orrery');
  const [selectedBodyId, setSelectedBodyId] = useState<string>('aethelgard-thalassa');
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [systemMenuOpen, setSystemMenuOpen] = useState(false);
  const [handoutMode, setHandoutMode] = useState(false);
  const [showMinorMoons, setShowMinorMoons] = useState(false);

  const [randMoons, setRandMoons] = useState(22);
  const [randHabitable, setRandHabitable] = useState(4);
  const [randHzPlanets, setRandHzPlanets] = useState(3);
  const [randInnerPlanets, setRandInnerPlanets] = useState(2);
  const [randOuterPlanets, setRandOuterPlanets] = useState(2);
  const [randIncludeBelt, setRandIncludeBelt] = useState(true);

  const [timeDays, setTimeDays] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speedIdx, setSpeedIdx] = useState(1);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stability = useMemo(() => validateSystemStability(system), [system]);
  const metricsMap = useMemo(() => computeAllMetrics(system), [system]);
  const primaryGiant = useMemo(() => getPrimaryGasGiant(system), [system]);

  const effectiveSelectedBodyId = useMemo(() => {
    if (metricsMap.has(selectedBodyId)) return selectedBodyId;
    for (const p of system.planets) {
      if (p.habitability === 'intelligent') return p.id;
    }
    for (const p of system.planets) {
      const intelMoon = p.moons.find((m) => m.habitability === 'intelligent');
      if (intelMoon) return intelMoon.id;
    }
    for (const p of system.planets) {
      const habMoon = p.moons.find((m) => m.habitability === 'habitable');
      if (habMoon) return habMoon.id;
    }
    return system.planets[0]?.id ?? '';
  }, [system, metricsMap, selectedBodyId]);

  // Show moons of whichever planet (or parent of selected moon) is active, falling back to primary gas giant
  const sidebarMoonHost = useMemo(() => {
    for (const p of system.planets) {
      if (p.id === effectiveSelectedBodyId && p.moons.length > 0) return p;
      if (p.moons.some((m) => m.id === effectiveSelectedBodyId)) return p;
    }
    return primaryGiant;
  }, [system, effectiveSelectedBodyId, primaryGiant]);

  useEffect(() => {
    if (effectiveSelectedBodyId && effectiveSelectedBodyId !== selectedBodyId) {
      setSelectedBodyId(effectiveSelectedBodyId);
    }
  }, [effectiveSelectedBodyId, selectedBodyId]);

  // Escape exits modals or Handout Mode
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (systemMenuOpen) setSystemMenuOpen(false);
        else if (handoutMode) setHandoutMode(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [systemMenuOpen, handoutMode]);

  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let lastTs = performance.now();
    const rate = SPEED_OPTIONS[speedIdx].daysPerSec;

    const tick = (now: number) => {
      const dtSec = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      setTimeDays((t) => t + dtSec * rate);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing, speedIdx]);

  const maxYearDays = useMemo(() => {
    const giantMetrics = primaryGiant ? metricsMap.get(primaryGiant.id) : undefined;
    return Math.ceil(giantMetrics?.orbitalPeriodDays ?? 365);
  }, [primaryGiant, metricsMap]);

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(system, null, 2) + '\n'], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${system.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as SystemConfig;
        if (parsed && parsed.star && Array.isArray(parsed.planets)) {
          updateSystem(parsed);
          setSystemMenuOpen(false);
        }
      } catch {
        // Ignore malformed file
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleLoadPreset = (presetId: string) => {
    const preset = STARTER_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    updateSystem(preset.build());
    setTimeDays(0);
    setSystemMenuOpen(false);
  };

  const handleRandomize = () => {
    const next = generateRandomSystem({
      moonCount: randMoons,
      habitableMoonCount: randHabitable,
      hzPlanetCount: randHzPlanets,
      innerPlanetCount: randInnerPlanets,
      outerPlanetCount: randOuterPlanets,
      includeAsteroidBelt: randIncludeBelt,
    });
    updateSystem(next);
    setTimeDays(0);
    setSystemMenuOpen(false);
  };

  const handleAddNonHzPlanet = (zone: 'inner_hot' | 'outer_cold') => {
    const draft = structuredClone(system);
    const newPlanet = createSafeNonHzPlanet(draft, zone);
    draft.planets.push(newPlanet);
    draft.planets.sort((a, b) => a.semiMajorAxisAU - b.semiMajorAxisAU);
    updateSystem(draft);
    setSelectedBodyId(newPlanet.id);
  };

  const handleAddAsteroidBelt = () => {
    const draft = structuredClone(system);
    const belt = createSafeAsteroidBelt(draft);
    draft.asteroidBelts = [...(draft.asteroidBelts ?? []), belt];
    updateSystem(draft);
  };

  const handleRemoveAsteroidBelt = (beltId: string) => {
    const draft = structuredClone(system);
    draft.asteroidBelts = (draft.asteroidBelts ?? []).filter((b) => b.id !== beltId);
    updateSystem(draft);
  };

  const handleAddStation = () => {
    const draft = structuredClone(system);
    const st = createDefaultStation(draft, effectiveSelectedBodyId);
    draft.stations = [...(draft.stations ?? []), st];
    updateSystem(draft);
  };

  const handleRemoveStation = (stationId: string) => {
    const draft = structuredClone(system);
    draft.stations = (draft.stations ?? []).filter((s) => s.id !== stationId);
    updateSystem(draft);
  };

  const jumpToSkyDay = (day: number) => {
    setPlaying(false);
    setTimeDays(day);
    setActiveTab('sky');
  };

  return (
    <div className="app-shell">
      {/* Top Bulkhead Navigation Bar (hidden cleanly in Handout Mode) */}
      {!handoutMode && (
        <header className="topbar">
          <div className="topbar-left">
            <div className="brand">
              <span className="brand-patch" aria-hidden="true" />
              INTRASTELLAR
            </div>
            <div className="system-title-pill" data-testid="active-system-pill">
              <span
                className="live-dot"
                style={{
                  background:
                    syncStatus === 'error'
                      ? 'var(--sig-red-hi)'
                      : syncStatus === 'saving'
                      ? 'var(--sig-amber)'
                      : 'var(--sig-green-hi)',
                }}
                title={errorMessage ?? `system.json (${syncStatus})`}
              />
              <strong>{system.name}</strong>
              <span style={{ color: 'var(--text-2)', fontSize: 10 }} className="mono">
                {syncStatus === 'live'
                  ? '• live system.json'
                  : syncStatus === 'saving'
                  ? '• saving…'
                  : syncStatus === 'browser'
                  ? '• browser saved'
                  : ''}
              </span>
            </div>
          </div>

          <nav className="view-tabs" aria-label="Simulator views">
            <button
              type="button"
              className={`view-tab ${activeTab === 'orrery' ? 'active' : ''}`}
              onClick={() => setActiveTab('orrery')}
              data-testid="tab-orrery"
            >
              <Orbit size={14} /> Orrery
            </button>
            <button
              type="button"
              className={`view-tab ${activeTab === 'sky' ? 'active' : ''}`}
              onClick={() => setActiveTab('sky')}
              data-testid="tab-sky"
            >
              <Eye size={14} /> Surface Sky
            </button>
            <button
              type="button"
              className={`view-tab ${activeTab === 'almanac' ? 'active' : ''}`}
              onClick={() => setActiveTab('almanac')}
              data-testid="tab-almanac"
            >
              <BookOpen size={14} /> Almanac
            </button>
          </nav>

          <div className="topbar-right">
            <StabilityBadge report={stability} system={system} onApplyFix={updateSystem} />
            <button
              type="button"
              className="btn signal-amber"
              onClick={() => setHandoutMode(true)}
              title="Hide GM controls for clean in-game player handouts & screenshots"
              data-testid="handout-mode-btn"
            >
              <Camera size={13} /> Handout
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => setSystemMenuOpen(true)}
              data-testid="open-system-menu-btn"
            >
              <Shuffle size={13} /> Presets / Randomize
            </button>
            <button
              type="button"
              className={`btn ${inspectorOpen ? 'active' : ''}`}
              onClick={() => setInspectorOpen((v) => !v)}
              data-testid="toggle-inspector-btn"
            >
              <Sliders size={13} /> Inspector
            </button>
          </div>
        </header>
      )}

      {/* Main Workspace */}
      <div className="workspace">
        {handoutMode && (
          <div className="handout-exit-bar">
            <button
              type="button"
              className="btn sm signal-red"
              onClick={() => setHandoutMode(false)}
              data-testid="exit-handout-btn"
            >
              <X size={13} /> Exit Handout Mode (Esc)
            </button>
          </div>
        )}

        {/* Left World Directory Sidebar */}
        {!handoutMode && (
          <aside className="sidebar" data-testid="world-directory">
            <div className="sidebar-header">
              <span className="sidebar-title">System Atlas</span>
              <span className="mono" style={{ fontSize: 10, color: 'var(--text-2)' }}>
                {system.star.spectralType} • {system.planets.length}P /{' '}
                {system.planets.reduce((acc, p) => acc + p.moons.length, 0)}M
              </span>
            </div>

            <div className="sidebar-scroll">
              <div className="dir-section">
                <div className="dir-section-label">
                  <span>Planets</span>
                  <span>{system.planets.length}</span>
                </div>
                {system.planets.map((p) => {
                  const m = metricsMap.get(p.id)!;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className={`dir-item ${effectiveSelectedBodyId === p.id ? 'selected' : ''}`}
                      onClick={() => setSelectedBodyId(p.id)}
                      data-testid={`dir-item-${p.id}`}
                    >
                      <div className="dir-item-main">
                        <span className="body-swatch" style={{ background: p.color }} />
                        <div style={{ minWidth: 0 }}>
                          <div className="dir-name">{p.name}</div>
                          <div className="dir-sub">
                            {p.semiMajorAxisAU.toFixed(2)} AU • {m.surfaceGravityG.toFixed(2)}g
                          </div>
                        </div>
                      </div>
                      {p.habitability === 'intelligent' ? (
                        <span className="hab-tag intelligent">Life+</span>
                      ) : p.habitability === 'habitable' ? (
                        <span className="hab-tag habitable">Hab</span>
                      ) : p.kind === 'gas_giant' ? (
                        <span className="hab-tag giant">{p.moons.length}M</span>
                      ) : m.thermalZone === 'inner_hot' ? (
                        <span className="hab-tag hot">Hot</span>
                      ) : m.thermalZone === 'outer_cold' ? (
                        <span className="hab-tag cold">Cold</span>
                      ) : null}
                    </button>
                  );
                })}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5, marginTop: 6 }}>
                  <button
                    type="button"
                    className="btn sm"
                    style={{ justifyContent: 'center' }}
                    onClick={() => handleAddNonHzPlanet('inner_hot')}
                    data-testid="add-inner-planet-btn"
                    title="Add a small hot planet inside the habitable zone"
                  >
                    <Plus size={11} /> Inner
                  </button>
                  <button
                    type="button"
                    className="btn sm"
                    style={{ justifyContent: 'center' }}
                    onClick={() => handleAddNonHzPlanet('outer_cold')}
                    data-testid="add-outer-planet-btn"
                    title="Add a cold planet or dwarf outside the habitable zone"
                  >
                    <Plus size={11} /> Outer
                  </button>
                </div>
              </div>

              {/* Asteroid Belts Section */}
              <div className="dir-section" data-testid="asteroid-belts-section">
                <div className="dir-section-label">
                  <span>Asteroid Belts</span>
                  <span>{(system.asteroidBelts ?? []).length}</span>
                </div>
                {(system.asteroidBelts ?? []).map((belt) => (
                  <div
                    key={belt.id}
                    className="dir-item"
                    style={{ cursor: 'default' }}
                    data-testid={`belt-item-${belt.id}`}
                  >
                    <div className="dir-item-main">
                      <span
                        className="body-swatch"
                        style={{
                          background: belt.color,
                          borderRadius: 2,
                          width: 9,
                          height: 9,
                        }}
                      />
                      <div style={{ minWidth: 0 }}>
                        <div className="dir-name" style={{ fontSize: 12 }}>
                          {belt.name}
                        </div>
                        <div className="dir-sub">
                          {belt.innerRadiusAU.toFixed(1)}–{belt.outerRadiusAU.toFixed(1)} AU •{' '}
                          {belt.composition}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn sm icon-only"
                      style={{ padding: '2px 5px', color: 'var(--rose)' }}
                      onClick={() => handleRemoveAsteroidBelt(belt.id)}
                      title={`Remove ${belt.name}`}
                      data-testid={`remove-belt-${belt.id}`}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="btn sm"
                  style={{ width: '100%', justifyContent: 'center', marginTop: 4 }}
                  onClick={handleAddAsteroidBelt}
                  data-testid="add-asteroid-belt-btn"
                >
                  <Plus size={11} /> Add Asteroid Belt
                </button>
              </div>

              {/* Orbital Stations Section */}
              <div className="dir-section" data-testid="stations-section">
                <div className="dir-section-label">
                  <span>Orbital Stations</span>
                  <span>{(system.stations ?? []).length}</span>
                </div>
                {(system.stations ?? []).map((st) => (
                  <div
                    key={st.id}
                    className="dir-item"
                    style={{ cursor: 'pointer' }}
                    onClick={() => {
                      if (st.hostType === 'planet' || st.hostType === 'moon') {
                        setSelectedBodyId(st.hostId);
                      }
                    }}
                    data-testid={`station-item-${st.id}`}
                  >
                    <div className="dir-item-main">
                      <span
                        style={{
                          color: st.kind === 'delegation' ? '#f5c842' : '#c574f5',
                          fontSize: 11,
                          lineHeight: 1,
                        }}
                      >
                        ◆
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div className="dir-name" style={{ fontSize: 12 }}>
                          {st.name}
                        </div>
                        <div className="dir-sub">
                          {st.kind.replace('_', ' ')} • pop {st.population.toLocaleString()}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn sm icon-only"
                      style={{ padding: '2px 5px', color: 'var(--rose)' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRemoveStation(st.id);
                      }}
                      title={`Remove ${st.name}`}
                      data-testid={`remove-station-${st.id}`}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="btn sm"
                  style={{ width: '100%', justifyContent: 'center', marginTop: 4 }}
                  onClick={handleAddStation}
                  data-testid="add-station-btn"
                >
                  <Plus size={11} /> Add Orbital Station
                </button>
              </div>

              {sidebarMoonHost && sidebarMoonHost.moons.length > 0 && (() => {
                const habMoons = sidebarMoonHost.moons.filter((m) => m.habitability !== 'none');
                const featuredMoons =
                  habMoons.length > 0
                    ? habMoons
                    : sidebarMoonHost.moons.length <= 7
                    ? sidebarMoonHost.moons
                    : sidebarMoonHost.moons.filter((m) => m.massEarth >= 0.005);
                const featuredIds = new Set(featuredMoons.map((m) => m.id));
                const otherMoons = sidebarMoonHost.moons.filter((m) => !featuredIds.has(m.id));
                const sectionTitle =
                  habMoons.length > 0
                    ? `${sidebarMoonHost.name} Habitable Moons`
                    : `${sidebarMoonHost.name} Major Moons`;

                return (
                  <div className="dir-section">
                    <div className="dir-section-label">
                      <span>{sectionTitle}</span>
                      <span>{featuredMoons.length}</span>
                    </div>
                    {featuredMoons.map((moon) => {
                      const mm = metricsMap.get(moon.id)!;
                      return (
                        <button
                          key={moon.id}
                          type="button"
                          className={`dir-item ${effectiveSelectedBodyId === moon.id ? 'selected' : ''}`}
                          onClick={() => setSelectedBodyId(moon.id)}
                          data-testid={`dir-item-${moon.id}`}
                        >
                          <div className="dir-item-main">
                            <span className="body-swatch" style={{ background: moon.color }} />
                            <div style={{ minWidth: 0 }}>
                              <div className="dir-name">{moon.name}</div>
                              <div className="dir-sub">
                                P {mm.orbitalPeriodDays.toFixed(1)}d • {mm.surfaceGravityG.toFixed(2)}g
                              </div>
                            </div>
                          </div>
                          {moon.habitability !== 'none' && (
                            <span className={`hab-tag ${moon.habitability}`}>
                              {moon.habitability === 'intelligent' ? 'Life+' : 'Hab'}
                            </span>
                          )}
                        </button>
                      );
                    })}

                    {otherMoons.length > 0 && (
                      <div style={{ marginTop: 8 }}>
                        <button
                          type="button"
                          className="dir-item"
                          onClick={() => setShowMinorMoons((v) => !v)}
                          style={{ color: 'var(--text-2)', fontSize: 11 }}
                          data-testid="toggle-minor-moons"
                        >
                          <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            {showMinorMoons ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                            Minor Moons ({otherMoons.length})
                          </span>
                        </button>
                        {showMinorMoons &&
                          otherMoons.map((moon) => {
                            const mm = metricsMap.get(moon.id)!;
                            return (
                              <button
                                key={moon.id}
                                type="button"
                                className={`dir-item ${effectiveSelectedBodyId === moon.id ? 'selected' : ''}`}
                                onClick={() => setSelectedBodyId(moon.id)}
                                style={{ paddingLeft: 18 }}
                              >
                                <div className="dir-item-main">
                                  <span
                                    className="body-swatch"
                                    style={{ background: moon.color, width: 7, height: 7 }}
                                  />
                                  <div style={{ minWidth: 0 }}>
                                    <div className="dir-name" style={{ fontSize: 12 }}>
                                      {moon.name}
                                    </div>
                                    <div className="dir-sub">
                                      {(moon.semiMajorAxisKm / 1000).toFixed(0)}k km •{' '}
                                      {mm.orbitalPeriodDays.toFixed(1)}d
                                    </div>
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          </aside>
        )}

        {/* Center Visualization Stage */}
        <main className="stage">
          {activeTab === 'orrery' && (
            <OrreryCanvas
              system={system}
              timeDays={timeDays}
              selectedBodyId={effectiveSelectedBodyId}
              handoutMode={handoutMode}
              onSelectBody={setSelectedBodyId}
              onOpenSky={(id) => {
                setSelectedBodyId(id);
                setActiveTab('sky');
              }}
            />
          )}

          {activeTab === 'sky' && effectiveSelectedBodyId && (
            <SkyDomeCanvas
              system={system}
              observerId={effectiveSelectedBodyId}
              timeDays={timeDays}
              handoutMode={handoutMode}
              onJumpToTime={(day) => {
                setPlaying(false);
                setTimeDays(day);
              }}
            />
          )}

          {activeTab === 'almanac' && effectiveSelectedBodyId && (
            <AlmanacView
              system={system}
              bodyId={effectiveSelectedBodyId}
              handoutMode={handoutMode}
              onJumpToSkyDay={jumpToSkyDay}
            />
          )}
        </main>

        {/* Optional Collapsible Body Inspector */}
        {!handoutMode && inspectorOpen && (
          <QuickInspector
            system={system}
            selectedBodyId={effectiveSelectedBodyId}
            onUpdate={updateSystem}
            onSelectBody={setSelectedBodyId}
            onClose={() => setInspectorOpen(false)}
          />
        )}
      </div>

      {/* Bottom Cockpit Chronometer Dock (hidden cleanly in Handout Mode) */}
      {!handoutMode && (
        <footer className="time-dock">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className={`btn sm ${playing ? 'signal-amber' : 'signal-green'}`}
              onClick={() => setPlaying((p) => !p)}
              data-testid="play-pause-btn"
            >
              {playing ? <Pause size={13} /> : <Play size={13} />}
              {playing ? 'Pause' : 'Play'}
            </button>
            <button
              type="button"
              className="btn sm signal-red icon-only"
              onClick={() => {
                setPlaying(false);
                setTimeDays(0);
              }}
              title="Reset to Day 0"
            >
              <RotateCcw size={12} />
            </button>
            <select
              className="field-select"
              style={{ width: 'auto', padding: '3px 7px', fontSize: 11 }}
              value={speedIdx}
              onChange={(e) => setSpeedIdx(Number(e.target.value))}
            >
              {SPEED_OPTIONS.map((opt, idx) => (
                <option key={opt.label} value={idx}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="time-readout" data-testid="time-readout">
            Day {timeDays.toFixed(2)}{' '}
            <span>/ Yr {(timeDays / Math.max(1, maxYearDays)).toFixed(2)}</span>
          </div>

          <input
            type="range"
            min="0"
            max={maxYearDays}
            step="0.05"
            value={Math.min(maxYearDays, Math.max(0, timeDays % (maxYearDays + 0.01)))}
            onChange={(e) => {
              setPlaying(false);
              setTimeDays(Number(e.target.value));
            }}
            className="time-slider"
            aria-label="Simulation timeline"
            data-testid="time-slider"
          />
        </footer>
      )}

      {/* Presets / Randomizer / JSON Modal */}
      {systemMenuOpen && (
        <div className="modal-backdrop" onClick={() => setSystemMenuOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} data-testid="system-menu-modal">
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Sparkles size={16} color="#f5883b" />
                <strong>Starter Systems, Randomizer &amp; JSON</strong>
              </div>
              <button type="button" className="btn icon-only" onClick={() => setSystemMenuOpen(false)}>
                <X size={14} />
              </button>
            </div>

            <div className="modal-body">
              <div className="sidebar-title">Curated Starter Presets</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {STARTER_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className="preset-card"
                    onClick={() => handleLoadPreset(preset.id)}
                    data-testid={`preset-btn-${preset.id}`}
                  >
                    <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--paper-0)' }}>{preset.name}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-2)', marginTop: 2 }}>
                      {preset.tagline}
                    </div>
                  </button>
                ))}
              </div>

              <div className="sidebar-title" style={{ marginTop: 8 }}>
                Stable System Randomizer
              </div>
              <div
                style={{
                  padding: 12,
                  borderRadius: 8,
                  background: '#181e1d',
                  border: '1px solid var(--border-strong)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div className="field-group">
                  <label className="field-label">
                    <span>Gas Giant Moons</span>
                    <strong>{randMoons} moons</strong>
                  </label>
                  <input
                    type="range"
                    min="15"
                    max="30"
                    step="1"
                    className="field-range"
                    value={randMoons}
                    onChange={(e) => setRandMoons(Number(e.target.value))}
                  />
                </div>
                <div className="field-row">
                  <div className="field-group">
                    <label className="field-label">
                      <span>Habitable Moons</span>
                      <strong>{randHabitable}</strong>
                    </label>
                    <input
                      type="range"
                      min="2"
                      max="5"
                      step="1"
                      className="field-range"
                      value={randHabitable}
                      onChange={(e) => setRandHabitable(Number(e.target.value))}
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label">
                      <span>HZ Planets</span>
                      <strong>{randHzPlanets}</strong>
                    </label>
                    <input
                      type="range"
                      min="2"
                      max="3"
                      step="1"
                      className="field-range"
                      value={randHzPlanets}
                      onChange={(e) => setRandHzPlanets(Number(e.target.value))}
                    />
                  </div>
                </div>
                <div className="field-row">
                  <div className="field-group">
                    <label className="field-label">
                      <span>Inner Hot Worlds</span>
                      <strong>{randInnerPlanets}</strong>
                    </label>
                    <input
                      type="range"
                      min="0"
                      max="3"
                      step="1"
                      className="field-range"
                      value={randInnerPlanets}
                      onChange={(e) => setRandInnerPlanets(Number(e.target.value))}
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label">
                      <span>Outer Cold Worlds</span>
                      <strong>{randOuterPlanets}</strong>
                    </label>
                    <input
                      type="range"
                      min="0"
                      max="3"
                      step="1"
                      className="field-range"
                      value={randOuterPlanets}
                      onChange={(e) => setRandOuterPlanets(Number(e.target.value))}
                    />
                  </div>
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={randIncludeBelt}
                    onChange={(e) => setRandIncludeBelt(e.target.checked)}
                  />
                  Include Main Asteroid Belt
                </label>
                <button
                  type="button"
                  className="btn signal-orange"
                  style={{ justifyContent: 'center' }}
                  onClick={handleRandomize}
                  data-testid="generate-random-btn"
                >
                  <Shuffle size={14} /> Generate Stable Random System
                </button>
              </div>

              <div className="sidebar-title" style={{ marginTop: 8 }}>
                JSON File Exchange
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn" onClick={handleExportJson}>
                  <Download size={13} /> Export system.json
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload size={13} /> Import JSON
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  style={{ display: 'none' }}
                  onChange={handleImportJson}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
