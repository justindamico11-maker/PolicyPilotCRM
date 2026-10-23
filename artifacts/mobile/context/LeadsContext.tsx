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

// ─── Stage mapping (mobile ↔ backend) ────────────────────────────────────────

const MOBILE_TO_API_STAGE: Record<LeadStage, string> = {
  new: "New Lead",
  contacted: "Contacted",
  appointment_set: "Appt Set",
  presentation_done: "Presented",
  closed: "Closed Won",
  not_interested: "Not Interested",
};

const API_TO_MOBILE_STAGE: Record<string, LeadStage> = {
  "New Lead": "new",
  "Contacted": "contacted",
  "Appt Set": "appointment_set",
  "Presented": "presentation_done",
  "Closed Won": "closed",
  "Not Interested": "not_interested",
};

// ─── API helpers ──────────────────────────────────────────────────────────────

function getApiBase(): string {
  const domain = process.env.EXPO_PUBLIC_DOMAIN;
  return domain ? `https://${domain}` : "";
}

/** Convert an API lead record to the mobile Lead shape. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function apiLeadToMobile(raw: Record<string, any>): Lead {
  return {
    id: raw.id,
    name: raw.name ?? "",
    phone: raw.phone ?? "",
    address: raw.address ?? "",
    mortgageCompany: raw.mortgageCompany ?? "",
    loanAmount: raw.loanAmount ?? "",
    stage: API_TO_MOBILE_STAGE[raw.stage] ?? "new",
    notes: raw.notes ?? "",
    smsSent: Boolean(raw.smsSent),
    called: Boolean(raw.called),
    savedToContacts: Boolean(raw.isContact),
    history: [],            // activity is tracked server-side; not carried here
    createdAt: raw.createdAt ?? new Date().toISOString(),
    updatedAt: raw.updatedAt ?? new Date().toISOString(),
  };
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

interface LeadsProviderProps {
  children: React.ReactNode;
  /** Pass Clerk's getToken directly so the initial load doesn't race the
   *  module-level token cache (children effects run before parent effects). */
  getToken?: () => Promise<string | null>;
}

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

export function LeadsProvider({ children, getToken }: LeadsProviderProps) {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [isLoaded, setIsLoaded] = useState(false);

  // Load leads: API is the primary source; AsyncStorage is the offline fallback.
  useEffect(() => {
    (async () => {
      try {
        const base = getApiBase();
        if (base) {
          // Fetch a fresh token directly — authHeaders() relies on a module-level
          // cache that may not be populated yet when this effect runs (child effects
          // fire before parent effects, so the Clerk token getter registered by
          // AuthenticatedApp's useEffect might not have run yet).
          const token = getToken ? await getToken() : null;
          const authHeader: Record<string, string> = token
            ? { Authorization: `Bearer ${token}` }
            : authHeaders(); // fallback to cached value in case getToken wasn't passed
          const resp = await fetch(`${base}/api/leads`, {
            headers: authHeader,
          });
          if (resp.ok) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const rows: Record<string, any>[] = await resp.json();
            const mobileLeads = rows.map(apiLeadToMobile);
            setLeads(mobileLeads);
            // Persist to AsyncStorage so the app works offline after first load.
            AsyncStorage.setItem(LEADS_KEY, JSON.stringify(mobileLeads)).catch(() => {});

            // Load appointments & settings in parallel.
            const [apptsJson, settingsJson] = await Promise.all([
              AsyncStorage.getItem(APPOINTMENTS_KEY),
              AsyncStorage.getItem(SETTINGS_KEY),
            ]);
            if (apptsJson) setAppointments(JSON.parse(apptsJson));
            if (settingsJson)
              setSettings({ ...DEFAULT_SETTINGS, ...JSON.parse(settingsJson) });
            return; // successfully loaded from API
          }
        }
      } catch {
        // Fall through to AsyncStorage if the API is unreachable.
      }

      // Offline fallback: load everything from AsyncStorage.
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
      } catch {
        // ignore
      }
    })().finally(() => setIsLoaded(true));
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
      // Persist each new lead to the backend (fire-and-forget).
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
      // Sync the updated lead to the backend.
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
          smsSent: updated.smsSent,
          called: updated.called,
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
