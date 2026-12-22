import { Form } from "../components/Form";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Circle, CircleCheck } from "lucide-react";
import { type CSSProperties, type ReactNode, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { authApi, googleLoginUrl } from "../api/auth";
import { useAuth } from "../auth/AuthContext";
import { Brand } from "../components/Layout";
import { PasswordInput } from "../components/PasswordInput";
import { Skyline } from "../components/Skyline";
import { Tour } from "../components/Tour";
import { Field } from "../components/ui";

const HEADLINE = "Everything you own and spend, in one place.".split(" ");

/** What the app is on the left, and the form on the right. On a phone the form comes right after the headline. */
function AuthShell({ title, lead, children }: { title: string; lead?: string; children: ReactNode }) {
  const [paused, setPaused] = useState(false);
  return (
    <div className="auth">
      <Skyline paused={paused} />
      <header>
        <Brand />
      </header>
      <main className="auth-main">
        <section className="auth-intro">
          <p className="auth-headline">
            {HEADLINE.map((word, index) => (
              <span key={index} style={{ "--i": index } as CSSProperties}>
                {word}{" "}
              </span>
            ))}
          </p>
          <p className="auth-lead">Kosha is Hindi for treasury. See your full wealth without opening five apps.</p>
        </section>
        <section
          className="auth-panel"
          onPointerMove={({ currentTarget: panel, clientX, clientY }) => {
            const { left, top } = panel.getBoundingClientRect();
            panel.style.setProperty("--x", `${clientX - left}px`);
            panel.style.setProperty("--y", `${clientY - top}px`);
          }}
        >
          <div>
            <h1>{title}</h1>
            {lead && <p className="hint">{lead}</p>}
          </div>
          {children}
        </section>
        <Tour paused={paused} onPause={setPaused} />
      </main>
      <footer className="hint">Kosha tracks your wealth and never places trades.</footer>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" width={16} height={16} fill="currentColor" aria-hidden>
      <path d="M12.2 10.4v3.5h5.6c-.3 1.6-1.9 4.5-5.6 4.5a6.4 6.4 0 0 1 0-12.8c2 0 3.3.8 4.1 1.6l2.7-2.6A9.7 9.7 0 0 0 12.2 2a10 10 0 1 0 0 20c5.8 0 9.6-4 9.6-9.8 0-.7-.1-1.2-.2-1.8z" />
    </svg>
  );
}

function GoogleButton() {
  const config = useQuery({ queryKey: ["auth-config"], queryFn: authApi.config, staleTime: Infinity });
  if (!config.data?.google_enabled) return null;
  return (
    <>
      <p className="or">or</p>
      <a className="button button-plain google" href={googleLoginUrl}>
        <GoogleMark />
        Continue with Google
      </a>
    </>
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
    <AuthShell title="Log in" lead="Your accounts, investments and spending are waiting.">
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
            <PasswordInput
              {...field}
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
      <p className="auth-switch">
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
    <AuthShell title="Create an account" lead="It takes a minute. Only you can see what you add.">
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
        <Field
          label="Password"
          hint={
            <span className={details.password.length >= 8 ? "rule met" : "rule"}>
              {details.password.length >= 8 ? <CircleCheck size={14} aria-hidden /> : <Circle size={14} aria-hidden />}
              At least 8 characters
            </span>
          }
        >
          {(field) => (
            <PasswordInput
              {...field}
              placeholder="Create a strong password"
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
      <p className="auth-switch">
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
            <PasswordInput
              {...field}
              placeholder="Your password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
      </Form>
      <p className="auth-switch">
        <Link to="/login">Back to log in</Link>
      </p>
    </AuthShell>
  );
}
