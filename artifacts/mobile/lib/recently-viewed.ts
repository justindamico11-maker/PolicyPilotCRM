import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useSyncExternalStore } from "react";

/**
 * AsyncStorage-backed tracker for the leads the agent has most
 * recently opened. Mirrors the web app's localStorage version
 * (`artifacts/web/src/lib/recently-viewed.ts`) but adapted for
 * React Native where storage access is async.
 *
 * Hydration: on first import we kick off an async read; subscribers
 * get notified once the cache is filled. After that all reads are sync
 * off the in-memory cache so the dashboard renders without flicker.
 */
const KEY = "@policypilot/recently-viewed-leads";
const MAX = 20;

export type RecentlyViewedLead = {
  id: string;
  name: string;
  viewedAt: string;
};

let cache: RecentlyViewedLead[] = [];
let hydrated = false;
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

async function hydrate(): Promise<void> {
  if (hydrated) return;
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
    // ignore
  }
  hydrated = true;
  notify();
}

async function persist(): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    // quota / unavailable — non-fatal
  }
}

export function recordLeadView(id: string, name: string): void {
  if (!id || !name) return;
  const now = new Date().toISOString();
  const next = [{ id, name, viewedAt: now }, ...cache.filter((x) => x.id !== id)].slice(0, MAX);
  cache = next;
  void persist();
  notify();
}

export function getRecentlyViewed(): RecentlyViewedLead[] {
  return cache;
}

export function clearRecentlyViewed(): void {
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
    void hydrate();
  }, []);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
