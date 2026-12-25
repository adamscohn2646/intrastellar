import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Orbit, ShieldAlert, Wrench, X } from 'lucide-react';
import type { StabilityIssue, StabilityReport, SystemConfig } from '../../engine/types.js';

interface StabilityBadgeProps {
  report: StabilityReport;
  system: SystemConfig;
  onApplyFix: (next: SystemConfig) => void;
}

export const StabilityBadge: React.FC<StabilityBadgeProps> = ({ report, system, onApplyFix }) => {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const statusClass =
    report.errorCount > 0 ? 'err' : report.warningCount > 0 ? 'warn' : 'ok';

  const applySuggestedFix = (issue: StabilityIssue) => {
    if (!issue.suggestedValue) return;
    const { bodyId, field, value } = issue.suggestedValue;
    const cloned: SystemConfig = structuredClone(system);
    for (const p of cloned.planets) {
      if (p.id === bodyId && field === 'semiMajorAxisAU') {
        p.semiMajorAxisAU = value;
      }
      for (const m of p.moons) {
        if (m.id === bodyId && field === 'semiMajorAxisKm') {
          m.semiMajorAxisKm = value;
        }
      }
    }
    onApplyFix(cloned);
  };

  return (
    <>
      <button
        type="button"
        className={`stability-btn ${statusClass}`}
        onClick={() => setOpen(true)}
        data-testid="stability-badge"
      >
        {report.errorCount > 0 ? (
          <>
            <ShieldAlert size={14} />
            {report.errorCount} Instability {report.errorCount === 1 ? 'Error' : 'Errors'}
          </>
        ) : report.warningCount > 0 ? (
          <>
            <AlertTriangle size={14} />
            Stable ({report.warningCount} {report.warningCount === 1 ? 'note' : 'notes'})
          </>
        ) : (
          <>
            <CheckCircle2 size={14} />
            Stable • {report.resonances.length} Resonances
          </>
        )}
      </button>

      {open && (
        <div className="modal-backdrop" onClick={() => setOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} data-testid="stability-modal">
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Orbit size={16} color="#38bdf8" />
                <strong>Orbital Stability &amp; Resonance Report</strong>
              </div>
              <button type="button" className="btn icon-only" onClick={() => setOpen(false)}>
                <X size={14} />
              </button>
            </div>
            <div className="modal-body">
              <div style={{ display: 'flex', gap: 12, fontSize: 12, color: 'var(--text-1)' }}>
                <span>
                  Errors: <strong style={{ color: report.errorCount ? 'var(--rose)' : 'var(--emerald)' }}>{report.errorCount}</strong>
                </span>
                <span>
                  Warnings: <strong style={{ color: report.warningCount ? 'var(--amber)' : 'var(--text-0)' }}>{report.warningCount}</strong>
                </span>
                <span>
                  Resonances: <strong style={{ color: 'var(--accent)' }}>{report.resonances.length}</strong>
                </span>
              </div>

              {report.resonances.length > 0 && (
                <div>
                  <div className="sidebar-title" style={{ marginBottom: 6 }}>
                    Active Mean-Motion Resonances
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {report.resonances.map((r, i) => (
                      <span
                        key={`${r.innerId}-${r.outerId}-${i}`}
                        className="system-title-pill"
                        style={{ borderColor: 'rgba(56, 189, 248, 0.35)' }}
                      >
                        <strong style={{ color: '#7dd3fc' }}>{r.ratioLabel}</strong>
                        {r.innerName} ↔ {r.outerName}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <div className="sidebar-title" style={{ marginBottom: 6 }}>
                  Dynamical Checks
                </div>
                {report.issues.length === 0 ? (
                  <div className="issue-card">
                    All planetary and moon orbits clear Roche limits, Hill boundaries, and mutual Hill spacing cleanly.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {report.issues.map((issue, idx) => (
                      <div key={idx} className={`issue-card ${issue.severity}`}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                          <strong style={{ fontSize: 11, textTransform: 'uppercase' }}>
                            {issue.code.replace(/_/g, ' ')}
                          </strong>
                          <span className="mono" style={{ fontSize: 10, color: 'var(--text-2)' }}>
                            {issue.severity}
                          </span>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-1)' }}>{issue.message}</div>
                        {issue.suggestedValue && (
                          <div>
                            <button
                              type="button"
                              className="btn sm primary"
                              onClick={() => applySuggestedFix(issue)}
                            >
                              <Wrench size={12} />
                              Auto-fix ({issue.suggestedValue.field} = {issue.suggestedValue.value.toLocaleString()})
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
