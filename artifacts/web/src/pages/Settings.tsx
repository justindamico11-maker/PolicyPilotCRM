import { useState, useEffect } from "react";
import { Save, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetTemplates,
  getGetTemplatesQueryKey,
  useUpdateTemplates,
} from "@workspace/api-client-react";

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

  const [templates, setTemplates] = useState<Record<TemplateKey, string>>({
    initialOutreach: "",
    followUp: "",
    appointmentReminder: "",
    appointmentConfirmation: "",
  });
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (saved) {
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
      { data: templates },
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: getGetTemplatesQueryKey() });
          toast({ title: "Templates saved!" });
          setDirty(false);
        },
        onError: () => toast({ title: "Failed to save", variant: "destructive" }),
      }
    );
  };

  const reset = () => {
    if (saved) {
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
          <p className="text-sm text-muted-foreground">Customize your SMS message templates</p>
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
          <div className="bg-blue-50 border border-blue-200 rounded-lg px-4 py-3 text-sm text-blue-700">
            Use placeholders like <code className="bg-blue-100 px-1 rounded">{"{{name}}"}</code>, <code className="bg-blue-100 px-1 rounded">{"{{company}}"}</code>, <code className="bg-blue-100 px-1 rounded">{"{{time}}"}</code>, <code className="bg-blue-100 px-1 rounded">{"{{address}}"}</code> in your messages.
          </div>

          {TEMPLATE_KEYS.map(({ key, label, description }) => (
            <div key={key} className="bg-white border rounded-xl p-4">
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
