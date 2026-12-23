import { useQueryClient } from "@tanstack/react-query";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { authApi, type User } from "../api/auth";
import { refreshSession, setAccessToken, setLoggedOutHandler } from "../api/client";

type Auth = {
  user: User | null;
  loading: boolean;
  startSession: (accessToken: string) => Promise<void>;
  reloadUser: () => Promise<void>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const queries = useQueryClient();

  const clear = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    queries.clear(); // the next person must never see this person's numbers
  }, [queries]);

  const reloadUser = useCallback(async () => setUser(await authApi.me()), []);

  useEffect(() => {
    setLoggedOutHandler(clear);
    refreshSession()
      .then((ok) => (ok ? reloadUser() : undefined))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, [clear, reloadUser]);

  const value = useMemo<Auth>(
    () => ({
      user,
      loading,
      reloadUser,
      startSession: async (token) => {
        setAccessToken(token);
        await reloadUser();
      },
      logout: async () => {
        await authApi.logout().catch(() => undefined);
        history.replaceState(null, "", "/login"); // whoever logs in next starts on their own dashboard
        clear();
      },
    }),
    [user, loading, reloadUser, clear],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error("useAuth needs an AuthProvider above it");
  return auth;
}
