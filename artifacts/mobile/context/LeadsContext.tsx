import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import {
  Appointment,
  CommEntry,
  DEFAULT_SETTINGS,
  Lead,
  LeadStage,
  Settings,
} from "@/constants/types";
import { authHeaders } from "@/lib/authToken";

const LEADS_KEY = "@mortgageshield/leads";
const APPOINTMENTS_KEY = "@mortgageshield/appointments";
const SETTINGS_KEY = "@mortgageshield/settings";

// ─── Stage mapping (mobile → backend) ────────────────────────────────────────

const MOBILE_TO_API_STAGE: Record<LeadStage, string> = {
  new: "New Lead",
  contacted: "Contacted",
  appointment_set: "Appt Set",
  presentation_done: "Presented",
  closed: "Closed Won",
  not_interested: "Not Interested",
};

// ─── API sync helpers (fire-and-forget, never throw) ─────────────────────────

function getApiBase(): string {
  const domain = process.env.EXPO_PUBLIC_DOMAIN;
  return domain ? `https://${domain}` : "";
}

function leadToApiBody(lead: Lead): Record<string, unknown> {
  return {
    id: lead.id,
    name: lead.name,
    phone: lead.phone,
    address: lead.address,
    mortgageCompany: lead.mortgageCompany,
    loanAmount: lead.loanAmount,
    stage: MOBILE_TO_API_STAGE[lead.stage] ?? "New Lead",
    notes: lead.notes,
    isContact: lead.savedToContacts,
    smsSent: lead.smsSent ?? false,
    called: lead.called ?? false,
  };
}

async function apiPost(path: string, body: Record<string, unknown>): Promise<void> {
  const base = getApiBase();
  if (!base) return;
  try {
    await fetch(`${base}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify(body),
    });
  } catch { /* non-fatal */ }
}

async function apiPut(path: string, body: Record<string, unknown>): Promise<void> {
  const base = getApiBase();
  if (!base) return;
  try {
    await fetch(`${base}${path}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify(body),
    });
  } catch { /* non-fatal */ }
}

async function apiDelete(path: string): Promise<void> {
  const base = getApiBase();
  if (!base) return;
  try {
    await fetch(`${base}${path}`, { method: "DELETE", headers: authHeaders() });
  } catch { /* non-fatal */ }
}

// ─── Context types ────────────────────────────────────────────────────────────

interface LeadsContextValue {
  leads: Lead[];
  appointments: Appointment[];
  settings: Settings;
  isLoaded: boolean;
  addLeads: (newLeads: Lead[]) => void;
  updateLead: (id: string, updates: Partial<Lead>) => void;
  deleteLead: (id: string) => void;
  bulkDeleteLeads: (ids: string[]) => Promise<void>;
  logComm: (id: string, entry: CommEntry) => void;
  addAppointment: (appt: Appointment) => void;
  updateAppointment: (id: string, updates: Partial<Appointment>) => void;
  deleteAppointment: (id: string) => void;
  updateSettings: (updates: Partial<Settings>) => void;
  getLeadById: (id: string) => Lead | undefined;
  getAppointmentsForLead: (leadId: string) => Appointment[];
}

const LeadsContext = createContext<LeadsContextValue | null>(null);

// ─── Provider ─────────────────────────────────────────────────────────────────

export function LeadsProvider({ children }: { children: React.ReactNode }) {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const [leadsJson, apptsJson, settingsJson] = await Promise.all([
          AsyncStorage.getItem(LEADS_KEY),
          AsyncStorage.getItem(APPOINTMENTS_KEY),
          AsyncStorage.getItem(SETTINGS_KEY),
        ]);
        if (leadsJson) setLeads(JSON.parse(leadsJson));
        if (apptsJson) setAppointments(JSON.parse(apptsJson));
        if (settingsJson)
          setSettings({ ...DEFAULT_SETTINGS, ...JSON.parse(settingsJson) });
      } catch (_) {
        // ignore
      } finally {
        setIsLoaded(true);
      }
    })();
  }, []);

  const saveLeads = useCallback(async (next: Lead[]) => {
    setLeads(next);
    await AsyncStorage.setItem(LEADS_KEY, JSON.stringify(next));
  }, []);

  const saveAppointments = useCallback(async (next: Appointment[]) => {
    setAppointments(next);
    await AsyncStorage.setItem(APPOINTMENTS_KEY, JSON.stringify(next));
  }, []);

  // ── Lead mutations with backend sync ─────────────────────────────────────

  const addLeads = useCallback(
    (newLeads: Lead[]) => {
      const existing = new Set(leads.map((l) => l.phone.replace(/\D/g, "")));
      const deduped = newLeads.filter(
        (l) => !existing.has(l.phone.replace(/\D/g, ""))
      );
      saveLeads([...leads, ...deduped]);
      // Sync each new lead to the backend (fire and forget)
      for (const lead of deduped) {
        apiPost("/api/leads", leadToApiBody(lead));
      }
    },
    [leads, saveLeads]
  );

  const updateLead = useCallback(
    (id: string, updates: Partial<Lead>) => {
      const next = leads.map((l) =>
        l.id === id ? { ...l, ...updates, updatedAt: new Date().toISOString() } : l
      );
      saveLeads(next);
      // Sync the updated lead to the backend
      const updated = next.find((l) => l.id === id);
      if (updated) {
        apiPut(`/api/leads/${id}`, {
          stage: MOBILE_TO_API_STAGE[updated.stage] ?? "New Lead",
          notes: updated.notes,
          isContact: updated.savedToContacts,
          name: updated.name,
          phone: updated.phone,
          address: updated.address,
          mortgageCompany: updated.mortgageCompany,
          loanAmount: updated.loanAmount,
        });
      }
    },
    [leads, saveLeads]
  );

  const deleteLead = useCallback(
    (id: string) => {
      saveLeads(leads.filter((l) => l.id !== id));
      apiDelete(`/api/leads/${id}`);
    },
    [leads, saveLeads]
  );

  const bulkDeleteLeads = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      // Single atomic local update so we don't race a stale closure per id.
      await saveLeads(leads.filter((l) => !idSet.has(l.id)));
      const base = getApiBase();
      if (!base) return;
      try {
        await fetch(`${base}/api/leads/bulk`, {
          method: "DELETE",
          headers: { "Content-Type": "application/json", ...authHeaders() },
          body: JSON.stringify({ ids }),
        });
      } catch {
        /* non-fatal — local state already reflects the delete */
      }
    },
    [leads, saveLeads]
  );

  const logComm = useCallback(
    (id: string, entry: CommEntry) => {
      const next = leads.map((l) =>
        l.id === id
          ? { ...l, history: [...(l.history ?? []), entry], updatedAt: new Date().toISOString() }
          : l
      );
      saveLeads(next);
    },
    [leads, saveLeads]
  );

  // ── Appointment mutations ─────────────────────────────────────────────────

  const addAppointment = useCallback(
    (appt: Appointment) => {
      saveAppointments([...appointments, appt]);
    },
    [appointments, saveAppointments]
  );

  const updateAppointment = useCallback(
    (id: string, updates: Partial<Appointment>) => {
      saveAppointments(
        appointments.map((a) => (a.id === id ? { ...a, ...updates } : a))
      );
    },
    [appointments, saveAppointments]
  );

  const deleteAppointment = useCallback(
    (id: string) => {
      saveAppointments(appointments.filter((a) => a.id !== id));
    },
    [appointments, saveAppointments]
  );

  // ── Settings ──────────────────────────────────────────────────────────────

  const updateSettings = useCallback(
    async (updates: Partial<Settings>) => {
      const next = { ...settings, ...updates };
      setSettings(next);
      await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    },
    [settings]
  );

  // ── Selectors ─────────────────────────────────────────────────────────────

  const getLeadById = useCallback(
    (id: string) => leads.find((l) => l.id === id),
    [leads]
  );

  const getAppointmentsForLead = useCallback(
    (leadId: string) => appointments.filter((a) => a.leadId === leadId),
    [appointments]
  );

  return (
    <LeadsContext.Provider
      value={{
        leads,
        appointments,
        settings,
        isLoaded,
        addLeads,
        updateLead,
        deleteLead,
        bulkDeleteLeads,
        logComm,
        addAppointment,
        updateAppointment,
        deleteAppointment,
        updateSettings,
        getLeadById,
        getAppointmentsForLead,
      }}
    >
      {children}
    </LeadsContext.Provider>
  );
}

export function useLeads() {
  const ctx = useContext(LeadsContext);
  if (!ctx) throw new Error("useLeads must be used within LeadsProvider");
  return ctx;
}
