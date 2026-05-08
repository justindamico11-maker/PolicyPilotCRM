import { customFetch } from "@workspace/api-client-react";

export type LeadTask = {
  id: string;
  userId: string;
  leadId: string;
  title: string;
  dueAt: string;
  notifyMinutesBefore: number;
  notificationSent: boolean;
  completedAt: string | null;
  createdAt: string;
};

export function listLeadTasks(leadId: string): Promise<LeadTask[]> {
  return customFetch(`/api/leads/${leadId}/tasks`);
}

export function createLeadTask(
  leadId: string,
  data: { title: string; dueAt: string; notifyMinutesBefore?: number },
): Promise<LeadTask> {
  return customFetch(`/api/leads/${leadId}/tasks`, {
    method: "POST",
    body: JSON.stringify(data),
    headers: { "Content-Type": "application/json" },
  });
}

export function updateLeadTask(
  leadId: string,
  taskId: string,
  data: { title?: string; dueAt?: string; notifyMinutesBefore?: number; completed?: boolean },
): Promise<LeadTask> {
  return customFetch(`/api/leads/${leadId}/tasks/${taskId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
    headers: { "Content-Type": "application/json" },
  });
}

export function deleteLeadTask(leadId: string, taskId: string): Promise<{ success: boolean }> {
  return customFetch(`/api/leads/${leadId}/tasks/${taskId}`, { method: "DELETE" });
}
