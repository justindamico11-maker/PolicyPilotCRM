import { useMemo } from "react";
import { Link, useParams, useLocation } from "wouter";
import {
  ArrowLeft,
  PhoneCall,
  Voicemail,
  PhoneMissed,
  PhoneOff,
  CalendarCheck,
  Phone,
  Building2,
  Sparkles,
  ExternalLink,
} from "lucide-react";
import {
  useGetActivityCalls,
  getGetActivityCallsQueryKey,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type OutcomeKey =
  | "contacted"
  | "voicemail"
  | "no_answer"
  | "appointment_set"
  | "wrong_number"
  | "untagged"
  | "all";
type Period = "day" | "week" | "month";

const VALID_OUTCOMES: OutcomeKey[] = [
  "contacted",
  "voicemail",
  "no_answer",
  "appointment_set",
  "wrong_number",
  "untagged",
  "all",
];

const OUTCOME_META: Record<OutcomeKey, {
  title: string;
  Icon: typeof PhoneCall;
  accent: string;
  describe: (windowLabel: string) => string;
}> = {
  contacted: {
    title: "Contacted",
    Icon: PhoneCall,
    accent: "text-emerald-700 bg-emerald-50",
    describe: (w) => `Calls where you reached the lead in ${w}.`,
  },
  appointment_set: {
    title: "Appointments Set",
    Icon: CalendarCheck,
    accent: "text-amber-700 bg-amber-50",
    describe: (w) => `Calls that led to a booked appointment in ${w}.`,
  },
  voicemail: {
    title: "Voicemail",
    Icon: Voicemail,
    accent: "text-indigo-700 bg-indigo-50",
    describe: (w) => `Calls that went to voicemail in ${w}.`,
  },
  no_answer: {
    title: "No Answer",
    Icon: PhoneMissed,
    accent: "text-slate-700 bg-slate-100 dark:text-slate-300 dark:bg-slate-800",
    describe: (w) => `Calls that rang out with no answer in ${w}.`,
  },
  wrong_number: {
    title: "Wrong Number",
    Icon: PhoneOff,
    accent: "text-rose-700 bg-rose-50",
    describe: (w) => `Calls that turned out to be the wrong number in ${w}.`,
  },
  untagged: {
    title: "Untagged Calls",
    Icon: PhoneCall,
    accent: "text-muted-foreground bg-muted",
    describe: (w) =>
      `Calls in ${w} you haven't classified yet — tag the outcome on the lead's timeline to roll them into the right bucket.`,
  },
  all: {
    title: "All Calls",
    Icon: PhoneCall,
    accent: "text-blue-700 bg-blue-50",
    describe: (w) => `Every outbound call you made in ${w}.`,
  },
};

const OUTCOME_BADGE: Record<string, { label: string; className: string }> = {
  contacted: {
    label: "Contacted",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  appointment_set: {
    label: "Appt set",
    className: "bg-amber-50 text-amber-700 border-amber-200",
  },
  voicemail: {
    label: "Voicemail",
    className: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
  no_answer: {
    label: "No answer",
    className: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
  },
  wrong_number: {
    label: "Wrong number",
    className: "bg-rose-50 text-rose-700 border-rose-200",
  },
  untagged: {
    label: "Untagged",
    className: "bg-muted text-muted-foreground border-border",
  },
};

/**
 * Standalone breakdown page reached by clicking a tile in the
 * dashboard's Outreach Activity strip. Re-fetches the same activity
 * dashboard the home page is showing (period passed via query
 * string) and renders every contributing call with a link straight
 * to the lead's profile.
 */
export default function CallsBreakdownPage() {
  const params = useParams<{ outcome: string }>();
  const [, navigate] = useLocation();

  // Same back-navigation strategy as the sales breakdown page —
  // popping history restores the dashboard's exact in-memory period
  // state. Falls back to "/" for deep links.
  const goBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      window.history.back();
    } else {
      navigate("/");
    }
  };

  const outcome: OutcomeKey = (VALID_OUTCOMES as string[]).includes(params.outcome)
    ? (params.outcome as OutcomeKey)
    : "all";

  const search = typeof window !== "undefined" ? window.location.search : "";
  const sp = new URLSearchParams(search);
  const periodParam = sp.get("period") as Period | null;
  const period: Period =
    periodParam === "day" || periodParam === "week" || periodParam === "month"
      ? periodParam
      : "day";

  const queryInput = useMemo(
    () => ({ period, outcome }),
    [period, outcome],
  );

  const { data, isLoading } = useGetActivityCalls(queryInput, {
    query: {
      queryKey: getGetActivityCallsQueryKey(queryInput),
      refetchInterval: 60_000,
    },
  });

  const calls = data?.calls ?? [];

  const windowLabel =
    period === "day" ? "today" : period === "week" ? "this week" : "this month";

  const meta = OUTCOME_META[outcome];

  return (
    <div className="max-w-3xl mx-auto p-4 sm:p-6 space-y-5">
      <div>
        <Button
          variant="ghost"
          size="sm"
          onClick={goBack}
          className="-ml-2"
          data-testid="calls-breakdown-back"
        >
          <ArrowLeft className="w-4 h-4 mr-1" /> Back to dashboard
        </Button>
      </div>

      {/* Headline card mirrors the chip the user clicked so the page
          feels like an expanded view of it. */}
      <div className="bg-card border rounded-xl p-6">
        <div className="flex items-center gap-2 mb-2">
          <div
            className={cn(
              "w-9 h-9 rounded-lg flex items-center justify-center",
              meta.accent,
            )}
          >
            <meta.Icon className="w-5 h-5" />
          </div>
          <div>
            <h1
              className="text-base font-semibold text-foreground"
              data-testid="calls-breakdown-title"
            >
              {meta.title}
            </h1>
            <p className="text-xs text-muted-foreground">
              {meta.describe(windowLabel)}
            </p>
          </div>
        </div>

        <div className="text-5xl md:text-6xl font-bold text-foreground tabular-nums tracking-tight mt-4">
          {isLoading ? "—" : calls.length}
        </div>
        <div className="text-xs text-muted-foreground mt-1">
          {calls.length === 1 ? "call" : "calls"} · {windowLabel}
        </div>
      </div>

      {/* Lead list — each row links to the lead profile. */}
      <div className="bg-card border rounded-xl p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-foreground">
            {calls.length} {calls.length === 1 ? "call" : "calls"}
          </h2>
          <span className="text-xs text-muted-foreground">{windowLabel}</span>
        </div>

        {isLoading ? (
          <div className="py-12 text-center text-sm text-muted-foreground">
            Loading…
          </div>
        ) : calls.length === 0 ? (
          <div className="py-12 text-center text-sm text-muted-foreground">
            No matching calls in {windowLabel}.
          </div>
        ) : (
          <ul className="divide-y" data-testid="calls-breakdown-list">
            {calls.map((c) => {
              const badge = OUTCOME_BADGE[c.outcome] ?? OUTCOME_BADGE.untagged;
              return (
                <li key={c.activityId} className="py-3">
                  <Link
                    href={`/leads/${c.leadId}`}
                    className="block -mx-2 px-2 py-2 rounded-md hover:bg-muted/50"
                    data-testid={`calls-breakdown-row-${c.activityId}`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-medium text-sm text-foreground truncate">
                            {c.leadName}
                          </span>
                          <Badge
                            variant="outline"
                            className={cn(
                              "text-[10px] py-0 px-1.5 font-normal",
                              badge.className,
                            )}
                          >
                            {badge.label}
                          </Badge>
                          {!c.isMine && (
                            <Badge
                              variant="outline"
                              className="text-[10px] py-0 px-1.5 font-normal bg-muted/60"
                            >
                              Teammate
                            </Badge>
                          )}
                          <span className="text-[11px] text-muted-foreground">
                            · {c.stage}
                          </span>
                        </div>

                        <div className="mt-1.5 flex items-center gap-3 flex-wrap text-[11px] text-muted-foreground">
                          {c.phone && (
                            <span className="inline-flex items-center gap-1">
                              <Phone className="w-3 h-3" />
                              {c.phone}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1">
                            <Building2 className="w-3 h-3" />
                            {c.mortgageCompany ||
                              "No mortgage company on file"}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Sparkles className="w-3 h-3" />
                            {c.freshness === "fresh"
                              ? "Fresh lead"
                              : "Aged lead"}
                          </span>
                        </div>

                        <div className="text-[11px] text-muted-foreground mt-1">
                          {new Date(c.callAt).toLocaleString()}
                        </div>
                      </div>

                      <div className="text-left sm:text-right flex-shrink-0 mt-1 sm:mt-0">
                        <div className="text-[10px] text-primary mt-1 inline-flex items-center gap-1">
                          Open profile <ExternalLink className="w-3 h-3" />
                        </div>
                      </div>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
