import { useMemo } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Download, CalendarDays, CalendarRange } from "lucide-react";
import { Button } from "@/components/ui/button";
import { customFetch } from "@workspace/api-client-react";

type HistoryRow = {
  key: string;
  start: string;
  end: string;
  soldCount: number;
  cancelledCount: number;
  soldPremium: number;
  cancelledPremium: number;
  netPremium: number;
  yourCut: number;
};
type HistoryResponse = {
  commissionPercent: number;
  weeks: HistoryRow[];
  months: HistoryRow[];
};

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function fmtMoney(n: number): string {
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
}

function fmtWeekLabel(startIso: string, endIso: string): string {
  const s = new Date(startIso);
  const e = new Date(endIso);
  e.setDate(e.getDate() - 1);
  const sameMonth = s.getMonth() === e.getMonth() && s.getFullYear() === e.getFullYear();
  const sMon = s.toLocaleString("en-US", { month: "short" });
  const eMon = e.toLocaleString("en-US", { month: "short" });
  if (sameMonth) {
    return `${sMon} ${s.getDate()}–${e.getDate()}, ${s.getFullYear()}`;
  }
  return `${sMon} ${s.getDate()} – ${eMon} ${e.getDate()}, ${e.getFullYear()}`;
}

function fmtMonthLabel(startIso: string): string {
  const d = new Date(startIso);
  return `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`;
}

/**
 * Builds a CSV string from the given history rows. Format mirrors
 * the on-screen table so the download is recognizable when opened
 * in Excel / Google Sheets.
 */
function toCsv(
  rows: HistoryRow[],
  labelHeader: string,
  labelOf: (r: HistoryRow) => string,
): string {
  const header = [
    labelHeader,
    "Start",
    "End",
    "Sold Count",
    "Cancelled Count",
    "Sold Premium",
    "Cancelled Premium",
    "Net Premium",
    "Your Commission",
  ];
  const escape = (v: string | number) => {
    const s = String(v);
    if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const lines = [header.map(escape).join(",")];
  for (const r of rows) {
    const endLabel = (() => {
      const e = new Date(r.end);
      e.setDate(e.getDate() - 1);
      return e.toISOString().slice(0, 10);
    })();
    lines.push(
      [
        labelOf(r),
        r.start.slice(0, 10),
        endLabel,
        r.soldCount,
        r.cancelledCount,
        r.soldPremium.toFixed(2),
        r.cancelledPremium.toFixed(2),
        r.netPremium.toFixed(2),
        r.yourCut.toFixed(2),
      ]
        .map(escape)
        .join(","),
    );
  }
  return lines.join("\n");
}

function downloadCsv(filename: string, csv: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function HistoryPage() {
  const { data, isLoading, error } = useQuery<HistoryResponse>({
    queryKey: ["/api/dashboard/history"],
    queryFn: () => customFetch("/api/dashboard/history") as Promise<HistoryResponse>,
  });

  const weeks = data?.weeks ?? [];
  const months = data?.months ?? [];

  const weekTotals = useMemo(() => totalsOf(weeks), [weeks]);
  const monthTotals = useMemo(() => totalsOf(months), [months]);

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-6">
      <div>
        <Link href="/" className="-ml-2 inline-flex h-9 items-center justify-center rounded-md px-3 hover:bg-accent hover:text-accent-foreground text-sm font-medium transition-colors" data-testid="history-back">
          <ArrowLeft className="w-4 h-4 mr-1" /> Back to dashboard
        </Link>
      </div>

      <div>
        <h1 className="text-2xl font-bold tracking-tight">Premium &amp; Commission History</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Every week (Mon–Sun) and every month with sales or cancellations,
          rolled up automatically. Use the download buttons to save a CSV copy.
          {data && (
            <>
              {" "}Commission shown at your current rate of{" "}
              <span className="font-semibold">{data.commissionPercent}%</span>.
            </>
          )}
        </p>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-lg p-3 text-sm dark:bg-rose-950/40 dark:text-rose-200 dark:border-rose-900">
          Couldn't load history. Please refresh and try again.
        </div>
      )}

      <HistoryTable
        title="Weekly history"
        subtitle="Each row covers Monday 00:00 through Sunday 23:59."
        Icon={CalendarDays}
        rows={weeks}
        labelHeader="Week"
        labelOf={(r) => fmtWeekLabel(r.start, r.end)}
        totals={weekTotals}
        loading={isLoading}
        downloadName="policypilot-weekly-history.csv"
        emptyMsg="No completed weeks with activity yet."
      />

      <HistoryTable
        title="Monthly history"
        subtitle="Each row is one calendar month, totals reset on the 1st."
        Icon={CalendarRange}
        rows={months}
        labelHeader="Month"
        labelOf={(r) => fmtMonthLabel(r.start)}
        totals={monthTotals}
        loading={isLoading}
        downloadName="policypilot-monthly-history.csv"
        emptyMsg="No months with activity yet."
      />
    </div>
  );
}

type Totals = {
  soldCount: number;
  cancelledCount: number;
  soldPremium: number;
  cancelledPremium: number;
  netPremium: number;
  yourCut: number;
};

function totalsOf(rows: HistoryRow[]): Totals {
  return rows.reduce<Totals>(
    (acc, r) => ({
      soldCount: acc.soldCount + r.soldCount,
      cancelledCount: acc.cancelledCount + r.cancelledCount,
      soldPremium: acc.soldPremium + r.soldPremium,
      cancelledPremium: acc.cancelledPremium + r.cancelledPremium,
      netPremium: acc.netPremium + r.netPremium,
      yourCut: acc.yourCut + r.yourCut,
    }),
    {
      soldCount: 0,
      cancelledCount: 0,
      soldPremium: 0,
      cancelledPremium: 0,
      netPremium: 0,
      yourCut: 0,
    },
  );
}

/**
 * Renders one history table (weekly or monthly) plus its header,
 * totals row and CSV download button. Both tables share the same
 * column layout so they look like siblings on the page.
 */
function HistoryTable({
  title,
  subtitle,
  Icon,
  rows,
  labelHeader,
  labelOf,
  totals,
  loading,
  downloadName,
  emptyMsg,
}: {
  title: string;
  subtitle: string;
  Icon: typeof CalendarDays;
  rows: HistoryRow[];
  labelHeader: string;
  labelOf: (r: HistoryRow) => string;
  totals: Totals;
  loading: boolean;
  downloadName: string;
  emptyMsg: string;
}) {
  return (
    <section className="bg-card border rounded-xl">
      <header className="flex items-center justify-between gap-3 p-4 sm:p-5 border-b">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300 flex items-center justify-center">
            <Icon className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold">{title}</h2>
            <p className="text-xs text-muted-foreground">{subtitle}</p>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={rows.length === 0}
          onClick={() =>
            downloadCsv(downloadName, toCsv(rows, labelHeader, labelOf))
          }
          data-testid={`download-${downloadName}`}
        >
          <Download className="w-4 h-4 mr-1" /> Download CSV
        </Button>
      </header>

      {loading ? (
        <div className="p-6 text-sm text-muted-foreground">Loading…</div>
      ) : rows.length === 0 ? (
        <div className="p-6 text-sm text-muted-foreground">{emptyMsg}</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm whitespace-nowrap min-w-full">
            <thead className="text-[11px] uppercase tracking-wide text-muted-foreground bg-muted/40">
              <tr>
                <th className="text-left font-medium px-4 py-2">{labelHeader}</th>
                <th className="text-right font-medium px-4 py-2">Sold</th>
                <th className="text-right font-medium px-4 py-2">Cancelled</th>
                <th className="text-right font-medium px-4 py-2">Sold $</th>
                <th className="text-right font-medium px-4 py-2">Cancelled $</th>
                <th className="text-right font-medium px-4 py-2">Net Premium</th>
                <th className="text-right font-medium px-4 py-2">Your Commission</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((r) => (
                <tr key={r.key} className="hover:bg-muted/30">
                  <td className="px-4 py-2 font-medium">{labelOf(r)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{r.soldCount}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{r.cancelledCount}</td>
                  <td className="px-4 py-2 text-right tabular-nums text-violet-700 dark:text-violet-400">
                    {fmtMoney(r.soldPremium)}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums text-rose-700 dark:text-rose-300">
                    {r.cancelledPremium > 0 ? `−${fmtMoney(r.cancelledPremium)}` : fmtMoney(0)}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums text-blue-700 dark:text-blue-400 font-semibold">
                    {fmtMoney(r.netPremium)}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums text-emerald-700 dark:text-emerald-300 font-semibold">
                    {fmtMoney(r.yourCut)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-muted/40 border-t">
              <tr className="text-sm font-semibold">
                <td className="px-4 py-2">Totals</td>
                <td className="px-4 py-2 text-right tabular-nums">{totals.soldCount}</td>
                <td className="px-4 py-2 text-right tabular-nums">{totals.cancelledCount}</td>
                <td className="px-4 py-2 text-right tabular-nums text-violet-700 dark:text-violet-400">
                  {fmtMoney(totals.soldPremium)}
                </td>
                <td className="px-4 py-2 text-right tabular-nums text-rose-700 dark:text-rose-300">
                  {totals.cancelledPremium > 0 ? `−${fmtMoney(totals.cancelledPremium)}` : fmtMoney(0)}
                </td>
                <td className="px-4 py-2 text-right tabular-nums text-blue-700 dark:text-blue-400">
                  {fmtMoney(totals.netPremium)}
                </td>
                <td className="px-4 py-2 text-right tabular-nums text-emerald-700 dark:text-emerald-300">
                  {fmtMoney(totals.yourCut)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}
