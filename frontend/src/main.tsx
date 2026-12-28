import "@fontsource-variable/inter/wght.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { UserPages } from "./auth/UserPages";
import { AuthProvider } from "./auth/AuthContext";
import { Toasts } from "./components/Toasts";
import { recovery } from "./lib/recovery";
import "./styles.css";

// A page opened again within half an hour shows what it had at once, while it asks whether anything changed
const queries = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, gcTime: 30 * 60_000, ...recovery } } });

// A newer version was put online, and the files of this one are gone
addEventListener("vite:preloadError", () => {
  if (Date.now() - Number(sessionStorage.getItem("reloaded-at")) < 60_000) return;
  sessionStorage.setItem("reloaded-at", String(Date.now()));
  location.reload();
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queries}>
      <AuthProvider>
        <UserPages>
          <App />
          <Toasts />
        </UserPages>
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
);
