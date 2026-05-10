import { customFetch } from "@workspace/api-client-react";

export type UserProfile = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phoneNumber: string;
  displayName: string;
  tutorialSeenAt: string | null;
  aiAutoReplyEnabled: boolean;
  aiAutoBookEnabled: boolean;
  skipRecordingDisclosure: boolean;
  defaultMessageChannel: "twilio" | "sendblue";
  commissionPercent: number;
  insuranceLicenseNumber: string;
  businessCardUrl: string;
  insuranceLicenseUrl: string;
};

export type StateLicense = {
  id: number;
  clerkUserId: string;
  stateAbbr: string;
  stateName: string;
  licenseNumber: string;
  createdAt: string;
  updatedAt: string;
};

export function updateCommission(commissionPercent: number): Promise<UserProfile> {
  return customFetch("/api/users/me/commission", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ commissionPercent }),
  });
}

export function updateAiSettings(input: {
  aiAutoReplyEnabled?: boolean;
  aiAutoBookEnabled?: boolean;
  skipRecordingDisclosure?: boolean;
  defaultMessageChannel?: "twilio" | "sendblue";
}): Promise<UserProfile> {
  return customFetch("/api/users/me/ai-settings", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export function markTutorialSeen(): Promise<UserProfile> {
  return customFetch("/api/users/me/tutorial-seen", { method: "POST" });
}

export function fetchMyProfile(): Promise<UserProfile> {
  return customFetch("/api/users/me");
}

export function updateMyProfile(input: {
  firstName: string;
  lastName: string;
  phoneNumber: string;
}): Promise<UserProfile> {
  return customFetch("/api/users/me", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export function updateLicenseNumber(insuranceLicenseNumber: string): Promise<UserProfile> {
  return customFetch("/api/users/me/license", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ insuranceLicenseNumber }),
  });
}

export function updateMediaUrls(input: {
  businessCardUrl?: string;
  insuranceLicenseUrl?: string;
}): Promise<UserProfile> {
  return customFetch("/api/users/me/media", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export function fetchStateLicenses(): Promise<StateLicense[]> {
  return customFetch("/api/users/me/state-licenses");
}

export function upsertStateLicense(
  stateAbbr: string,
  stateName: string,
  licenseNumber: string,
): Promise<StateLicense> {
  return customFetch(`/api/users/me/state-licenses/${stateAbbr}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ stateName, licenseNumber }),
  });
}

export function deleteStateLicense(stateAbbr: string): Promise<void> {
  return customFetch(`/api/users/me/state-licenses/${stateAbbr}`, { method: "DELETE" });
}

export type LeadSpendEntry = {
  weekStart: string;
  amountDollars: number;
  leadsCount: number | null;
};

export function listLeadSpend(start: Date, end: Date): Promise<LeadSpendEntry[]> {
  const params = new URLSearchParams({
    start: start.toISOString(),
    end: end.toISOString(),
  });
  return customFetch(`/api/lead-spend/list?${params.toString()}`);
}

export function searchUsers(q: string): Promise<UserProfile[]> {
  const params = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : "";
  return customFetch(`/api/users/search${params}`);
}

export function isProfileComplete(p: UserProfile | null | undefined): boolean {
  if (!p) return false;
  return Boolean(p.firstName && p.lastName && p.phoneNumber);
}
