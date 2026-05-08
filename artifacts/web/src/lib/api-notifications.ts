import { customFetch } from "@workspace/api-client-react";

export type Notification = {
  id: number;
  userId: string;
  type: "mention" | "sms_in" | "task_due";
  leadId: string | null;
  noteId: number | null;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
};

export function fetchNotifications(): Promise<Notification[]> {
  return customFetch("/api/notifications");
}

export function fetchUnreadCount(): Promise<{ count: number }> {
  return customFetch("/api/notifications/unread-count");
}

export function markAllRead(): Promise<{ success: boolean }> {
  return customFetch("/api/notifications/mark-all-read", { method: "POST" });
}

export function markRead(id: number): Promise<{ success: boolean }> {
  return customFetch(`/api/notifications/${id}/read`, { method: "POST" });
}
