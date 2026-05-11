import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";

// Shared activity-period context. Mirrors the web app's dashboard
// period selector so every screen reads the same window.
export type ActivityPeriod = "day" | "week" | "month" | "custom";

export type CustomRange = { from: string; to: string };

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

export function useTimePeriod(): TimePeriodContextValue {
  return useTimePeriodContext();
}

export function useActivityPeriod(): ActivityPeriod {
  return useTimePeriodContext().period;
}

// Sales dashboard accepts period + optional custom start/end window.
export function useSalesDashboardParams(): {
  period: "day" | "week" | "month";
  start?: string;
  end?: string;
} {
  const { period, customRange } = useTimePeriodContext();
  if (period === "custom" && customRange) {
    return {
      period: "day",
      start: new Date(customRange.from + "T00:00:00").toISOString(),
      end: new Date(
        new Date(customRange.to + "T00:00:00").getTime() + 24 * 60 * 60 * 1000,
      ).toISOString(),
    };
  }
  return { period: period === "custom" ? "day" : period };
}

// Activity dashboard / calls accept the same period+start+end shape as sales —
// the URL builder forwards any extra fields verbatim. Use this for both the
// activity dashboard and the calls drilldown so custom ranges stay in sync.
export function useActivityDashboardParams(): {
  period: "day" | "week" | "month";
  start?: string;
  end?: string;
} {
  return useSalesDashboardParams();
}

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
