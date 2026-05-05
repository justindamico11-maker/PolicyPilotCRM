import { useState, useMemo, useEffect } from "react";
import { Link } from "wouter";
import GlobalLeadSearch from "@/components/GlobalLeadSearch";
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
  CalendarCheck,
  Banknote,
  Phone,
  Building2,
  ExternalLink,
  Sparkles,
} from "lucide-react";
import {
  useGetSalesDashboard,
  getGetSalesDashboardQueryKey,
  useGetActivityDashboard,
  getGetActivityDashboardQueryKey,
  useSetLeadSpend,
  useGetLeadSpend,
  getGetLeadSpendQueryKey,
  type SalesDashboardEntry,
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
  const [period, setPeriod] = useState<Period>("day");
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

  const { data: profile } = useQuery<UserProfile>({
    queryKey: ["me"],
    queryFn: fetchMyProfile,
    staleTime: 30_000,
  });

  const [editingPct, setEditingPct] = useState(false);
  const [pctDraft, setPctDraft] = useState("0");
  const [savingPct, setSavingPct] = useState(false);

  // Which sales tile drilldown dialog is open. `null` = closed. The
  // dialog reuses `summary.recentSold` and filters/labels itself based
  // on the selected tile, so any tile click opens the same component
  // with a different focus.
  type SalesTileKey = "sold" | "cancelled" | "net" | "yourCut";
  const [salesDialog, setSalesDialog] = useState<SalesTileKey | null>(null);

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

  const summary = useMemo(() => ({
    soldCount: dashboard?.soldCount ?? 0,
    cancelledCount: dashboard?.cancelledCount ?? 0,
    soldPremium: dashboard?.soldPremium ?? 0,
    cancelledPremium: dashboard?.cancelledPremium ?? 0,
    netPremium: dashboard?.netPremium ?? 0,
    commissionPercent: dashboard?.commissionPercent ?? 0,
    yourCut: dashboard?.yourCut ?? 0,
    recentSold: dashboard?.recentSold ?? [],
    overrideEarned: dashboard?.overrideEarned ?? 0,
    overrideSold: dashboard?.overrideSold ?? 0,
    overrideCancelled: dashboard?.overrideCancelled ?? 0,
    overridesByTeammate: dashboard?.overridesByTeammate ?? [],
  }), [dashboard]);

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
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Page header */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            Track sold policies, cancellations, and your commission.
          </p>
        </div>
        {/* Top-right cluster: global lead search + period picker. The
            search lets the agent jump to a lead by name, phone, policy
            number, or last-4 SSN from anywhere on the dashboard. */}
        <div className="flex items-center gap-2 flex-wrap">
          <GlobalLeadSearch />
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

      {/* Sales tiles — compact KPI row + a big "Earnings" card below
          that mirrors the Lead Spend layout (5xl/6xl headline numbers).
          Every tile is a button that opens a per-tile breakdown dialog
          listing the contributing leads with profile + source info. */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Tile
          label="Leads Sold"
          sub={`${fmtMoney(summary.soldPremium)} premium ${windowSubLabel}`}
          value={String(summary.soldCount)}
          accent="emerald"
          Icon={TrendingUp}
          loading={isLoading}
          testId="tile-sold"
          onClick={() => setSalesDialog("sold")}
        />
        <Tile
          label="Cancellations"
          sub={`${fmtMoney(summary.cancelledPremium)} premium`}
          value={String(summary.cancelledCount)}
          accent="rose"
          Icon={TrendingDown}
          loading={isLoading}
          testId="tile-cancelled"
          onClick={() => setSalesDialog("cancelled")}
        />
      </div>

      {/* Earnings card — Net Annual Premium + Your Cut in the same big
          format as the Lead Spend tile. Clicking the card opens the
          same breakdown dialog. We keep the two halves visually
          separate (headline number + footer row each) so the agent can
          read both KPIs without context-switching. */}
      <div
        className="bg-card border rounded-xl p-6 hover:border-primary/40 hover:shadow-sm cursor-pointer transition-colors"
        role="button"
        tabIndex={0}
        onClick={() => setSalesDialog("net")}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setSalesDialog("net");
          }
        }}
        data-testid="tile-earnings"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Net Annual Premium */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <div className="flex items-center gap-2">
                <DollarSign className="w-4 h-4 text-indigo-600" />
                <h2 className="text-sm font-semibold text-foreground">
                  Net Annual Premium
                </h2>
              </div>
              <span className="text-[11px] text-muted-foreground uppercase tracking-wide">
                Tap for details
              </span>
            </div>
            <p className="text-xs text-muted-foreground mb-3">
              Sold premium minus cancellations {windowSubLabel}.
            </p>
            <div
              className="text-5xl md:text-6xl font-bold text-foreground tabular-nums tracking-tight"
              data-testid="tile-net-amount"
            >
              {isLoading ? "—" : fmtMoney(summary.netPremium)}
            </div>
            <div className="pt-4 mt-4 border-t grid grid-cols-2 gap-4">
              <div>
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                  Sold premium
                </div>
                <div className="text-lg font-semibold tabular-nums text-emerald-700 mt-1">
                  {fmtMoney(summary.soldPremium)}
                </div>
              </div>
              <div>
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                  Cancelled
                </div>
                <div className="text-lg font-semibold tabular-nums text-rose-700 mt-1">
                  −{fmtMoney(summary.cancelledPremium)}
                </div>
              </div>
            </div>
          </div>

          {/* Your Cut — same layout as the panel on the left so the
              two big numbers line up visually. The commission editor
              now lives inline under the headline so the agent can
              tweak their cut without leaving the dashboard. While
              editing, the outer click-to-open-dialog is suppressed so
              the inputs behave normally. */}
          <div
            className="md:border-l md:pl-6"
            role={editingPct ? undefined : "button"}
            tabIndex={editingPct ? undefined : 0}
            onClick={(e) => {
              if (editingPct) return;
              e.stopPropagation();
              setSalesDialog("yourCut");
            }}
            onKeyDown={(e) => {
              if (editingPct) return;
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                e.stopPropagation();
                setSalesDialog("yourCut");
              }
            }}
            data-testid="tile-cut"
          >
            <div className="flex items-center justify-between mb-1 gap-2">
              <div className="flex items-center gap-2">
                <Trophy className="w-4 h-4 text-amber-600" />
                <h2 className="text-sm font-semibold text-foreground">
                  Your Cut
                </h2>
              </div>
              <span className="text-[11px] text-muted-foreground uppercase tracking-wide">
                {summary.commissionPercent}% commission
              </span>
            </div>
            <p className="text-xs text-muted-foreground mb-3">
              Your share of every net annual premium dollar {windowSubLabel}.
            </p>
            <div
              className="text-5xl md:text-6xl font-bold text-foreground tabular-nums tracking-tight"
              data-testid="tile-cut-amount"
            >
              {isLoading ? "—" : fmtMoney(summary.yourCut)}
            </div>

            {/* Inline commission editor. Sits right under the headline
                so it's directly attached to the percentage shown
                above. All buttons stopPropagation so clicks here do
                not open the breakdown dialog. */}
            <div
              className="mt-4 rounded-lg border bg-muted/30 p-3"
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-2">
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                  Commission rate
                </div>
                {!editingPct && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7"
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingPct(true);
                    }}
                    data-testid="commission-edit"
                  >
                    <Pencil className="w-3 h-3 mr-1" /> Edit
                  </Button>
                )}
              </div>
              {editingPct ? (
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Input
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      value={pctDraft}
                      onChange={(e) => setPctDraft(e.target.value)}
                      disabled={savingPct}
                      className="pr-8 h-8"
                      data-testid="commission-input"
                      onClick={(e) => e.stopPropagation()}
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground pointer-events-none">
                      %
                    </span>
                  </div>
                  <Button
                    size="sm"
                    className="h-8"
                    onClick={(e) => {
                      e.stopPropagation();
                      savePct();
                    }}
                    disabled={savingPct}
                    data-testid="commission-save"
                  >
                    <Check className="w-4 h-4" />
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8"
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingPct(false);
                      setPctDraft(String(profile?.commissionPercent ?? 0));
                    }}
                    disabled={savingPct}
                  >
                    <X className="w-4 h-4" />
                  </Button>
                </div>
              ) : (
                <div className="flex items-baseline gap-1">
                  <span className="text-2xl font-bold text-foreground tabular-nums">
                    {summary.commissionPercent}
                  </span>
                  <span className="text-sm text-muted-foreground">%</span>
                  <span className="ml-2 text-[11px] text-muted-foreground">
                    of every net annual premium dollar
                  </span>
                </div>
              )}
            </div>

            <div className="pt-4 mt-4 border-t grid grid-cols-2 gap-4">
              <div>
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                  Net premium
                </div>
                <div className="text-lg font-semibold tabular-nums text-foreground mt-1">
                  {fmtMoney(summary.netPremium)}
                </div>
              </div>
              <div>
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                  × {summary.commissionPercent}%
                </div>
                <div className="text-lg font-semibold tabular-nums text-amber-700 mt-1">
                  {fmtMoney(summary.yourCut)}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Single drilldown dialog — re-rendered with whatever tile the
          user just clicked. Lives at the page level so the override
          tiles below could be hooked up the same way later. */}
      <SalesBreakdownDialog
        open={salesDialog !== null}
        tile={salesDialog}
        entries={summary.recentSold}
        commissionPercent={summary.commissionPercent}
        netPremium={summary.netPremium}
        yourCut={summary.yourCut}
        windowLabel={windowLabel}
        onClose={() => setSalesDialog(null)}
      />

      {/* Team overrides — only renders for team owners with at least
          one teammate sale (or cancellation) inside the active window. */}
      {hasOverrides && (
        <div className="bg-card border rounded-xl p-5">
          <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-violet-600" />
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
                        o.cancelledAt ? "text-rose-600 line-through" : "text-violet-700",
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

      {/* Activity analytics — independent of the period selector. The
          phone-call card is always "today" and the spend card is always
          "this week" (matches how agents talk about those metrics). */}
      <ActivitySection />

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
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : "bg-rose-50 text-rose-700 border-rose-200",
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
                            ? "text-emerald-700"
                            : "text-rose-700",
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
function ActivitySection() {
  const { toast } = useToast();
  const qc = useQueryClient();
  // Independent period from the sales section above so the agent can,
  // e.g., look at this month's sales but today's outreach activity.
  const [period, setPeriod] = useState<Period>("day");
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
    appointmentSet: 0, wrongNumber: 0, untagged: 0,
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

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-foreground">Outreach Activity</h2>
          <p className="text-xs text-muted-foreground">
            Phone call breakdown and lead spend.
          </p>
        </div>
        <Select value={period} onValueChange={(v) => setPeriod(v as Period)}>
          <SelectTrigger className="w-40" data-testid="activity-period-select">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="day">Today</SelectItem>
            <SelectItem value="week">This Week</SelectItem>
            <SelectItem value="month">This Month</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-4">
        {/* Calls breakdown — compact horizontal strip of icons */}
        <div className="bg-card border rounded-xl p-4" data-testid="tile-calls-today">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <PhoneCall className="w-4 h-4 text-blue-600" />
              <h2 className="text-sm font-semibold text-foreground">Phone Calls — {subTitle}</h2>
            </div>
            <span className="text-xl font-bold text-foreground tabular-nums" data-testid="calls-today-total">
              {isLoading ? "—" : calls.total}
            </span>
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
            <CallChip icon={PhoneCall}     label="Contacted"    value={calls.contacted}      tone="emerald" testId="calls-contacted"  />
            <CallChip icon={CalendarCheck} label="Appt set"     value={calls.appointmentSet} tone="amber"   testId="calls-appt"       />
            <CallChip icon={Voicemail}     label="Voicemail"    value={calls.voicemail}      tone="indigo"  testId="calls-voicemail"  />
            <CallChip icon={PhoneMissed}   label="No answer"    value={calls.noAnswer}       tone="slate"   testId="calls-no-answer"  />
            <CallChip icon={PhoneOff}      label="Wrong number" value={calls.wrongNumber}    tone="rose"    testId="calls-wrong"      />
            <CallChip icon={PhoneCall}     label="Untagged"     value={calls.untagged}       tone="muted"   testId="calls-untagged"   />
          </div>
          {calls.untagged > 0 && (
            <p className="text-[11px] text-muted-foreground mt-3">
              Tag the outcome on a lead's activity timeline to roll calls into the right bucket.
            </p>
          )}
        </div>

        {/* Lead spend — full-width, large format. The card itself is
            clickable when not editing so it matches the other
            dashboard tiles; the Edit button stops propagation so the
            dialog doesn't fight the editor. */}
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
              <Banknote className="w-4 h-4 text-emerald-600" />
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
    </div>
  );
}

type CallTone = "emerald" | "indigo" | "amber" | "slate" | "rose" | "muted";

const CALL_TONE: Record<CallTone, { text: string; bg: string }> = {
  emerald: { text: "text-emerald-700", bg: "bg-emerald-50" },
  indigo:  { text: "text-indigo-700",  bg: "bg-indigo-50"  },
  amber:   { text: "text-amber-700",   bg: "bg-amber-50"   },
  slate:   { text: "text-slate-600",   bg: "bg-slate-50"   },
  rose:    { text: "text-rose-700",    bg: "bg-rose-50"    },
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
}: {
  icon: typeof PhoneCall;
  label: string;
  value: number;
  tone: CallTone;
  testId?: string;
}) {
  const t = CALL_TONE[tone];
  return (
    <div
      className="flex items-center gap-2 rounded-lg border bg-background/40 px-2.5 py-2"
      data-testid={testId}
    >
      <div className={cn("w-7 h-7 rounded-md flex items-center justify-center shrink-0", t.bg, t.text)}>
        <Icon className="w-3.5 h-3.5" />
      </div>
      <div className="min-w-0 leading-tight">
        <div className="text-base font-bold tabular-nums text-foreground">{value}</div>
        <div className="text-[11px] text-muted-foreground truncate">{label}</div>
      </div>
    </div>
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
  const accentClass = {
    emerald: "bg-emerald-50 text-emerald-700",
    rose: "bg-rose-50 text-rose-700",
    indigo: "bg-indigo-50 text-indigo-700",
    amber: "bg-amber-50 text-amber-700",
    violet: "bg-violet-50 text-violet-700",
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

/**
 * Drilldown dialog for the Sales tiles. Reuses `summary.recentSold`
 * (sold + cancelled events in the active window) and filters/labels
 * itself based on which tile the user clicked. Each row links to the
 * lead profile and surfaces the lead's mortgage company + freshness
 * tag as the closest available "where the lead came from" signal —
 * the schema does not yet have a dedicated lead-source column.
 */
function SalesBreakdownDialog({
  open,
  tile,
  entries,
  commissionPercent,
  netPremium,
  yourCut,
  windowLabel,
  onClose,
}: {
  open: boolean;
  tile: "sold" | "cancelled" | "net" | "yourCut" | null;
  entries: SalesDashboardEntry[];
  commissionPercent: number;
  netPremium: number;
  yourCut: number;
  windowLabel: string;
  onClose: () => void;
}) {
  // Filter the recent list to match what the clicked tile is showing.
  // "net" and "yourCut" show everything (both sold + cancelled) since
  // the headline number is computed from both.
  const filtered = useMemo(() => {
    if (!tile) return [];
    if (tile === "sold") return entries.filter((e) => e.status === "sold");
    if (tile === "cancelled")
      return entries.filter((e) => e.status === "cancelled");
    return entries;
  }, [tile, entries]);

  const meta = (() => {
    switch (tile) {
      case "sold":
        return {
          title: "Leads Sold",
          description: `Each sale that landed in ${windowLabel}. Tap a lead to open the profile.`,
        };
      case "cancelled":
        return {
          title: "Cancellations",
          description: `Sales that were clawed back in ${windowLabel}.`,
        };
      case "net":
        return {
          title: "Net Annual Premium",
          description: `Sold premium minus cancelled premium for ${windowLabel}.`,
        };
      case "yourCut":
        return {
          title: "Your Cut",
          description: `${commissionPercent}% of net annual premium for ${windowLabel}.`,
        };
      default:
        return { title: "", description: "" };
    }
  })();

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle data-testid="sales-dialog-title">{meta.title}</DialogTitle>
          <DialogDescription>{meta.description}</DialogDescription>
        </DialogHeader>

        {/* Quick math summary for the "net" / "yourCut" views so the
            agent sees how the headline number is built up. */}
        {(tile === "net" || tile === "yourCut") && (
          <div className="rounded-lg border bg-muted/30 p-4 grid grid-cols-2 gap-3 text-sm">
            <Row label="Net premium" value={fmtMoney(netPremium)} />
            <Row
              label={`× ${commissionPercent}% commission`}
              value={fmtMoney(yourCut)}
              bold
            />
          </div>
        )}

        {filtered.length === 0 ? (
          <div className="py-10 text-center text-sm text-muted-foreground">
            No matching leads in {windowLabel}.
          </div>
        ) : (
          <ul className="divide-y" data-testid="sales-dialog-list">
            {filtered.map((e) => (
              <li key={e.leadId + e.soldAt} className="py-3">
                <Link
                  href={`/leads/${e.leadId}`}
                  onClick={onClose}
                  className="block -mx-2 px-2 py-1.5 rounded-md hover:bg-muted/50"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-sm text-foreground truncate">
                          {e.leadName}
                        </span>
                        <Badge
                          variant="outline"
                          className={cn(
                            "text-[10px] py-0 px-1.5 font-normal",
                            e.status === "sold"
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : "bg-rose-50 text-rose-700 border-rose-200",
                          )}
                        >
                          {e.status === "sold" ? "Sold" : "Cancelled"}
                        </Badge>
                        {!e.isMine && (
                          <Badge
                            variant="outline"
                            className="text-[10px] py-0 px-1.5 font-normal bg-muted/60"
                          >
                            Teammate
                          </Badge>
                        )}
                        <span className="text-[11px] text-muted-foreground">
                          · {e.stage}
                        </span>
                      </div>

                      {/* Profile + source row. We surface the
                          mortgage company + freshness as the closest
                          "where this lead came from" signal until a
                          dedicated lead-source field is added. */}
                      <div className="mt-1.5 flex items-center gap-3 flex-wrap text-[11px] text-muted-foreground">
                        {e.phone && (
                          <span className="inline-flex items-center gap-1">
                            <Phone className="w-3 h-3" />
                            {e.phone}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1">
                          <Building2 className="w-3 h-3" />
                          {e.mortgageCompany || "No mortgage company on file"}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Sparkles className="w-3 h-3" />
                          {e.freshness === "fresh" ? "Fresh lead" : "Aged lead"}
                        </span>
                      </div>

                      <div className="text-[11px] text-muted-foreground mt-1">
                        {new Date(e.soldAt).toLocaleString()}
                      </div>
                    </div>

                    <div className="text-right flex-shrink-0">
                      <div
                        className={cn(
                          "text-sm font-semibold tabular-nums",
                          e.status === "sold"
                            ? "text-emerald-700"
                            : "text-rose-700",
                        )}
                      >
                        {e.status === "cancelled" ? "−" : ""}
                        {fmtMoney(e.annualPremium)}
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        annual premium
                      </div>
                      {tile === "yourCut" && (
                        <div className="text-[10px] text-amber-700 mt-0.5">
                          your cut{" "}
                          {fmtMoney(
                            (e.status === "cancelled" ? -1 : 1) *
                              (e.annualPremium * commissionPercent) /
                              100,
                          )}
                        </div>
                      )}
                      <div className="text-[10px] text-primary mt-1 inline-flex items-center gap-1">
                        Open profile <ExternalLink className="w-3 h-3" />
                      </div>
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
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
