import { useSyncExternalStore } from "react";

/**
 * Shared "outreach activity period" store — mirrors the web app's
 * `artifacts/web/src/lib/calendar-shared.ts` so dashboard, header,
 * and any drilldown screens stay locked to the same selected window.
 *
 * Module-level state + useSyncExternalStore keeps it framework-light
 * and avoids context plumbing through every screen.
 */
export type ActivityPeriod = "day" | "week" | "month";

let periodValue: ActivityPeriod = "day";
const periodSubs = new Set<() => void>();

const subscribePeriod = (cb: () => void) => {
  periodSubs.add(cb);
  return () => {
    periodSubs.delete(cb);
  };
};
const getPeriodSnapshot = () => periodValue;

export function setActivityPeriod(p: ActivityPeriod): void {
  if (p === periodValue) return;
  periodValue = p;
  periodSubs.forEach((cb) => cb());
}

export function useActivityPeriod(): ActivityPeriod {
  return useSyncExternalStore(subscribePeriod, getPeriodSnapshot, getPeriodSnapshot);
}

export const PERIOD_LABEL: Record<ActivityPeriod, string> = {
  day: "Today",
  week: "This Week",
  month: "This Month",
};
