import { useEffect, useRef, useState } from "react";
import { Phone, PhoneOff, Sparkles, MessageSquare, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { customFetch } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";

type TranscriptLine = { speaker: "agent" | "lead"; text: string; at: number };
type Suggestion = { text: string; at: number };

type StreamMsg =
  | { type: "snapshot"; transcript: TranscriptLine[]; suggestions: Suggestion[]; ended?: boolean }
  | { type: "transcript"; line: TranscriptLine }
  | { type: "suggestion"; suggestion: Suggestion }
  | { type: "info"; message: string }
  | { type: "ended" };

export default function LiveCallCoach({
  sessionId,
  leadName,
  onClose,
  onEnded,
}: {
  sessionId: string;
  leadName: string;
  onClose: () => void;
  /** Fired once when the call transitions to "ended" (either via the
   *  End button or a server-side stream "ended" message). The parent
   *  uses this to pop the post-call outcome+note prompt. */
  onEnded?: () => void;
}) {
  const { toast } = useToast();
  const [transcript, setTranscript] = useState<TranscriptLine[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [status, setStatus] = useState<"connecting" | "live" | "ended">("connecting");
  const [info, setInfo] = useState("");
  const transcriptScrollRef = useRef<HTMLDivElement>(null);
  const suggestionsScrollRef = useRef<HTMLDivElement>(null);
  // Fires onEnded exactly once per session, regardless of whether
  // status flipped because the user clicked End or the server stream
  // sent {type:"ended"}. Re-keying on sessionId means the same
  // component instance can be reused for a second call without
  // suppressing the second wrap-up prompt.
  const endedFiredRef = useRef<string | null>(null);
  useEffect(() => {
    if (status === "ended" && endedFiredRef.current !== sessionId) {
      endedFiredRef.current = sessionId;
      onEnded?.();
    }
  }, [status, sessionId, onEnded]);

  useEffect(() => {
    const url = `/api/calls/${sessionId}/stream`;
    const es = new EventSource(url, { withCredentials: true });

    es.onopen = () => setStatus("live");
    es.onerror = () => {
      // EventSource auto-reconnects; treat as transient
      if (status === "connecting") setInfo("Connecting…");
    };
    es.onmessage = (ev) => {
      let msg: StreamMsg;
      try { msg = JSON.parse(ev.data) as StreamMsg; } catch { return; }
      if (msg.type === "snapshot") {
        setTranscript(msg.transcript ?? []);
        setSuggestions(msg.suggestions ?? []);
        if (msg.ended) setStatus("ended");
      } else if (msg.type === "transcript") {
        setTranscript((cur) => [...cur, msg.line]);
      } else if (msg.type === "suggestion") {
        setSuggestions((cur) => [...cur, msg.suggestion]);
      } else if (msg.type === "info") {
        setInfo(msg.message);
      } else if (msg.type === "ended") {
        setStatus("ended");
      }
    };

    return () => { es.close(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  // Auto-scroll
  useEffect(() => {
    transcriptScrollRef.current?.scrollTo({
      top: transcriptScrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [transcript]);
  useEffect(() => {
    suggestionsScrollRef.current?.scrollTo({
      top: suggestionsScrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [suggestions]);

  const endCall = async () => {
    try {
      await customFetch(`/api/calls/${sessionId}/end`, { method: "POST" });
      setStatus("ended");
      toast({ title: "Call ended" });
    } catch {
      toast({ title: "Failed to end call", variant: "destructive" });
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-card rounded-2xl w-full max-w-5xl h-[80vh] flex flex-col overflow-hidden shadow-2xl border border-border">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b bg-gradient-to-r from-primary/5 to-transparent">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center">
              <Phone className="w-4 h-4 text-primary" />
            </div>
            <div className="min-w-0">
              <h2 className="font-bold text-foreground truncate">Live Call Coach</h2>
              <p className="text-xs text-muted-foreground truncate">
                {leadName}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge
              variant={status === "live" ? "default" : status === "ended" ? "secondary" : "outline"}
              className={status === "live" ? "bg-green-600 hover:bg-green-600" : ""}
            >
              <span className={`w-2 h-2 rounded-full mr-1.5 ${
                status === "live" ? "bg-white animate-pulse" : "bg-muted-foreground"
              }`} />
              {status === "live" ? "Live" : status === "ended" ? "Ended" : "Connecting"}
            </Badge>
            {status !== "ended" && (
              <Button size="sm" variant="destructive" onClick={endCall}>
                <PhoneOff className="w-3 h-3 mr-1" /> End
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={onClose}>
              <X className="w-4 h-4" />
            </Button>
          </div>
        </div>

        {info && status === "connecting" && (
          <div className="px-5 py-2 text-xs text-muted-foreground bg-muted/30 border-b">{info}</div>
        )}

        {/* Body */}
        <div className="flex-1 grid grid-cols-1 md:grid-cols-2 overflow-hidden">
          {/* Transcript */}
          <div className="flex flex-col border-r overflow-hidden">
            <div className="px-4 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1.5 border-b bg-muted/20">
              <MessageSquare className="w-3 h-3" /> Live Transcript
            </div>
            <div ref={transcriptScrollRef} className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
              {transcript.length === 0 ? (
                <p className="text-xs text-muted-foreground italic text-center py-12">
                  {status === "live"
                    ? "Listening… transcript will appear here as the call progresses."
                    : status === "ended"
                      ? "No transcript available."
                      : "Waiting for the call to connect…"}
                </p>
              ) : (
                transcript.map((l, i) => (
                  <div
                    key={i}
                    className={`flex ${l.speaker === "agent" ? "justify-end" : "justify-start"}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${
                        l.speaker === "agent"
                          ? "bg-primary/10 text-foreground"
                          : "bg-muted text-foreground"
                      }`}
                    >
                      <div className="text-[10px] uppercase tracking-wide font-semibold opacity-60 mb-0.5">
                        {l.speaker === "agent" ? "You" : "Lead"}
                      </div>
                      {l.text}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* AI Suggestions */}
          <div className="flex flex-col overflow-hidden bg-amber-50/30 dark:bg-amber-950/20">
            <div className="px-4 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1.5 border-b bg-muted/20">
              <Sparkles className="w-3 h-3 text-amber-600" /> AI Coach Suggestions
            </div>
            <div ref={suggestionsScrollRef} className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
              {suggestions.length === 0 ? (
                <p className="text-xs text-muted-foreground italic text-center py-12">
                  Suggestions will appear here every few seconds based on what's said.
                </p>
              ) : (
                suggestions.map((s, i) => (
                  <div
                    key={i}
                    className={`bg-card border-l-4 border-amber-400 rounded-r-lg px-3 py-2 shadow-sm ${
                      i === suggestions.length - 1 ? "ring-2 ring-amber-300/50" : ""
                    }`}
                  >
                    <div className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-amber-700 font-semibold mb-1">
                      <Sparkles className="w-3 h-3" />
                      {new Date(s.at).toLocaleTimeString()}
                    </div>
                    <p className="text-sm text-foreground whitespace-pre-wrap">{s.text}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
