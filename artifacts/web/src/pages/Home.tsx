import { useState, useMemo, useEffect, createContext, useContext, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Logo from "@/components/Logo";
import {
  TrendingUp,
  TrendingDown,
  DollarSign,
  Eye,
  Activity as ActivityIcon,
  PhoneIncoming,
  PhoneOutgoing,
  MessageCircle,
  Tag,
  Trophy,
  CalendarDays,
  ChevronRight,
  ChevronLeft,
  Pencil,
  Check,
  X,
  Users,
  PhoneCall,
  Voicemail,
  PhoneMissed,
  PhoneOff,
  MessageSquare,
  CalendarCheck,
  Banknote,
} from "lucide-react";
import {
  useGetSalesDashboard,
  getGetSalesDashboardQueryKey,
  useGetActivityDashboard,
  getGetActivityDashboardQueryKey,
  useGetRecentActivity,
  getGetRecentActivityQueryKey,
  useSetLeadSpend,
  useGetLeadSpend,
  getGetLeadSpendQueryKey,
} from "@workspace/api-client-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { useActivityPeriod, setActivityPeriod } from "@/lib/calendar-shared";
import {
  getRecentlyViewed,
  subscribeRecentlyViewed,
  type RecentlyViewedLead,
} from "@/lib/recently-viewed";
import {
  fetchMyProfile,
  updateCommission,
  type UserProfile,
} from "@/lib/api-users";

type Period = "day" | "week" | "month";

const PERIOD_LABEL: Record<Period, string> = {
  day: "Today",
  week: "This Week",
  month: "This Month",
};

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const SHORT_MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

function fmtMoney(n: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: n % 1 === 0 ? 0 : 2,
  }).format(n);
}

/**
 * Renders a dollar amount. Both the "$" sign and the digits inherit
 * whatever text color the surrounding parent is using, so each tile's
 * category color carries through the entire amount.
 */
function Money({ n }: { n: number }) {
  return <>{fmtMoney(n)}</>;
}

/**
 * Per the agent's preference: numbers and dollar amounts on the
 * dashboard render white by default, and only switch into their
 * category color (blue, emerald, rose, red, etc.) once the value
 * goes beyond zero. Keeps the dashboard visually calm at the start
 * of a fresh period instead of glowing with a bunch of "$0"s.
 */
function numCls(n: number, color: string): string {
  return n !== 0 ? color : "text-white";
}

/**
 * Monday-00:00 of the ISO week containing `d`. Mirrors the server's
 * `weekStartOf` so the lead-spend editor and the API agree on which
 * week a date belongs to (no off-by-one Sunday vs Monday surprises).
 */
function weekStartOf(d: Date): Date {
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = start.getDay();
  const offset = day === 0 ? 6 : day - 1;
  start.setDate(start.getDate() - offset);
  return start;
}

/**
 * Render a Mon–Sun range like "Mar 17 – Mar 23" for a given week
 * start. Crosses month boundaries cleanly ("Mar 31 – Apr 6").
 */
function fmtWeekRange(weekStart: Date): string {
  const end = new Date(weekStart);
  end.setDate(end.getDate() + 6);
  const a = `${SHORT_MONTHS[weekStart.getMonth()]} ${weekStart.getDate()}`;
  const b = weekStart.getMonth() === end.getMonth()
    ? String(end.getDate())
    : `${SHORT_MONTHS[end.getMonth()]} ${end.getDate()}`;
  return `${a} – ${b}`;
}

/** Returns the [start, end) window for a given calendar month. */
function monthWindow(year: number, monthIndex: number): { start: Date; end: Date } {
  const start = new Date(year, monthIndex, 1, 0, 0, 0, 0);
  const end = new Date(year, monthIndex + 1, 1, 0, 0, 0, 0);
  return { start, end };
}

/** Returns the [start, end) window for a single calendar day. */
function dayWindow(year: number, monthIndex: number, day: number): { start: Date; end: Date } {
  const start = new Date(year, monthIndex, day, 0, 0, 0, 0);
  const end = new Date(year, monthIndex, day + 1, 0, 0, 0, 0);
  return { start, end };
}

export default function HomePage() {
  const { toast } = useToast();
  const qc = useQueryClient();

  // Two viewing modes:
  //   - "live"   → period dropdown picks the bucket (today/week/month)
  //                and the API auto-extends to "now".
  //   - "month"  → user scrolled back via the calendar; we send an
  //                explicit [start, end) window for that calendar month.
  // Period is sourced from the shared activity store so this single
  // top-of-page dropdown drives BOTH the sales tiles and the Outreach
  // Activity / sidebar task count below — one knob, one window.
  const period = useActivityPeriod();
  const setPeriod = (p: Period) => setActivityPeriod(p);
  // pickedMonth carries either:
  //  - just year+month → whole-month window
  //  - + day → single-day window
  //  - + day + endYear/endMonth/endDay → multi-day range window (end
  //    inclusive in display, exclusive in query)
  // Same window machinery, just narrower / wider as needed.
  const [pickedMonth, setPickedMonth] = useState<{
    year: number;
    month: number;
    day?: number;
    endYear?: number;
    endMonth?: number;
    endDay?: number;
  } | null>(null);

  // Build the actual API query input based on the active mode.
  const queryInput: { period: Period; start?: string; end?: string } = useMemo(() => {
    if (pickedMonth) {
      // Range — start day through end day (inclusive). Use [start, end+1day).
      if (pickedMonth.day != null && pickedMonth.endDay != null) {
        const start = new Date(pickedMonth.year, pickedMonth.month, pickedMonth.day, 0, 0, 0, 0);
        const end = new Date(
          pickedMonth.endYear ?? pickedMonth.year,
          pickedMonth.endMonth ?? pickedMonth.month,
          pickedMonth.endDay + 1,
          0, 0, 0, 0,
        );
        return { period: "day", start: start.toISOString(), end: end.toISOString() };
      }
      if (pickedMonth.day != null) {
        const { start, end } = dayWindow(pickedMonth.year, pickedMonth.month, pickedMonth.day);
        return { period: "day", start: start.toISOString(), end: end.toISOString() };
      }
      const { start, end } = monthWindow(pickedMonth.year, pickedMonth.month);
      return { period: "month", start: start.toISOString(), end: end.toISOString() };
    }
    return { period };
  }, [pickedMonth, period]);

  const { data: dashboard, isLoading } = useGetSalesDashboard(queryInput, {
    query: {
      queryKey: getGetSalesDashboardQueryKey(queryInput),
      // Only auto-refresh in live mode — historical months never change
      // so polling them just wastes requests.
      refetchInterval: pickedMonth ? false : 60_000,
    },
  });

  const { data: activity } = useGetActivityDashboard(queryInput, {
    query: {
      queryKey: getGetActivityDashboardQueryKey(queryInput),
      refetchInterval: pickedMonth ? false : 60_000,
    },
  });

  // Cross-lead activity feed for the dashboard's "Recent Activity"
  // card — newest 10 events across the agent's whole book. Polled at
  // the same cadence as the other live tiles so it stays current.
  const recentActivityParams = useMemo(() => ({ limit: 10 }), []);
  const { data: recentActivityData } = useGetRecentActivity(recentActivityParams, {
    query: {
      queryKey: getGetRecentActivityQueryKey(recentActivityParams),
      refetchInterval: 60_000,
    },
  });
  const recentActivity = recentActivityData?.items ?? [];

  // Recently-viewed leads come from localStorage (per-device). Subscribe
  // so opening a profile in another tab updates the dashboard live.
  const [recentlyViewed, setRecentlyViewed] = useState<RecentlyViewedLead[]>(
    () => getRecentlyViewed(),
  );
  useEffect(() => {
    setRecentlyViewed(getRecentlyViewed());
    return subscribeRecentlyViewed(() => setRecentlyViewed(getRecentlyViewed()));
  }, []);

  const { data: profile } = useQuery<UserProfile>({
    queryKey: ["me"],
    queryFn: fetchMyProfile,
    staleTime: 30_000,
  });

  const [editingPct, setEditingPct] = useState(false);
  const [pctDraft, setPctDraft] = useState("0");
  const [savingPct, setSavingPct] = useState(false);

  const [, navigate] = useLocation();

  // Open the dedicated breakdown page for the clicked tile. We carry
  // the active period (and the picked month, if the user scrolled
  // back through history) on the query string so the breakdown page
  // renders the exact same window the dashboard is showing.
  type SalesTileKey = "sold" | "cancelled" | "net" | "yourCut";
  const goToSalesBreakdown = (tile: SalesTileKey) => {
    const sp = new URLSearchParams();
    sp.set("period", period);
    if (pickedMonth) {
      const mm = String(pickedMonth.month + 1).padStart(2, "0");
      sp.set("ym", `${pickedMonth.year}-${mm}`);
      if (pickedMonth.day != null) {
        const dd = String(pickedMonth.day).padStart(2, "0");
        sp.set("ymd", `${pickedMonth.year}-${mm}-${dd}`);
      }
      if (pickedMonth.endDay != null) {
        const ey = pickedMonth.endYear ?? pickedMonth.year;
        const em = pickedMonth.endMonth ?? pickedMonth.month;
        const emm = String(em + 1).padStart(2, "0");
        const edd = String(pickedMonth.endDay).padStart(2, "0");
        sp.set("ymd2", `${ey}-${emm}-${edd}`);
      }
    }
    navigate(`/sales/${tile}?${sp.toString()}`);
  };

  useEffect(() => {
    if (profile && !editingPct) {
      setPctDraft(String(profile.commissionPercent ?? 0));
    }
  }, [profile, editingPct]);

  const savePct = async () => {
    const n = Number(pctDraft);
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      toast({ title: "Enter a number between 0 and 100", variant: "destructive" });
      return;
    }
    setSavingPct(true);
    try {
      await updateCommission(n);
      qc.invalidateQueries({ queryKey: ["me"] });
      qc.invalidateQueries({ queryKey: ["/api/dashboard/sales"] });
      setEditingPct(false);
      toast({ title: `Commission set to ${n}%` });
    } catch {
      toast({ title: "Failed to save commission", variant: "destructive" });
    } finally {
      setSavingPct(false);
    }
  };

  const summary = useMemo(() => {
    const soldCount = dashboard?.soldCount ?? 0;
    const cancelledCount = dashboard?.cancelledCount ?? 0;
    const soldPremium = dashboard?.soldPremium ?? 0;
    const leadsContacted = activity?.leadsContacted ?? 0;
    const appointmentsSet = activity?.calls?.appointmentSet ?? 0;
    const totalCalls = activity?.calls?.total ?? 0;
    return {
      soldCount,
      cancelledCount,
      soldPremium,
      cancelledPremium: dashboard?.cancelledPremium ?? 0,
      netPremium: dashboard?.netPremium ?? 0,
      commissionPercent: dashboard?.commissionPercent ?? 0,
      yourCut: dashboard?.yourCut ?? 0,
      recentSold: dashboard?.recentSold ?? [],
      overrideEarned: dashboard?.overrideEarned ?? 0,
      overrideSold: dashboard?.overrideSold ?? 0,
      overrideCancelled: dashboard?.overrideCancelled ?? 0,
      overridesByTeammate: dashboard?.overridesByTeammate ?? [],
      leadsContacted,
      appointmentsSet,
      totalCalls,
      /** soldCount / appointmentsSet as a percentage, or null when no appointments yet. */
      closeRate: appointmentsSet > 0 ? (soldCount / appointmentsSet) * 100 : null,
      /** appointmentsSet / totalCalls as a percentage, or null when no calls yet. */
      apptSetRate: totalCalls > 0 ? (appointmentsSet / totalCalls) * 100 : null,
      /** Average annual premium per sold policy, or null when no sales yet. */
      avgPremium: soldCount > 0 ? soldPremium / soldCount : null,
    };
  }, [dashboard, activity]);

  // Only show the team-overrides section once the user is actually
  // earning overrides (they own a team with paid-in members) — keeps
  // the dashboard quiet for solo agents and team members.
  const hasOverrides =
    summary.overrideEarned !== 0 || summary.overridesByTeammate.length > 0;

  // The label that appears in the tile sub-text and the recent-list
  // header. In live mode it tracks the dropdown; in month mode it
  // shows e.g. "April 2025" so the agent always knows what they're
  // looking at.
  const windowLabel = pickedMonth
    ? pickedMonth.endDay != null
      ? (() => {
          // Multi-day range — compact format. Same month: "Apr 10–15, 2025".
          // Cross month: "Apr 28 – May 3, 2025". Cross year: full both ends.
          const sM = pickedMonth.month;
          const sD = pickedMonth.day!;
          const sY = pickedMonth.year;
          const eM = pickedMonth.endMonth ?? sM;
          const eD = pickedMonth.endDay;
          const eY = pickedMonth.endYear ?? sY;
          if (sY !== eY) {
            return `${SHORT_MONTHS[sM]} ${sD}, ${sY} – ${SHORT_MONTHS[eM]} ${eD}, ${eY}`;
          }
          if (sM !== eM) {
            return `${SHORT_MONTHS[sM]} ${sD} – ${SHORT_MONTHS[eM]} ${eD}, ${sY}`;
          }
          return `${SHORT_MONTHS[sM]} ${sD}–${eD}, ${sY}`;
        })()
      : pickedMonth.day != null
        ? `${MONTH_NAMES[pickedMonth.month]} ${pickedMonth.day}, ${pickedMonth.year}`
        : `${MONTH_NAMES[pickedMonth.month]} ${pickedMonth.year}`
    : PERIOD_LABEL[period];
  const windowSubLabel = pickedMonth
    ? windowLabel.toLowerCase()
    : PERIOD_LABEL[period].toLowerCase();

  // Step the picked window by ±1 — slide the whole range by one day
  // when a range is picked, by one day when a single day is picked,
  // by one month otherwise. Lets the agent flip through history
  // without re-opening the calendar.
  const stepMonth = (delta: number) => {
    if (pickedMonth?.endDay != null && pickedMonth.day != null) {
      const s = new Date(pickedMonth.year, pickedMonth.month, pickedMonth.day + delta);
      const e = new Date(
        pickedMonth.endYear ?? pickedMonth.year,
        pickedMonth.endMonth ?? pickedMonth.month,
        pickedMonth.endDay + delta,
      );
      setPickedMonth({
        year: s.getFullYear(), month: s.getMonth(), day: s.getDate(),
        endYear: e.getFullYear(), endMonth: e.getMonth(), endDay: e.getDate(),
      });
      return;
    }
    if (pickedMonth?.day != null) {
      const base = new Date(pickedMonth.year, pickedMonth.month, pickedMonth.day + delta);
      setPickedMonth({ year: base.getFullYear(), month: base.getMonth(), day: base.getDate() });
      return;
    }
    const base = pickedMonth
      ? new Date(pickedMonth.year, pickedMonth.month + delta, 1)
      : new Date(new Date().getFullYear(), new Date().getMonth() + delta, 1);
    setPickedMonth({ year: base.getFullYear(), month: base.getMonth() });
  };

  return (
    <ActivityProvider>
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Period picker — used to live in its own page header row;
          now passed into the Phone Calls tile so it sits in the
          tile's top-right corner where the appt set rate used to be. */}
      {(() => {
        const periodPicker = (
          <div className="flex items-center gap-2 flex-wrap justify-end">
            {!pickedMonth ? (
              <Select value={period} onValueChange={(v) => setPeriod(v as Period)}>
                <SelectTrigger className="w-40" data-testid="period-select">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="day">Today</SelectItem>
                  <SelectItem value="week">This Week</SelectItem>
                  <SelectItem value="month">This Month</SelectItem>
                </SelectContent>
              </Select>
            ) : (
              <div className="flex items-center gap-1 rounded-md border bg-card">
                <Button size="sm" variant="ghost" className="h-8 w-8 p-0" onClick={() => stepMonth(-1)} aria-label="Previous month" data-testid="prev-month">
                  <ChevronLeft className="w-4 h-4" />
                </Button>
                <span className="text-sm font-medium px-2 min-w-[10ch] text-center" data-testid="active-month">
                  {windowLabel}
                </span>
                <Button
                  size="sm" variant="ghost" className="h-8 w-8 p-0"
                  onClick={() => stepMonth(1)}
                  aria-label={pickedMonth.day != null ? "Next day" : "Next month"}
                  disabled={(() => {
                    // Don't let the agent step into the future — the dashboard
                    // only renders past data so future windows would be empty.
                    // For ranges, check whether the *end* would cross today.
                    if (pickedMonth.endDay != null) {
                      const eY = pickedMonth.endYear ?? pickedMonth.year;
                      const eM = pickedMonth.endMonth ?? pickedMonth.month;
                      const next = new Date(eY, eM, pickedMonth.endDay + 1);
                      const today = new Date();
                      today.setHours(0, 0, 0, 0);
                      return next > today;
                    }
                    if (pickedMonth.day != null) {
                      const next = new Date(pickedMonth.year, pickedMonth.month, pickedMonth.day + 1);
                      const today = new Date();
                      today.setHours(0, 0, 0, 0);
                      return next > today;
                    }
                    const next = new Date(pickedMonth.year, pickedMonth.month + 1, 1);
                    const thisMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
                    return next > thisMonth;
                  })()}
                  data-testid="next-month"
                >
                  <ChevronRight className="w-4 h-4" />
                </Button>
              </div>
            )}
            <MonthPickerPopover
              value={pickedMonth}
              onPick={(start, end) => {
                if (!start) {
                  // Whole-month commit (no day picked).
                  setPickedMonth(end ? { year: end.year, month: end.month } : null);
                  return;
                }
                if (!end) {
                  // Single day (no range).
                  setPickedMonth({ year: start.year, month: start.month, day: start.day });
                  return;
                }
                // Range — start <= end is guaranteed by the popover.
                setPickedMonth({
                  year: start.year, month: start.month, day: start.day,
                  endYear: end.year, endMonth: end.month, endDay: end.day,
                });
              }}
            />
            {pickedMonth && (
              <Button size="sm" variant="outline" onClick={() => setPickedMonth(null)} data-testid="back-to-live">
                Back to live
              </Button>
            )}
          </div>
        );
        return (
          <OutreachCallsCard
            apptSetRate={summary.apptSetRate}
            periodPicker={periodPicker}
          />
        );
      })()}

      {/* Sales tiles — compact KPI row + a big "Earnings" card below
          that mirrors the Lead Spend layout (5xl/6xl headline numbers).
          Every tile is a button that opens a per-tile breakdown dialog
          listing the contributing leads with profile + source info.
          Wrapped together so the vertical dividers in the top + bottom
          rows visually connect with the horizontal divider in between
          (forms a clean + cross at the centre). */}
      <div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-0 divide-y-2 sm:divide-y-0 sm:divide-x-2 divide-violet-500/60">
        <Tile
          label="Policies Delivered"
          sub={null}
          value={String(summary.soldCount)}
          accent="emerald"
          Icon={TrendingUp}
          loading={isLoading}
          testId="tile-sold"
          onClick={() => goToSalesBreakdown("sold")}
          labelClassName={numCls(summary.soldCount, "text-blue-700 dark:text-blue-400")}
          valueClassName={numCls(summary.soldCount, "text-blue-700 dark:text-blue-400")}
          bottomStats={[
            {
              label: "Close rate",
              value: summary.closeRate !== null
                ? `${Math.round(summary.closeRate)}%`
                : "0%",
              n: Math.round(summary.closeRate ?? 0),
            },
            {
              // Cancellations folded into Policies Delivered so they
              // sit on the same baseline as Close rate, at the same
              // size — agents see wins and losses in one place.
              label: "Cancellations",
              value: String(summary.cancelledCount),
              n: summary.cancelledCount,
            },
          ]}
        />
        {/* Annual Premium — uses the same Tile component as Policies
            Delivered so the headers, big numbers, and bottom-stat row
            sit on the exact same baselines side-by-side. */}
        <Tile
          label="Annual Premium"
          sub={null}
          value={isLoading ? "—" : <Money n={summary.netPremium} />}
          accent="indigo"
          Icon={DollarSign}
          loading={false}
          testId="tile-earnings"
          onClick={() => goToSalesBreakdown("net")}
          labelClassName={numCls(summary.netPremium, "text-blue-700 dark:text-blue-400")}
          valueClassName={numCls(summary.netPremium, "text-blue-700 dark:text-blue-400")}
          bottomStats={[
            {
              label: "Avg policy",
              value: <Money n={summary.avgPremium ?? 0} />,
              n: summary.avgPremium ?? 0,
            },
            // Cancelled premium only joins the row when there's
            // actually a cancellation — avoids a noisy −$0 on clean
            // periods.
            ...(summary.cancelledPremium > 0
              ? [{
                  label: "Cancelled",
                  value: <>−<Money n={summary.cancelledPremium} /></>,
                  n: summary.cancelledPremium,
                }]
              : []),
          ]}
        />

      </div>

      {/* Your Cut — its own full-width card below the top row. The
          commission editor lives inline under the headline so the agent
          can tweak their cut without leaving the dashboard. While
          editing, the card-level click-to-open-page is suppressed so
          the inputs behave normally. */}
      <div className="border-t-2 border-violet-500/60 -mt-px">
        <div
          className={cn(
            "bg-card rounded-none p-6 transition-colors",
            !editingPct &&
              "hover:bg-muted/30 cursor-pointer",
          )}
          role={editingPct ? undefined : "button"}
          tabIndex={editingPct ? undefined : 0}
          onClick={() => {
            if (editingPct) return;
            goToSalesBreakdown("yourCut");
          }}
          onKeyDown={(e) => {
            if (editingPct) return;
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              goToSalesBreakdown("yourCut");
            }
          }}
          data-testid="tile-cut"
        >
            <div className="flex items-center justify-between mb-1 gap-2">
              <div className="flex items-center gap-2">
                <Trophy className="w-4 h-4 text-emerald-600 dark:text-emerald-300" />
                <h2 className="text-sm font-semibold text-foreground">
                  Your Commission
                </h2>
              </div>
              {/* Commission rate badge — doubles as the edit affordance.
                  Hover/focus highlights it; click swaps the badge for an
                  inline input + save/cancel right in place. No separate
                  pencil button needed. All handlers stopPropagation so
                  clicks here don't open the breakdown dialog behind. */}
              {editingPct ? (
                <span
                  className="inline-flex items-center gap-1"
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  <div className="relative w-20">
                    <Input
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      value={pctDraft}
                      onChange={(e) => setPctDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") { e.preventDefault(); savePct(); }
                        if (e.key === "Escape") {
                          e.preventDefault();
                          setEditingPct(false);
                          setPctDraft(String(profile?.commissionPercent ?? 0));
                        }
                      }}
                      disabled={savingPct}
                      className="pr-6 h-7 text-sm"
                      data-testid="commission-input"
                      autoFocus
                      onClick={(e) => e.stopPropagation()}
                    />
                    <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground pointer-events-none">
                      %
                    </span>
                  </div>
                  <Button
                    size="icon"
                    className="h-7 w-7"
                    onClick={(e) => { e.stopPropagation(); savePct(); }}
                    disabled={savingPct}
                    data-testid="commission-save"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </Button>
                  <Button
                    size="icon"
                    variant="outline"
                    className="h-7 w-7"
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingPct(false);
                      setPctDraft(String(profile?.commissionPercent ?? 0));
                    }}
                    disabled={savingPct}
                  >
                    <X className="w-3.5 h-3.5" />
                  </Button>
                </span>
              ) : (
                <button
                  type="button"
                  aria-label="Edit commission rate"
                  data-testid="commission-edit"
                  onClick={(e) => { e.stopPropagation(); setEditingPct(true); }}
                  className="inline-flex items-baseline gap-1 px-2 py-1 rounded-md bg-violet-100 text-violet-800 border border-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-500/30 hover:bg-violet-200 hover:border-violet-300 dark:hover:bg-violet-500/25 dark:hover:border-violet-500/60 transition-colors cursor-pointer"
                >
                  <span className="text-base font-bold tabular-nums leading-none">
                    {summary.commissionPercent}%
                  </span>
                  <span className="text-[10px] uppercase tracking-wide font-medium opacity-80">
                    rate
                  </span>
                </button>
              )}
            </div>
            <div
              className={cn(
                "text-5xl md:text-6xl font-bold tabular-nums tracking-tight mt-2",
                numCls(summary.yourCut, "text-emerald-600 dark:text-emerald-300"),
              )}
              data-testid="tile-cut-amount"
            >
              {isLoading ? "—" : <Money n={summary.yourCut} />}
            </div>

        </div>
      </div>
      </div>

      {/* Lead Spend — sits directly below Your Commission, separated
          by the same violet divider used elsewhere on the dashboard so
          income and acquisition cost read as a connected stack. */}
      <div className="border-t-2 border-violet-500/60 -mt-px">
        <LeadSpendCard />
      </div>

      {/* Team overrides — only renders for team owners with at least
          one teammate sale (or cancellation) inside the active window. */}
      {hasOverrides && (
        <div className="bg-card border rounded-xl p-5">
          <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-violet-600 dark:text-violet-300" />
              <h2 className="text-sm font-semibold text-foreground">
                Team Overrides
              </h2>
              <span className="text-xs text-muted-foreground">{windowLabel}</span>
            </div>
            <Link
              href="/team"
              className="text-xs text-primary hover:underline flex items-center gap-1"
            >
              Edit override % <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-5">
            <Tile
              label="Override Earned"
              sub="From teammate sales"
              value={<span className={numCls(summary.overrideEarned, "text-violet-700 dark:text-violet-300")}><Money n={summary.overrideEarned} /></span>}
              accent="violet"
              Icon={Banknote}
              loading={isLoading}
              testId="tile-override-earned"
            />
            <Tile
              label="Override (Sold)"
              sub={`${summary.overridesByTeammate.filter((o) => !o.cancelledAt).length} sales`}
              value={<span className={numCls(summary.overrideSold, "text-emerald-700 dark:text-emerald-300")}><Money n={summary.overrideSold} /></span>}
              accent="emerald"
              Icon={TrendingUp}
              loading={isLoading}
              testId="tile-override-sold"
            />
            <Tile
              label="Override (Clawed Back)"
              sub="From cancellations"
              value={<span className={numCls(summary.overrideCancelled, "text-rose-700 dark:text-rose-300")}><Money n={summary.overrideCancelled} /></span>}
              accent="rose"
              Icon={TrendingDown}
              loading={isLoading}
              testId="tile-override-cancelled"
            />
          </div>

          {summary.overridesByTeammate.length > 0 && (
            <ul className="divide-y" data-testid="overrides-list">
              {summary.overridesByTeammate.map((o, idx) => (
                <li
                  key={`${o.leadId}-${o.teamId}-${idx}`}
                  className="py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">
                      {o.sellerEmail || o.sellerUserId}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      <Money n={o.premium} /> premium · {o.overridePercent}% override
                      {o.cancelledAt ? " · cancelled" : ""}
                    </p>
                  </div>
                  <div className="text-right">
                    <p
                      className={cn(
                        "text-sm font-semibold tabular-nums",
                        o.cancelledAt ? "text-rose-600 dark:text-rose-300 line-through" : "text-violet-700 dark:text-violet-300",
                      )}
                    >
                      <Money n={o.override} />
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {new Date(o.soldAt).toLocaleDateString()}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Bottom row — three quick-glance cards: leads the agent has
          most recently opened, the latest cross-lead activity feed,
          and the recent sold/cancelled list. Stacks on mobile. */}
      <div className="grid gap-4 lg:grid-cols-3">
        {/* Recently viewed leads — sourced from localStorage so each
            device shows the agent's own browse history. */}
        <div className="bg-card rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5" /> Recently Viewed
              </h2>
              <p className="text-xs text-muted-foreground">
                Profiles you opened on this device
              </p>
            </div>
          </div>
          {recentlyViewed.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              Open a lead profile to see it here.
            </div>
          ) : (
            <ul className="divide-y">
              {recentlyViewed.map((entry) => (
                <li key={entry.id} className="py-2.5">
                  <Link
                    href={`/leads/${entry.id}`}
                    className="flex items-center justify-between gap-3 hover:bg-muted/50 -mx-2 px-2 py-1.5 rounded-md"
                  >
                    <span className="font-medium text-sm text-foreground truncate">
                      {entry.name}
                    </span>
                    <span className="text-[10px] text-muted-foreground flex-shrink-0">
                      {new Date(entry.viewedAt).toLocaleString()}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Recent activity — newest cross-lead engagement events
            (calls, texts, status flips). Pulls from the new
            /dashboard/recent-activity endpoint. */}
        <div className="bg-card rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                <ActivityIcon className="w-3.5 h-3.5" /> Recent Activity
              </h2>
              <p className="text-xs text-muted-foreground">
                Latest engagement across your leads
              </p>
            </div>
          </div>
          {recentActivity.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              No activity yet.
            </div>
          ) : (
            <ul className="divide-y">
              {recentActivity.map((entry) => {
                const { icon: ActIcon, label, tone } = (() => {
                  switch (entry.type) {
                    case "call_out":
                      return { icon: PhoneOutgoing, label: "Outbound call", tone: "text-emerald-600 dark:text-emerald-400" };
                    case "call_in":
                      return { icon: PhoneIncoming, label: "Inbound call", tone: "text-blue-600 dark:text-blue-400" };
                    case "sms_out":
                      return { icon: MessageCircle, label: "Text sent", tone: "text-violet-600 dark:text-violet-400" };
                    case "sms_in":
                      return { icon: MessageCircle, label: "Text received", tone: "text-blue-600 dark:text-blue-400" };
                    case "status_change":
                      return { icon: Tag, label: "Status changed", tone: "text-amber-600 dark:text-amber-400" };
                    case "stage_change":
                      return { icon: Tag, label: "Stage changed", tone: "text-amber-600 dark:text-amber-400" };
                    case "policy_status_change":
                      return { icon: Tag, label: "Policy updated", tone: "text-amber-600 dark:text-amber-400" };
                    case "appointment_set":
                      return { icon: CalendarCheck, label: "Appointment set", tone: "text-blue-600 dark:text-blue-400" };
                    default:
                      return { icon: ActivityIcon, label: entry.type, tone: "text-muted-foreground" };
                  }
                })();
                return (
                  <li key={entry.activityId} className="py-2.5">
                    <Link
                      href={`/leads/${entry.leadId}`}
                      className="flex items-start gap-3 hover:bg-muted/50 -mx-2 px-2 py-1.5 rounded-md"
                    >
                      <ActIcon className={cn("w-4 h-4 mt-0.5 flex-shrink-0", tone)} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-sm text-foreground truncate">
                            {entry.leadName}
                          </span>
                          {!entry.isMine && (
                            <Badge
                              variant="outline"
                              className="text-[10px] py-0 px-1.5 font-normal bg-muted/60"
                            >
                              Teammate
                            </Badge>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground mt-0.5 truncate">
                          {label}
                          {entry.content ? ` · ${entry.content}` : ""}
                        </div>
                      </div>
                      <span className="text-[10px] text-muted-foreground flex-shrink-0 mt-0.5">
                        {new Date(entry.createdAt).toLocaleString()}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Recent sold list — was full-width, now lives as the third
            card in the dashboard's bottom row. */}
        <div className="bg-card rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                Recent Sold &amp; Cancelled
              </h2>
              <p className="text-xs text-muted-foreground" data-testid="recent-window-label">
                {windowLabel}
              </p>
            </div>
            <Link
              href="/pipeline"
              className="text-xs text-primary hover:underline flex items-center gap-1"
            >
              Open pipeline <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {summary.recentSold.length === 0 ? (
            isLoading ? (
              <div className="py-12 text-center text-sm text-muted-foreground">
                Loading…
              </div>
            ) : null
          ) : (
            <ul className="divide-y">
              {summary.recentSold.map((entry) => (
                <li key={entry.leadId + entry.soldAt} className="py-2.5">
                  <Link
                    href={`/leads/${entry.leadId}`}
                    className="flex items-center justify-between gap-3 hover:bg-muted/50 -mx-2 px-2 py-1.5 rounded-md"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-sm text-foreground truncate">
                          {entry.leadName}
                        </span>
                        <Badge
                          variant="outline"
                          className={cn(
                            "text-[10px] py-0 px-1.5 font-normal",
                            entry.status === "sold"
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30"
                              : "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30",
                          )}
                        >
                          {entry.status === "sold" ? "Sold" : "Cancelled"}
                        </Badge>
                        {!entry.isMine && (
                          <Badge
                            variant="outline"
                            className="text-[10px] py-0 px-1.5 font-normal bg-muted/60"
                          >
                            Teammate
                          </Badge>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground mt-0.5">
                        {new Date(entry.soldAt).toLocaleString()}
                      </div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <div
                        className={cn(
                          "text-sm font-semibold tabular-nums",
                          entry.status === "sold"
                            ? "text-emerald-700 dark:text-emerald-300"
                            : "text-rose-700 dark:text-rose-300",
                        )}
                      >
                        {entry.status === "cancelled" ? "−" : ""}
                        <Money n={entry.annualPremium} />
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        annual premium
                      </div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
    </ActivityProvider>
  );
}

/**
 * Calendar popover — two-stage drill-down. Stage 1: pick a month from
 * the past 6 years. Stage 2: pick a specific day within that month
 * (or commit "Whole month"). Custom (rather than react-day-picker) so
 * we get a clean month-then-day flow without fighting the day picker's
 * interaction model.
 */
type DayPoint = { year: number; month: number; day: number };

function MonthPickerPopover({
  value,
  onPick,
}: {
  value: {
    year: number;
    month: number;
    day?: number;
    endYear?: number;
    endMonth?: number;
    endDay?: number;
  } | null;
  // start === null + end set → commit whole month
  // start set + end === null → single-day commit
  // both set → range commit (caller can assume start <= end)
  onPick: (start: DayPoint | null, end: DayPoint | null) => void;
}) {
  const today = new Date();
  const currentYear = today.getFullYear();
  const currentMonth = today.getMonth();
  const currentDay = today.getDate();

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(value?.year ?? currentYear);
  // Three-stage popover: "year" picks a year, "month" picks a month
  // within that year, "day" picks a day within that month. Each stage's
  // header label is clickable to walk back up the chain (Mo → months,
  // year → years), so the agent doesn't have to use the back arrow.
  const [stage, setStage] = useState<"year" | "month" | "day">("month");
  const [dayMonth, setDayMonth] = useState<{ year: number; month: number } | null>(
    value ? { year: value.year, month: value.month } : null,
  );
  // Range picking — first click in the day grid sets pendingStart,
  // second click commits the range. While pendingStart is set, hovering
  // a different day previews the range. Reset when the popover closes.
  const [pendingStart, setPendingStart] = useState<DayPoint | null>(null);
  const [hoverDay, setHoverDay] = useState<DayPoint | null>(null);

  // Reset the popover state every time it opens so the agent always
  // returns to a predictable starting point (their current selection,
  // or the current year if nothing is picked).
  useEffect(() => {
    if (open) {
      setViewYear(value?.year ?? currentYear);
      if (value) {
        setStage("day");
        setDayMonth({ year: value.year, month: value.month });
      } else {
        setStage("month");
        setDayMonth(null);
      }
      setPendingStart(null);
      setHoverDay(null);
    }
  }, [open, value?.year, value?.month, value?.day, value?.endDay, currentYear]);

  const oldestYear = currentYear - 6;
  // Year list for the "year" stage — newest first so the most recent
  // years are at the top of the grid.
  const yearList: number[] = [];
  for (let y = currentYear; y >= oldestYear; y--) yearList.push(y);

  // Trigger label reflects the current selection — range, single day,
  // whole month, or empty prompt.
  const triggerLabel = value
    ? value.endDay != null
      ? value.month === (value.endMonth ?? value.month) && value.year === (value.endYear ?? value.year)
        ? `${SHORT_MONTHS[value.month]} ${value.day}–${value.endDay}, ${value.year}`
        : `${SHORT_MONTHS[value.month]} ${value.day} – ${SHORT_MONTHS[value.endMonth ?? value.month]} ${value.endDay}`
      : value.day != null
        ? `${SHORT_MONTHS[value.month]} ${value.day}, ${value.year}`
        : `${SHORT_MONTHS[value.month]} ${value.year}`
    : "Pick month";

  // ---- Day-cell helpers (only meaningful in the day stage) ----
  // Convert a DayPoint to a comparable serial number so we can range-test
  // without wrestling with Date timezone edge cases.
  const serial = (p: DayPoint) => p.year * 10000 + (p.month + 1) * 100 + p.day;
  // Determine the active range to highlight: a committed range from
  // `value`, OR a tentative pendingStart + hoverDay preview.
  const activeRange: { start: DayPoint; end: DayPoint } | null = (() => {
    if (pendingStart) {
      const tip = hoverDay ?? pendingStart;
      const a = serial(pendingStart) <= serial(tip) ? pendingStart : tip;
      const b = serial(pendingStart) <= serial(tip) ? tip : pendingStart;
      return { start: a, end: b };
    }
    if (value?.day != null && value.endDay != null) {
      return {
        start: { year: value.year, month: value.month, day: value.day },
        end: {
          year: value.endYear ?? value.year,
          month: value.endMonth ?? value.month,
          day: value.endDay,
        },
      };
    }
    return null;
  })();
  const inRange = (p: DayPoint) =>
    !!activeRange &&
    serial(p) >= serial(activeRange.start) &&
    serial(p) <= serial(activeRange.end);
  const isRangeStart = (p: DayPoint) =>
    !!activeRange && serial(p) === serial(activeRange.start);
  const isRangeEnd = (p: DayPoint) =>
    !!activeRange && serial(p) === serial(activeRange.end);

  // Step the day-grid view by ±1 month while picking, so the agent can
  // pick a range that crosses months. Disabled when stepping would
  // cross today.
  const stepDayView = (delta: number) => {
    if (!dayMonth) return;
    const next = new Date(dayMonth.year, dayMonth.month + delta, 1);
    setDayMonth({ year: next.getFullYear(), month: next.getMonth() });
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="gap-2"
          data-testid="open-month-picker"
        >
          <CalendarDays className="w-4 h-4" />
          {triggerLabel}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-3" align="end">
        {stage === "year" ? (
          <>
            {/* Year-grid header — just a static label; no nav arrows
                because we show every selectable year in the grid. */}
            <div className="flex items-center justify-center mb-3">
              <span className="text-sm font-semibold" data-testid="picker-year-header">
                Pick year
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2" data-testid="picker-year-grid">
              {yearList.map((y) => {
                const isSelected = value?.year === y;
                const isCurrent = y === currentYear;
                return (
                  <button
                    key={y}
                    type="button"
                    onClick={() => {
                      setViewYear(y);
                      setStage("month");
                    }}
                    data-testid={`pick-year-${y}`}
                    className={cn(
                      "rounded-md text-sm py-2 transition-colors border",
                      isSelected
                        ? "bg-primary text-primary-foreground border-primary"
                        : isCurrent
                        ? "border-primary/40 text-foreground hover:bg-muted"
                        : "border-transparent text-foreground hover:bg-muted",
                    )}
                  >
                    {y}
                  </button>
                );
              })}
            </div>
          </>
        ) : stage === "month" || !dayMonth ? (
          <>
            <div className="flex items-center justify-between mb-3">
              <Button
                size="sm"
                variant="ghost"
                className="h-7 w-7 p-0"
                onClick={() => setViewYear((y) => Math.max(oldestYear, y - 1))}
                disabled={viewYear <= oldestYear}
                aria-label="Previous year"
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>
              {/* Year label is clickable — drops back to the year grid
                  so the agent can hop years without arrowing. */}
              <button
                type="button"
                onClick={() => setStage("year")}
                className="text-sm font-semibold px-2 py-0.5 rounded hover:bg-muted transition-colors"
                data-testid="picker-year"
                aria-label="Back to years"
              >
                {viewYear}
              </button>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 w-7 p-0"
                onClick={() => setViewYear((y) => Math.min(currentYear, y + 1))}
                disabled={viewYear >= currentYear}
                aria-label="Next year"
              >
                <ChevronRight className="w-4 h-4" />
              </Button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {SHORT_MONTHS.map((label, idx) => {
                // Disable months that haven't happened yet; the dashboard
                // only shows past data so future months are meaningless.
                const isFuture = viewYear === currentYear && idx > currentMonth;
                const isSelected = value?.year === viewYear && value?.month === idx;
                const isCurrent = viewYear === currentYear && idx === currentMonth;
                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={isFuture}
                    onClick={() => {
                      // Move to day stage instead of committing immediately
                      // so the agent can drill into a specific day.
                      setDayMonth({ year: viewYear, month: idx });
                      setStage("day");
                    }}
                    data-testid={`pick-month-${idx}`}
                    className={cn(
                      "rounded-md text-sm py-2 transition-colors border",
                      isSelected
                        ? "bg-primary text-primary-foreground border-primary"
                        : isCurrent
                        ? "border-primary/40 text-foreground hover:bg-muted"
                        : "border-transparent text-foreground hover:bg-muted",
                      isFuture && "opacity-40 cursor-not-allowed hover:bg-transparent",
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <>
            {/* Day-grid header: prev/next month arrows on the sides so
                the agent can pick a range that crosses months without
                leaving the day stage. Center label has clickable Mo
                (→ months) and year (→ years) chunks. */}
            <div className="flex items-center justify-between mb-3">
              <Button
                size="sm"
                variant="ghost"
                className="h-7 w-7 p-0"
                onClick={() => stepDayView(-1)}
                aria-label="Previous month"
                data-testid="picker-prev-month-day"
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setStage("month")}
                  className="text-sm font-semibold px-2 py-0.5 rounded hover:bg-muted transition-colors"
                  data-testid="picker-month-label"
                  aria-label="Back to months"
                >
                  {MONTH_NAMES[dayMonth.month]}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setViewYear(dayMonth.year);
                    setStage("year");
                  }}
                  className="text-sm font-semibold px-2 py-0.5 rounded hover:bg-muted transition-colors"
                  data-testid="picker-year-label"
                  aria-label="Back to years"
                >
                  {dayMonth.year}
                </button>
              </div>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 w-7 p-0"
                onClick={() => stepDayView(1)}
                aria-label="Next month"
                disabled={
                  dayMonth.year === currentYear && dayMonth.month >= currentMonth
                }
                data-testid="picker-next-month-day"
              >
                <ChevronRight className="w-4 h-4" />
              </Button>
            </div>
            {/* Range-pick hint when the agent has set a start but not
                an end yet. Always reserve the line so the grid below
                doesn't shift around when the hint appears. */}
            <div className="text-[11px] text-muted-foreground text-center h-4 mb-1" data-testid="picker-hint">
              {pendingStart
                ? "Click another day to set the range, or click the same day to pick just one."
                : ""}
            </div>
            {/* Weekday header (Sun-first to match common US calendars). */}
            <div className="grid grid-cols-7 gap-1 mb-1 text-[10px] text-muted-foreground text-center">
              {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
                <div key={i}>{d}</div>
              ))}
            </div>
            {/* Day grid: leading blanks for the 1st-of-month offset, then
                one button per day. Future days disabled. Two-click range
                picking; first click sets pendingStart, second commits. */}
            <div className="grid grid-cols-7 gap-1">
              {(() => {
                const firstDow = new Date(dayMonth.year, dayMonth.month, 1).getDay();
                const daysInMonth = new Date(dayMonth.year, dayMonth.month + 1, 0).getDate();
                const cells: React.ReactNode[] = [];
                for (let i = 0; i < firstDow; i++) {
                  cells.push(<div key={`b-${i}`} />);
                }
                for (let d = 1; d <= daysInMonth; d++) {
                  const point: DayPoint = { year: dayMonth.year, month: dayMonth.month, day: d };
                  const isFuture =
                    dayMonth.year === currentYear &&
                    dayMonth.month === currentMonth &&
                    d > currentDay;
                  const isToday =
                    dayMonth.year === currentYear &&
                    dayMonth.month === currentMonth &&
                    d === currentDay;
                  const within = inRange(point);
                  const isStart = isRangeStart(point);
                  const isEnd = isRangeEnd(point);
                  // Single-day committed selection (no end). Highlights as
                  // a solo "selected" pill — same look as start/end.
                  const isSingleSelected =
                    !activeRange &&
                    value?.year === dayMonth.year &&
                    value?.month === dayMonth.month &&
                    value?.day === d &&
                    value?.endDay == null;
                  const isEdge = isStart || isEnd || isSingleSelected;
                  cells.push(
                    <button
                      key={d}
                      type="button"
                      disabled={isFuture}
                      onClick={() => {
                        if (!pendingStart) {
                          // First click — tentative start, popover stays open.
                          setPendingStart(point);
                          setHoverDay(point);
                          return;
                        }
                        // Second click — commit. Auto-order so start <= end.
                        const a = serial(pendingStart) <= serial(point) ? pendingStart : point;
                        const b = serial(pendingStart) <= serial(point) ? point : pendingStart;
                        if (serial(a) === serial(b)) {
                          // Same day twice → single-day commit.
                          onPick(a, null);
                        } else {
                          onPick(a, b);
                        }
                        setPendingStart(null);
                        setHoverDay(null);
                        setOpen(false);
                      }}
                      onMouseEnter={() => pendingStart && setHoverDay(point)}
                      onFocus={() => pendingStart && setHoverDay(point)}
                      data-testid={`pick-day-${d}`}
                      className={cn(
                        "rounded-md text-xs py-1.5 transition-colors border",
                        isEdge
                          ? "bg-primary text-primary-foreground border-primary"
                          : within
                          ? "bg-primary/20 text-foreground border-primary/30"
                          : isToday
                          ? "border-primary/40 text-foreground hover:bg-muted"
                          : "border-transparent text-foreground hover:bg-muted",
                        isFuture && "opacity-30 cursor-not-allowed hover:bg-transparent",
                      )}
                    >
                      {d}
                    </button>,
                  );
                }
                return cells;
              })()}
            </div>
            {/* Footer: when picking a range, offer Cancel; otherwise
                "Whole month" commits the month without a day. */}
            <div className="mt-3 pt-3 border-t border-border flex gap-2">
              {pendingStart ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full"
                  onClick={() => {
                    setPendingStart(null);
                    setHoverDay(null);
                  }}
                  data-testid="pick-cancel-range"
                >
                  Cancel range
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full"
                  onClick={() => {
                    onPick(null, { year: dayMonth.year, month: dayMonth.month, day: 1 });
                    setOpen(false);
                  }}
                  data-testid="pick-whole-month"
                >
                  Whole month
                </Button>
              )}
            </div>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}

/**
 * Lead-activity analytics block: total leads contacted (lifetime),
 * today's outbound-call breakdown, and weekly lead spend with cost
 * per lead. Lives below the sales tiles on the home dashboard.
 */
// ─── Activity context ────────────────────────────────────────────────────────
// We render the outreach activity section in two physically separate
// places now (Phone Calls above the Sales tiles, Lead Spend below the
// Net Annual Premium card). Both cards still share one period selector,
// one query, and one editor state — so we lift everything into a
// context provider that wraps the dashboard.

type ActivityCtxValue = ReturnType<typeof useActivityState>;
const ActivityCtx = createContext<ActivityCtxValue | null>(null);
function useActivity() {
  const v = useContext(ActivityCtx);
  if (!v) throw new Error("ActivityCtx missing — wrap with <ActivityProvider>");
  return v;
}

function useActivityState() {
  const { toast } = useToast();
  const qc = useQueryClient();
  // Independent period from the sales section above so the agent can,
  // e.g., look at this month's sales but today's outreach activity.
  // Backed by a shared store so the sidebar's task count tracks this
  // same window without prop drilling.
  const period = useActivityPeriod();
  const setPeriod = (p: Period) => setActivityPeriod(p);
  const queryInput = useMemo(() => ({ period }), [period]);
  const { data, isLoading } = useGetActivityDashboard(queryInput, {
    query: {
      queryKey: getGetActivityDashboardQueryKey(queryInput),
      refetchInterval: 60_000,
    },
  });
  const setSpend = useSetLeadSpend({
    mutation: {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: getGetActivityDashboardQueryKey() });
        qc.invalidateQueries({ queryKey: getGetLeadSpendQueryKey() });
      },
    },
  });

  // Which week the editor targets. Defaults to the current week, but
  // the agent can step back/forward to record spend for past or future
  // weeks. We track it as the Monday-00:00 of the chosen week so the
  // backend's parseWeekStart sees a clean ISO date.
  const currentWeekMonday = useMemo(() => weekStartOf(new Date()), []);
  const [selectedWeek, setSelectedWeek] = useState<Date>(currentWeekMonday);
  const selectedWeekIso = selectedWeek.toISOString();
  const isCurrentWeek = selectedWeek.getTime() === currentWeekMonday.getTime();

  // Pull the raw weekly spend row for the selected week so the editor
  // can seed from it (and we know whether a *manual* lead count is on
  // file for that week).
  const spendQueryParams = useMemo(
    () => ({ weekStart: selectedWeekIso }),
    [selectedWeekIso],
  );
  const { data: spendRow } = useGetLeadSpend(spendQueryParams, {
    query: { queryKey: getGetLeadSpendQueryKey(spendQueryParams) },
  });

  const calls = data?.calls ?? {
    total: 0, contacted: 0, voicemail: 0, noAnswer: 0,
    appointmentSet: 0, wrongNumber: 0, untagged: 0, textsSent: 0,
  };
  // Spend metrics follow the active period. The backend prorates the
  // weekly spend record by the overlap fraction (1/7 for a single day,
  // sum-of-weeks for a month), so the tile always shows the right
  // amount for the chosen window.
  const spend = data?.spend ?? 0;
  const leadsAdded = data?.leadsAdded ?? 0;
  const costPerLead = data?.costPerLead ?? 0;
  // Manual lead count for the *selected* week (whatever week the
  // editor is currently pointed at), used to seed the editor.
  const manualLeadsCount =
    typeof spendRow?.leadsCount === "number" ? spendRow.leadsCount : null;
  const selectedWeekSpend = spendRow?.amountDollars ?? 0;

  const [editingSpend, setEditingSpend] = useState(false);
  const [spendDialogOpen, setSpendDialogOpen] = useState(false);
  const [spendDraft, setSpendDraft] = useState("0");
  // Empty string ("") means "no manual override — let the auto-count
  // from the leads table win." Numeric string means "use this".
  const [leadsDraft, setLeadsDraft] = useState("");
  useEffect(() => {
    // Re-seed the editor whenever the underlying row changes — this
    // includes both fresh fetches and the user navigating to another
    // week. We deliberately re-seed even while editing if the target
    // week shifts so the form always reflects the active week.
    setSpendDraft(String(selectedWeekSpend.toFixed(2)));
    setLeadsDraft(manualLeadsCount === null ? "" : String(manualLeadsCount));
  }, [selectedWeekSpend, manualLeadsCount, selectedWeekIso]);

  const saveSpend = async () => {
    const n = Number(spendDraft);
    if (!Number.isFinite(n) || n < 0) {
      toast({ title: "Enter a non-negative dollar amount", variant: "destructive" });
      return;
    }
    let leadsCount: number | null = null;
    if (leadsDraft.trim() !== "") {
      const k = Number(leadsDraft);
      if (!Number.isInteger(k) || k < 0) {
        toast({ title: "Leads must be a whole number ≥ 0", variant: "destructive" });
        return;
      }
      leadsCount = k;
    }
    try {
      // Spend is stored weekly. Send the selected week explicitly so
      // the agent can record spend for past weeks too — the dashboard
      // will sum them into the monthly total automatically.
      await setSpend.mutateAsync({
        data: { weekStart: selectedWeekIso, amountDollars: n, leadsCount },
      });
      setEditingSpend(false);
      const cpl = leadsCount && leadsCount > 0 ? n / leadsCount : 0;
      const weekLabel = isCurrentWeek
        ? "this week"
        : `week of ${fmtWeekRange(selectedWeek)}`;
      toast({
        title: `Lead spend set to ${fmtMoney(n)} for ${weekLabel}`,
        description:
          leadsCount !== null
            ? `${leadsCount} leads · ${fmtMoney(cpl)} per lead`
            : "Cost per lead will use the auto-count from your leads list.",
      });
    } catch {
      toast({ title: "Failed to save spend", variant: "destructive" });
    }
  };

  /** Step the editor's selected week by ±N weeks. */
  const shiftWeek = (deltaWeeks: number) => {
    const next = new Date(selectedWeek);
    next.setDate(next.getDate() + deltaWeeks * 7);
    setSelectedWeek(next);
  };

  // Sub-text for each tile reflects the active period so the agent
  // always knows what window the numbers cover.
  const sub =
    period === "day" ? "today"
    : period === "week" ? "this week"
    : "this month";
  const subTitle = PERIOD_LABEL[period];

  return {
    period, setPeriod, sub, subTitle,
    calls, spend, leadsAdded, costPerLead,
    manualLeadsCount, selectedWeekSpend, isLoading,
    editingSpend, setEditingSpend,
    spendDialogOpen, setSpendDialogOpen,
    spendDraft, setSpendDraft,
    leadsDraft, setLeadsDraft,
    selectedWeek, setSelectedWeek, currentWeekMonday, isCurrentWeek,
    saveSpend, shiftWeek,
    setSpend,
  };
}

function ActivityProvider({ children }: { children: ReactNode }) {
  const value = useActivityState();
  return <ActivityCtx.Provider value={value}>{children}</ActivityCtx.Provider>;
}

/** Compact period selector. Rendered above the Phone Calls card. */
function ActivityPeriodSelect() {
  const { period, setPeriod } = useActivity();
  return (
    <Select value={period} onValueChange={(v) => setPeriod(v as Period)}>
      <SelectTrigger className="w-40 h-8" data-testid="activity-period-select">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="day">Today</SelectItem>
        <SelectItem value="week">This Week</SelectItem>
        <SelectItem value="month">This Month</SelectItem>
      </SelectContent>
    </Select>
  );
}

/** Phone-call breakdown card (formerly the top half of ActivitySection). */
function OutreachCallsCard({
  apptSetRate,
  periodPicker,
}: {
  apptSetRate: number | null;
  periodPicker?: React.ReactNode;
}) {
  const { period, subTitle, calls, isLoading } = useActivity();
  return (
    <div>
      <div className="bg-card rounded-xl p-4" data-testid="tile-calls-today">
        {/* Header row: title + total count on the left, period picker on
            the right (used to be the appt set rate). */}
        <div className="flex items-start justify-between mb-2 gap-4">
          <div className="flex items-center gap-2">
            <PhoneCall className="w-4 h-4 text-blue-600 dark:text-blue-300 shrink-0" />
            <div className="flex items-baseline gap-2">
              <h2 className="text-sm font-semibold text-foreground">Phone Calls</h2>
              <span
                className="text-xl font-bold text-foreground tabular-nums leading-none"
                data-testid="calls-today-total"
              >
                {isLoading ? "—" : calls.total}
              </span>
            </div>
          </div>
          {periodPicker && <div className="shrink-0">{periodPicker}</div>}
        </div>
        {/* Call outcome chips */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <CallChip icon={PhoneCall}     label="Contacted"  value={calls.contacted}      tone="emerald" testId="calls-contacted" outcome="contacted"        period={period} />
          <CallChip icon={Voicemail}     label="Voicemail"  value={calls.voicemail}      tone="indigo"  testId="calls-voicemail" outcome="voicemail"        period={period} />
          <CallChip icon={PhoneMissed}   label="No answer"  value={calls.noAnswer}       tone="slate"   testId="calls-no-answer" outcome="no_answer"        period={period} />
          <CallChip icon={MessageSquare} label="Texts sent" value={calls.textsSent}      tone="sky"     testId="calls-texts" href="/messages" />
          <CallChip icon={CalendarCheck} label="Appt set"   value={calls.appointmentSet} tone="amber"   testId="calls-appt"      outcome="appointment_set"  period={period} />
        </div>
        {/* Book rate — sits underneath the Contacted chip
            (first column of the chips grid). */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mt-2">
          <div className="flex items-baseline gap-2 pl-2">
            <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Book Rate</span>
            <span className={cn(
              "text-lg font-bold tabular-nums leading-tight",
              numCls(Math.round(apptSetRate ?? 0), "text-violet-700 dark:text-violet-400"),
            )}>
              {`${Math.round(apptSetRate ?? 0)}%`}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Lead-spend card + drilldown dialog (formerly the bottom of ActivitySection). */
function LeadSpendCard() {
  const {
    period, sub, subTitle,
    spend, leadsAdded, costPerLead,
    manualLeadsCount, selectedWeekSpend, isLoading,
    editingSpend, setEditingSpend,
    spendDialogOpen, setSpendDialogOpen,
    spendDraft, setSpendDraft,
    leadsDraft, setLeadsDraft,
    selectedWeek, setSelectedWeek, currentWeekMonday, isCurrentWeek,
    saveSpend, shiftWeek, setSpend,
  } = useActivity();
  return (
    <>
      <div
          className={cn(
            "bg-card rounded-xl p-6 transition-colors border-t border-border",
            !editingSpend && "hover:bg-muted/30 cursor-pointer",
          )}
          data-testid="tile-lead-spend"
          role={editingSpend ? undefined : "button"}
          tabIndex={editingSpend ? undefined : 0}
          onClick={() => {
            if (!editingSpend) setSpendDialogOpen(true);
          }}
          onKeyDown={(e) => {
            if (editingSpend) return;
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              setSpendDialogOpen(true);
            }
          }}
        >
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-2">
              <Banknote className="w-4 h-4 text-emerald-600 dark:text-emerald-300" />
              <h2 className="text-sm font-semibold text-foreground">Lead Spend</h2>
            </div>
            {!editingSpend && (
              <Button
                size="sm"
                variant="outline"
                className="h-7"
                onClick={(e) => {
                  e.stopPropagation();
                  setEditingSpend(true);
                }}
                data-testid="lead-spend-edit"
              >
                <Pencil className="w-3 h-3 mr-1" /> Edit
              </Button>
            )}
          </div>
          {editingSpend ? (
            <div className="space-y-3 mb-3">
              {/* Week picker — agent can record spend for past or
                  future weeks; the dashboard rolls them up automatically. */}
              <div className="flex items-center justify-between rounded-md border bg-muted/40 px-2 py-1.5">
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7"
                  onClick={() => shiftWeek(-1)}
                  disabled={setSpend.isPending}
                  data-testid="lead-spend-prev-week"
                  aria-label="Previous week"
                >
                  <ChevronLeft className="w-4 h-4" />
                </Button>
                <div className="text-center leading-tight">
                  <div className="text-xs font-semibold text-foreground" data-testid="lead-spend-week-label">
                    {fmtWeekRange(selectedWeek)}
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    {isCurrentWeek ? "This week" : (
                      <button
                        type="button"
                        className="underline hover:text-foreground"
                        onClick={() => setSelectedWeek(currentWeekMonday)}
                        disabled={setSpend.isPending}
                      >
                        Jump to this week
                      </button>
                    )}
                  </div>
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7"
                  onClick={() => shiftWeek(1)}
                  disabled={setSpend.isPending}
                  data-testid="lead-spend-next-week"
                  aria-label="Next week"
                >
                  <ChevronRight className="w-4 h-4" />
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">
                    Spend ($)
                  </label>
                  <div className="relative mt-1">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground pointer-events-none">$</span>
                    <Input
                      type="number"
                      min={0}
                      step={1}
                      value={spendDraft}
                      onChange={(e) => setSpendDraft(e.target.value)}
                      disabled={setSpend.isPending}
                      className="pl-6"
                      data-testid="lead-spend-input"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">
                    Leads bought
                  </label>
                  <Input
                    type="number"
                    min={0}
                    step={1}
                    value={leadsDraft}
                    onChange={(e) => setLeadsDraft(e.target.value)}
                    disabled={setSpend.isPending}
                    placeholder="auto"
                    className="mt-1"
                    data-testid="lead-count-input"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setEditingSpend(false);
                    setSelectedWeek(currentWeekMonday);
                  }}
                  disabled={setSpend.isPending}
                >
                  <X className="w-4 h-4" />
                </Button>
                <Button size="sm" onClick={saveSpend} disabled={setSpend.isPending} data-testid="lead-spend-save">
                  <Check className="w-4 h-4 mr-1" /> Save
                </Button>
              </div>
            </div>
          ) : (
            <div
              className={cn(
                "text-5xl md:text-6xl font-bold tabular-nums mb-4 tracking-tight",
                numCls(spend, "text-red-600 dark:text-red-400"),
              )}
              data-testid="lead-spend-amount"
            >
              {isLoading ? "—" : <Money n={spend} />}
            </div>
          )}
          <div className="pt-4 grid grid-cols-2 gap-4">
            <div>
              <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                {manualLeadsCount !== null ? `Leads ${sub} (imported)` : `Leads added ${sub}`}
              </div>
              <div className={cn(
                "text-2xl font-semibold tabular-nums mt-1",
                numCls(leadsAdded, "text-foreground"),
              )}>
                {leadsAdded}
              </div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                Cost per lead
              </div>
              <div className={cn(
                "text-2xl font-semibold tabular-nums mt-1",
                numCls(leadsAdded > 0 ? costPerLead : 0, "text-red-600 dark:text-red-400"),
              )}>
                <Money n={leadsAdded > 0 ? costPerLead : 0} />
              </div>
            </div>
          </div>
        </div>

      {/* Drilldown for Lead Spend. Shows the period total, the
          underlying weekly amount the agent has on file, and a CTA
          to open the inline editor for finer-grained changes. */}
      <Dialog open={spendDialogOpen} onOpenChange={setSpendDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Lead Spend — {subTitle}</DialogTitle>
            <DialogDescription>
              {period === "day"
                ? "Today's share is one-seventh of this week's recorded spend."
                : period === "week"
                ? "What you've spent acquiring leads this week (Mon–Sun)."
                : "Sum of every weekly spend record that overlaps the active month."}
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-lg border bg-muted/30 p-4 space-y-2 text-sm">
            <Row label={`Spend ${sub}`} value={<span className={numCls(spend, "text-red-600 dark:text-red-400")}><Money n={spend} /></span>} bold />
            <Row
              label={
                manualLeadsCount !== null
                  ? `Leads ${sub} (manual count)`
                  : `Leads added ${sub}`
              }
              value={String(leadsAdded)}
            />
            <Row
              label="Cost per lead"
              value={leadsAdded > 0 ? <span className={numCls(costPerLead, "text-red-600 dark:text-red-400")}><Money n={costPerLead} /></span> : "—"}
              bold
            />
          </div>

          <div className="rounded-lg border p-4 text-xs text-muted-foreground space-y-1">
            <div className="font-medium text-foreground text-sm mb-1">
              Selected week ({fmtWeekRange(selectedWeek)})
            </div>
            <Row label="Recorded spend" value={<span className={numCls(selectedWeekSpend, "text-red-600 dark:text-red-400")}><Money n={selectedWeekSpend} /></span>} />
            <Row
              label="Recorded leads"
              value={
                manualLeadsCount !== null
                  ? String(manualLeadsCount)
                  : "auto from leads table"
              }
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setSpendDialogOpen(false)}>
              Close
            </Button>
            <Button
              onClick={() => {
                setSpendDialogOpen(false);
                setEditingSpend(true);
              }}
              data-testid="lead-spend-dialog-edit"
            >
              <Pencil className="w-3.5 h-3.5 mr-1" /> Edit weekly amounts
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

type CallTone = "emerald" | "indigo" | "amber" | "slate" | "rose" | "sky" | "muted";

// Dual-mode tones: light-mode keeps the soft pastel chips; dark-mode
// switches to dim translucent fills with brighter foreground icons so
// the chips don't read as bright white squares on a dark background.
const CALL_TONE: Record<CallTone, { text: string; bg: string }> = {
  emerald: { text: "text-emerald-700 dark:text-emerald-300", bg: "bg-emerald-50 dark:bg-emerald-500/15" },
  indigo:  { text: "text-violet-700 dark:text-violet-400",   bg: "bg-indigo-50 dark:bg-indigo-500/15"   },
  amber:   { text: "text-amber-700 dark:text-amber-300",     bg: "bg-amber-50 dark:bg-amber-500/15"     },
  slate:   { text: "text-slate-600 dark:text-slate-300",     bg: "bg-slate-50 dark:bg-slate-500/15"     },
  rose:    { text: "text-rose-700 dark:text-rose-300",       bg: "bg-rose-50 dark:bg-rose-500/15"       },
  sky:     { text: "text-sky-700 dark:text-sky-300",         bg: "bg-sky-50 dark:bg-sky-500/15"         },
  muted:   { text: "text-muted-foreground", bg: "bg-muted/40" },
};

/**
 * Compact icon + count chip used in the Phone Calls strip on the
 * dashboard. Shows a tinted icon, the count in bold, and a small
 * label underneath so the strip stays readable at a glance.
 */
function CallChip({
  icon: Icon,
  label,
  value,
  tone,
  testId,
  outcome,
  period,
  href,
}: {
  icon: typeof PhoneCall;
  label: string;
  value: number;
  tone: CallTone;
  testId?: string;
  /** Which outcome bucket this chip represents. When provided, the
   *  chip becomes a button that opens the per-outcome breakdown
   *  page for the active period. */
  outcome?:
    | "contacted"
    | "voicemail"
    | "no_answer"
    | "appointment_set"
    | "wrong_number"
    | "untagged"
    | "all";
  /** Active period on the dashboard — round-tripped on the URL so
   *  the breakdown page renders the same window. */
  period?: Period;
  /** Direct destination URL — overrides the default /calls/:outcome
   *  navigation. Used by the Texts chip to jump to the Messages page. */
  href?: string;
}) {
  const t = CALL_TONE[tone];
  const [, navigate] = useLocation();
  const clickable = !!outcome || !!href;
  const go = () => {
    if (href) {
      navigate(href);
      return;
    }
    if (!outcome) return;
    const sp = new URLSearchParams();
    if (period) sp.set("period", period);
    navigate(`/calls/${outcome}?${sp.toString()}`);
  };
  return (
    <button
      type={clickable ? "button" : undefined}
      className={cn(
        "flex items-center gap-2 rounded-lg bg-background/40 px-2.5 py-2 text-left w-full",
        clickable &&
          "hover:bg-background/70 hover:shadow-sm cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
      )}
      data-testid={testId}
      onClick={clickable ? go : undefined}
      onKeyDown={
        clickable
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                go();
              }
            }
          : undefined
      }
      disabled={!clickable}
    >
      <div className={cn("w-7 h-7 rounded-md flex items-center justify-center shrink-0", t.bg, t.text)}>
        <Icon className="w-3.5 h-3.5" />
      </div>
      <div className="min-w-0 leading-tight">
        <div className="text-base font-bold tabular-nums text-foreground">{value}</div>
        <div className="text-[11px] text-muted-foreground truncate">{label}</div>
      </div>
    </button>
  );
}

/** Single KPI tile. */
function Tile({
  label,
  sub,
  value,
  Icon,
  accent,
  loading,
  testId,
  onClick,
  bottomStats,
  labelClassName,
  valueClassName,
}: {
  label: string;
  sub: React.ReactNode;
  value: React.ReactNode;
  Icon: typeof TrendingUp;
  accent: "emerald" | "rose" | "indigo" | "amber" | "violet";
  loading: boolean;
  testId?: string;
  /** When provided, the tile becomes a button that opens a drilldown
   *  dialog. The hover/focus styles only kick in when clickable so
   *  read-only tiles still look static. */
  onClick?: () => void;
  /** Optional extra stats shown in small bordered rows at the bottom. */
  /** Optional numeric value `n` lets the bottom stat respect the
   *  white-when-zero rule — when `n === 0` the value renders white,
   *  otherwise it picks up the violet accent. */
  bottomStats?: { label: string; value: React.ReactNode; n?: number }[];
  /** Optional color overrides for the label header and the big value. */
  labelClassName?: string;
  valueClassName?: string;
}) {
  const accentClass = {
    emerald: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
    rose:    "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
    indigo:  "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300",
    amber:   "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
    violet:  "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
  }[accent];
  const clickable = typeof onClick === "function";
  const Wrap: "button" | "div" = clickable ? "button" : "div";
  return (
    <Wrap
      className={cn(
        "bg-card rounded-none p-5 text-left w-full block transition-colors",
        clickable && "hover:bg-muted/30 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
      )}
      data-testid={testId}
      {...(clickable
        ? { type: "button" as const, onClick }
        : {})}
    >
      {/* Header row — locked to 32px so both tiles in a paired layout
          (Policies Delivered + Cancellations, etc.) keep their labels
          on the exact same baseline regardless of how visible the
          accent-tinted icon is on dark backgrounds. */}
      <div className="flex items-center justify-between min-h-8">
        <span className={cn("text-sm font-semibold leading-none text-foreground", labelClassName)}>
          {label}
        </span>
        <div
          className={cn(
            "w-8 h-8 rounded-lg flex items-center justify-center shrink-0",
            accentClass,
          )}
        >
          <Icon className="w-4 h-4" />
        </div>
      </div>
      {/* Value + sub locked to fixed leading so the big "0" sits at
          the same Y-position across paired tiles even if labels wrap
          or icons render at slightly different sizes. */}
      <div className={cn("mt-3 text-5xl md:text-6xl font-bold leading-none text-foreground tabular-nums tracking-tight", valueClassName)}>
        {loading ? "—" : value}
      </div>
      <div className="text-xs text-muted-foreground mt-2 leading-none">{sub}</div>
      {bottomStats && bottomStats.length > 0 && (
        <div
          className={cn(
            "mt-3 pt-3",
            // One stat = single line; two or more = side-by-side row so
            // siblings like "Close rate" and "Cancellations" sit on the
            // same baseline at the same size.
            bottomStats.length > 1
              ? "flex items-center justify-between gap-4 flex-wrap"
              : "space-y-1.5",
          )}
        >
          {bottomStats.map((stat) => (
            <div key={stat.label} className="flex items-center gap-2">
              <span className="text-[11px] uppercase tracking-wide text-muted-foreground">{stat.label}</span>
              <span className={cn(
                "text-lg font-bold tabular-nums leading-tight",
                numCls(stat.n ?? 1, "text-violet-700 dark:text-violet-400"),
              )}>{stat.value}</span>
            </div>
          ))}
        </div>
      )}
    </Wrap>
  );
}


function Row({
  label,
  value,
  bold,
}: {
  label: string;
  value: React.ReactNode;
  bold?: boolean;
}) {
  return (
    <div className="flex items-center justify-between">
      <span>{label}</span>
      <span
        className={cn(
          "tabular-nums",
          bold ? "font-semibold text-foreground" : "",
        )}
      >
        {value}
      </span>
    </div>
  );
}
