import { customFetch } from "@workspace/api-client-react";

export type CallScript = {
  id: string;
  ownerUserId: string;
  teamId: string | null;
  name: string;
  content: string;
  category: string;
  scope: "personal" | "team";
  isPrimary: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
};

export function listScripts(): Promise<CallScript[]> {
  return customFetch("/api/scripts");
}

export function createScript(data: {
  name: string;
  content: string;
  scope?: "personal" | "team";
  category?: string;
}): Promise<CallScript> {
  return customFetch("/api/scripts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export function updateScript(
  id: string,
  data: {
    name?: string;
    content?: string;
    scope?: "personal" | "team";
    category?: string;
  },
): Promise<CallScript> {
  return customFetch(`/api/scripts/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export function deleteScript(id: string): Promise<{ success: boolean }> {
  return customFetch(`/api/scripts/${id}`, { method: "DELETE" });
}

export function setScriptPrimary(id: string, primary: boolean): Promise<CallScript> {
  return customFetch(`/api/scripts/${id}/primary`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ primary }),
  });
}

// Persist an explicit ordering of scripts within a single category. The
// server requires every id passed to share the same category, mirroring
// the web Scripts page contract.
export function reorderScripts(ids: string[]): Promise<{ success: boolean }> {
  return customFetch(`/api/scripts/reorder`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
  });
}

// Per-user ordering of the top-level category groups. Returned (and
// accepted) as a string[] of category keys in the user's preferred order.
export function getCategoryOrder(): Promise<string[]> {
  return customFetch(`/api/scripts/category-order`);
}

export function setCategoryOrder(categories: string[]): Promise<{ success: boolean }> {
  return customFetch(`/api/scripts/category-order`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ categories }),
  });
}
