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
