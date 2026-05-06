import { useState, useEffect } from "react";
import { Save, RotateCcw, Phone, Bot, CalendarCheck2, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useGetTemplates,
  getGetTemplatesQueryKey,
  useUpdateTemplates,
} from "@workspace/api-client-react";
import { fetchMyProfile, updateAiSettings, type UserProfile } from "@/lib/api-users";

const TEMPLATE_KEYS = [
  {
    key: "initialOutreach",
    label: "Initial Outreach",
    description: "First contact message to a new lead",
  },
  {
    key: "followUp",
    label: "Follow Up",
    description: "Second touch when there's no response",
  },
  {
    key: "appointmentReminder",
    label: "Appointment Reminder",
    description: "Sent 24h before the appointment",
  },
  {
    key: "appointmentConfirmation",
    label: "Appointment Confirmation",
    description: "Sent when an appointment is scheduled",
  },
] as const;

type TemplateKey = (typeof TEMPLATE_KEYS)[number]["key"];

export default function SettingsPage() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: saved, isLoading } = useGetTemplates({
    query: { queryKey: getGetTemplatesQueryKey() },
  });
  const updateMut = useUpdateTemplates();

  // AI settings live on the user profile so they're per-agent, not global.
  const { data: profile } = useQuery<UserProfile>({
    queryKey: ["me"],
    queryFn: fetchMyProfile,
    staleTime: 30_000,
  });
  const aiMut = useMutation({
    mutationFn: updateAiSettings,
    onSuccess: (next) => {
      qc.setQueryData(["me"], next);
      toast({ title: "AI settings updated" });
    },
    onError: () => toast({ title: "Failed to save AI settings", variant: "destructive" }),
  });

  const [agentPhone, setAgentPhone] = useState("");
  const [templates, setTemplates] = useState<Record<TemplateKey, string>>({
    initialOutreach: "",
    followUp: "",
    appointmentReminder: "",
    appointmentConfirmation: "",
  });
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (saved) {
      setAgentPhone((saved as any).agentPhone ?? "");
      setTemplates({
        initialOutreach: saved.initialOutreach,
        followUp: saved.followUp,
        appointmentReminder: saved.appointmentReminder,
        appointmentConfirmation: saved.appointmentConfirmation,
      });
      setDirty(false);
    }
  }, [saved]);

  const set = (key: TemplateKey, val: string) => {
    setTemplates(p => ({ ...p, [key]: val }));
    setDirty(true);
  };

  const save = () => {
    updateMut.mutate(
      { data: { agentPhone, ...templates } as any },
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: getGetTemplatesQueryKey() });
          toast({ title: "Settings saved!" });
          setDirty(false);
        },
        onError: () => toast({ title: "Failed to save", variant: "destructive" }),
      }
    );
  };

  const reset = () => {
    if (saved) {
      setAgentPhone((saved as any).agentPhone ?? "");
      setTemplates({
        initialOutreach: saved.initialOutreach,
        followUp: saved.followUp,
        appointmentReminder: saved.appointmentReminder,
        appointmentConfirmation: saved.appointmentConfirmation,
      });
      setDirty(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto px-6 py-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-foreground">Settings</h1>
          <p className="text-sm text-muted-foreground">Your phone number and SMS message templates</p>
        </div>
        <div className="flex gap-2">
          {dirty && (
            <Button variant="outline" size="sm" onClick={reset}>
              <RotateCcw className="w-4 h-4 mr-1.5" />
              Reset
            </Button>
          )}
          <Button size="sm" onClick={save} disabled={updateMut.isPending || !dirty}>
            <Save className="w-4 h-4 mr-1.5" />
            {updateMut.isPending ? "Saving..." : "Save"}
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground text-sm">Loading...</div>
      ) : (
        <div className="space-y-6">
          {/* Agent Phone Number */}
          <div className="bg-card border rounded-xl p-4">
            <div className="flex items-center gap-2 mb-1">
              <Phone className="w-4 h-4 text-primary" />
              <Label className="text-sm font-semibold text-foreground">Your Phone Number</Label>
            </div>
            <p className="text-xs text-muted-foreground mb-3">
              When you call a lead, Twilio rings this number first then bridges you to the lead. Also used for appointment reminders.
            </p>
            <Input
              type="tel"
              placeholder="+1 555 000 0000"
              value={agentPhone}
              onChange={e => { setAgentPhone(e.target.value); setDirty(true); }}
              className="text-sm"
            />
          </div>

          {/* Default outbound messaging channel */}
          <div className="bg-card border rounded-xl p-4">
            <div className="flex items-center gap-2 mb-1">
              <MessageSquare className="w-4 h-4 text-primary" />
              <Label className="text-sm font-semibold text-foreground">Default messaging channel</Label>
            </div>
            <p className="text-xs text-muted-foreground mb-3">
              Pick which service you want to use for outbound texts by default. You can override this per-message
              from any lead's SMS dialog. SendBlue auto-falls back to Twilio if the recipient isn't on iMessage.
            </p>
            <div className="flex items-center gap-1 rounded-lg bg-muted p-1 text-xs">
              <button
                type="button"
                disabled={!profile || aiMut.isPending}
                onClick={() => aiMut.mutate({ defaultMessageChannel: "sendblue" })}
                className={`flex-1 px-3 py-2 rounded-md transition-colors ${profile?.defaultMessageChannel === "sendblue" ? "bg-[#007AFF] text-white shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
              >
                iMessage via SendBlue (blue)
              </button>
              <button
                type="button"
                disabled={!profile || aiMut.isPending}
                onClick={() => aiMut.mutate({ defaultMessageChannel: "twilio" })}
                className={`flex-1 px-3 py-2 rounded-md transition-colors ${profile?.defaultMessageChannel !== "sendblue" ? "bg-[#65C466] text-white shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
              >
                SMS via Twilio (green)
              </button>
            </div>
          </div>

          {/* AI Auto-Reply / Auto-Book toggles */}
          <div className="bg-card border rounded-xl p-4 space-y-3">
            <div className="flex items-center gap-2 mb-1">
              <Bot className="w-4 h-4 text-primary" />
              <Label className="text-sm font-semibold text-foreground">AI inbound assistant</Label>
            </div>
            <p className="text-xs text-muted-foreground -mt-1">
              When a lead replies to one of your texts, the AI drafts a response based on intent.
              Pending drafts always show up in your Drafts inbox; the toggles below decide what runs without you.
            </p>

            <div className="flex items-start gap-3 py-2 border-t">
              <Switch
                checked={profile?.aiAutoReplyEnabled ?? false}
                disabled={!profile || aiMut.isPending}
                onCheckedChange={(v) => aiMut.mutate({ aiAutoReplyEnabled: v })}
              />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-foreground">AI auto-reply</div>
                <div className="text-xs text-muted-foreground">
                  Auto-send the AI's drafted response to inbound texts. "Stop" replies are always honored even when this is off. Free-form questions still queue for your review.
                </div>
              </div>
            </div>

            <div className="flex items-start gap-3 pt-2 border-t">
              <Switch
                checked={profile?.aiAutoBookEnabled ?? false}
                disabled={!profile || aiMut.isPending}
                onCheckedChange={(v) => aiMut.mutate({ aiAutoBookEnabled: v })}
              />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-foreground flex items-center gap-1.5">
                  <CalendarCheck2 className="w-3.5 h-3.5 text-violet-600" />
                  AI auto-book appointments
                </div>
                <div className="text-xs text-muted-foreground">
                  When a lead names a specific time, the AI inserts the appointment, moves them to <em>Appt Set</em>, and sends a confirmation SMS automatically. Requires your phone number to be set above.
                </div>
              </div>
            </div>
          </div>

          {/* Call recording disclosure */}
          <div className="bg-card border rounded-xl p-4 space-y-3">
            <div className="flex items-center gap-2 mb-1">
              <Phone className="w-4 h-4 text-primary" />
              <Label className="text-sm font-semibold text-foreground">Coached calls</Label>
            </div>
            <div className="flex items-start gap-3 py-2 border-t">
              <Switch
                checked={profile?.skipRecordingDisclosure ?? false}
                disabled={!profile || aiMut.isPending}
                onCheckedChange={(v) => aiMut.mutate({ skipRecordingDisclosure: v })}
              />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-foreground">Skip recording disclosure</div>
                <div className="text-xs text-muted-foreground">
                  By default, coached calls open with a spoken "this call may be recorded" notice. Turn this on to suppress it &mdash; only do this if you've already obtained consent another way.{" "}
                  <strong className="text-foreground">Heads up:</strong> CA, FL, IL, MD, MA, MT, NV, NH, PA, and WA are two-party-consent states; skipping the notice on calls into those states is at your own risk.
                </div>
              </div>
            </div>
          </div>

          {/* SMS Templates */}
          <div className="bg-blue-50 border border-border rounded-lg px-4 py-3 text-sm text-blue-700">
            Use placeholders like <code className="bg-blue-100 px-1 rounded">{"{{name}}"}</code>, <code className="bg-blue-100 px-1 rounded">{"{{company}}"}</code>, <code className="bg-blue-100 px-1 rounded">{"{{time}}"}</code>, <code className="bg-blue-100 px-1 rounded">{"{{address}}"}</code> in your messages.
          </div>

          {TEMPLATE_KEYS.map(({ key, label, description }) => (
            <div key={key} className="bg-card border rounded-xl p-4">
              <Label className="text-sm font-semibold text-foreground block mb-0.5">{label}</Label>
              <p className="text-xs text-muted-foreground mb-3">{description}</p>
              <Textarea
                rows={4}
                value={templates[key]}
                onChange={e => set(key, e.target.value)}
                placeholder={`${label} message...`}
                className="resize-none text-sm"
              />
              <p className="text-xs text-muted-foreground mt-1.5 text-right">{templates[key].length} chars</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
