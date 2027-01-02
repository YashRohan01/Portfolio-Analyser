import "@fontsource-variable/inter/wght.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { setServer } from "./api/client";
import { App } from "./App";
import { startPhoneBehaviour } from "./app/behaviour";
import { isApp, phone } from "./app/phone";
import { widgetPageAt } from "./app/widgetPages";
import { UserPages } from "./auth/UserPages";
import { AuthProvider } from "./auth/AuthContext";
import { Toasts } from "./components/Toasts";
import { Waking } from "./components/Waking";
import { recovery } from "./lib/recovery";
import "./styles.css";

if (isApp) {
  setServer((await phone.server()).address);
  void startPhoneBehaviour();
}

// A page opened again within half an hour shows what it had at once, while it asks whether anything changed
const queries = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, gcTime: 30 * 60_000, ...recovery } } });

const widgetPage = isApp ? widgetPageAt(location) : null;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queries}>
      <Waking />
      {widgetPage ?? (
        <AuthProvider>
          <UserPages>
            <App />
            <Toasts />
          </UserPages>
        </AuthProvider>
      )}
    </QueryClientProvider>
  </StrictMode>,
);
