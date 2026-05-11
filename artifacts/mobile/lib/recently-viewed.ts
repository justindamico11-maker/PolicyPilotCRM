import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useSyncExternalStore } from "react";

/**
 * AsyncStorage-backed tracker for the leads the agent has most
 * recently opened. Mirrors the web app's localStorage version
 * (`artifacts/web/src/lib/recently-viewed.ts`) but adapted for
 * React Native where storage access is async.
 *
 * Hydration: a single hydration promise is kicked off the first time
 * any consumer touches this module. `recordLeadView()` awaits that
 * promise before mutating the cache, so cold-start writes never wipe
 * out previously-persisted history.
 */
const KEY = "@policypilot/recently-viewed-leads";
const MAX = 20;

export type RecentlyViewedLead = {
  id: string;
  name: string;
  viewedAt: string;
};

let cache: RecentlyViewedLead[] = [];
let hydratePromise: Promise<void> | null = null;
const subs = new Set<() => void>();

function notify() {
  subs.forEach((cb) => cb());
}

function subscribe(cb: () => void) {
  subs.add(cb);
  return () => {
    subs.delete(cb);
  };
}

const getSnapshot = () => cache;

async function doHydrate(): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        cache = parsed.filter(
          (x): x is RecentlyViewedLead =>
            x &&
            typeof x.id === "string" &&
            typeof x.name === "string" &&
            typeof x.viewedAt === "string",
        );
      }
    }
  } catch {
    // ignore — start with an empty cache
  }
  notify();
}

function ensureHydrated(): Promise<void> {
  if (!hydratePromise) hydratePromise = doHydrate();
  return hydratePromise;
}

// Kick off hydration eagerly so the first consumer doesn't pay for it.
void ensureHydrated();

async function persist(): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    // quota / unavailable — non-fatal
  }
}

/**
 * Record a lead visit. Safe to call before hydration completes — the
 * function awaits the in-flight hydrate so persisted history is
 * preserved instead of being overwritten by an empty cache.
 */
export async function recordLeadView(id: string, name: string): Promise<void> {
  if (!id || !name) return;
  await ensureHydrated();
  const now = new Date().toISOString();
  const next = [{ id, name, viewedAt: now }, ...cache.filter((x) => x.id !== id)].slice(0, MAX);
  cache = next;
  void persist();
  notify();
}

export function getRecentlyViewed(): RecentlyViewedLead[] {
  return cache;
}

export async function clearRecentlyViewed(): Promise<void> {
  await ensureHydrated();
  cache = [];
  void persist();
  notify();
}

/**
 * Hook that returns the current recently-viewed list and triggers
 * hydration on first mount. Re-renders when entries change.
 */
export function useRecentlyViewed(): RecentlyViewedLead[] {
  useEffect(() => {
    void ensureHydrated();
  }, []);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
