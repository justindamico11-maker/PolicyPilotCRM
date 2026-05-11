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
  bg: string;
  fg: string;
  bar: string;
};

export const CATEGORY_STYLES: Record<CategoryKey, CategoryStyle> = {
  no_show:         { label: "No show",          bg: "#8B5CF61F", fg: "#A78BFA", bar: "#8B5CF6" },
  unsold_followup: { label: "Unsold follow-up", bg: "#F472B61F", fg: "#F472B6", bar: "#EC4899" },
  sold:            { label: "Sold",             bg: "#FACC151F", fg: "#FACC15", bar: "#EAB308" },
  not_interested:  { label: "Not interested",   bg: "#F973161F", fg: "#FB923C", bar: "#F97316" },
  unsold:          { label: "Unsold",           bg: "#EF44441F", fg: "#F87171", bar: "#EF4444" },
  business:        { label: "Business meeting", bg: "#3B82F61F", fg: "#60A5FA", bar: "#3B82F6" },
  personal:        { label: "Personal time",    bg: "#64748B1F", fg: "#94A3B8", bar: "#64748B" },
  client:          { label: "Client",           bg: "#0EA5E91F", fg: "#38BDF8", bar: "#0EA5E9" },
  task:            { label: "Task",             bg: "#F59E0B1F", fg: "#FBBF24", bar: "#F59E0B" },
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

export type CalendarView = "month" | "week" | "day" | "agenda";

export function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}
export function startOfWeek(d: Date): Date {
  const x = startOfDay(d);
  x.setDate(x.getDate() - x.getDay());
  return x;
}
export function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}
export function addMonths(d: Date, n: number): Date {
  const x = new Date(d);
  x.setMonth(x.getMonth() + n);
  return x;
}
export function startOfMonth(d: Date): Date {
  const x = startOfDay(d);
  x.setDate(1);
  return x;
}
export function endOfMonth(d: Date): Date {
  const x = startOfMonth(d);
  x.setMonth(x.getMonth() + 1);
  x.setDate(0);
  x.setHours(23, 59, 59, 999);
  return x;
}
export function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}
export function isSameMonth(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
}
export function isToday(d: Date): boolean {
  return isSameDay(d, new Date());
}
export function dayKey(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function formatTime(d: Date): string {
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
export function formatDayLong(d: Date): string {
  return d.toLocaleDateString([], {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}
export function formatDayShort(d: Date): string {
  return d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
}
export function formatMonthYear(d: Date): string {
  return d.toLocaleDateString([], { month: "long", year: "numeric" });
}
