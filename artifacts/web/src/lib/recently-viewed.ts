/**
 * Lightweight localStorage-backed tracker for the leads the agent has
 * most recently opened. Powers the "Recently Viewed" card on the home
 * dashboard so they can jump back into a profile without searching.
 *
 * Stored client-side only — viewing isn't worth a DB write, and this
 * naturally scopes per-device which is what an agent expects.
 */

const KEY = "policypilot.recentlyViewedLeads.v1";
const MAX = 20;

export type RecentlyViewedLead = {
  id: string;
  name: string;
  viewedAt: string; // ISO
};

function read(): RecentlyViewedLead[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is RecentlyViewedLead =>
        x && typeof x.id === "string" && typeof x.name === "string" && typeof x.viewedAt === "string",
    );
  } catch {
    return [];
  }
}

function write(items: RecentlyViewedLead[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(items));
    window.dispatchEvent(new CustomEvent("policypilot:recently-viewed-changed"));
  } catch {
    // Quota errors are non-fatal — the dashboard just won't update.
  }
}

export function recordLeadView(id: string, name: string) {
  if (!id || !name) return;
  const now = new Date().toISOString();
  const existing = read().filter((x) => x.id !== id);
  existing.unshift({ id, name, viewedAt: now });
  write(existing.slice(0, MAX));
}

export function getRecentlyViewed(): RecentlyViewedLead[] {
  return read();
}

/** Subscribe to cross-tab + same-tab updates. Returns an unsubscribe. */
export function subscribeRecentlyViewed(cb: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) cb();
  };
  const onCustom = () => cb();
  window.addEventListener("storage", onStorage);
  window.addEventListener("policypilot:recently-viewed-changed", onCustom);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("policypilot:recently-viewed-changed", onCustom);
  };
}
