import React, { useMemo } from 'react';
import { Calendar, Eye, Flame, Moon, Rocket, Sparkles, Waves, Wind } from 'lucide-react';
import { computeAlmanac } from '../../engine/almanac.js';
import { formatUSD } from '../../engine/launch.js';
import type { SystemConfig } from '../../engine/types.js';

interface AlmanacViewProps {
  system: SystemConfig;
  bodyId: string;
  handoutMode?: boolean;
  onJumpToSkyDay: (day: number) => void;
}

export const AlmanacView: React.FC<AlmanacViewProps> = ({
  system,
  bodyId,
  handoutMode = false,
  onJumpToSkyDay,
}) => {
  const report = useMemo(() => computeAlmanac(system, bodyId), [system, bodyId]);
  const localStations = useMemo(
    () => (system.stations ?? []).filter((s) => s.hostId === bodyId),
    [system.stations, bodyId]
  );

  const chartW = 540;
  const chartH = 165;
  const pad = { l: 44, r: 16, t: 14, b: 24 };
  const plotW = chartW - pad.l - pad.r;
  const plotH = chartH - pad.t - pad.b;

  const seasonChart = useMemo(() => {
    const s = report.seasons.samples;
    const minT = Math.floor(report.seasons.minTempC - 4);
    const maxT = Math.ceil(report.seasons.maxTempC + 4);
    const spanT = Math.max(4, maxT - minT);
    const maxD = report.analysisWindowDays || 1;

    const points = s
      .map((pt) => {
        const x = pad.l + (pt.timeDays / maxD) * plotW;
        const y = pad.t + plotH - ((pt.estimatedTempC - minT) / spanT) * plotH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

    return { points, minT, maxT, maxD };
  }, [report, plotW, plotH, pad.l, pad.t]);

  const tideChart = useMemo(() => {
    const s = report.tides.samples;
    const maxVal = Math.max(0.2, report.tides.peakDynamicIndex * 1.12);
    const maxD = s.length > 0 ? s[s.length - 1].timeDays || 1 : 1;

    const totalPts = s
      .map((pt) => {
        const x = pad.l + (pt.timeDays / maxD) * plotW;
        const y = pad.t + plotH - (pt.dynamicTideIndex / maxVal) * plotH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

    const moonPts = s
      .map((pt) => {
        const x = pad.l + (pt.timeDays / maxD) * plotW;
        const y = pad.t + plotH - (pt.otherMoonsIndex / maxVal) * plotH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

    const kingLineY = pad.t + plotH - (report.tides.kingTideThreshold / maxVal) * plotH;

    const kingDots = report.tides.kingTideDays.map((day) => {
      const sample = s.find((x) => x.timeDays === day);
      const val = sample ? sample.dynamicTideIndex : report.tides.kingTideThreshold;
      return {
        day,
        x: pad.l + (day / maxD) * plotW,
        y: pad.t + plotH - (val / maxVal) * plotH,
        val,
      };
    });

    return { totalPts, moonPts, maxVal, maxD, kingLineY, kingDots };
  }, [report, plotW, plotH, pad.l, pad.t]);

  const { launch, atmosphere } = report.metrics;
  const tierColor =
    launch.accessTier === 'direct_ship'
      ? '#56cf7e'
      : launch.accessTier === 'light_booster'
      ? '#59a4e0'
      : launch.accessTier === 'rocket_capsule'
      ? '#f5c842'
      : '#ee5c4b';

  return (
    <div className="almanac-scroll" data-testid="almanac-view">
      <div className="almanac-header">
        <div>
          <div
            className="mono"
            style={{ fontSize: 10, letterSpacing: '0.12em', color: 'var(--sig-orange-hi)', marginBottom: 3 }}
          >
            SHIPBOARD ALMANAC DOSSIER // {system.name.toUpperCase()}
          </div>
          <h2 className="almanac-title">{report.bodyName} — Orbital Cycles &amp; Field Log</h2>
          <p className="almanac-sub">
            {report.isMoon
              ? `Moon orbiting ${report.parentName} • Analysis window: ${report.analysisWindowDays} Earth days (1 solar year)`
              : `Planet orbiting ${report.parentName} • Analysis window: ${report.analysisWindowDays} Earth days`}
          </p>
        </div>
        {!handoutMode && (
          <button
            type="button"
            className="btn signal-orange"
            onClick={() => onJumpToSkyDay(report.eclipses.events[0]?.peakDay ?? 0)}
          >
            <Eye size={14} /> Open Surface Sky
          </button>
        )}
      </div>

      {/* KPI Instrument Gauges */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Surface Gravity</div>
          <div className="kpi-value">{report.metrics.surfaceGravityG.toFixed(2)} g</div>
          <div className="kpi-sub">Escape {report.metrics.escapeVelocityKmS.toFixed(1)} km/s</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Orbit Ticket (1 Pax)</div>
          <div className="kpi-value">{formatUSD(launch.ticketPersonLuggageUSD)}</div>
          <div className="kpi-sub">{formatUSD(launch.effectiveCostPerKgUSD)}/kg to orbit</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Atmosphere</div>
          <div className="kpi-value">
            {atmosphere.hasAtmosphere ? `${atmosphere.pressureAtm} atm` : 'Vacuum'}
          </div>
          <div className="kpi-sub">
            {atmosphere.hasAtmosphere
              ? `${atmosphere.o2Pct}% O₂ • pO₂ ${atmosphere.pO2Atm} atm`
              : 'Pressure suit required'}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Surface Split</div>
          <div className="kpi-value">
            {report.metrics.surfaceWaterPct > 0
              ? `${report.metrics.surfaceWaterPct}% Sea`
              : '100% Dry'}
          </div>
          <div className="kpi-sub">
            {report.metrics.surfaceWaterPct > 0
              ? `${report.metrics.surfaceLandPct}% Land`
              : 'No ocean tides'}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Solar Day / Year</div>
          <div className="kpi-value">{report.calendar.solarDayHours.toFixed(1)} hrs</div>
          <div className="kpi-sub">
            {report.calendar.solarYearDays.toFixed(0)}d yr • {report.eclipses.totalCountInWindow} eclipses
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Mid-Lat Climate</div>
          <div className="kpi-value">
            {report.seasons.minTempC.toFixed(0)}°..{report.seasons.maxTempC.toFixed(0)}°C
          </div>
          <div className="kpi-sub">
            {report.tides.hasSurfaceWater
              ? `Peak tide ${report.tides.peakDynamicIndex.toFixed(1)}x Lunar`
              : 'Dry surface'}
          </div>
        </div>
      </div>

      {/* Launch Economics & Atmosphere / Surface Ratio Panels */}
      <div className="chart-grid">
        {/* Launch Cost & Surface Access Panel */}
        <div className="panel-card" data-testid="launch-economics-card">
          <div className="panel-card-header">
            <span className="panel-card-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Rocket size={14} color={tierColor} /> Launch Economics &amp; Surface Access
            </span>
            <span
              className="mono"
              style={{
                fontSize: 10,
                fontWeight: 700,
                color: tierColor,
                textTransform: 'uppercase',
              }}
            >
              {launch.accessLabel}
            </span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: 8,
              marginBottom: 10,
            }}
          >
            <div className="chart-screen" style={{ padding: '7px 9px' }}>
              <div className="kpi-label">Effective $/kg</div>
              <div className="mono" style={{ fontSize: 15, fontWeight: 700, color: tierColor }}>
                {formatUSD(launch.effectiveCostPerKgUSD)}
              </div>
              <div style={{ fontSize: 10, color: 'var(--text-2)' }}>
                {formatUSD(launch.baseGravityCostPerKgUSD)} × {launch.atmosphericDragMultiplier}x drag
              </div>
            </div>
            <div className="chart-screen" style={{ padding: '7px 9px' }}>
              <div className="kpi-label">Person + Luggage</div>
              <div className="mono" style={{ fontSize: 15, fontWeight: 700, color: 'var(--paper-0)' }}>
                {formatUSD(launch.ticketPersonLuggageUSD)}
              </div>
              <div style={{ fontSize: 10, color: 'var(--text-2)' }}>
                {launch.ticketEffectiveMassKg} kg seat/gear share
              </div>
            </div>
            <div className="chart-screen" style={{ padding: '7px 9px' }}>
              <div className="kpi-label">Gemini (3.5 t)</div>
              <div className="mono" style={{ fontSize: 15, fontWeight: 700, color: 'var(--sig-amber)' }}>
                {formatUSD(launch.gemini3_5tUSD)}
              </div>
              <div style={{ fontSize: 10, color: 'var(--text-2)' }}>Light crew capsule</div>
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 8,
              marginBottom: 8,
            }}
          >
            <div className="event-row" style={{ padding: '6px 9px' }}>
              <span className="kpi-label">Apollo CSM (30 t)</span>
              <strong className="mono">{formatUSD(launch.apollo30tUSD)}</strong>
            </div>
            <div className="event-row" style={{ padding: '6px 9px' }}>
              <span className="kpi-label">Saturn V (140 t)</span>
              <strong className="mono">{formatUSD(launch.saturnV140tUSD)}</strong>
            </div>
          </div>

          <div style={{ fontSize: 11, color: 'var(--text-1)', lineHeight: 1.45 }}>
            {launch.reentryProfile}
          </div>

          {localStations.length > 0 && (
            <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px dashed var(--border)' }}>
              <div className="kpi-label" style={{ marginBottom: 4, color: 'var(--sig-violet)' }}>
                Orbital Stations in Local Space
              </div>
              {localStations.map((st) => (
                <div key={st.id} style={{ fontSize: 11, color: 'var(--paper-0)' }}>
                  ◆ <strong>{st.name}</strong> ({st.kind.replace('_', ' ')}, pop{' '}
                  {st.population.toLocaleString()}) — <span style={{ color: 'var(--text-2)' }}>{st.notes}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Atmosphere Chemistry, Sky Color & Land/Water Split Panel */}
        <div className="panel-card" data-testid="atmosphere-card">
          <div className="panel-card-header">
            <span className="panel-card-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Wind size={14} color="#59a4e0" /> Atmosphere, Sky Tint &amp; Surface Water
            </span>
            <span className="panel-card-meta">
              {atmosphere.hasAtmosphere ? `${atmosphere.pressureAtm} atm` : '0.00 atm'}
            </span>
          </div>

          {/* Sky Gradient Preview Swatch */}
          <div
            style={{
              height: 26,
              borderRadius: 6,
              marginBottom: 10,
              border: '1px solid var(--border-strong)',
              background: `linear-gradient(90deg, ${atmosphere.skyZenithHex} 0%, ${atmosphere.skyMidHex} 52%, ${atmosphere.skyHorizonHex} 100%)`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '0 10px',
              fontSize: 10,
              fontWeight: 600,
              color: '#fffdf5',
              textShadow: '0 1px 3px rgba(0,0,0,0.8)',
            }}
          >
            <span>DAYTIME SKY SPECTRUM</span>
            <span className="mono">{atmosphere.traceGasName}</span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: 8,
              marginBottom: 10,
            }}
          >
            <div className="chart-screen" style={{ padding: '6px 9px' }}>
              <div className="kpi-label">Nitrogen (N₂)</div>
              <div className="mono" style={{ fontSize: 14, fontWeight: 700 }}>
                {atmosphere.n2Pct}%
              </div>
            </div>
            <div className="chart-screen" style={{ padding: '6px 9px' }}>
              <div className="kpi-label">Oxygen (O₂)</div>
              <div className="mono" style={{ fontSize: 14, fontWeight: 700, color: '#56cf7e' }}>
                {atmosphere.o2Pct}%{' '}
                <span style={{ fontSize: 10, color: 'var(--text-2)' }}>({atmosphere.pO2Atm} atm)</span>
              </div>
            </div>
            <div className="chart-screen" style={{ padding: '6px 9px' }}>
              <div className="kpi-label">Coloring Trace</div>
              <div className="mono" style={{ fontSize: 14, fontWeight: 700, color: 'var(--sig-amber)' }}>
                {atmosphere.traceGasPct}%
              </div>
            </div>
          </div>

          <div style={{ fontSize: 11, color: 'var(--paper-0)', fontWeight: 600, marginBottom: 3 }}>
            {atmosphere.breathabilityLabel}
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-2)', marginBottom: 10 }}>
            {atmosphere.aerodynamicsNote}
          </div>

          {/* Land vs Water Visual Bar */}
          <div className="kpi-label" style={{ marginBottom: 4 }}>
            Surface Composition: {report.metrics.surfaceWaterPct}% Ocean / {report.metrics.surfaceLandPct}% Land
          </div>
          <div
            style={{
              height: 12,
              borderRadius: 6,
              overflow: 'hidden',
              display: 'flex',
              border: '1px solid var(--border-strong)',
              background: '#6e5236',
            }}
          >
            <div
              style={{
                width: `${report.metrics.surfaceWaterPct}%`,
                background: 'linear-gradient(90deg, #2563eb, #38bdf8)',
                transition: 'width 0.2s ease',
              }}
            />
          </div>
        </div>
      </div>

      {/* Oscilloscope Telemetry Charts */}
      <div className="chart-grid">
        <div className="panel-card" data-testid="seasons-chart-card">
          <div className="panel-card-header">
            <span className="panel-card-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Flame size={14} color="#f5883b" /> Annual Seasons &amp; Eclipse Windows
            </span>
            <span className="panel-card-meta">
              {report.seasons.minInsolationWM2.toFixed(0)}–{report.seasons.maxInsolationWM2.toFixed(0)} W/m²
            </span>
          </div>
          <div className="chart-screen">
            <svg viewBox={`0 0 ${chartW} ${chartH}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
              {report.eclipses.events.map((ev, i) => {
                const x = pad.l + (ev.peakDay / seasonChart.maxD) * plotW;
                return (
                  <line
                    key={i}
                    x1={x}
                    y1={pad.t}
                    x2={x}
                    y2={pad.t + plotH}
                    stroke="rgba(238, 92, 75, 0.42)"
                    strokeWidth={2}
                    style={{ cursor: 'pointer' }}
                    onClick={() => onJumpToSkyDay(ev.peakDay)}
                  >
                    <title>{`Day ${ev.peakDay}: ${ev.type} eclipse (${ev.durationHours}h) — click to view in Sky`}</title>
                  </line>
                );
              })}

              {[0, 0.5, 1].map((frac) => {
                const y = pad.t + plotH * (1 - frac);
                const val = seasonChart.minT + frac * (seasonChart.maxT - seasonChart.minT);
                return (
                  <g key={frac}>
                    <line x1={pad.l} y1={y} x2={pad.l + plotW} y2={y} stroke="rgba(236, 227, 207, 0.14)" />
                    <text x={pad.l - 6} y={y + 4} textAnchor="end" fill="#989b91" fontSize="10" fontFamily="monospace">
                      {val.toFixed(0)}°C
                    </text>
                  </g>
                );
              })}

              <polyline fill="none" stroke="#f5883b" strokeWidth={2.3} points={seasonChart.points} />

              <text x={pad.l} y={chartH - 6} fill="#989b91" fontSize="10" fontFamily="monospace">
                Day 0
              </text>
              <text x={pad.l + plotW * 0.5} y={chartH - 6} textAnchor="middle" fill="#989b91" fontSize="10" fontFamily="monospace">
                Day {Math.round(seasonChart.maxD * 0.5)}
              </text>
              <text x={pad.l + plotW} y={chartH - 6} textAnchor="end" fill="#989b91" fontSize="10" fontFamily="monospace">
                Day {Math.round(seasonChart.maxD)}
              </text>
            </svg>
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-2)', marginTop: 6 }}>
            <span style={{ color: '#f5883b' }}>━</span> Mid-lat temperature &nbsp;
            <span style={{ color: '#ee5c4b' }}>┃</span> Solar eclipses (click any red bar to jump to sky)
          </div>
        </div>

        {/* Conditional Multi-Moon Tidal Forecast (skipped when surfaceWaterPct === 0!) */}
        <div className="panel-card" data-testid="tides-chart-card">
          <div className="panel-card-header">
            <span className="panel-card-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Waves size={14} color="#59a4e0" /> Multi-Moon Tidal Forecast
            </span>
            <span className="panel-card-meta">
              {report.tides.hasSurfaceWater
                ? `Window: ${tideChart.maxD.toFixed(0)}d • Static ${report.tides.staticBulgeIndex}x`
                : '0% Surface Water'}
            </span>
          </div>

          {!report.tides.hasSurfaceWater ? (
            <div
              className="chart-screen"
              style={{
                minHeight: 165,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                padding: 20,
                gap: 6,
              }}
              data-testid="dry-world-no-tides"
            >
              <strong style={{ color: 'var(--sig-amber)', fontSize: 13 }}>
                Dry World — No Surface Oceans
              </strong>
              <span style={{ fontSize: 11, color: 'var(--text-2)', maxWidth: 340 }}>
                {report.bodyName} has 0% liquid surface water, so marine tidal calculations are skipped.
                Increase <em>Surface Water %</em> in the Inspector to simulate ocean tides.
              </span>
            </div>
          ) : (
            <>
              <div className="chart-screen">
                <svg viewBox={`0 0 ${chartW} ${chartH}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
                  {[0, 0.5, 1].map((frac) => {
                    const y = pad.t + plotH * (1 - frac);
                    const val = frac * tideChart.maxVal;
                    return (
                      <g key={frac}>
                        <line x1={pad.l} y1={y} x2={pad.l + plotW} y2={y} stroke="rgba(236, 227, 207, 0.14)" />
                        <text x={pad.l - 6} y={y + 4} textAnchor="end" fill="#989b91" fontSize="10" fontFamily="monospace">
                          {val >= 10 ? val.toFixed(0) : val.toFixed(1)}x
                        </text>
                      </g>
                    );
                  })}

                  <line
                    x1={pad.l}
                    y1={tideChart.kingLineY}
                    x2={pad.l + plotW}
                    y2={tideChart.kingLineY}
                    stroke="rgba(230, 177, 40, 0.62)"
                    strokeDasharray="4 4"
                  />

                  <polyline fill="none" stroke="#56cf7e" strokeWidth={1.6} points={tideChart.moonPts} />
                  <polyline fill="none" stroke="#59a4e0" strokeWidth={2.3} points={tideChart.totalPts} />

                  {tideChart.kingDots.map((d, i) => (
                    <circle
                      key={i}
                      cx={d.x}
                      cy={d.y}
                      r={4}
                      fill="#ee5c4b"
                      stroke="#0e1518"
                      strokeWidth={1.2}
                      style={{ cursor: 'pointer' }}
                      onClick={() => onJumpToSkyDay(d.day)}
                    >
                      <title>{`King Tide Day ${d.day}: ${d.val.toFixed(2)}x Lunar — click to inspect sky`}</title>
                    </circle>
                  ))}

                  <text x={pad.l} y={chartH - 6} fill="#989b91" fontSize="10" fontFamily="monospace">
                    Day 0
                  </text>
                  <text x={pad.l + plotW * 0.5} y={chartH - 6} textAnchor="middle" fill="#989b91" fontSize="10" fontFamily="monospace">
                    Day {Math.round(tideChart.maxD * 0.5)}
                  </text>
                  <text x={pad.l + plotW} y={chartH - 6} textAnchor="end" fill="#989b91" fontSize="10" fontFamily="monospace">
                    Day {Math.round(tideChart.maxD)}
                  </text>
                </svg>
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-2)', marginTop: 6 }}>
                <span style={{ color: '#59a4e0' }}>━</span> Combined tide &nbsp;
                <span style={{ color: '#56cf7e' }}>━</span> Sibling-moon component &nbsp;
                <span style={{ color: '#ee5c4b' }}>●</span> King Tide surges
              </div>
            </>
          )}
        </div>
      </div>

      {/* Printed Field Sheet (Paper Dossier) + Shipboard Event Log */}
      <div className="chart-grid">
        <div className="panel-card dossier-paper">
          <div className="panel-card-header">
            <span className="panel-card-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Sparkles size={14} color="#b54512" /> Field Survey Notes &amp; Cultural Implications
            </span>
            <span className="mono" style={{ fontSize: 10, color: '#6b5e49', fontWeight: 600 }}>
              FORM 42-B
            </span>
          </div>
          <ul className="notes-list">
            {report.worldbuildingNotes.map((note, idx) => (
              <li key={idx}>{note}</li>
            ))}
          </ul>
        </div>

        <div className="panel-card">
          <div className="panel-card-header">
            <span className="panel-card-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Calendar size={14} color="#c574f5" /> Notable Annual Events &amp; Conjunctions
            </span>
            <span className="panel-card-meta">{report.culturalEvents.length} logged</span>
          </div>
          <div className="events-list">
            {report.culturalEvents.length === 0 ? (
              <div style={{ color: 'var(--text-2)' }}>No major anomalous events detected in this window.</div>
            ) : (
              report.culturalEvents.map((ev, i) => (
                <div key={i} className="event-row">
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                    <span className="event-day">DAY {ev.timeDays}</span>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 12, color: 'var(--paper-0)' }}>{ev.title}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-2)' }}>{ev.summary}</div>
                    </div>
                  </div>
                  {!handoutMode && (
                    <button type="button" className="btn sm" onClick={() => onJumpToSkyDay(ev.timeDays)}>
                      <Moon size={11} /> Sky
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
