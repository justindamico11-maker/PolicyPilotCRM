import { useSyncExternalStore } from "react";
import { startOfDay } from "date-fns";
import type { AppointmentReminder } from "@workspace/api-client-react";

export type CategoryKey =
  | "no_show"
  | "unsold_followup"
  | "sold"
  | "not_interested"
  | "unsold"
  | "business"
  | "personal"
  | "client"
  | "task";

export type CategoryStyle = {
  label: string;
  chip: string;
  badge: string;
  swatch: string;
};

export const CATEGORY_STYLES: Record<CategoryKey, CategoryStyle> = {
  no_show:         { label: "No show",          chip: "bg-purple-200 text-purple-900 border-purple-500 dark:bg-purple-950/60 dark:text-purple-200", badge: "bg-purple-100 text-purple-800 dark:bg-purple-950/40 dark:text-purple-300", swatch: "bg-purple-500" },
  unsold_followup: { label: "Unsold follow-up", chip: "bg-pink-200 text-pink-900 border-pink-500 dark:bg-pink-950/60 dark:text-pink-200",          badge: "bg-pink-100 text-pink-800 dark:bg-pink-950/40 dark:text-pink-300",         swatch: "bg-pink-400" },
  sold:            { label: "Sold",             chip: "bg-yellow-200 text-yellow-900 border-yellow-500 dark:bg-yellow-950/60 dark:text-yellow-200", badge: "bg-yellow-100 text-yellow-800 dark:bg-yellow-950/40 dark:text-yellow-300", swatch: "bg-yellow-400" },
  not_interested:  { label: "Not interested",   chip: "bg-orange-200 text-orange-900 border-orange-500 dark:bg-orange-950/60 dark:text-orange-200", badge: "bg-orange-100 text-orange-800 dark:bg-orange-950/40 dark:text-orange-300", swatch: "bg-orange-500" },
  unsold:          { label: "Unsold",           chip: "bg-red-200 text-red-900 border-red-500 dark:bg-red-950/60 dark:text-red-200",                badge: "bg-red-100 text-red-800 dark:bg-red-950/40 dark:text-red-300",            swatch: "bg-red-500" },
  business:        { label: "Business meeting", chip: "bg-blue-200 text-blue-900 border-blue-500 dark:bg-blue-950/60 dark:text-blue-200",          badge: "bg-blue-100 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300",        swatch: "bg-blue-500" },
  personal:        { label: "Personal time",    chip: "bg-slate-300 text-slate-900 border-slate-500 dark:bg-slate-800 dark:text-slate-200",        badge: "bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-300",       swatch: "bg-slate-500" },
  client:          { label: "Client",           chip: "bg-primary text-primary-foreground border-primary",                                          badge: "bg-sky-100 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300",             swatch: "bg-primary" },
  task:            { label: "Task",             chip: "bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200 border-amber-500",     badge: "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300",    swatch: "bg-amber-400" },
};

export const isTask = (a: Pick<AppointmentReminder, "leadId">) => !a.leadId;

export const categorize = (
  a: Pick<AppointmentReminder, "leadId" | "leadName" | "notes">,
): CategoryKey => {
  const hay = `${a.leadName ?? ""} ${a.notes ?? ""}`.toLowerCase();
  if (/\bno[\s-]?show\b/.test(hay)) return "no_show";
  if (/\bunsold\b.*\b(follow[\s-]?up|f\/u|fu)\b/.test(hay)) return "unsold_followup";
  if (/\bnot[\s-]?interested\b/.test(hay)) return "not_interested";
  if (/\bsold\b/.test(hay)) return "sold";
  if (/\bunsold\b/.test(hay)) return "unsold";
  if (/\bpersonal\b|\bbreak\b|\blunch\b|\bpto\b|\boff\b/.test(hay)) return "personal";
  if (/\bmeeting\b|\bhuddle\b|\btraining\b|\bbusiness\b|\bteam\b|\bdial(ing)?\b/.test(hay)) return "business";
  return isTask(a) ? "task" : "client";
};

// ─── Shared "selected day" store ──────────────────────────────────
// The calendar page and the sidebar both need to know which day the
// user is currently focused on. We back this with a tiny module-level
// store + useSyncExternalStore so both surfaces stay in lock-step
// without needing context plumbing.
let selectedDayValue: string = startOfDay(new Date()).toISOString();
const subs = new Set<() => void>();
const subscribe = (cb: () => void) => {
  subs.add(cb);
  return () => { subs.delete(cb); };
};
const getSnapshot = () => selectedDayValue;

export function setSelectedDay(d: Date) {
  const v = startOfDay(d).toISOString();
  if (v === selectedDayValue) return;
  selectedDayValue = v;
  subs.forEach((cb) => cb());
}

export function useSelectedDay(): Date {
  const iso = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return new Date(iso);
}

// ─── Shared "outreach activity period" store ──────────────────────
// The dashboard's Outreach Activity dropdown (day / week / month)
// also drives the "tasks" count in the sidebar's Total leads tile,
// so both surfaces share one source of truth.
export type ActivityPeriod = "day" | "week" | "month";
let periodValue: ActivityPeriod = "day";
const periodSubs = new Set<() => void>();
const subscribePeriod = (cb: () => void) => {
  periodSubs.add(cb);
  return () => { periodSubs.delete(cb); };
};
const getPeriodSnapshot = () => periodValue;

export function setActivityPeriod(p: ActivityPeriod) {
  if (p === periodValue) return;
  periodValue = p;
  periodSubs.forEach((cb) => cb());
}

export function useActivityPeriod(): ActivityPeriod {
  return useSyncExternalStore(subscribePeriod, getPeriodSnapshot, getPeriodSnapshot);
}
