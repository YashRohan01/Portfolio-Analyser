import { useQueryClient } from "@tanstack/react-query";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { authApi, type User } from "../api/auth";
import { ApiError, refreshSession, setAccessToken, setLoggedOutHandler } from "../api/client";
import { forgetShapes } from "../lib/outlines";

type Auth = {
  user: User | null;
  loading: boolean;
  /** Why nobody could be signed in yet, although the session may be fine. */
  problem: string | null;
  tryAgain: () => void;
  startSession: (accessToken: string) => Promise<void>;
  reloadUser: () => Promise<void>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const queries = useQueryClient();

  const clear = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    queries.clear(); // the next person must never see this person's numbers
    forgetShapes();
  }, [queries]);

  const reloadUser = useCallback(async () => setUser(await authApi.me()), []);

  const resume = useCallback(() => {
    setProblem(null);
    setLoading(true);
    refreshSession()
      .then((ok) => (ok ? reloadUser() : undefined))
      .catch((error) => setProblem(error instanceof ApiError ? error.message : "The page could not be opened. Reload it and try again."))
      .finally(() => setLoading(false));
  }, [reloadUser]);

  useEffect(() => {
    setLoggedOutHandler(clear);
    resume();
  }, [clear, resume]);

  const value = useMemo<Auth>(
    () => ({
      user,
      loading,
      problem,
      tryAgain: resume,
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
    [user, loading, problem, resume, reloadUser, clear],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error("useAuth needs an AuthProvider above it");
  return auth;
}
