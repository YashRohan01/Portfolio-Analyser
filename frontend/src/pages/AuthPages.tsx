import { Form } from "../components/Form";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { authApi, googleLoginUrl } from "../api/auth";
import { useAuth } from "../auth/AuthContext";
import { Brand } from "../components/Layout";
import { Field } from "../components/ui";

function AuthShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="auth">
      <Brand />
      <section className="auth-panel">
        <h1>{title}</h1>
        {children}
      </section>
    </main>
  );
}

function GoogleButton() {
  const config = useQuery({ queryKey: ["auth-config"], queryFn: authApi.config, staleTime: Infinity });
  if (!config.data?.google_enabled) return null;
  return (
    <a className="button button-plain google" href={googleLoginUrl}>
      Continue with Google
    </a>
  );
}

export function LoginPage() {
  const { startSession } = useAuth();
  const [params] = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const login = useMutation({
    mutationFn: async () => startSession((await authApi.login(email, password)).access_token),
  });
  return (
    <AuthShell title="Log in">
      {params.get("error") === "google" && !login.error && (
        <p className="error-note" role="alert">
          Google login didn't finish. Try again, or use your password.
        </p>
      )}
      <Form submit="Log in" onSubmit={() => login.mutate()} busy={login.isPending} error={login.error}>
        <Field label="Email">
          {(field) => (
            <input
              {...field}
              type="email"
              placeholder="name@example.com"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          )}
        </Field>
        <Field label="Password">
          {(field) => (
            <input
              {...field}
              type="password"
              placeholder="Your password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
      </Form>
      <GoogleButton />
      <p>
        New here? <Link to="/register">Create an account</Link>
      </p>
    </AuthShell>
  );
}

export function RegisterPage() {
  const { startSession } = useAuth();
  const [details, setDetails] = useState({ first_name: "", last_name: "", email: "", password: "" });
  const register = useMutation({
    mutationFn: async () => {
      await authApi.register(details);
      await startSession((await authApi.login(details.email, details.password)).access_token);
    },
  });
  const set = (key: keyof typeof details) => (event: { target: { value: string } }) =>
    setDetails({ ...details, [key]: event.target.value });
  return (
    <AuthShell title="Create an account">
      <Form submit="Create account" onSubmit={() => register.mutate()} busy={register.isPending} error={register.error}>
        <div className="field-row">
          <Field label="First name">
            {(field) => (
              <input
                {...field}
                placeholder="e.g. Priya"
                autoComplete="given-name"
                required
                value={details.first_name}
                onChange={set("first_name")}
              />
            )}
          </Field>
          <Field label="Last name">
            {(field) => (
              <input
                {...field}
                placeholder="e.g. Sharma"
                autoComplete="family-name"
                value={details.last_name}
                onChange={set("last_name")}
              />
            )}
          </Field>
        </div>
        <Field label="Email">
          {(field) => (
            <input
              {...field}
              type="email"
              placeholder="name@example.com"
              autoComplete="email"
              required
              value={details.email}
              onChange={set("email")}
            />
          )}
        </Field>
        <Field label="Password">
          {(field) => (
            <input
              {...field}
              type="password"
              placeholder="At least 8 characters"
              autoComplete="new-password"
              required
              minLength={8}
              value={details.password}
              onChange={set("password")}
            />
          )}
        </Field>
      </Form>
      <GoogleButton />
      <p>
        Already have an account? <Link to="/login">Log in</Link>
      </p>
    </AuthShell>
  );
}

export function LinkGooglePage() {
  const { startSession } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const link = useMutation({
    mutationFn: async () => startSession((await authApi.linkGoogle(password)).access_token),
    onSuccess: () => navigate("/"),
  });
  return (
    <AuthShell title="Connect Google to your account">
      <p>This email already has an account with a password. Enter that password once, and Google login will work from then on.</p>
      <Form submit="Connect Google" onSubmit={() => link.mutate()} busy={link.isPending} error={link.error}>
        <Field label="Password">
          {(field) => (
            <input
              {...field}
              type="password"
              placeholder="Your password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
      </Form>
      <p>
        <Link to="/login">Back to log in</Link>
      </p>
    </AuthShell>
  );
}
