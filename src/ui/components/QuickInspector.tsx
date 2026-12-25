import React from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { formatUSD } from '../../engine/launch.js';
import { computeAllMetrics, findBodyConfig } from '../../engine/physics.js';
import type { AtmosphereConfig, HabitabilityTier, MoonConfig, PlanetKind, SystemConfig } from '../../engine/types.js';

interface QuickInspectorProps {
  system: SystemConfig;
  selectedBodyId: string;
  onUpdate: (next: SystemConfig) => void;
  onSelectBody: (bodyId: string) => void;
  onClose: () => void;
}

export const QuickInspector: React.FC<QuickInspectorProps> = ({
  system,
  selectedBodyId,
  onUpdate,
  onSelectBody,
  onClose,
}) => {
  const found = findBodyConfig(system, selectedBodyId);
  const metricsMap = computeAllMetrics(system);
  const metrics = metricsMap.get(selectedBodyId);

  if (!found || !metrics) {
    return (
      <aside className="inspector" data-testid="quick-inspector">
        <div className="sidebar-header">
          <span className="sidebar-title">Body Inspector</span>
          <button type="button" className="btn icon-only" onClick={onClose}>
            <X size={14} />
          </button>
        </div>
        <div className="inspector-body" style={{ color: 'var(--text-2)' }}>
          Select a planet or moon to inspect or tweak parameters. Changes save directly to <code>system.json</code>.
        </div>
      </aside>
    );
  }

  const mutate = (fn: (draft: SystemConfig) => void) => {
    const draft = structuredClone(system);
    fn(draft);
    onUpdate(draft);
  };

  const addMoonToPlanet = (planetId: string) => {
    mutate((draft) => {
      const planet = draft.planets.find((p) => p.id === planetId);
      if (!planet) return;
      const maxA =
        planet.moons.length > 0
          ? Math.max(...planet.moons.map((m) => m.semiMajorAxisKm))
          : 350_000;
      const newNum = planet.moons.length + 1;
      const newMoon: MoonConfig = {
        id: `${planet.id}-moon-${Date.now().toString(36)}`,
        name: `Moon-${newNum}`,
        massEarth: 0.0001,
        radiusEarth: 0.04,
        semiMajorAxisKm: Math.round(maxA * 1.15),
        eccentricity: 0.008,
        inclinationDeg: 1.0,
        lonAscendingNodeDeg: (newNum * 47) % 360,
        argPeriapsisDeg: (newNum * 73) % 360,
        meanAnomalyAtEpochDeg: (newNum * 91) % 360,
        tidallyLocked: true,
        rotationPeriodHours: 48,
        axialTiltDeg: 0,
        albedo: 0.28,
        greenhouseK: 0,
        habitability: 'none',
        color: '#94a3b8',
        notes: 'Added via Quick Inspector.',
      };
      planet.moons.push(newMoon);
      onSelectBody(newMoon.id);
    });
  };

  const deleteMoon = (planetId: string, moonId: string) => {
    mutate((draft) => {
      const planet = draft.planets.find((p) => p.id === planetId);
      if (!planet) return;
      planet.moons = planet.moons.filter((m) => m.id !== moonId);
    });
    onSelectBody(planetId);
  };

  const deletePlanet = (planetId: string) => {
    if (system.planets.length <= 1) return;
    const remaining = system.planets.filter((p) => p.id !== planetId);
    mutate((draft) => {
      draft.planets = draft.planets.filter((p) => p.id !== planetId);
    });
    if (remaining[0]) onSelectBody(remaining[0].id);
  };

  const ensureAtmo = (existing?: AtmosphereConfig): AtmosphereConfig =>
    existing ?? {
      pressureAtm: 1.0,
      n2Pct: 77,
      o2Pct: 21,
      traceGasName: 'Argon',
      traceGasPct: 2,
      skyZenithHex: '#256ba3',
      skyMidHex: '#4695c4',
      skyHorizonHex: '#8bc8d8',
    };

  const updateBodySurfaceWater = (pct: number) => {
    mutate((d) => {
      if (found.type === 'planet') {
        d.planets.find((x) => x.id === found.planet.id)!.surfaceWaterPct = pct;
      } else {
        const p = d.planets.find((x) => x.id === found.parent.id)!;
        p.moons.find((x) => x.id === found.moon.id)!.surfaceWaterPct = pct;
      }
    });
  };

  const updateBodyAtmosphere = (patch: Partial<AtmosphereConfig>) => {
    mutate((d) => {
      if (found.type === 'planet') {
        const target = d.planets.find((x) => x.id === found.planet.id)!;
        target.atmosphere = { ...ensureAtmo(target.atmosphere), ...patch };
      } else {
        const p = d.planets.find((x) => x.id === found.parent.id)!;
        const target = p.moons.find((x) => x.id === found.moon.id)!;
        target.atmosphere = { ...ensureAtmo(target.atmosphere), ...patch };
      }
    });
  };

  return (
    <aside className="inspector" data-testid="quick-inspector">
      <div className="sidebar-header">
        <span className="sidebar-title">Inspector • {metrics.name}</span>
        <button type="button" className="btn icon-only" onClick={onClose}>
          <X size={14} />
        </button>
      </div>

      <div className="inspector-body">
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 6,
            padding: 8,
            background: 'var(--screen-0)',
            borderRadius: 7,
            border: '1px solid var(--border)',
          }}
        >
          <div>
            <div className="kpi-label">Gravity</div>
            <div className="mono" style={{ fontWeight: 700 }}>
              {metrics.surfaceGravityG.toFixed(2)} g
            </div>
          </div>
          <div>
            <div className="kpi-label">Orbit Ticket</div>
            <div className="mono" style={{ fontWeight: 700, color: 'var(--sig-amber)' }}>
              {formatUSD(metrics.launch.ticketPersonLuggageUSD)}
            </div>
          </div>
          <div>
            <div className="kpi-label">Launch $/kg</div>
            <div className="mono" style={{ fontWeight: 700 }}>
              {formatUSD(metrics.launch.effectiveCostPerKgUSD)}
            </div>
          </div>
          <div>
            <div className="kpi-label">Atmosphere</div>
            <div className="mono" style={{ fontWeight: 700 }}>
              {metrics.atmosphere.hasAtmosphere ? `${metrics.atmosphere.pressureAtm} atm` : 'Vacuum'}
            </div>
          </div>
        </div>

        {/* Shared Surface Water & Atmosphere Controls */}
        <div className="field-group">
          <label className="field-label">
            <span>Surface Water (0% = No Tides)</span>
            <strong>{metrics.surfaceWaterPct}% Sea</strong>
          </label>
          <input
            type="range"
            min="0"
            max="100"
            step="2"
            className="field-range"
            value={metrics.surfaceWaterPct}
            onChange={(e) => updateBodySurfaceWater(Number(e.target.value))}
            data-testid="inspector-water-slider"
          />
        </div>

        <div className="field-row">
          <div className="field-group">
            <label className="field-label">
              <span>Pressure (atm)</span>
              <strong>{metrics.atmosphere.pressureAtm}</strong>
            </label>
            <input
              type="range"
              min="0"
              max="3.0"
              step="0.05"
              className="field-range"
              value={Math.min(3.0, metrics.atmosphere.pressureAtm)}
              onChange={(e) => updateBodyAtmosphere({ pressureAtm: Number(e.target.value) })}
              data-testid="inspector-pressure-slider"
            />
          </div>
          <div className="field-group">
            <label className="field-label">
              <span>O₂ Mix (%)</span>
              <strong>{metrics.atmosphere.o2Pct}%</strong>
            </label>
            <input
              type="range"
              min="0"
              max="35"
              step="0.5"
              className="field-range"
              value={metrics.atmosphere.o2Pct}
              onChange={(e) => {
                const o2 = Number(e.target.value);
                const trace = metrics.atmosphere.traceGasPct || 2;
                updateBodyAtmosphere({
                  o2Pct: o2,
                  n2Pct: Math.max(0, Number((100 - o2 - trace).toFixed(1))),
                });
              }}
            />
          </div>
        </div>

        <div className="field-row">
          <div className="field-group">
            <label className="field-label">
              <span>Sky Mid Color</span>
            </label>
            <input
              type="color"
              className="field-input"
              style={{ height: 28, padding: 2, cursor: 'pointer' }}
              value={metrics.atmosphere.skyMidHex}
              onChange={(e) => updateBodyAtmosphere({ skyMidHex: e.target.value })}
            />
          </div>
          <div className="field-group">
            <label className="field-label">
              <span>Sky Horizon</span>
            </label>
            <input
              type="color"
              className="field-input"
              style={{ height: 28, padding: 2, cursor: 'pointer' }}
              value={metrics.atmosphere.skyHorizonHex}
              onChange={(e) => updateBodyAtmosphere({ skyHorizonHex: e.target.value })}
            />
          </div>
        </div>

        {found.type === 'planet' ? (
          <>
            <div className="field-row">
              <div className="field-group">
                <label className="field-label">
                  <span>Planet Type</span>
                </label>
                <select
                  className="field-select"
                  value={found.planet.kind}
                  onChange={(e) =>
                    mutate((d) => {
                      const p = d.planets.find((x) => x.id === found.planet.id)!;
                      p.kind = e.target.value as PlanetKind;
                    })
                  }
                >
                  <option value="dwarf">Dwarf / Cinder</option>
                  <option value="terrestrial">Terrestrial</option>
                  <option value="super_earth">Super-Earth</option>
                  <option value="ice_giant">Ice Giant</option>
                  <option value="gas_giant">Gas Giant</option>
                </select>
              </div>

              <div className="field-group">
                <label className="field-label">
                  <span>Habitability</span>
                </label>
                <select
                  className="field-select"
                  value={found.planet.habitability}
                  onChange={(e) =>
                    mutate((d) => {
                      const p = d.planets.find((x) => x.id === found.planet.id)!;
                      p.habitability = e.target.value as HabitabilityTier;
                    })
                  }
                >
                  <option value="none">Uninhabitable</option>
                  <option value="habitable">Habitable</option>
                  <option value="intelligent">Intelligent Life</option>
                </select>
              </div>
            </div>

            <div className="field-row">
              <div className="field-group">
                <label className="field-label">
                  <span>Mass (M⊕)</span>
                </label>
                <input
                  type="number"
                  step="0.05"
                  min="0.05"
                  className="field-input"
                  value={found.planet.massEarth}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (v > 0)
                      mutate((d) => {
                        d.planets.find((x) => x.id === found.planet.id)!.massEarth = v;
                      });
                  }}
                />
              </div>
              <div className="field-group">
                <label className="field-label">
                  <span>Radius (R⊕)</span>
                </label>
                <input
                  type="number"
                  step="0.05"
                  min="0.1"
                  className="field-input"
                  value={found.planet.radiusEarth}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (v > 0)
                      mutate((d) => {
                        d.planets.find((x) => x.id === found.planet.id)!.radiusEarth = v;
                      });
                  }}
                />
              </div>
            </div>

            <div className="field-group">
              <label className="field-label">
                <span>Semi-Major Axis (AU)</span>
                <strong>{found.planet.semiMajorAxisAU.toFixed(3)} AU</strong>
              </label>
              <input
                type="number"
                step="0.02"
                min="0.1"
                className="field-input"
                value={found.planet.semiMajorAxisAU}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (v > 0.05)
                    mutate((d) => {
                      d.planets.find((x) => x.id === found.planet.id)!.semiMajorAxisAU = v;
                    });
                }}
              />
            </div>

            <div className="field-group">
              <label className="field-label">
                <span>Eccentricity</span>
                <strong>{found.planet.eccentricity.toFixed(3)}</strong>
              </label>
              <input
                type="range"
                min="0"
                max="0.35"
                step="0.005"
                className="field-range"
                value={found.planet.eccentricity}
                onChange={(e) =>
                  mutate((d) => {
                    d.planets.find((x) => x.id === found.planet.id)!.eccentricity = Number(
                      e.target.value
                    );
                  })
                }
              />
            </div>

            <div className="field-group">
              <label className="field-label">
                <span>Axial Tilt (Eclipse Seasons)</span>
                <strong>{found.planet.axialTiltDeg.toFixed(1)}°</strong>
              </label>
              <input
                type="range"
                min="0"
                max="60"
                step="0.5"
                className="field-range"
                value={found.planet.axialTiltDeg}
                onChange={(e) =>
                  mutate((d) => {
                    d.planets.find((x) => x.id === found.planet.id)!.axialTiltDeg = Number(
                      e.target.value
                    );
                  })
                }
              />
            </div>

            <div className="field-group">
              <label className="field-label">
                <span>Rotation Period (hours)</span>
                <strong>{found.planet.rotationPeriodHours.toFixed(1)} h</strong>
              </label>
              <input
                type="number"
                step="0.5"
                min="2"
                className="field-input"
                value={found.planet.rotationPeriodHours}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (v > 1)
                    mutate((d) => {
                      d.planets.find((x) => x.id === found.planet.id)!.rotationPeriodHours = v;
                    });
                }}
              />
            </div>

            <div style={{ paddingTop: 6, borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <button
                type="button"
                className="btn primary"
                style={{ width: '100%', justifyContent: 'center' }}
                onClick={() => addMoonToPlanet(found.planet.id)}
              >
                <Plus size={14} /> Add Moon to {found.planet.name} ({found.planet.moons.length})
              </button>
              {system.planets.length > 1 && (
                <button
                  type="button"
                  className="btn"
                  style={{ width: '100%', justifyContent: 'center', color: 'var(--rose)' }}
                  onClick={() => deletePlanet(found.planet.id)}
                  data-testid="delete-planet-btn"
                >
                  <Trash2 size={13} /> Remove Planet
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="field-group">
              <label className="field-label">
                <span>Habitability</span>
              </label>
              <select
                className="field-select"
                value={found.moon.habitability}
                onChange={(e) =>
                  mutate((d) => {
                    const p = d.planets.find((x) => x.id === found.parent.id)!;
                    const m = p.moons.find((x) => x.id === found.moon.id)!;
                    m.habitability = e.target.value as HabitabilityTier;
                  })
                }
              >
                <option value="none">Uninhabitable</option>
                <option value="habitable">Habitable (Wild Biosphere)</option>
                <option value="intelligent">Intelligent Species</option>
              </select>
            </div>

            <div className="field-row">
              <div className="field-group">
                <label className="field-label">
                  <span>Mass (M⊕)</span>
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.00001"
                  className="field-input"
                  value={found.moon.massEarth}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (v > 0)
                      mutate((d) => {
                        const p = d.planets.find((x) => x.id === found.parent.id)!;
                        p.moons.find((x) => x.id === found.moon.id)!.massEarth = v;
                      });
                  }}
                />
              </div>
              <div className="field-group">
                <label className="field-label">
                  <span>Radius (R⊕)</span>
                </label>
                <input
                  type="number"
                  step="0.02"
                  min="0.01"
                  className="field-input"
                  value={found.moon.radiusEarth}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (v > 0)
                      mutate((d) => {
                        const p = d.planets.find((x) => x.id === found.parent.id)!;
                        p.moons.find((x) => x.id === found.moon.id)!.radiusEarth = v;
                      });
                  }}
                />
              </div>
            </div>

            <div className="field-group">
              <label className="field-label">
                <span>Orbit Radius (km)</span>
                <strong>{found.moon.semiMajorAxisKm.toLocaleString()} km</strong>
              </label>
              <input
                type="number"
                step="10000"
                min="100000"
                className="field-input"
                value={found.moon.semiMajorAxisKm}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (v > 50_000)
                    mutate((d) => {
                      const p = d.planets.find((x) => x.id === found.parent.id)!;
                      p.moons.find((x) => x.id === found.moon.id)!.semiMajorAxisKm = v;
                    });
                }}
              />
            </div>

            <div className="field-group">
              <label className="field-label">
                <span>Eccentricity (Tidal Flex)</span>
                <strong>{found.moon.eccentricity.toFixed(4)}</strong>
              </label>
              <input
                type="range"
                min="0"
                max="0.15"
                step="0.002"
                className="field-range"
                value={found.moon.eccentricity}
                onChange={(e) =>
                  mutate((d) => {
                    const p = d.planets.find((x) => x.id === found.parent.id)!;
                    p.moons.find((x) => x.id === found.moon.id)!.eccentricity = Number(
                      e.target.value
                    );
                  })
                }
              />
            </div>

            <div className="field-group">
              <label className="field-label">
                <span>Orbital Inclination</span>
                <strong>{found.moon.inclinationDeg.toFixed(2)}°</strong>
              </label>
              <input
                type="range"
                min="-15"
                max="15"
                step="0.1"
                className="field-range"
                value={found.moon.inclinationDeg}
                onChange={(e) =>
                  mutate((d) => {
                    const p = d.planets.find((x) => x.id === found.parent.id)!;
                    p.moons.find((x) => x.id === found.moon.id)!.inclinationDeg = Number(
                      e.target.value
                    );
                  })
                }
              />
            </div>

            <div className="field-group">
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  cursor: 'pointer',
                  fontSize: 12,
                }}
              >
                <input
                  type="checkbox"
                  checked={found.moon.tidallyLocked}
                  onChange={(e) =>
                    mutate((d) => {
                      const p = d.planets.find((x) => x.id === found.parent.id)!;
                      p.moons.find((x) => x.id === found.moon.id)!.tidallyLocked = e.target.checked;
                    })
                  }
                />
                Tidally locked to {found.parent.name}
              </label>
            </div>

            {!found.moon.tidallyLocked && (
              <div className="field-group">
                <label className="field-label">
                  <span>Rotation Period (hours)</span>
                  <strong>{found.moon.rotationPeriodHours.toFixed(1)} h</strong>
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="2"
                  className="field-input"
                  value={found.moon.rotationPeriodHours}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (v > 1)
                      mutate((d) => {
                        const p = d.planets.find((x) => x.id === found.parent.id)!;
                        p.moons.find((x) => x.id === found.moon.id)!.rotationPeriodHours = v;
                      });
                  }}
                />
              </div>
            )}

            <div style={{ paddingTop: 6, borderTop: '1px solid var(--border)' }}>
              <button
                type="button"
                className="btn"
                style={{ width: '100%', justifyContent: 'center', color: 'var(--rose)' }}
                onClick={() => deleteMoon(found.parent.id, found.moon.id)}
              >
                <Trash2 size={13} /> Remove Moon
              </button>
            </div>
          </>
        )}

        <div style={{ fontSize: 11, color: 'var(--text-2)', lineHeight: 1.5 }}>
          Tip: You can also describe larger changes in chat (e.g. &ldquo;add 4 outer moons&rdquo; or &ldquo;lock Boreas into a 3:2 resonance&rdquo;) — editing <code>system.json</code> updates this view live.
        </div>
      </div>
    </aside>
  );
};
