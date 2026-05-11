import { customFetch } from "@workspace/api-client-react";

// ─── Teams ───────────────────────────────────────────────────────────────

export type TeamRow = {
  id: string;
  name: string;
  ownerId: string;
  overridePercent: number;
  createdAt: string;
};
export type TeamMemberRow = {
  id: number;
  teamId: string;
  userId: string;
  email: string;
  role: "owner" | "member";
  joinedAt: string;
};
export type TeamInvitationRow = {
  id: number;
  teamId: string;
  teamName: string;
  email: string;
  invitedBy: string;
  status: "pending" | "accepted" | "declined";
  createdAt: string;
};
export type TeamData = {
  myEmail: string;
  teams: TeamRow[];
  members: TeamMemberRow[];
  invitations: TeamInvitationRow[];
};

export function fetchTeamData(): Promise<TeamData> {
  return customFetch("/api/teams");
}
export function createTeam(name: string): Promise<TeamRow> {
  return customFetch("/api/teams", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
}
export function inviteTeamMember(teamId: string, email: string): Promise<TeamInvitationRow> {
  return customFetch(`/api/teams/${teamId}/invite`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
}
export function acceptInvitation(id: number): Promise<{ success: boolean; teamId: string }> {
  return customFetch(`/api/teams/invitations/${id}/accept`, { method: "POST" });
}
export function declineInvitation(id: number): Promise<{ success: boolean }> {
  return customFetch(`/api/teams/invitations/${id}/decline`, { method: "POST" });
}
export function removeTeamMember(teamId: string, userId: string): Promise<{ success: boolean }> {
  return customFetch(`/api/teams/${teamId}/members/${userId}`, { method: "DELETE" });
}
export function updateTeam(
  teamId: string,
  data: { name?: string; overridePercent?: number },
): Promise<TeamRow> {
  return customFetch(`/api/teams/${teamId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}
export function deleteTeam(teamId: string): Promise<{ success: boolean }> {
  return customFetch(`/api/teams/${teamId}`, { method: "DELETE" });
}

// ─── Time clock ──────────────────────────────────────────────────────────

export type TimeEntry = {
  id: string;
  userId: string;
  clockedIn: string;
  clockedOut: string | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
};
export type TimeSummary = {
  todaySeconds: number;
  weekSeconds: number;
  monthSeconds: number;
  yearSeconds: number;
};

export function fetchCurrentTimeEntry(): Promise<TimeEntry | null> {
  return customFetch("/api/time/current");
}
export function fetchTimeEntries(limit = 50): Promise<TimeEntry[]> {
  return customFetch(`/api/time/entries?limit=${limit}`);
}
export function fetchTimeSummary(): Promise<TimeSummary> {
  return customFetch("/api/time/summary");
}
export function clockIn(): Promise<TimeEntry> {
  return customFetch("/api/time/clock-in", { method: "POST" });
}
export function clockOut(): Promise<TimeEntry> {
  return customFetch("/api/time/clock-out", { method: "POST" });
}
export function patchTimeEntry(
  id: string,
  body: { clockedIn?: string; clockedOut?: string | null },
): Promise<TimeEntry> {
  return customFetch(`/api/time/entries/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
export function deleteTimeEntry(id: string): Promise<{ success: boolean }> {
  return customFetch(`/api/time/entries/${id}`, { method: "DELETE" });
}

// ─── Saved links ─────────────────────────────────────────────────────────

export type LinkCategory = "general" | "carrier";
export type SavedLink = {
  id: string;
  title: string;
  url: string;
  description: string;
  category: LinkCategory;
  position: number;
  createdAt: string;
  updatedAt: string;
};

export function fetchLinks(): Promise<SavedLink[]> {
  return customFetch("/api/links");
}
export function createLink(data: {
  title: string;
  url: string;
  description?: string;
  category: LinkCategory;
}): Promise<SavedLink> {
  return customFetch("/api/links", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}
export function updateLink(
  id: string,
  data: Partial<{ title: string; url: string; description: string; category: LinkCategory }>,
): Promise<SavedLink> {
  return customFetch(`/api/links/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}
export function reorderLinks(ids: string[], category: LinkCategory): Promise<{ ok: boolean }> {
  return customFetch("/api/links/reorder", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids, category }),
  });
}
export function deleteLink(id: string): Promise<void> {
  return customFetch(`/api/links/${id}`, { method: "DELETE" });
}

export function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}
export function faviconUrl(url: string): string {
  try {
    const origin = new URL(url).origin;
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(origin)}&sz=64`;
  } catch {
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(url)}&sz=64`;
  }
}
export function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

// ─── Export (CSV via customFetch as text) ────────────────────────────────

export type ExportKey = "dashboard" | "summary" | "leads" | "activities" | "time";

export function fetchExportCsv(
  key: ExportKey,
  params?: { start?: string; end?: string; windowLabel?: string },
): Promise<string> {
  const qs = new URLSearchParams({ format: "csv" });
  if (params?.start) qs.set("start", params.start);
  if (params?.end) qs.set("end", params.end);
  if (params?.windowLabel) qs.set("windowLabel", params.windowLabel);
  return customFetch<string>(`/api/export/${key}?${qs.toString()}`, {
    responseType: "text",
  });
}

// ─── History ─────────────────────────────────────────────────────────────

export type HistoryRow = {
  key: string;
  start: string;
  end: string;
  soldCount: number;
  cancelledCount: number;
  soldPremium: number;
  cancelledPremium: number;
  netPremium: number;
  yourCut: number;
};
export type HistoryResponse = {
  commissionPercent: number;
  weeks: HistoryRow[];
  months: HistoryRow[];
};

export function fetchHistory(): Promise<HistoryResponse> {
  return customFetch("/api/dashboard/history");
}

// ─── Storage uploads (request-url + PUT) ─────────────────────────────────

export async function requestUploadUrl(input: {
  name: string;
  size: number;
  contentType: string;
}): Promise<{ uploadURL: string; objectPath: string }> {
  return customFetch("/api/storage/uploads/request-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

// ─── Templates (with agentPhone / caller ID) ─────────────────────────────

export type TemplatesPayload = {
  agentPhone: string;
  initialOutreach: string;
  followUp: string;
  appointmentReminder: string;
  appointmentConfirmation: string;
};

export function fetchTemplatesPayload(): Promise<TemplatesPayload> {
  return customFetch("/api/templates");
}
export function updateTemplatesPayload(
  body: Partial<TemplatesPayload>,
): Promise<TemplatesPayload> {
  return customFetch("/api/templates", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

// ─── Recent activity (global feed) ───────────────────────────────────────

export type RecentActivityType =
  | "call"
  | "sms"
  | "email"
  | "note"
  | "appointment"
  | "stage_change"
  | string;

export type RecentActivityItem = {
  activityId: string;
  leadId: string;
  leadName: string;
  type: RecentActivityType;
  content: string;
  outcome: string | null;
  ownerId: string;
  isMine: boolean;
  createdAt: string;
};

export type RecentActivityResponse = {
  items: RecentActivityItem[];
};

export function fetchRecentActivity(limit: number): Promise<RecentActivityResponse> {
  const qs = new URLSearchParams({ limit: String(limit) });
  return customFetch(`/api/dashboard/recent-activity?${qs.toString()}`);
}

// ─── Sales dashboard (with overrides per teammate) ───────────────────────

export type OverrideEntry = {
  sellerUserId: string;
  sellerEmail: string;
  teamId: string;
  premium: number;
  override: number;
  overridePercent: number;
  soldAt: string;
  cancelledAt: string | null;
  leadId: string;
};

export type SalesDashboard = {
  period: "day" | "week" | "month" | "custom";
  periodStart: string;
  periodEnd: string;
  soldCount: number;
  cancelledCount: number;
  soldPremium: number;
  cancelledPremium: number;
  netPremium: number;
  commissionPercent: number;
  yourCut: number;
  overrideEarned: number;
  overrideSold: number;
  overrideCancelled: number;
  overridesByTeammate: OverrideEntry[];
};

export function fetchSalesDashboard(params?: {
  period?: "day" | "week" | "month";
  start?: string;
  end?: string;
}): Promise<SalesDashboard> {
  const qs = new URLSearchParams();
  if (params?.period) qs.set("period", params.period);
  if (params?.start) qs.set("start", params.start);
  if (params?.end) qs.set("end", params.end);
  const q = qs.toString();
  return customFetch(`/api/dashboard/sales${q ? `?${q}` : ""}`);
}

// ─── Team performance (per-agent KPIs) ───────────────────────────────────

export type TeamPerformanceItem = {
  sellerUserId: string;
  sellerEmail: string;
  soldCount: number;
  netPremium: number;
  callsCount: number;
  apptsSet: number;
};

export type TeamPerformanceResponse = {
  period: "day" | "week" | "month" | "custom";
  periodStart: string;
  periodEnd: string;
  currentUserId: string;
  items: TeamPerformanceItem[];
};

export function fetchTeamPerformance(params?: {
  period?: "day" | "week" | "month";
  start?: string;
  end?: string;
}): Promise<TeamPerformanceResponse> {
  const qs = new URLSearchParams();
  if (params?.period) qs.set("period", params.period);
  if (params?.start) qs.set("start", params.start);
  if (params?.end) qs.set("end", params.end);
  const q = qs.toString();
  return customFetch(`/api/dashboard/team-performance${q ? `?${q}` : ""}`);
}
