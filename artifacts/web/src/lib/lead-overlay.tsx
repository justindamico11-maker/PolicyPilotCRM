import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

type LeadOverlayValue = {
  leadId: string | null;
  openLead: (id: string) => void;
  closeLead: () => void;
};

const LeadOverlayContext = createContext<LeadOverlayValue | null>(null);

export function LeadOverlayProvider({ children }: { children: ReactNode }) {
  const [leadId, setLeadId] = useState<string | null>(null);
  const openLead = useCallback((id: string) => setLeadId(id), []);
  const closeLead = useCallback(() => setLeadId(null), []);
  return (
    <LeadOverlayContext.Provider value={{ leadId, openLead, closeLead }}>
      {children}
    </LeadOverlayContext.Provider>
  );
}

export function useLeadOverlay(): LeadOverlayValue {
  const ctx = useContext(LeadOverlayContext);
  if (!ctx) {
    return {
      leadId: null,
      openLead: () => {},
      closeLead: () => {},
    };
  }
  return ctx;
}
