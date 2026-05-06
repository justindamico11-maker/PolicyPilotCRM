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
  /** When true, suppress the spoken "this call may be recorded" disclosure on coached calls. */
  skipRecordingDisclosure: boolean;
  /** Default outbound channel: "twilio" (green SMS) or "sendblue" (blue iMessage). */
  defaultMessageChannel: "twilio" | "sendblue";
  /** Agent's commission share of net annual premium (0-100). */
  commissionPercent: number;
  /** State-issued life insurance license number. */
  insuranceLicenseNumber: string;
};

/** Update the agent's commission percentage shown on the dashboard. */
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

export function searchUsers(q: string): Promise<UserProfile[]> {
  const params = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : "";
  return customFetch(`/api/users/search${params}`);
}

/** Returns true if the profile has the minimum fields the app requires. */
export function isProfileComplete(p: UserProfile | null | undefined): boolean {
  if (!p) return false;
  return Boolean(p.firstName && p.lastName && p.phoneNumber);
}
