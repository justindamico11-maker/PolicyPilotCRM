// Mobile API helpers for resources the generated client doesn't cover yet:
// notes (with @mentions), follow-up tasks, insurance policies, user search.
// Thin wrappers around customFetch so React Query stays in charge of caching.

import { customFetch } from "@workspace/api-client-react";

// ─── Users (for @mention search) ─────────────────────────────────────────

export type UserMatch = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  displayName: string;
};

export function searchUsers(q: string): Promise<UserMatch[]> {
  const params = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : "";
  return customFetch(`/api/users/search${params}`);
}

// ─── Notes ───────────────────────────────────────────────────────────────

export type NoteMention = { userId: string; displayName: string };
export type LeadNote = {
  id: number;
  leadId: string;
  authorUserId: string;
  authorEmail: string;
  authorName: string;
  content: string;
  createdAt: string;
  mentions: NoteMention[];
};

export function listLeadNotes(leadId: string): Promise<LeadNote[]> {
  return customFetch(`/api/leads/${leadId}/notes`);
}

export function createLeadNote(
  leadId: string,
  data: { content: string; mentionedUserIds: string[] },
): Promise<LeadNote> {
  return customFetch(`/api/leads/${leadId}/notes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export function deleteLeadNote(leadId: string, noteId: number): Promise<{ success: boolean }> {
  return customFetch(`/api/leads/${leadId}/notes/${noteId}`, { method: "DELETE" });
}

export function updateLeadNote(
  leadId: string,
  noteId: number,
  data: { content: string },
): Promise<LeadNote> {
  return customFetch(`/api/leads/${leadId}/notes/${noteId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

// ─── Follow-up tasks ─────────────────────────────────────────────────────

export type LeadTaskKind = "call" | "text" | "email" | "appointment";
export type LeadTask = {
  id: string;
  userId: string;
  leadId: string;
  title: string;
  kind: LeadTaskKind;
  dueAt: string;
  notifyMinutesBefore: number;
  notifyUserIds: string[];
  notificationSent: boolean;
  completedAt: string | null;
  createdAt: string;
};

export function listLeadTasks(leadId: string): Promise<LeadTask[]> {
  return customFetch(`/api/leads/${leadId}/tasks`);
}

export function createLeadTask(
  leadId: string,
  data: { title: string; dueAt: string; kind?: LeadTaskKind; notifyMinutesBefore?: number },
): Promise<LeadTask> {
  return customFetch(`/api/leads/${leadId}/tasks`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export function updateLeadTask(
  leadId: string,
  taskId: string,
  data: { title?: string; dueAt?: string; completed?: boolean },
): Promise<LeadTask> {
  return customFetch(`/api/leads/${leadId}/tasks/${taskId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export function deleteLeadTask(leadId: string, taskId: string): Promise<{ success: boolean }> {
  return customFetch(`/api/leads/${leadId}/tasks/${taskId}`, { method: "DELETE" });
}

// ─── Insurance policies ──────────────────────────────────────────────────

export type InsurancePolicy = {
  id: string;
  leadId: string;
  companyName: string;
  policyType: string;
  monthlyPayment: string;
  annualPremium: string;
  dateIssued: string;
  expirationDate: string;
  createdAt: string;
};

export type InsurancePolicyDraft = {
  companyName: string;
  policyType: string;
  monthlyPayment: string;
  annualPremium: string;
  dateIssued: string;
  expirationDate: string;
};

export function listInsurancePolicies(leadId: string): Promise<InsurancePolicy[]> {
  return customFetch(`/api/leads/${leadId}/insurance-policies`);
}

export function createInsurancePolicy(
  leadId: string,
  data: InsurancePolicyDraft,
): Promise<InsurancePolicy> {
  return customFetch(`/api/leads/${leadId}/insurance-policies`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export function updateInsurancePolicy(
  leadId: string,
  policyId: string,
  data: InsurancePolicyDraft,
): Promise<InsurancePolicy> {
  return customFetch(`/api/leads/${leadId}/insurance-policies/${policyId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export function deleteInsurancePolicy(
  leadId: string,
  policyId: string,
): Promise<{ success: boolean }> {
  return customFetch(`/api/leads/${leadId}/insurance-policies/${policyId}`, {
    method: "DELETE",
  });
}

// ─── Bulk SMS / delete ───────────────────────────────────────────────────

export type BulkSmsResult = {
  sent: number;
  failed: number;
  sentLeadIds?: string[];
  error?: string;
};

export function bulkSms(input: {
  leadIds: string[];
  message?: string;
  freshScriptId?: string;
  agedScriptId?: string;
}): Promise<BulkSmsResult> {
  return customFetch(`/api/leads/bulk-sms`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export function bulkDeleteLeads(ids: string[]): Promise<{ deleted: number }> {
  return customFetch(`/api/leads/bulk`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
  });
}

// ─── Coached call (returns sessionId for the live call coach) ────────────

export type StartCallResponse = {
  success: boolean;
  callSid: string;
  sessionId?: string | null;
  activityId?: number | null;
};

export function startCoachedCall(input: {
  to: string;
  leadId: string;
  scriptId?: string;
}): Promise<StartCallResponse> {
  return customFetch(`/api/call`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...input, coach: true }),
  });
}

export function endCallSession(sessionId: string): Promise<{ success: boolean }> {
  return customFetch(`/api/calls/${sessionId}/end`, { method: "POST" });
}
