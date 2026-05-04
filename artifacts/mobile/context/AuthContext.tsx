import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import * as SecureStore from "expo-secure-store";
import { setToken, authHeaders } from "@/lib/authToken";

const JWT_KEY = "@mortgageshield/jwt";

interface AuthContextValue {
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (password: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue>({
  isAuthenticated: false,
  isLoading: true,
  login: async () => {},
  logout: () => {},
});

export function useAuth() {
  return useContext(AuthContext);
}

function getApiBase(): string {
  const domain = process.env.EXPO_PUBLIC_DOMAIN;
  return domain ? `https://${domain}` : "";
}

function isTokenExpired(token: string): boolean {
  try {
    const payload = JSON.parse(
      atob(token.split(".")[1]?.replace(/-/g, "+").replace(/_/g, "/") ?? "")
    ) as { exp?: number };
    if (!payload.exp) return false;
    return Date.now() / 1000 > payload.exp;
  } catch {
    return true;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        const stored = await SecureStore.getItemAsync(JWT_KEY);
        if (stored && !isTokenExpired(stored)) {
          setToken(stored);
          setIsAuthenticated(true);
        } else if (stored) {
          // Clear expired token
          await SecureStore.deleteItemAsync(JWT_KEY);
        }
      } catch {
        // SecureStore unavailable (e.g. web) — stay unauthenticated
      } finally {
        setIsLoading(false);
      }
    })();
  }, []);

  const login = useCallback(async (password: string) => {
    const base = getApiBase();
    if (!base) {
      // Dev mode without a backend: skip auth
      setToken("dev-token");
      setIsAuthenticated(true);
      return;
    }

    const resp = await fetch(`${base}/api/auth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });

    if (!resp.ok) {
      const body = await resp.json() as { error?: string };
      throw new Error(body.error ?? "Login failed");
    }

    const { token } = await resp.json() as { token: string };
    await SecureStore.setItemAsync(JWT_KEY, token);
    setToken(token);
    setIsAuthenticated(true);
  }, []);

  const logout = useCallback(() => {
    void SecureStore.deleteItemAsync(JWT_KEY);
    setToken(null);
    setIsAuthenticated(false);
  }, []);

  return (
    <AuthContext.Provider value={{ isAuthenticated, isLoading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export { authHeaders };
