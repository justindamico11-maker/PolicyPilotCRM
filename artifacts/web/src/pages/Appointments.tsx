import { Calendar, Phone, MapPin, Clock, Trash2, Link as LinkIcon } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import {
  useListAppointments,
  getListAppointmentsQueryKey,
  useDeleteAppointment,
} from "@workspace/api-client-react";
import { GoogleCalendarBanner } from "@/components/GoogleCalendarBanner";

export default function AppointmentsPage() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: appts = [], isLoading } = useListAppointments({
    query: { queryKey: getListAppointmentsQueryKey() },
  });
  const deleteMut = useDeleteAppointment();

  const cancel = (id: string) => {
    if (!confirm("Cancel this appointment?")) return;
    deleteMut.mutate(
      { id } as any,
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: getListAppointmentsQueryKey() });
          toast({ title: "Appointment cancelled" });
        },
        onError: () => toast({ title: "Failed to cancel", variant: "destructive" }),
      }
    );
  };

  const now = new Date();
  const upcoming = appts.filter(a => new Date(a.date) >= now).sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  const past = appts.filter(a => new Date(a.date) < now).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const ApptCard = ({ a, isPast }: { a: (typeof appts)[0]; isPast?: boolean }) => {
    const d = new Date(a.date);
    return (
      <div className={`bg-white border rounded-xl p-4 ${isPast ? "opacity-60" : ""}`}>
        <div className="flex items-start justify-between gap-4">
          <div className="flex gap-3 flex-1 min-w-0">
            <div className="flex-shrink-0 w-12 h-12 bg-primary/10 rounded-lg flex flex-col items-center justify-center">
              <span className="text-xs font-bold text-primary">{d.toLocaleDateString("en", { month: "short" }).toUpperCase()}</span>
              <span className="text-lg font-bold text-primary leading-tight">{d.getDate()}</span>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="font-semibold text-foreground truncate">{a.leadName}</p>
                {(a.reminderSent24h || a.reminderSent1h) && (
                  <span className="text-xs bg-green-100 text-green-700 px-1.5 py-0.5 rounded">Reminded</span>
                )}
              </div>
              <div className="flex items-center gap-1 text-sm text-muted-foreground mt-0.5">
                <Clock className="w-3 h-3" />
                <span>{d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                <span className="mx-1">·</span>
                <Phone className="w-3 h-3" />
                <span>{a.phone}</span>
              </div>
              {a.address && (
                <div className="flex items-center gap-1 text-xs text-muted-foreground mt-0.5">
                  <MapPin className="w-3 h-3" />
                  <span className="truncate">{a.address}</span>
                </div>
              )}
              {a.notes && <p className="text-xs text-muted-foreground mt-1 italic truncate">{a.notes}</p>}
            </div>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <Link href={`/leads/${a.leadId}`}>
              <a className="p-1.5 text-muted-foreground hover:text-foreground transition-colors">
                <LinkIcon className="w-4 h-4" />
              </a>
            </Link>
            {!isPast && (
              <Button
                variant="ghost"
                size="icon"
                className="text-muted-foreground hover:text-destructive"
                onClick={() => cancel(a.id)}
                disabled={deleteMut.isPending}
              >
                <Trash2 className="w-4 h-4" />
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="max-w-2xl mx-auto px-6 py-6">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-foreground">Appointments</h1>
        <p className="text-sm text-muted-foreground">{upcoming.length} upcoming</p>
      </div>

      <GoogleCalendarBanner />

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground text-sm">Loading...</div>
      ) : appts.length === 0 ? (
        <div className="text-center py-16">
          <Calendar className="w-12 h-12 text-muted-foreground/30 mx-auto mb-3" />
          <p className="text-muted-foreground text-sm">No appointments yet</p>
          <p className="text-xs text-muted-foreground mt-1">Schedule appointments from a lead's detail page</p>
        </div>
      ) : (
        <div className="space-y-6">
          {upcoming.length > 0 && (
            <div>
              <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3">Upcoming</h2>
              <div className="space-y-3">
                {upcoming.map(a => <ApptCard key={a.id} a={a} />)}
              </div>
            </div>
          )}
          {past.length > 0 && (
            <div>
              <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3">Past</h2>
              <div className="space-y-3">
                {past.map(a => <ApptCard key={a.id} a={a} isPast />)}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
