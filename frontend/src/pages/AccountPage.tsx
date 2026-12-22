import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { authApi } from "../api/auth";
import { useAuth } from "../auth/AuthContext";
import { Page } from "../components/Layout";
import { toast } from "../lib/toasts";
import { Button, ErrorNote, Field } from "../components/ui";

export function AccountPage() {
  const { user, startSession } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const change = useMutation({
    mutationFn: async () => {
      await authApi.changePassword(user?.has_password ? current : null, next);
      // Changing the password ends every session, so start a new one here.
      await startSession((await authApi.login(user!.email, next)).access_token);
    },
    onSuccess: () => {
      toast(user?.has_password ? "Password changed" : "Password set");
      setCurrent("");
      setNext("");
    },
  });
  if (!user) return null;
  return (
    <Page title="Settings">
      <section className="card">
        <h2>Account</h2>
        <dl className="facts">
          <dt>Email</dt>
          <dd>{user.email}</dd>
          <dt>Google login</dt>
          <dd>{user.google_linked ? "Connected" : "Not connected"}</dd>
        </dl>
      </section>
      <section className="card">
        <h2>{user.has_password ? "Change password" : "Set a password"}</h2>
        <form
          className="narrow"
          onSubmit={(event) => {
            event.preventDefault();
            change.mutate();
          }}
        >
          {user.has_password && (
            <Field label="Current password">
              {(field) => (
                <input
                  {...field}
                  type="password"
                  autoComplete="current-password"
                  required
                  value={current}
                  onChange={(e) => setCurrent(e.target.value)}
                />
              )}
            </Field>
          )}
          <Field label="New password" hint="At least 8 characters. Your other devices will be logged out.">
            {(field) => (
              <input
                {...field}
                type="password"
                autoComplete="new-password"
                minLength={8}
                required
                value={next}
                onChange={(e) => setNext(e.target.value)}
              />
            )}
          </Field>
          <ErrorNote error={change.error} />
          {change.isSuccess && <p role="status">Password saved.</p>}
          <Button type="submit" kind="primary" disabled={change.isPending}>
            Save password
          </Button>
        </form>
      </section>
    </Page>
  );
}
