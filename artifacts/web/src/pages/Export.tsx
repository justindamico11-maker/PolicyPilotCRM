import { useState } from "react";
import {
  Download,
  FileSpreadsheet,
  Users,
  Activity,
  Clock,
  BarChart2,
  ChevronDown,
  Check,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { useAuth } from "@clerk/react";

type Format = "csv" | "xlsx";

const FORMAT_OPTIONS: { value: Format; label: string; desc: string }[] = [
  {
    value: "csv",
    label: "CSV",
    desc: "Opens in Google Sheets, Excel, or Numbers",
  },
  {
    value: "xlsx",
    label: "Excel (.xlsx)",
    desc: "Native Excel format — best for formatting",
  },
];

const EXPORTS = [
  {
    key: "dashboard",
    icon: BarChart2,
    title: "Dashboard Snapshot",
    description:
      "Everything on the dashboard for the chosen window: sold/cancelled premium, retention, your cut, calls, texts, contact rate, lead spend, and ROI.",
    accent: "emerald",
  },
  {
    key: "summary",
    icon: BarChart2,
    title: "Performance Summary",
    description:
      "Per-agent totals: leads, sold deals, cancellations, annual premium, close rate, and estimated commission earned.",
    accent: "emerald",
  },
  {
    key: "leads",
    icon: Users,
    title: "Leads & Policy Data",
    description:
      "Every lead with contact info, pipeline stage, carrier, coverage, annual premium, sold/cancelled dates, and notes.",
    accent: "blue",
  },
  {
    key: "activities",
    icon: Activity,
    title: "Activity Log",
    description:
      "All calls, texts, stage changes, and status updates across every lead — with timestamps and outcomes.",
    accent: "violet",
  },
  {
    key: "time",
    icon: Clock,
    title: "Time Clock Records",
    description:
      "Every clock-in / clock-out session with duration in hours (decimal and hh mm format) and any notes.",
    accent: "amber",
  },
] as const;

type ExportKey = (typeof EXPORTS)[number]["key"];

const ACCENT_CLASSES: Record<string, string> = {
  emerald: "bg-emerald-500/10 text-emerald-600 border-emerald-200",
  blue: "bg-blue-500/10 text-blue-600 border-blue-200",
  violet: "bg-violet-500/10 text-violet-600 border-violet-200",
  amber: "bg-amber-500/10 text-amber-600 border-amber-200",
};

function FormatPicker({
  value,
  onChange,
}: {
  value: Format;
  onChange: (v: Format) => void;
}) {
  const [open, setOpen] = useState(false);
  const selected = FORMAT_OPTIONS.find((o) => o.value === value)!;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex items-center gap-1.5 text-xs border rounded-md px-2.5 py-1.5 bg-background hover:bg-muted transition-colors text-foreground"
        >
          <FileSpreadsheet className="w-3.5 h-3.5 text-muted-foreground" />
          {selected.label}
          <ChevronDown className="w-3 h-3 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-52 p-1" sideOffset={4}>
        {FORMAT_OPTIONS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            onClick={() => {
              onChange(opt.value);
              setOpen(false);
            }}
            className="w-full text-left px-3 py-2 rounded-md hover:bg-muted transition-colors flex items-start gap-2"
          >
            <Check
              className={cn(
                "w-3.5 h-3.5 mt-0.5 flex-shrink-0",
                value === opt.value ? "text-primary" : "text-transparent",
              )}
            />
            <div>
              <div className="text-sm font-medium text-foreground">{opt.label}</div>
              <div className="text-xs text-muted-foreground mt-0.5">{opt.desc}</div>
            </div>
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}

// Window options for the Dashboard Snapshot — mirror the periods the
// home dashboard supports. Each option resolves to a [start, end) pair
// (end exclusive). "All time" returns nulls so the API falls through
// to its default (current month) — replaced inline below with a wide
// epoch→now window.
type WindowKey = "thisWeek" | "thisMonth" | "last30" | "thisYear" | "allTime";
const WINDOW_OPTIONS: { value: WindowKey; label: string }[] = [
  { value: "thisWeek", label: "This week" },
  { value: "thisMonth", label: "This month" },
  { value: "last30", label: "Last 30 days" },
  { value: "thisYear", label: "This year" },
  { value: "allTime", label: "All time" },
];

function resolveWindow(key: WindowKey): { start: Date; end: Date; label: string } {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrow = new Date(todayStart);
  tomorrow.setDate(tomorrow.getDate() + 1);
  switch (key) {
    case "thisWeek": {
      // Monday-anchored week to match the rest of the dashboard.
      const day = todayStart.getDay();
      const offset = day === 0 ? 6 : day - 1;
      const start = new Date(todayStart);
      start.setDate(start.getDate() - offset);
      return { start, end: tomorrow, label: "This week" };
    }
    case "thisMonth":
      return {
        start: new Date(now.getFullYear(), now.getMonth(), 1),
        end: new Date(now.getFullYear(), now.getMonth() + 1, 1),
        label: "This month",
      };
    case "last30": {
      const start = new Date(todayStart);
      start.setDate(start.getDate() - 29);
      return { start, end: tomorrow, label: "Last 30 days" };
    }
    case "thisYear":
      return {
        start: new Date(now.getFullYear(), 0, 1),
        end: new Date(now.getFullYear() + 1, 0, 1),
        label: `${now.getFullYear()} (year to date)`,
      };
    case "allTime":
      return {
        start: new Date(2000, 0, 1),
        end: tomorrow,
        label: "All time",
      };
  }
}

function WindowPicker({
  value,
  onChange,
}: {
  value: WindowKey;
  onChange: (v: WindowKey) => void;
}) {
  const [open, setOpen] = useState(false);
  const selected = WINDOW_OPTIONS.find((o) => o.value === value)!;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex items-center gap-1.5 text-xs border rounded-md px-2.5 py-1.5 bg-background hover:bg-muted transition-colors text-foreground"
        >
          <Clock className="w-3.5 h-3.5 text-muted-foreground" />
          {selected.label}
          <ChevronDown className="w-3 h-3 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-44 p-1" sideOffset={4}>
        {WINDOW_OPTIONS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            onClick={() => {
              onChange(opt.value);
              setOpen(false);
            }}
            className="w-full text-left px-3 py-2 rounded-md hover:bg-muted transition-colors flex items-center gap-2"
          >
            <Check
              className={cn(
                "w-3.5 h-3.5 flex-shrink-0",
                value === opt.value ? "text-primary" : "text-transparent",
              )}
            />
            <span className="text-sm text-foreground">{opt.label}</span>
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}

export default function ExportPage() {
  const { toast } = useToast();
  const { getToken } = useAuth();
  const [formats, setFormats] = useState<Record<ExportKey, Format>>({
    dashboard: "csv",
    summary: "csv",
    leads: "csv",
    activities: "csv",
    time: "csv",
  });
  const [loading, setLoading] = useState<Record<ExportKey, boolean>>({
    dashboard: false,
    summary: false,
    leads: false,
    activities: false,
    time: false,
  });
  // Window selector lives only on the Dashboard Snapshot card; the
  // other exports are all-time by definition.
  const [dashboardWindow, setDashboardWindow] = useState<WindowKey>("thisMonth");

  const setFormat = (key: ExportKey, fmt: Format) =>
    setFormats((prev) => ({ ...prev, [key]: fmt }));

  const download = async (key: ExportKey) => {
    const fmt = formats[key];
    setLoading((prev) => ({ ...prev, [key]: true }));
    try {
      const token = await getToken();
      // Dashboard snapshot needs the active window — every other export
      // is all-time and ignores the extra params.
      let qs = `format=${fmt}`;
      if (key === "dashboard") {
        const w = resolveWindow(dashboardWindow);
        qs += `&start=${encodeURIComponent(w.start.toISOString())}`;
        qs += `&end=${encodeURIComponent(w.end.toISOString())}`;
        qs += `&windowLabel=${encodeURIComponent(w.label)}`;
      }
      const url = `${window.location.origin}/api/export/${key}?${qs}`;
      const res = await fetch(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: "include",
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as any).error ?? "Export failed");
      }
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") ?? "";
      const match = disposition.match(/filename="?([^"]+)"?/);
      const filename =
        match?.[1] ??
        `${key}_export.${fmt}`;

      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
      toast({ title: "Download started" });
    } catch (err) {
      toast({
        title: "Download failed",
        description: err instanceof Error ? err.message : "Try again.",
        variant: "destructive",
      });
    } finally {
      setLoading((prev) => ({ ...prev, [key]: false }));
    }
  };

  return (
    <div className="p-6 max-w-3xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-foreground">Export Data</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Download your CRM data as a spreadsheet (CSV opens directly in Google Sheets or
          Excel) or as a native Excel file. All exports include your team's data.
        </p>
      </div>

      {/* Export cards */}
      <div className="space-y-3">
        {EXPORTS.map(({ key, icon: Icon, title, description, accent }) => (
          <div
            key={key}
            className="bg-card border rounded-xl p-5 flex flex-col sm:flex-row sm:items-start gap-4"
          >
            {/* Icon */}
            <div
              className={cn(
                "w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0 border",
                ACCENT_CLASSES[accent],
              )}
            >
              <Icon className="w-5 h-5" />
            </div>

            {/* Text */}
            <div className="flex-1 min-w-0">
              <h3 className="text-sm font-semibold text-foreground">{title}</h3>
              <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                {description}
              </p>
            </div>

            {/* Controls */}
            <div className="flex items-center gap-2 flex-shrink-0 flex-wrap justify-start sm:justify-end w-full sm:w-auto mt-2 sm:mt-0">
              {/* Dashboard snapshot gets a window picker so the agent can
                  export "this week", "this month", "this year", etc. */}
              {key === "dashboard" && (
                <WindowPicker
                  value={dashboardWindow}
                  onChange={setDashboardWindow}
                />
              )}
              <FormatPicker
                value={formats[key]}
                onChange={(v) => setFormat(key, v)}
              />
              <Button
                size="sm"
                className="gap-1.5 w-full sm:w-auto"
                onClick={() => download(key)}
                disabled={loading[key]}
              >
                <Download className="w-3.5 h-3.5" />
                {loading[key] ? "Exporting…" : "Download"}
              </Button>
            </div>
          </div>
        ))}
      </div>

      {/* Tips */}
      <div className="bg-muted/40 border rounded-xl p-4 text-xs text-muted-foreground space-y-1">
        <p className="font-medium text-foreground text-sm mb-2">Tips</p>
        <p>
          <span className="font-medium text-foreground">Google Sheets:</span> Choose CSV, then
          in Sheets go to File → Import → Upload the .csv file.
        </p>
        <p>
          <span className="font-medium text-foreground">Excel:</span> Choose Excel (.xlsx) for
          the best experience — column widths are pre-set.
        </p>
        <p>
          <span className="font-medium text-foreground">PDF:</span> Open a spreadsheet in
          Google Sheets or Excel and use File → Print → Save as PDF to get a formatted PDF.
        </p>
      </div>
    </div>
  );
}

