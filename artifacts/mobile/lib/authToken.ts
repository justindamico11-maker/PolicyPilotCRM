type TokenGetter = () => Promise<string | null>;

let getter: TokenGetter | null = null;
let cached: string | null = null;

export function setAuthTokenGetter(fn: TokenGetter | null): void {
  getter = fn;
  if (fn) {
    void refresh();
  } else {
    cached = null;
  }
}

export async function refresh(): Promise<void> {
  if (!getter) {
    cached = null;
    return;
  }
  try {
    cached = await getter();
  } catch {
    cached = null;
  }
}

export function authHeaders(): Record<string, string> {
  if (getter) void refresh();
  return cached ? { Authorization: `Bearer ${cached}` } : {};
}
