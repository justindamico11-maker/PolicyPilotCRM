export interface CommEntry {
  type: "sms" | "call";
  timestamp: string;
  success: boolean;
  note?: string;
}

export type LeadStage =
  | "new"
  | "contacted"
  | "appointment_set"
  | "presentation_done"
  | "closed"
  | "not_interested";

export interface Lead {
  id: string;
  name: string;
  phone: string;
  address: string;
  mortgageCompany: string;
  loanAmount: string;
  stage: LeadStage;
  notes: string;
  smsSent: boolean;
  called: boolean;
  savedToContacts: boolean;
  history?: CommEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface Appointment {
  id: string;
  leadId: string;
  leadName: string;
  phone: string;
  address: string;
  date: string;
  notes: string;
  reminderSent24h: boolean;
  reminderSent1h: boolean;
  createdAt: string;
}

export interface MessageTemplate {
  id: string;
  name: string;
  body: string;
}

export interface Settings {
  agentPhone: string;
  messageTemplate: string;
  twilioFromNumber: string;
  followUpTemplate: string;
  appointmentReminderTemplate: string;
}

export const DEFAULT_SETTINGS: Settings = {
  agentPhone: "",
  messageTemplate:
    "Hi {name}, my name is [Your Name] and I'm a licensed life insurance agent. I noticed you recently obtained a mortgage for your home at {address}. I'd love to show you how mortgage protection insurance can keep your family safe if anything happens to you. Would you have 10 minutes this week?",
  followUpTemplate:
    "Hi {name}, just following up on my earlier message about mortgage protection for your home at {address}. I'd love to find a time to chat — it only takes about 10 minutes. Let me know what works for you!",
  appointmentReminderTemplate:
    "Hi {name}, this is a friendly reminder about our appointment tomorrow to discuss mortgage protection for your home at {address}. Looking forward to speaking with you!",
  twilioFromNumber: "",
};

export const STAGE_LABELS: Record<LeadStage, string> = {
  new: "New Lead",
  contacted: "Contacted",
  appointment_set: "Appt Set",
  presentation_done: "Presented",
  closed: "Closed Won",
  not_interested: "Not Interested",
};

export const STAGE_COLORS: Record<LeadStage, string> = {
  new: "#3B82F6",
  contacted: "#F59E0B",
  appointment_set: "#8B5CF6",
  presentation_done: "#EC4899",
  closed: "#10B981",
  not_interested: "#6B7280",
};

export const STAGE_ORDER: LeadStage[] = [
  "new",
  "contacted",
  "appointment_set",
  "presentation_done",
  "closed",
  "not_interested",
];
