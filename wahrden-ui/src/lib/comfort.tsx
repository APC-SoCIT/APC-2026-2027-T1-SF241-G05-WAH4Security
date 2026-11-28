import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

/** Display and comfort settings (Core, every WAH system offers them). Remembered per user on this device. */
export interface Comfort {
  textSize: 'default' | 'large' | 'largest';
  font: 'standard' | 'easier' | 'dyslexia';
  contrast: 'standard' | 'high';
  density: 'roomy' | 'compact';
  scrollbars: 'always' | 'automatic';
}

export const DEFAULT_COMFORT: Comfort = { textSize: 'default', font: 'standard', contrast: 'standard', density: 'roomy', scrollbars: 'always' };
const KEY = 'wahrden.comfort.v1';

function load(): Comfort {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return DEFAULT_COMFORT;
    return { ...DEFAULT_COMFORT, ...(JSON.parse(raw) as Partial<Comfort>) };
  } catch {
    return DEFAULT_COMFORT;
  }
}

interface ComfortContextValue {
  comfort: Comfort;
  setComfort: (patch: Partial<Comfort>) => void;
  reset: () => void;
}

const ComfortContext = createContext<ComfortContextValue | null>(null);

export function ComfortProvider({ children }: { children: ReactNode }) {
  const [comfort, setState] = useState<Comfort>(load);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.textSize = comfort.textSize;
    root.dataset.font = comfort.font;
    root.dataset.contrast = comfort.contrast;
    root.dataset.density = comfort.density;
    root.dataset.scrollbars = comfort.scrollbars;
    try {
      window.localStorage.setItem(KEY, JSON.stringify(comfort));
    } catch {
      /* storage can be blocked; settings then last for this visit only */
    }
  }, [comfort]);

  const setComfort = useCallback((patch: Partial<Comfort>) => setState((c) => ({ ...c, ...patch })), []);
  const reset = useCallback(() => setState(DEFAULT_COMFORT), []);
  const value = useMemo(() => ({ comfort, setComfort, reset }), [comfort, setComfort, reset]);
  return <ComfortContext.Provider value={value}>{children}</ComfortContext.Provider>;
}

export function useComfort(): ComfortContextValue {
  const ctx = useContext(ComfortContext);
  if (!ctx) throw new Error('useComfort must be used inside ComfortProvider');
  return ctx;
}
