import React, { useMemo } from "react";
import { Link, useParams, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  TrendingUp,
  TrendingDown,
  DollarSign,
  Trophy,
  Phone,
  Building2,
  Sparkles,
  ExternalLink,
} from "lucide-react";
import {
  useGetSalesDashboard,
  getGetSalesDashboardQueryKey,
  useGetActivityDashboard,
  getGetActivityDashboardQueryKey,
  type SalesDashboardEntry,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { fetchMyProfile, type UserProfile } from "@/lib/api-users";

type TileKey = "sold" | "cancelled" | "net" | "yourCut";
type Period = "day" | "week" | "month";

const VALID_TILES: TileKey[] = ["sold", "cancelled", "net", "yourCut"];

function fmtMoney(n: number): string {
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
}

/** Money: "$" + digits both inherit the parent text color. */
function Money({ n }: { n: number }) {
  return <>{fmtMoney(n)}</>;
}

function monthWindow(year: number, monthIndex: number): { start: Date; end: Date } {
  const start = new Date(year, monthIndex, 1, 0, 0, 0, 0);
  const end = new Date(year, monthIndex + 1, 1, 0, 0, 0, 0);
  return { start, end };
}

const TILE_META: Record<TileKey, {
  title: string;
  Icon: typeof TrendingUp;
  accent: string;
  describe: (windowLabel: string, commissionPercent: number) => string;
}> = {
  sold: {
    title: "Leads Sold",
    Icon: TrendingUp,
    accent: "text-emerald-700 bg-emerald-50",
    describe: (w) => `Every sale that landed in ${w}. Tap a lead to open the profile.`,
  },
  cancelled: {
    title: "Cancellations",
    Icon: TrendingDown,
    accent: "text-rose-700 bg-rose-50",
    describe: (w) => `Sales that were clawed back in ${w}.`,
  },
  net: {
    title: "Annual Premium",
    Icon: DollarSign,
    accent: "text-indigo-700 bg-indigo-50",
    describe: (w) => `Sold premium minus cancelled premium for ${w}.`,
  },
  yourCut: {
    title: "Your Commission",
    Icon: Trophy,
    accent: "text-emerald-700 bg-emerald-50",
    describe: (w, pct) => `${pct}% of annual premium for ${w}.`,
  },
};

/**
 * Standalone breakdown page reached by clicking a tile on the
 * dashboard. Re-fetches the same sales dashboard the home page is
 * showing (period + optional picked month are passed via query
 * string) and renders a focused per-tile view with the contributing
 * leads. Each lead links to its profile page.
 */
export default function SalesBreakdownPage() {
  const params = useParams<{ tile: string }>();
  const [, navigate] = useLocation();

  // Prefer the browser's back stack so the dashboard restores its
  // exact period/month state (those live in local React state, not
  // the URL). Fall back to a plain navigate when there's nothing to
  // pop — e.g. the user opened this page from a deep link.
  const goBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      window.history.back();
    } else {
      navigate("/");
    }
  };

  // Validate tile param. Unknown tiles fall back to "net" — same
  // safe default the dashboard uses when clicking the Earnings card.
  const tile: TileKey = (VALID_TILES as string[]).includes(params.tile)
    ? (params.tile as TileKey)
    : "net";

  // Query string drives which window we ask the API for. Defaults
  // mirror the home page's initial state ("today", live) so a deep
  // link without params still renders something useful.
  const search = typeof window !== "undefined" ? window.location.search : "";
  const sp = new URLSearchParams(search);
  const periodParam = sp.get("period") as Period | null;
  const period: Period =
    periodParam === "day" || periodParam === "week" || periodParam === "month"
      ? periodParam
      : "day";
  const ymParam = sp.get("ym"); // "YYYY-MM" for picked-month view
  const pickedMonth = (() => {
    if (!ymParam) return null;
    const m = /^(\d{4})-(\d{2})$/.exec(ymParam);
    if (!m) return null;
    return { year: Number(m[1]), month: Number(m[2]) - 1 };
  })();

  const queryInput: { period: Period; start?: string; end?: string } = useMemo(() => {
    if (pickedMonth) {
      const { start, end } = monthWindow(pickedMonth.year, pickedMonth.month);
      return { period: "month", start: start.toISOString(), end: end.toISOString() };
    }
    return { period };
  }, [period, pickedMonth?.year, pickedMonth?.month]);

  const { data: dashboard, isLoading } = useGetSalesDashboard(queryInput, {
    query: {
      queryKey: getGetSalesDashboardQueryKey(queryInput),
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

  const commissionPercent =
    dashboard?.commissionPercent ?? profile?.commissionPercent ?? 0;
  const netPremium = dashboard?.netPremium ?? 0;
  const yourCut = dashboard?.yourCut ?? 0;
  const entries: SalesDashboardEntry[] = dashboard?.recentSold ?? [];

  // What window are we rendering? Mirror the wording the dashboard
  // uses so the labels match across the two screens.
  const windowLabel = (() => {
    if (pickedMonth) {
      const months = [
        "January", "February", "March", "April", "May", "June",
        "July", "August", "September", "October", "November", "December",
      ];
      return `${months[pickedMonth.month]} ${pickedMonth.year}`;
    }
    return period === "day" ? "today" : period === "week" ? "this week" : "this month";
  })();

  const meta = TILE_META[tile];

  const filtered = useMemo(() => {
    if (tile === "sold") return entries.filter((e) => e.status === "sold");
    if (tile === "cancelled")
      return entries.filter((e) => e.status === "cancelled");
    return entries; // net / yourCut → both sold + cancelled
  }, [tile, entries]);

  const headlineValue: React.ReactNode = (() => {
    if (!dashboard) return "—";
    if (tile === "sold")
      return (
        <span className="text-blue-700 dark:text-blue-400">
          {dashboard.soldCount}
        </span>
      );
    if (tile === "cancelled")
      return (
        <span className="text-red-600 dark:text-red-400">
          {dashboard.cancelledCount}
        </span>
      );
    if (tile === "net")
      return (
        <span className="text-blue-700 dark:text-blue-400">
          <Money n={netPremium} />
        </span>
      );
    return (
      <span className="text-emerald-700 dark:text-emerald-300">
        <Money n={yourCut} />
      </span>
    );
  })();

  const headlineSub: React.ReactNode = (() => {
    if (tile === "sold")
      return dashboard ? (
        <>
          <span className="text-blue-700 dark:text-blue-400 font-semibold">
            <Money n={dashboard.soldPremium} />
          </span>{" "}
          premium
        </>
      ) : "";
    if (tile === "cancelled")
      return dashboard ? (
        <>
          <span className="text-red-600 dark:text-red-400 font-semibold">
            <Money n={dashboard.cancelledPremium} />
          </span>{" "}
          clawed back
        </>
      ) : "";
    if (tile === "net") return `Sold − Cancelled`;
    return `${commissionPercent}% of annual premium`;
  })();

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm animate-in fade-in duration-150 flex items-start justify-center p-4 pt-16 overflow-y-auto"
      onClick={goBack}
      data-testid="sales-breakdown-backdrop"
    >
      <div
        className="w-full max-w-2xl max-h-[85vh] overflow-y-auto p-6 space-y-5 bg-card/85 backdrop-blur-xl border-2 border-violet-500/60 rounded-2xl shadow-2xl animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
      {/* Headline card — same visual language as the tile that was
          clicked, so the page feels like an "expanded" version of it. */}
      <div className="bg-card border rounded-xl p-6">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <div
              className={cn(
                "w-9 h-9 rounded-lg flex items-center justify-center",
                meta.accent,
              )}
            >
              <meta.Icon className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-foreground" data-testid="sales-breakdown-title">
                {meta.title}
              </h1>
              <p className="text-xs text-muted-foreground">
                {meta.describe(windowLabel, commissionPercent)}
              </p>
            </div>
          </div>
        </div>

        <div className="text-5xl md:text-6xl font-bold text-foreground tabular-nums tracking-tight mt-4">
          {isLoading ? "—" : headlineValue}
        </div>
        <div className="text-xs text-muted-foreground mt-1">{headlineSub}</div>

        {tile === "sold" && dashboard && (() => {
          const appointmentsSet = activity?.calls?.appointmentSet ?? 0;
          const closeRate =
            appointmentsSet > 0
              ? Math.round((dashboard.soldCount / appointmentsSet) * 100)
              : 0;
          return (
            <div className="mt-5 pt-4 border-t grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                  Close rate
                </div>
                <div className={cn(
                  "text-lg font-semibold tabular-nums mt-1",
                  closeRate > 0
                    ? "text-blue-700 dark:text-blue-400"
                    : "text-foreground",
                )}>
                  {closeRate}%
                </div>
              </div>
              <div>
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                  Cancellations
                </div>
                <div className={cn(
                  "text-lg font-semibold tabular-nums mt-1",
                  dashboard.cancelledCount > 0
                    ? "text-rose-700 dark:text-rose-300"
                    : "text-foreground",
                )}>
                  {dashboard.cancelledCount}
                </div>
              </div>
            </div>
          );
        })()}

        {tile === "net" && dashboard && (() => {
          const avgPolicy =
            dashboard.soldCount > 0
              ? dashboard.soldPremium / dashboard.soldCount
              : 0;
          const showCancelled = dashboard.cancelledPremium > 0;
          return (
            <div className="mt-5 pt-4 border-t grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                  Avg policy
                </div>
                <div className={cn(
                  "text-lg font-semibold tabular-nums mt-1",
                  avgPolicy > 0
                    ? "text-blue-700 dark:text-blue-400"
                    : "text-foreground",
                )}>
                  <Money n={avgPolicy} />
                </div>
              </div>
              {showCancelled && (
                <div>
                  <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                    Cancelled
                  </div>
                  <div className="text-lg font-semibold tabular-nums text-rose-700 dark:text-rose-300 mt-1">
                    −<Money n={dashboard.cancelledPremium} />
                  </div>
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {/* Lead list — the meat of the page. Each row is a Link to the
          lead profile so the agent can drill straight in. When there's
          nothing to show we hide the whole card so there's no awkward
          empty box at the bottom of the modal. */}
      {!isLoading && filtered.length === 0 ? null : (
      <div className="bg-card border rounded-xl p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-foreground">
            {filtered.length} {filtered.length === 1 ? "lead" : "leads"}
          </h2>
          <span className="text-xs text-muted-foreground">{windowLabel}</span>
        </div>

        {isLoading ? (
          <div className="py-12 text-center text-sm text-muted-foreground">
            Loading…
          </div>
        ) : (
          <ul className="divide-y" data-testid="sales-breakdown-list">
            {filtered.map((e) => (
              <li key={e.leadId + e.soldAt} className="py-3">
                <Link
                  href={`/leads/${e.leadId}`}
                  className="block -mx-2 px-2 py-2 rounded-md hover:bg-muted/50"
                  data-testid={`sales-breakdown-row-${e.leadId}`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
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

                    <div className="text-left sm:text-right flex-shrink-0 mt-1 sm:mt-0">
                      <div
                        className={cn(
                          "text-sm font-semibold tabular-nums",
                          e.status === "sold"
                            ? "text-emerald-700"
                            : "text-rose-700",
                        )}
                      >
                        {e.status === "cancelled" ? "−" : ""}
                        <Money n={e.annualPremium} />
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        annual premium
                      </div>
                      {tile === "yourCut" && (
                        <div className="text-[10px] text-amber-700 mt-0.5">
                          your cut{" "}
                          <Money
                            n={
                              ((e.status === "cancelled" ? -1 : 1) *
                                e.annualPremium *
                                commissionPercent) /
                              100
                            }
                          />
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
      </div>
      )}
      </div>
    </div>
  );
}
