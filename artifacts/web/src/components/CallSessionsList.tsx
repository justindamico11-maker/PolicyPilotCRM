import { useQuery } from "@tanstack/react-query";
import { Phone, Sparkles, ChevronRight } from "lucide-react";
import { customFetch } from "@workspace/api-client-react";
import { Label } from "@/components/ui/label";

type CallSession = {
  id: string;
  leadId: string;
  userId: string;
  scriptId: string | null;
  status: string;
  startedAt: string;
  endedAt: string | null;
};

export default function CallSessionsList({
  leadId,
  onView,
}: {
  leadId: string;
  onView: (sessionId: string) => void;
}) {
  const { data: sessions = [], isLoading } = useQuery({
    queryKey: ["calls", { leadId }],
    queryFn: () =>
      customFetch<CallSession[]>(`/api/calls?leadId=${encodeURIComponent(leadId)}`),
    refetchInterval: 30_000,
  });

  if (isLoading) return null;
  if (sessions.length === 0) return null;

  return (
    <div className="bg-white border rounded-xl p-4 mb-4">
      <Label className="text-xs text-muted-foreground uppercase tracking-wide mb-2 block">
        AI-Coached Calls
      </Label>
      <div className="space-y-1.5">
        {sessions.map((s) => {
          const dur = s.endedAt
            ? Math.max(
                1,
                Math.round(
                  (new Date(s.endedAt).getTime() - new Date(s.startedAt).getTime()) / 1000,
                ),
              )
            : null;
          return (
            <button
              key={s.id}
              onClick={() => onView(s.id)}
              className="w-full flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-muted/40 transition-colors text-left"
            >
              <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                <Phone className="w-3.5 h-3.5 text-primary" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-foreground">
                    {new Date(s.startedAt).toLocaleString()}
                  </span>
                  {s.scriptId && (
                    <Sparkles className="w-3 h-3 text-amber-500" />
                  )}
                </div>
                <div className="text-xs text-muted-foreground">
                  {s.status === "active"
                    ? "In progress"
                    : dur
                      ? `${Math.floor(dur / 60)}m ${dur % 60}s`
                      : "Ended"}
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-muted-foreground flex-shrink-0" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
