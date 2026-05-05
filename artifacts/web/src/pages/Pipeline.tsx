import { useState, useMemo } from "react";
import { Link } from "wouter";
import { Search, Phone, MessageSquare, ChevronRight, UserCheck, Plus, Send } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import {
  useListLeads,
  getListLeadsQueryKey,
  useGetPipelineStats,
  getGetPipelineStatsQueryKey,
  useBulkSms,
  useCreateLead,
} from "@workspace/api-client-react";
import type { Lead } from "@workspace/api-client-react";

const STAGES = ["New Lead", "Contacted", "Appt Set", "Presented", "Closed Won", "Not Interested"] as const;

const STAGE_COLORS: Record<string, string> = {
  "New Lead": "bg-[hsl(220,40%,96%)] text-[hsl(220,50%,28%)] border-[hsl(220,30%,86%)]",
  "Contacted": "bg-[hsl(38,55%,94%)] text-[hsl(35,55%,32%)] border-[hsl(38,40%,84%)]",
  "Appt Set": "bg-[hsl(280,30%,95%)] text-[hsl(280,40%,32%)] border-[hsl(280,25%,86%)]",
  "Presented": "bg-[hsl(20,55%,94%)] text-[hsl(20,55%,32%)] border-[hsl(20,40%,84%)]",
  "Closed Won": "bg-[hsl(158,40%,93%)] text-[hsl(158,55%,24%)] border-[hsl(158,30%,80%)]",
  "Not Interested": "bg-[hsl(35,15%,94%)] text-[hsl(220,10%,42%)] border-[hsl(35,15%,86%)]",
};

export default function Pipeline() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [activeStage, setActiveStage] = useState<string>("All");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkMsg, setBulkMsg] = useState("");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [newLead, setNewLead] = useState({ name: "", phone: "", address: "", mortgageCompany: "", loanAmount: "" });

  const { data: leads = [], isLoading } = useListLeads(
    search ? { search } : undefined,
    { query: { queryKey: getListLeadsQueryKey(search ? { search } : undefined) } }
  );
  const { data: stats } = useGetPipelineStats();
  const bulkSmsMut = useBulkSms();
  const createLeadMut = useCreateLead();

  const filtered = useMemo(() =>
    activeStage === "All" ? leads : leads.filter(l => l.stage === activeStage),
    [leads, activeStage]
  );

  const toggleSelect = (id: string) => {
    setSelected(prev => {
      const s = new Set(prev);
      s.has(id) ? s.delete(id) : s.add(id);
      return s;
    });
  };

  const sendBulk = () => {
    if (!bulkMsg.trim()) return;
    bulkSmsMut.mutate(
      { data: { leadIds: Array.from(selected), message: bulkMsg } },
      {
        onSuccess: (r) => {
          toast({ title: `SMS sent to ${r.sent} leads` });
          setBulkOpen(false);
          setBulkMsg("");
          setSelected(new Set());
        },
        onError: () => toast({ title: "Failed to send SMS", variant: "destructive" }),
      }
    );
  };

  const addLead = () => {
    if (!newLead.name || !newLead.phone) return;
    createLeadMut.mutate(
      { data: { ...newLead, stage: "New Lead" } },
      {
        onSuccess: () => {
          toast({ title: "Lead added" });
          qc.invalidateQueries({ queryKey: getListLeadsQueryKey() });
          qc.invalidateQueries({ queryKey: getGetPipelineStatsQueryKey() });
          setAddOpen(false);
          setNewLead({ name: "", phone: "", address: "", mortgageCompany: "", loanAmount: "" });
        },
        onError: () => toast({ title: "Failed to add lead", variant: "destructive" }),
      }
    );
  };

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="border-b border-card-border bg-card px-8 py-6 flex items-end gap-6">
        <div>
          <div className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground mb-1.5">
            Workspace
          </div>
          <h1 className="font-display text-3xl text-foreground leading-none">Pipeline</h1>
          <div className="mt-2 flex items-center gap-2">
            <div className="w-6 h-px bg-[hsl(38,65%,55%)]" />
            <p className="text-xs text-muted-foreground">
              {leads.length} {leads.length === 1 ? "lead" : "leads"} in your book
            </p>
          </div>
        </div>
        <div className="flex-1 max-w-sm ml-6">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              className="pl-9 bg-background"
              placeholder="Search leads..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
        </div>
        <div className="flex gap-2 ml-auto">
          {selected.size > 0 && (
            <Button variant="outline" size="sm" onClick={() => setBulkOpen(true)}>
              <Send className="w-4 h-4 mr-2" />
              SMS {selected.size} leads
            </Button>
          )}
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="w-4 h-4 mr-2" />
            Add Lead
          </Button>
        </div>
      </div>

      {/* Stats bar */}
      {stats && (
        <div className="border-b border-card-border bg-secondary/40 px-8 py-4 flex gap-10 overflow-x-auto">
          {STAGES.map(stage => (
            <div key={stage} className="flex-shrink-0">
              <div className="font-display text-2xl text-foreground leading-none">
                {stats.byStage?.[stage] ?? 0}
              </div>
              <div className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground whitespace-nowrap mt-1.5">
                {stage}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Stage filter tabs */}
      <div className="border-b border-card-border bg-card px-8 flex gap-6 overflow-x-auto">
        {["All", ...STAGES].map(stage => (
          <button
            key={stage}
            onClick={() => setActiveStage(stage)}
            className={`relative py-3.5 text-sm whitespace-nowrap transition-colors ${
              activeStage === stage
                ? "text-foreground font-medium"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {stage}
            {stage !== "All" && stats?.byStage?.[stage] !== undefined && (
              <span className="ml-1.5 text-xs opacity-60">({stats.byStage[stage]})</span>
            )}
            {activeStage === stage && (
              <span className="absolute left-0 right-0 -bottom-px h-[2px] bg-[hsl(38,65%,55%)]" />
            )}
          </button>
        ))}
      </div>

      {/* Lead list */}
      <div className="flex-1 overflow-y-auto">
        {isLoading ? (
          <div className="flex items-center justify-center h-40 text-muted-foreground text-sm">Loading...</div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-40 gap-2">
            <p className="text-muted-foreground text-sm">No leads in this stage</p>
          </div>
        ) : (
          <div className="divide-y">
            {filtered.map((lead: Lead) => (
              <div key={lead.id} className="flex items-center gap-4 px-6 py-4 hover:bg-muted/30 transition-colors group">
                <Checkbox
                  checked={selected.has(lead.id)}
                  onCheckedChange={() => toggleSelect(lead.id)}
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className="font-medium text-foreground truncate">{lead.name}</span>
                    {lead.isContact && (
                      <UserCheck className="w-3.5 h-3.5 text-green-600 flex-shrink-0" />
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-sm text-muted-foreground">
                    <Phone className="w-3 h-3 flex-shrink-0" />
                    <span>{lead.phone}</span>
                    {lead.address && <span className="truncate">· {lead.address}</span>}
                  </div>
                  {lead.mortgageCompany && (
                    <div className="text-xs text-muted-foreground mt-0.5">
                      {lead.mortgageCompany}{lead.loanAmount ? ` · ${lead.loanAmount}` : ""}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <span className={`text-xs px-2 py-0.5 rounded-full border font-medium ${STAGE_COLORS[lead.stage] ?? "bg-gray-100 text-gray-600"}`}>
                    {lead.stage}
                  </span>
                  <Link href={`/leads/${lead.id}`}>
                    <a className="opacity-0 group-hover:opacity-100 transition-opacity">
                      <ChevronRight className="w-5 h-5 text-muted-foreground" />
                    </a>
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bulk SMS dialog */}
      <Dialog open={bulkOpen} onOpenChange={setBulkOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Send SMS to {selected.size} leads</DialogTitle>
          </DialogHeader>
          <Textarea
            placeholder="Type your message..."
            value={bulkMsg}
            onChange={e => setBulkMsg(e.target.value)}
            rows={4}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkOpen(false)}>Cancel</Button>
            <Button onClick={sendBulk} disabled={bulkSmsMut.isPending || !bulkMsg.trim()}>
              {bulkSmsMut.isPending ? "Sending..." : "Send SMS"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add lead dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add New Lead</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            {[
              { key: "name", label: "Full Name *", placeholder: "John & Jane Smith" },
              { key: "phone", label: "Phone *", placeholder: "+1 555 000 0000" },
              { key: "address", label: "Address", placeholder: "123 Main St, City, State" },
              { key: "mortgageCompany", label: "Mortgage Company", placeholder: "Wells Fargo" },
              { key: "loanAmount", label: "Loan Amount", placeholder: "$250,000" },
            ].map(({ key, label, placeholder }) => (
              <div key={key}>
                <Label className="text-xs text-muted-foreground mb-1 block">{label}</Label>
                <Input
                  placeholder={placeholder}
                  value={newLead[key as keyof typeof newLead]}
                  onChange={e => setNewLead(p => ({ ...p, [key]: e.target.value }))}
                />
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button onClick={addLead} disabled={createLeadMut.isPending || !newLead.name || !newLead.phone}>
              {createLeadMut.isPending ? "Adding..." : "Add Lead"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
