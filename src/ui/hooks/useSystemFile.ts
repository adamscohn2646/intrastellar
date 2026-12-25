import { useCallback, useEffect, useState } from 'react';
import { buildHeliosCrownPreset } from '../../engine/presets.js';
import type { SystemConfig } from '../../engine/types.js';

const LOCAL_STORAGE_KEY = 'intrastellar:system:v1';

function loadFromBrowserStorage(): SystemConfig | null {
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SystemConfig;
    if (parsed && parsed.star && Array.isArray(parsed.planets)) {
      return parsed;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function saveToBrowserStorage(sys: SystemConfig): void {
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(sys));
  } catch {
    // Ignore quota/private-mode storage errors
  }
}

export interface UseSystemFileResult {
  system: SystemConfig;
  loading: boolean;
  syncStatus: 'live' | 'saving' | 'browser' | 'error';
  lastSyncedAt: number | null;
  errorMessage: string | null;
  updateSystem: (next: SystemConfig) => Promise<void>;
}

export function useSystemFile(): UseSystemFileResult {
  const [system, setSystem] = useState<SystemConfig>(() => buildHeliosCrownPreset());
  const [loading, setLoading] = useState(true);
  const [syncStatus, setSyncStatus] = useState<'live' | 'saving' | 'browser' | 'error'>('live');
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/system')
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const contentType = res.headers.get('content-type') ?? '';
        if (!contentType.includes('application/json')) {
          throw new Error('Static host (no /api/system backend)');
        }
        return (await res.json()) as SystemConfig;
      })
      .then((data) => {
        if (!active) return;
        setSystem(data);
        setSyncStatus('live');
        setLastSyncedAt(Date.now());
        setErrorMessage(null);
      })
      .catch(() => {
        if (!active) return;
        // Static hosting mode (e.g. GitHub Pages): load saved browser world if present
        const saved = loadFromBrowserStorage();
        if (saved) setSystem(saved);
        setSyncStatus('browser');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    if (import.meta.hot) {
      const onUpdate = (payload: { system: SystemConfig; updatedAt: number }) => {
        setSystem(payload.system);
        setSyncStatus('live');
        setLastSyncedAt(payload.updatedAt);
        setErrorMessage(null);
      };
      const onErr = (payload: { message: string }) => {
        setSyncStatus('error');
        setErrorMessage(payload.message);
      };
      import.meta.hot.on('intrastellar:system-updated', onUpdate);
      import.meta.hot.on('intrastellar:system-error', onErr);
      return () => {
        active = false;
        import.meta.hot?.off('intrastellar:system-updated', onUpdate);
        import.meta.hot?.off('intrastellar:system-error', onErr);
      };
    }

    return () => {
      active = false;
    };
  }, []);

  const updateSystem = useCallback(async (next: SystemConfig) => {
    setSystem(next);
    if (syncStatus === 'browser') {
      saveToBrowserStorage(next);
      setLastSyncedAt(Date.now());
      return;
    }

    setSyncStatus('saving');
    try {
      const res = await fetch('/api/system', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      });
      if (!res.ok) throw new Error(`Save failed (${res.status})`);
      setSyncStatus('live');
      setLastSyncedAt(Date.now());
      setErrorMessage(null);
    } catch {
      saveToBrowserStorage(next);
      setSyncStatus('browser');
      setLastSyncedAt(Date.now());
    }
  }, [syncStatus]);

  return {
    system,
    loading,
    syncStatus,
    lastSyncedAt,
    errorMessage,
    updateSystem,
  };
}
