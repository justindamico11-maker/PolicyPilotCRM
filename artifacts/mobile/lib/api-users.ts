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

export function updateCommission(commissionPercent: number): Promise<UserProfile> {
  return customFetch("/api/users/me/commission", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ commissionPercent }),
  });
}
