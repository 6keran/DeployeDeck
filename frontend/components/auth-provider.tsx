"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  api,
  setApiAuthToken,
  setApiUnauthorizedHandler,
} from "@/lib/api";
import type { AuthUser } from "@/lib/types";

interface AuthContextValue {
  token: string | null;
  user: AuthUser | null;
  login: (id: string, password: string) => Promise<void>;
  register: (username: string, password: string, inviteCode?: string) => Promise<void>;
  logout: () => Promise<void>;
  clearSession: () => void;
}

const AuthContext = createContext<AuthContextValue>({
  token: null,
  user: null,
  login: async () => undefined,
  register: async () => undefined,
  logout: async () => undefined,
  clearSession: () => undefined,
});

export function AuthProvider({ children }: { children: ReactNode }) {
  // Token and user live strictly in React memory (never localStorage, sessionStorage, or cookies).
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);

  const clearSession = useCallback(() => {
    setApiAuthToken(null);
    setToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    setApiAuthToken(token);
  }, [token]);

  useEffect(() => {
    setApiUnauthorizedHandler(clearSession);
    return () => {
      setApiUnauthorizedHandler(null);
    };
  }, [clearSession]);

  const login = useCallback(async (id: string, password: string) => {
    const response = await api.login({ id, password });
    setApiAuthToken(response.token);
    setToken(response.token);
    setUser(response.user);
  }, []);

  const register = useCallback(
    async (username: string, password: string, inviteCode?: string) => {
      const response = await api.register({ username, password, inviteCode });
      setApiAuthToken(response.token);
      setToken(response.token);
      setUser(response.user);
    },
    [],
  );

  const logout = useCallback(async () => {
    const activeToken = token;
    clearSession();
    if (activeToken) {
      await api.logout(activeToken).catch(() => undefined);
    }
  }, [token, clearSession]);

  const value = useMemo(
    () => ({
      token,
      user,
      login,
      register,
      logout,
      clearSession,
    }),
    [token, user, login, register, logout, clearSession],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
