import { useState, useMemo, useEffect } from "react";
import { Link } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  TrendingUp,
  TrendingDown,
  DollarSign,
  Wallet,
  Trophy,
  Calendar as CalendarIcon,
  ChevronRight,
  Pencil,
  Check,
  X,
} from "lucide-react";
import {
  useGetSalesDashboard,
  getGetSalesDashboardQueryKey,
} from "@workspace/api-client-react";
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

function fmtMoney(n: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: n % 1 === 0 ? 0 : 2,
  }).format(n);
}

export default function HomePage() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [period, setPeriod] = useState<Period>("week");

  const { data: dashboard, isLoading } = useGetSalesDashboard(
    { period },
    {
      query: {
        queryKey: getGetSalesDashboardQueryKey({ period }),
        refetchInterval: 60_000,
      },
    },
  );

  const { data: profile } = useQuery<UserProfile>({
    queryKey: ["me"],
    queryFn: fetchMyProfile,
    staleTime: 30_000,
  });

  // Local editor for the commission %. We keep it as a string while the
  // input is open so the user can type freely (including a leading "0.")
  // before we commit a number.
  const [editingPct, setEditingPct] = useState(false);
  const [pctDraft, setPctDraft] = useState("0");
  const [savingPct, setSavingPct] = useState(false);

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
      // Refresh both the cached profile and the dashboard so the
      // "Your cut" tile updates immediately without a manual reload.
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

  // Compute display values from the dashboard payload, with safe
  // fallbacks so the UI always renders something while loading.
  const summary = useMemo(() => {
    return {
      soldCount: dashboard?.soldCount ?? 0,
      cancelledCount: dashboard?.cancelledCount ?? 0,
      soldPremium: dashboard?.soldPremium ?? 0,
      cancelledPremium: dashboard?.cancelledPremium ?? 0,
      netPremium: dashboard?.netPremium ?? 0,
      commissionPercent: dashboard?.commissionPercent ?? 0,
      yourCut: dashboard?.yourCut ?? 0,
      recentSold: dashboard?.recentSold ?? [],
    };
  }, [dashboard]);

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
        <div className="flex items-center gap-2">
          <CalendarIcon className="w-4 h-4 text-muted-foreground" />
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
        </div>
      </div>

      {/* Sales tiles — Sold | Cancelled | Net | Your cut */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Tile
          label="Leads Sold"
          sub={`${summary.soldCount} sold ${PERIOD_LABEL[period].toLowerCase()}`}
          value={fmtMoney(summary.soldPremium)}
          accent="emerald"
          Icon={TrendingUp}
          loading={isLoading}
          testId="tile-sold"
        />
        <Tile
          label="Cancellations"
          sub={`${summary.cancelledCount} cancelled`}
          value={fmtMoney(summary.cancelledPremium)}
          accent="rose"
          Icon={TrendingDown}
          loading={isLoading}
          testId="tile-cancelled"
        />
        <Tile
          label="Net Annual Premium"
          sub="Sold minus cancellations"
          value={fmtMoney(summary.netPremium)}
          accent="indigo"
          Icon={DollarSign}
          loading={isLoading}
          testId="tile-net"
        />
        <Tile
          label="Your Cut"
          sub={`${summary.commissionPercent}% of net premium`}
          value={fmtMoney(summary.yourCut)}
          accent="amber"
          Icon={Trophy}
          loading={isLoading}
          testId="tile-cut"
        />
      </div>

      {/* Commission editor + recent sold list */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Commission card */}
        <div className="bg-card border rounded-xl p-5">
          <div className="flex items-center gap-2 mb-1">
            <Wallet className="w-4 h-4 text-amber-600" />
            <h2 className="text-sm font-semibold text-foreground">
              Commission Rate
            </h2>
          </div>
          <p className="text-xs text-muted-foreground mb-4">
            Your share of every annual premium. Used to compute "Your Cut" on the
            dashboard.
          </p>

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
                  className="pr-8"
                  data-testid="commission-input"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground pointer-events-none">
                  %
                </span>
              </div>
              <Button
                size="sm"
                onClick={savePct}
                disabled={savingPct}
                data-testid="commission-save"
              >
                <Check className="w-4 h-4" />
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setEditingPct(false);
                  setPctDraft(String(profile?.commissionPercent ?? 0));
                }}
                disabled={savingPct}
              >
                <X className="w-4 h-4" />
              </Button>
            </div>
          ) : (
            <div className="flex items-baseline justify-between">
              <div className="flex items-baseline gap-1">
                <span className="text-3xl font-bold text-foreground">
                  {summary.commissionPercent}
                </span>
                <span className="text-lg text-muted-foreground">%</span>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setEditingPct(true)}
                data-testid="commission-edit"
              >
                <Pencil className="w-3.5 h-3.5 mr-1" />
                Edit
              </Button>
            </div>
          )}

          <div className="mt-5 pt-4 border-t space-y-1.5 text-xs text-muted-foreground">
            <Row label="Net premium" value={fmtMoney(summary.netPremium)} />
            <Row
              label={`× ${summary.commissionPercent}%`}
              value={fmtMoney(summary.yourCut)}
              bold
            />
          </div>
        </div>

        {/* Recent sold list */}
        <div className="bg-card border rounded-xl p-5 lg:col-span-2">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                Recent Sold &amp; Cancelled
              </h2>
              <p className="text-xs text-muted-foreground">
                {PERIOD_LABEL[period]}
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
                : `No leads marked sold ${PERIOD_LABEL[period].toLowerCase()} yet. Open a lead and tap "Mark Sold" to start tracking.`}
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

/** Single KPI tile. */
function Tile({
  label,
  sub,
  value,
  Icon,
  accent,
  loading,
  testId,
}: {
  label: string;
  sub: string;
  value: string;
  Icon: typeof TrendingUp;
  accent: "emerald" | "rose" | "indigo" | "amber";
  loading: boolean;
  testId?: string;
}) {
  const accentClass = {
    emerald: "bg-emerald-50 text-emerald-700",
    rose: "bg-rose-50 text-rose-700",
    indigo: "bg-indigo-50 text-indigo-700",
    amber: "bg-amber-50 text-amber-700",
  }[accent];
  return (
    <div className="bg-card border rounded-xl p-5" data-testid={testId}>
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
    </div>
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
