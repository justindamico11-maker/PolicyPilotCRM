import { useState, useMemo, useEffect, createContext, useContext, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  TrendingUp,
  TrendingDown,
  DollarSign,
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
  Target,
  ReceiptText,
} from "lucide-react";
import {
  useGetSalesDashboard,
  getGetSalesDashboardQueryKey,
  useGetActivityDashboard,
  getGetActivityDashboardQueryKey,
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
  fetchMyProfile,
  updateCommission,
  updateLicenseNumber,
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
  const [pickedMonth, setPickedMonth] = useState<{ year: number; month: number } | null>(null);

  // Build the actual API query input based on the active mode.
  const queryInput: { period: Period; start?: string; end?: string } = useMemo(() => {
    if (pickedMonth) {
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

  const { data: profile } = useQuery<UserProfile>({
    queryKey: ["me"],
    queryFn: fetchMyProfile,
    staleTime: 30_000,
  });

  const [editingPct, setEditingPct] = useState(false);
  const [pctDraft, setPctDraft] = useState("0");
  const [savingPct, setSavingPct] = useState(false);

  const [editingLicense, setEditingLicense] = useState(false);
  const [licenseDraft, setLicenseDraft] = useState("");
  const [savingLicense, setSavingLicense] = useState(false);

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
    }
    navigate(`/sales/${tile}?${sp.toString()}`);
  };

  useEffect(() => {
    if (profile && !editingPct) {
      setPctDraft(String(profile.commissionPercent ?? 0));
    }
  }, [profile, editingPct]);

  useEffect(() => {
    if (profile && !editingLicense) {
      setLicenseDraft(profile.insuranceLicenseNumber ?? "");
    }
  }, [profile, editingLicense]);

  const saveLicense = async () => {
    setSavingLicense(true);
    try {
      await updateLicenseNumber(licenseDraft.trim());
      qc.invalidateQueries({ queryKey: ["me"] });
      setEditingLicense(false);
      toast({ title: "License number saved" });
    } catch {
      toast({ title: "Failed to save license number", variant: "destructive" });
    } finally {
      setSavingLicense(false);
    }
  };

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
      /** Leads contacted in the same window (from activity API). */
      leadsContacted,
      /** soldCount / leadsContacted as a percentage, or null when no contacts yet. */
      closeRate: leadsContacted > 0 ? (soldCount / leadsContacted) * 100 : null,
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
    ? `${MONTH_NAMES[pickedMonth.month]} ${pickedMonth.year}`
    : PERIOD_LABEL[period];
  const windowSubLabel = pickedMonth
    ? windowLabel.toLowerCase()
    : PERIOD_LABEL[period].toLowerCase();

  // Step the picked month by ±1 so the agent can flip through
  // history without re-opening the calendar each time.
  const stepMonth = (delta: number) => {
    const base = pickedMonth
      ? new Date(pickedMonth.year, pickedMonth.month + delta, 1)
      : new Date(new Date().getFullYear(), new Date().getMonth() + delta, 1);
    setPickedMonth({ year: base.getFullYear(), month: base.getMonth() });
  };

  return (
    <ActivityProvider>
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Page header */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            Track sold policies, cancellations, and your commission.
          </p>
        </div>
        {/* Top-right cluster: period picker. (The global lead search
            now lives in the app-wide top bar in Layout, so it appears
            on every tab.) */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Period dropdown — only meaningful in live mode. While a
              historical month is picked we render a stepper instead so
              the agent's mental model stays consistent. */}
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
              <Button
                size="sm"
                variant="ghost"
                className="h-8 w-8 p-0"
                onClick={() => stepMonth(-1)}
                aria-label="Previous month"
                data-testid="prev-month"
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <span className="text-sm font-medium px-2 min-w-[10ch] text-center" data-testid="active-month">
                {windowLabel}
              </span>
              <Button
                size="sm"
                variant="ghost"
                className="h-8 w-8 p-0"
                onClick={() => stepMonth(1)}
                aria-label="Next month"
                disabled={(() => {
                  // Don't let the user step into the future.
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

          {/* Calendar popover — picks any month from the past few years.
              Closes on selection. Re-opening shows the most recently
              picked month so the agent can fine-tune. */}
          <MonthPickerPopover
            value={pickedMonth}
            onPick={(year, month) => setPickedMonth({ year, month })}
          />

          {pickedMonth && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setPickedMonth(null)}
              data-testid="back-to-live"
            >
              Back to live
            </Button>
          )}
        </div>
      </div>

      {/* Visual divider between the Dashboard header and the Outreach
          Activity section so the two read as separate areas of the
          page rather than one long scroll. */}
      <div className="border-t border-border/60 -mx-4 sm:-mx-6 lg:-mx-8" />

      {/* Outreach Activity + License number — same row. License sits
          top-right so it's visible at a glance but out of the way. */}
      <div className="flex items-start justify-between gap-6 flex-wrap">
        <div className="flex-1 min-w-0">
          <OutreachCallsCard />
        </div>

        {/* Life insurance license number — click pencil to edit inline */}
        <div className="shrink-0 text-right">
          {editingLicense ? (
            <div className="flex items-center gap-1.5 justify-end">
              <Input
                autoFocus
                value={licenseDraft}
                onChange={(e) => setLicenseDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") saveLicense();
                  if (e.key === "Escape") setEditingLicense(false);
                }}
                placeholder="License number"
                className="h-8 w-44 text-sm font-mono"
              />
              <Button size="icon" className="h-8 w-8" onClick={saveLicense} disabled={savingLicense} title="Save">
                <Check className="w-3.5 h-3.5" />
              </Button>
              <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setEditingLicense(false)} disabled={savingLicense} title="Cancel">
                <X className="w-3.5 h-3.5" />
              </Button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setEditingLicense(true)}
              className="group flex items-center gap-1.5 justify-end hover:opacity-80 transition-opacity"
              title="Edit license number"
            >
              {profile?.insuranceLicenseNumber ? (
                <span className="text-sm font-bold text-foreground tracking-wide">
                  License #: {profile.insuranceLicenseNumber}
                </span>
              ) : (
                <span className="text-sm text-muted-foreground italic">
                  Add license #
                </span>
              )}
              <Pencil className="w-3 h-3 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
            </button>
          )}
        </div>
      </div>

      {/* Sales tiles — compact KPI row + a big "Earnings" card below
          that mirrors the Lead Spend layout (5xl/6xl headline numbers).
          Every tile is a button that opens a per-tile breakdown dialog
          listing the contributing leads with profile + source info. */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Tile
          label="Policies Delivered"
          sub={`${fmtMoney(summary.soldPremium)} premium ${windowSubLabel}`}
          value={String(summary.soldCount)}
          accent="emerald"
          Icon={TrendingUp}
          loading={isLoading}
          testId="tile-sold"
          onClick={() => goToSalesBreakdown("sold")}
        />
        <Tile
          label="Cancellations"
          sub={`${fmtMoney(summary.cancelledPremium)} premium`}
          value={String(summary.cancelledCount)}
          accent="rose"
          Icon={TrendingDown}
          loading={isLoading}
          testId="tile-cancelled"
          onClick={() => goToSalesBreakdown("cancelled")}
        />
      </div>

      {/* Close Rate + Avg Policy Premium — derived from sales + activity */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Tile
          label="Close Rate"
          sub={
            summary.leadsContacted > 0
              ? `${summary.soldCount} sold / ${summary.leadsContacted} contacted ${windowSubLabel}`
              : `No contacts recorded ${windowSubLabel}`
          }
          value={summary.closeRate !== null ? `${summary.closeRate.toFixed(1)}%` : "—"}
          accent="violet"
          Icon={Target}
          loading={isLoading}
          testId="tile-close-rate"
        />
        <Tile
          label="Avg Policy Premium"
          sub={
            summary.soldCount > 0
              ? `Across ${summary.soldCount} ${summary.soldCount === 1 ? "policy" : "policies"} ${windowSubLabel}`
              : `No policies delivered ${windowSubLabel}`
          }
          value={summary.avgPremium !== null ? fmtMoney(summary.avgPremium) : "—"}
          accent="sky"
          Icon={ReceiptText}
          loading={isLoading}
          testId="tile-avg-premium"
        />
      </div>

      {/* Net Annual Premium + Your Cut — two visually distinct cards
          side-by-side. Each card is independently clickable and
          opens its own breakdown page. Stacks vertically on mobile. */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Net Annual Premium */}
        <div
          className="bg-card border rounded-xl p-6 hover:border-primary/40 hover:shadow-sm cursor-pointer transition-colors"
          role="button"
          tabIndex={0}
          onClick={() => goToSalesBreakdown("net")}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              goToSalesBreakdown("net");
            }
          }}
          data-testid="tile-earnings"
        >
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-2">
              <DollarSign className="w-4 h-4 text-indigo-600 dark:text-indigo-300" />
              <h2 className="text-sm font-semibold text-foreground">
                Annual Premium
              </h2>
            </div>
            <span className="text-[11px] text-muted-foreground uppercase tracking-wide">
              Tap for details
            </span>
          </div>
          <p className="text-xs text-muted-foreground mb-3">
            {summary.cancelledPremium > 0
              ? `Sold premium minus cancellations ${windowSubLabel}.`
              : `Sold premium ${windowSubLabel}.`}
          </p>
          <div
            className="text-5xl md:text-6xl font-bold text-foreground tabular-nums tracking-tight"
            data-testid="tile-net-amount"
          >
            {isLoading ? "—" : fmtMoney(summary.netPremium)}
          </div>
          <div
            className={`pt-4 mt-4 border-t grid gap-4 ${
              summary.cancelledPremium > 0 ? "grid-cols-2" : "grid-cols-1"
            }`}
          >
            <div>
              <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                Sold premium
              </div>
              <div className="text-lg font-semibold tabular-nums text-emerald-700 dark:text-emerald-300 mt-1">
                {fmtMoney(summary.soldPremium)}
              </div>
            </div>
            {/* Cancellations row only renders when there's actually a
                cancellation in the window — avoids showing a noisy
                red −$0 on clean periods. */}
            {summary.cancelledPremium > 0 && (
              <div>
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                  Cancelled
                </div>
                <div className="text-lg font-semibold tabular-nums text-rose-700 dark:text-rose-300 mt-1">
                  −{fmtMoney(summary.cancelledPremium)}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Your Cut — its own card. The commission editor lives
            inline under the headline so the agent can tweak their
            cut without leaving the dashboard. While editing, the
            card-level click-to-open-page is suppressed so the
            inputs behave normally. */}
        <div
          className={cn(
            "bg-card border rounded-xl p-6 transition-colors",
            !editingPct &&
              "hover:border-primary/40 hover:shadow-sm cursor-pointer",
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
                <Trophy className="w-4 h-4 text-amber-600 dark:text-amber-300" />
                <h2 className="text-sm font-semibold text-foreground">
                  Your Commission
                </h2>
              </div>
              <span className="inline-flex items-baseline gap-1 px-2 py-1 rounded-md bg-amber-100 text-amber-800 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-200 dark:border-amber-500/30">
                <span className="text-base font-bold tabular-nums leading-none">
                  {summary.commissionPercent}%
                </span>
                <span className="text-[10px] uppercase tracking-wide font-medium opacity-80">
                  rate
                </span>
              </span>
            </div>
            <p className="text-xs text-muted-foreground mb-3">
              Your share of every annual premium dollar {windowSubLabel}.
            </p>
            <div
              className="text-5xl md:text-6xl font-bold text-foreground tabular-nums tracking-tight"
              data-testid="tile-cut-amount"
            >
              {isLoading ? "—" : fmtMoney(summary.yourCut)}
            </div>

            {/* Inline commission editor. Compact single-row layout so
                it doesn't dominate the card — the headline chip carries
                the prominent percentage now. All buttons stopPropagation
                so clicks here don't open the breakdown dialog. */}
            <div
              className="mt-3 flex items-center gap-2 text-xs text-muted-foreground"
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
            >
              {editingPct ? (
                <>
                  <span className="uppercase tracking-wide text-[10px]">Rate</span>
                  <div className="relative w-20">
                    <Input
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      value={pctDraft}
                      onChange={(e) => setPctDraft(e.target.value)}
                      disabled={savingPct}
                      className="pr-6 h-7 text-sm"
                      data-testid="commission-input"
                      onClick={(e) => e.stopPropagation()}
                    />
                    <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground pointer-events-none">
                      %
                    </span>
                  </div>
                  <Button
                    size="icon"
                    className="h-7 w-7"
                    onClick={(e) => {
                      e.stopPropagation();
                      savePct();
                    }}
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
                </>
              ) : (
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditingPct(true);
                  }}
                  data-testid="commission-edit"
                >
                  <Pencil className="w-3 h-3" />
                  Edit commission rate
                </button>
              )}
            </div>

            <div className="pt-4 mt-4 border-t grid grid-cols-2 gap-4">
              <div>
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                  Annual premium
                </div>
                <div className="text-lg font-semibold tabular-nums text-foreground mt-1">
                  {fmtMoney(summary.netPremium)}
                </div>
              </div>
              <div>
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                  × {summary.commissionPercent}%
                </div>
                <div className="text-lg font-semibold tabular-nums text-amber-700 dark:text-amber-300 mt-1">
                  {fmtMoney(summary.yourCut)}
                </div>
              </div>
            </div>
        </div>
      </div>

      {/* Lead Spend — sits directly below the Net Annual Premium /
          Your Cut row so income and acquisition cost are next to each
          other. Period selector lives up top with the calls card. */}
      <LeadSpendCard />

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
              value={fmtMoney(summary.overrideEarned)}
              accent="violet"
              Icon={Banknote}
              loading={isLoading}
              testId="tile-override-earned"
            />
            <Tile
              label="Override (Sold)"
              sub={`${summary.overridesByTeammate.filter((o) => !o.cancelledAt).length} sales`}
              value={fmtMoney(summary.overrideSold)}
              accent="emerald"
              Icon={TrendingUp}
              loading={isLoading}
              testId="tile-override-sold"
            />
            <Tile
              label="Override (Clawed Back)"
              sub="From cancellations"
              value={fmtMoney(summary.overrideCancelled)}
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
                      {fmtMoney(o.premium)} premium · {o.overridePercent}% override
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
                      {fmtMoney(o.override)}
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

      {/* Recent sold list — used to share this row with a separate
          Commission Rate card; that editor now lives inline inside
          the "Your Cut" tile above, so the list spans full width. */}
      <div>
        <div className="bg-card border rounded-xl p-5">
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
            <div className="py-12 text-center text-sm text-muted-foreground">
              {isLoading
                ? "Loading…"
                : pickedMonth
                ? `No leads marked sold or cancelled in ${windowLabel}.`
                : `No leads marked sold ${windowSubLabel} yet. Open a lead and tap "Mark Sold" to start tracking.`}
            </div>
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
                        {fmtMoney(entry.annualPremium)}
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
 * Calendar popover — pick any month from the past 6 years up to the
 * current month. Year navigator on top, 12 month buttons below. Custom
 * (rather than react-day-picker) so we get a clean month-only grid
 * without fighting the day picker's interaction model.
 */
function MonthPickerPopover({
  value,
  onPick,
}: {
  value: { year: number; month: number } | null;
  onPick: (year: number, month: number) => void;
}) {
  const today = new Date();
  const currentYear = today.getFullYear();
  const currentMonth = today.getMonth();

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(value?.year ?? currentYear);

  // Reset the visible year whenever the popover re-opens so users
  // always start from where they last were (or this year).
  useEffect(() => {
    if (open) setViewYear(value?.year ?? currentYear);
  }, [open, value?.year, currentYear]);

  const oldestYear = currentYear - 6;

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
          {value ? `${SHORT_MONTHS[value.month]} ${value.year}` : "Pick month"}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-3" align="end">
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
          <span className="text-sm font-semibold" data-testid="picker-year">
            {viewYear}
          </span>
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
                  onPick(viewYear, idx);
                  setOpen(false);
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
function OutreachCallsCard() {
  const { period, subTitle, calls, isLoading } = useActivity();
  return (
    <div className="space-y-3">
      <h2 className="text-base font-semibold text-foreground">Outreach Activity</h2>
      <div className="bg-card border rounded-xl p-4" data-testid="tile-calls-today">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <PhoneCall className="w-4 h-4 text-blue-600 dark:text-blue-300" />
              <h2 className="text-sm font-semibold text-foreground">Phone Calls — {subTitle}</h2>
            </div>
            <span className="text-xl font-bold text-foreground tabular-nums" data-testid="calls-today-total">
              {isLoading ? "—" : calls.total}
            </span>
          </div>
          {/* Untagged removed per UX request — agents found the bucket
              noisy. Untagged calls still exist in the underlying data
              and roll into "All calls" in the breakdown page. */}
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
            <CallChip icon={PhoneCall}     label="Contacted"    value={calls.contacted}      tone="emerald" testId="calls-contacted"  outcome="contacted"       period={period} />
            <CallChip icon={CalendarCheck} label="Appt set"     value={calls.appointmentSet} tone="amber"   testId="calls-appt"       outcome="appointment_set" period={period} />
            <CallChip icon={Voicemail}     label="Voicemail"    value={calls.voicemail}      tone="indigo"  testId="calls-voicemail"  outcome="voicemail"       period={period} />
            <CallChip icon={PhoneMissed}   label="No answer"    value={calls.noAnswer}       tone="slate"   testId="calls-no-answer"  outcome="no_answer"       period={period} />
            <CallChip icon={MessageSquare} label="Texts sent"   value={calls.textsSent}      tone="sky"     testId="calls-texts" />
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
            "bg-card border rounded-xl p-6 transition-colors",
            !editingSpend && "hover:border-primary/40 hover:shadow-sm cursor-pointer",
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
              <h2 className="text-sm font-semibold text-foreground">Lead Spend — {subTitle}</h2>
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
          <p className="text-xs text-muted-foreground mb-3">
            {period === "day"
              ? "Today's share of this week's lead spend (weekly total ÷ 7)."
              : period === "week"
              ? "What you spent acquiring leads this week (Mon–Sun)."
              : "Sum of weekly spend records overlapping this month."}
            {" "}You enter the totals weekly — daily/monthly are calculated.
          </p>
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
              className="text-5xl md:text-6xl font-bold text-foreground tabular-nums mb-4 tracking-tight"
              data-testid="lead-spend-amount"
            >
              {isLoading ? "—" : fmtMoney(spend)}
            </div>
          )}
          <div className="pt-4 border-t grid grid-cols-2 gap-4">
            <div>
              <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                {manualLeadsCount !== null ? `Leads ${sub} (imported)` : `Leads added ${sub}`}
              </div>
              <div className="text-2xl font-semibold tabular-nums text-foreground mt-1">
                {leadsAdded}
              </div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                Cost per lead
              </div>
              <div className="text-2xl font-semibold tabular-nums text-foreground mt-1">
                {leadsAdded > 0 ? fmtMoney(costPerLead) : "—"}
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
            <Row label={`Spend ${sub}`} value={fmtMoney(spend)} bold />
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
              value={leadsAdded > 0 ? fmtMoney(costPerLead) : "—"}
              bold
            />
          </div>

          <div className="rounded-lg border p-4 text-xs text-muted-foreground space-y-1">
            <div className="font-medium text-foreground text-sm mb-1">
              Selected week ({fmtWeekRange(selectedWeek)})
            </div>
            <Row label="Recorded spend" value={fmtMoney(selectedWeekSpend)} />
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
  indigo:  { text: "text-indigo-700 dark:text-indigo-300",   bg: "bg-indigo-50 dark:bg-indigo-500/15"   },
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
}) {
  const t = CALL_TONE[tone];
  const [, navigate] = useLocation();
  const clickable = !!outcome;
  const go = () => {
    if (!outcome) return;
    const sp = new URLSearchParams();
    if (period) sp.set("period", period);
    navigate(`/calls/${outcome}?${sp.toString()}`);
  };
  return (
    <button
      type={clickable ? "button" : undefined}
      className={cn(
        "flex items-center gap-2 rounded-lg border bg-background/40 px-2.5 py-2 text-left w-full",
        clickable &&
          "hover:border-primary/40 hover:shadow-sm cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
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
}: {
  label: string;
  sub: string;
  value: string;
  Icon: typeof TrendingUp;
  accent: "emerald" | "rose" | "indigo" | "amber" | "violet";
  loading: boolean;
  testId?: string;
  /** When provided, the tile becomes a button that opens a drilldown
   *  dialog. The hover/focus styles only kick in when clickable so
   *  read-only tiles still look static. */
  onClick?: () => void;
}) {
  // KPI tile accent: pastel chip in light mode, dim translucent fill
  // with a brighter foreground icon in dark mode so the tile's icon
  // doesn't punch a bright white square into the dark dashboard.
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
        "bg-card border rounded-xl p-5 text-left w-full block transition-colors",
        clickable && "hover:border-primary/40 hover:shadow-sm cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
      )}
      data-testid={testId}
      {...(clickable
        ? { type: "button" as const, onClick }
        : {})}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
          {label}
        </span>
        <div
          className={cn(
            "w-8 h-8 rounded-lg flex items-center justify-center",
            accentClass,
          )}
        >
          <Icon className="w-4 h-4" />
        </div>
      </div>
      <div className="mt-3 text-2xl font-bold text-foreground tabular-nums">
        {loading ? "—" : value}
      </div>
      <div className="text-xs text-muted-foreground mt-0.5">{sub}</div>
    </Wrap>
  );
}


function Row({
  label,
  value,
  bold,
}: {
  label: string;
  value: string;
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
