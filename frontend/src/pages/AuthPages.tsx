import { useMutation, useQuery } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { authApi, googleLoginUrl } from "../api/auth";
import { useAuth } from "../auth/AuthContext";
import { Brand } from "../components/Layout";
import { Button, ErrorNote, Field } from "../components/ui";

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
  const submit = (event: FormEvent) => {
    event.preventDefault();
    login.mutate();
  };
  return (
    <AuthShell title="Log in">
      {params.get("error") === "google" && !login.error && (
        <p className="error-note" role="alert">
          Google login didn't finish. Try again, or use your password.
        </p>
      )}
      <form onSubmit={submit}>
        <Field label="Email">
          {(field) => (
            <input {...field} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          )}
        </Field>
        <Field label="Password">
          {(field) => (
            <input
              {...field}
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
        <ErrorNote error={login.error} />
        <Button type="submit" kind="primary" disabled={login.isPending}>
          Log in
        </Button>
      </form>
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
      <form
        onSubmit={(event) => {
          event.preventDefault();
          register.mutate();
        }}
      >
        <div className="field-row">
          <Field label="First name">
            {(field) => <input {...field} autoComplete="given-name" required value={details.first_name} onChange={set("first_name")} />}
          </Field>
          <Field label="Last name">
            {(field) => <input {...field} autoComplete="family-name" value={details.last_name} onChange={set("last_name")} />}
          </Field>
        </div>
        <Field label="Email">
          {(field) => <input {...field} type="email" autoComplete="email" required value={details.email} onChange={set("email")} />}
        </Field>
        <Field label="Password" hint="At least 8 characters">
          {(field) => (
            <input
              {...field}
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={details.password}
              onChange={set("password")}
            />
          )}
        </Field>
        <ErrorNote error={register.error} />
        <Button type="submit" kind="primary" disabled={register.isPending}>
          Create account
        </Button>
      </form>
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
      <form
        onSubmit={(event) => {
          event.preventDefault();
          link.mutate();
        }}
      >
        <Field label="Password">
          {(field) => (
            <input
              {...field}
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
        <ErrorNote error={link.error} />
        <Button type="submit" kind="primary" disabled={link.isPending}>
          Connect Google
        </Button>
      </form>
      <p>
        <Link to="/login">Back to log in</Link>
      </p>
    </AuthShell>
  );
}
