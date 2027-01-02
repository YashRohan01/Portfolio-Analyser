import { AppVersion } from "../app/Updates";
import { CircleUser, KeyRound } from "lucide-react";
import { Form } from "../components/Form";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { authApi } from "../api/auth";
import { useAuth } from "../auth/AuthContext";
import { Page } from "../components/Layout";
import { PasswordInput } from "../components/PasswordInput";
import { toast } from "../lib/toasts";
import { Field, Title } from "../components/ui";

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
    <Page title="Settings" lead="Your login and password.">
      <section className="card">
        <Title icon={CircleUser}>Account</Title>
        <dl className="facts">
          <dt>Username</dt>
          <dd>{user.username}</dd>
          <dt>Email</dt>
          <dd>{user.email}</dd>
          <dt>Google login</dt>
          <dd>{user.google_linked ? "Connected" : "Not connected"}</dd>
          <AppVersion />
        </dl>
      </section>
      <section className="card">
        <Title icon={KeyRound}>{user.has_password ? "Change password" : "Set a password"}</Title>
        <Form className="narrow" submit="Save password" onSubmit={() => change.mutate()} busy={change.isPending} error={change.error}>
          {user.has_password && (
            <Field label="Current password">
              {(field) => (
                <PasswordInput
                  {...field}
                  placeholder="The one you use now"
                  autoComplete="current-password"
                  required
                  value={current}
                  onChange={(e) => setCurrent(e.target.value)}
                />
              )}
            </Field>
          )}
          <Field label="New password" hint="Your other devices will be logged out.">
            {(field) => (
              <PasswordInput
                {...field}
                placeholder="At least 8 characters"
                autoComplete="new-password"
                minLength={8}
                required
                value={next}
                onChange={(e) => setNext(e.target.value)}
              />
            )}
          </Field>
        </Form>
      </section>
    </Page>
  );
}
