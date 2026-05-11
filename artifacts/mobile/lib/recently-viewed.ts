import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useSyncExternalStore } from "react";

// AsyncStorage-backed recently-viewed leads. Mirrors the web's
// localStorage version. recordLeadView awaits a single hydrate
// promise so cold-start writes never clobber persisted history.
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
    // empty cache on failure
  }
  notify();
}

function ensureHydrated(): Promise<void> {
  if (!hydratePromise) hydratePromise = doHydrate();
  return hydratePromise;
}

void ensureHydrated();

async function persist(): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    // non-fatal
  }
}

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

export function useRecentlyViewed(): RecentlyViewedLead[] {
  useEffect(() => {
    void ensureHydrated();
  }, []);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
