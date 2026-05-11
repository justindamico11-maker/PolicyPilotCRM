import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";

/**
 * Shared "outreach activity period" context — mirrors the web app's
 * dashboard period selector so the header, dashboard KPIs, and any
 * drilldown screens stay locked to the same selected window.
 *
 * Wraps the app in a Provider so every consumer (header, dashboard,
 * messages, calendar) reads from the same source of truth. Supports
 * Day, Week, Month, and a Custom date range (ISO YYYY-MM-DD).
 */
export type ActivityPeriod = "day" | "week" | "month" | "custom";

export type CustomRange = {
  /** Inclusive start date as ISO YYYY-MM-DD. */
  from: string;
  /** Inclusive end date as ISO YYYY-MM-DD. */
  to: string;
};

interface TimePeriodContextValue {
  period: ActivityPeriod;
  customRange: CustomRange | null;
  setPeriod: (p: ActivityPeriod) => void;
  setCustomRange: (r: CustomRange | null) => void;
}

export const PERIOD_LABEL: Record<ActivityPeriod, string> = {
  day: "Today",
  week: "This Week",
  month: "This Month",
  custom: "Custom",
};

const TimePeriodContext = createContext<TimePeriodContextValue | null>(null);

export function TimePeriodProvider({ children }: { children: React.ReactNode }) {
  const [period, setPeriodState] = useState<ActivityPeriod>("day");
  const [customRange, setCustomRangeState] = useState<CustomRange | null>(null);

  const setPeriod = useCallback((p: ActivityPeriod) => {
    setPeriodState(p);
    // When leaving custom, clear the range so stale dates don't linger.
    if (p !== "custom") setCustomRangeState(null);
  }, []);

  const setCustomRange = useCallback((r: CustomRange | null) => {
    setCustomRangeState(r);
    if (r) setPeriodState("custom");
  }, []);

  const value = useMemo<TimePeriodContextValue>(
    () => ({ period, customRange, setPeriod, setCustomRange }),
    [period, customRange, setPeriod, setCustomRange],
  );

  return (
    <TimePeriodContext.Provider value={value}>
      {children}
    </TimePeriodContext.Provider>
  );
}

function useTimePeriodContext(): TimePeriodContextValue {
  const ctx = useContext(TimePeriodContext);
  if (!ctx) {
    throw new Error("useTimePeriod must be used inside <TimePeriodProvider>");
  }
  return ctx;
}

/** Full context (period + custom range + setters). */
export function useTimePeriod(): TimePeriodContextValue {
  return useTimePeriodContext();
}

/** Back-compat: just the active period value. */
export function useActivityPeriod(): ActivityPeriod {
  return useTimePeriodContext().period;
}

/**
 * Format a custom range for display (e.g. "Jan 5 – Jan 12").
 */
export function formatCustomRange(r: CustomRange): string {
  try {
    const fmt = (iso: string) => {
      const d = new Date(iso + "T00:00:00");
      return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    };
    return `${fmt(r.from)} – ${fmt(r.to)}`;
  } catch {
    return `${r.from} – ${r.to}`;
  }
}
