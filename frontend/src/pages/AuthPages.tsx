import { Form } from "../components/Form";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Circle, CircleCheck } from "lucide-react";
import { type CSSProperties, type ReactNode, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { authApi, googleLoginUrl } from "../api/auth";
import { siteName } from "../api/client";
import { MyComputer } from "../app/MyComputer";
import { isApp } from "../app/phone";
import { useAuth } from "../auth/AuthContext";
import { Brand } from "../components/Layout";
import { PasswordInput } from "../components/PasswordInput";
import { Skyline } from "../components/Skyline";
import { Tour } from "../components/Tour";
import { Button, ErrorNote, Field } from "../components/ui";
import { useDebounced } from "../lib/useDebounced";

const HEADLINE = "Everything you own and spend, in one place.".split(" ");

/** What the app is on the left, and the form on the right. On a phone the form comes right after the headline. */
export function AuthShell({ title, lead, children }: { title: ReactNode; lead?: ReactNode; children: ReactNode }) {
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
          <p className="auth-lead">Kosh is Hindi for treasury. See your full wealth without opening five apps.</p>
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
          <MyComputer />
        </section>
        <Tour paused={paused} onPause={setPaused} />
      </main>
      <footer className="hint">Kosh tracks your wealth and never places trades.</footer>
    </div>
  );
}

/** Google's own logo, in its own four colours. */
function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" width={20} height={20} aria-hidden>
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

const useAuthConfig = () => useQuery({ queryKey: ["auth-config"], queryFn: authApi.config, staleTime: Infinity });

function GoogleButton() {
  const config = useAuthConfig();
  const { startSession } = useAuth();
  const navigate = useNavigate();
  const login = useMutation({
    mutationFn: async () => {
      const answer = await authApi.loginWithGoogle();
      if (answer === "needs password") navigate("/link-google");
      else if (answer) await startSession(answer.access_token);
    },
  });
  if (!config.data?.google_enabled) return null;
  if (isApp)
    return (
      <>
        <p className="or">or</p>
        <ErrorNote error={login.error} />
        <Button onClick={() => login.mutate()} disabled={login.isPending}>
          <GoogleMark />
          Continue with Google
        </Button>
      </>
    );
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
      {params.get("error") === "closed" && !login.error && (
        <p className="error-note" role="alert">
          Kosh is only open to people on its list. Ask the person who runs it to add your email address.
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
  const config = useAuthConfig();
  const [details, setDetails] = useState({ first_name: "", last_name: "", email: "", password: "" });
  const [sentTo, setSentTo] = useState<string | null>(null);
  const register = useMutation({
    mutationFn: async () => {
      const { awaits_confirmation } = await authApi.register(details);
      if (awaits_confirmation) return setSentTo(details.email);
      await startSession((await authApi.login(details.email, details.password)).access_token);
    },
  });
  const set = (key: keyof typeof details) => (event: { target: { value: string } }) =>
    setDetails({ ...details, [key]: event.target.value });
  if (sentTo)
    return (
      <AuthShell title="Check your email" lead={`We sent a link to ${sentTo}. Open it within a day, then log in.`}>
        <p className="hint">Nothing there after a few minutes? Look in the spam folder. Logging in sends a new link.</p>
        <Link className="button button-primary" to="/login">
          Log in
        </Link>
      </AuthShell>
    );
  if (config.data?.password_sign_up === false)
    return (
      <AuthShell title="Create an account" lead="It takes a minute. Only you can see what you add.">
        <p>New accounts are made with Google here.</p>
        <GoogleButton />
        <p className="auth-switch">
          Already have an account? <Link to="/login">Log in</Link>
        </p>
      </AuthShell>
    );
  return (
    <AuthShell title="Create an account" lead="It takes a minute. Only you can see what you add.">
      {config.data?.sign_up_open === false && (
        <p className="hint">Only people on the list can join. Use the email address you gave to the person who runs Kosh.</p>
      )}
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

const USERNAME = { minLength: 3, maxLength: 30, pattern: "[A-Za-z][A-Za-z0-9_\\-]*" };

/** The first thing after the first login, because the username is part of every address. */
export function ChooseUsernamePage() {
  const { user, reloadUser, logout } = useAuth();
  const [typed, setTyped] = useState("");
  const username = typed.trim().toLowerCase();
  const settled = useDebounced(username);
  const canCheck = username.length >= USERNAME.minLength && settled === username;
  const check = useQuery({
    queryKey: ["username", username],
    queryFn: () => authApi.checkUsername(username),
    enabled: canCheck,
    staleTime: 0,
  });
  const choose = useMutation({
    mutationFn: async () => {
      await authApi.chooseUsername(username);
      await reloadUser();
    },
    onError: () => check.refetch(),
  });
  const answer = canCheck && !check.isFetching ? check.data : undefined;
  const isFree = answer?.problem === null;
  return (
    <AuthShell
      title="Choose your username"
      lead={`Welcome${user?.first_name ? `, ${user.first_name}` : ""}. It is yours alone, and your pages will be found under it.`}
    >
      <Form
        submit="Use this username"
        onSubmit={() => choose.mutate()}
        busy={choose.isPending}
        error={choose.error}
        blocked={answer?.problem ? "Choose another username" : !isFree && !check.error && "Checking whether it is free"}
      >
        <Field
          label="Username"
          check={answer?.problem}
          hint={
            isFree ? (
              <span className="rule met">
                <CircleCheck size={14} aria-hidden />
                {username} is free
              </span>
            ) : (
              "3 to 30 letters, numbers, - or _. Start with a letter. You can't change it later."
            )
          }
        >
          {(field) => (
            <input
              {...field}
              {...USERNAME}
              type="text"
              title="Invalid username. Start with a letter, then use only letters, numbers, - and _."
              placeholder="e.g. priya_sharma"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              required
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
          )}
        </Field>
        <p className="address">
          {siteName()}/<b>{username || "username"}</b>
        </p>
      </Form>
      <p className="auth-switch">
        Not {user?.email}?{" "}
        <button type="button" className="link" onClick={logout}>
          Log out
        </button>
      </p>
    </AuthShell>
  );
}

/** Where the link in the email of a new account leads. The token is behind the #, so it is never sent along with the address. */
export function ConfirmEmailPage() {
  const { hash } = useLocation();
  const [token] = useState(() => hash.slice(1));
  const confirm = useQuery({
    queryKey: ["confirm-email", token],
    queryFn: async () => {
      await authApi.confirmEmail(token);
      return true;
    },
    staleTime: Infinity,
    retry: false,
  });
  return (
    <AuthShell
      title={confirm.data ? "Your email is confirmed" : confirm.error ? "Your email isn't confirmed yet" : "Confirming your email"}
      lead={confirm.data ? "Now you can log in." : undefined}
    >
      <ErrorNote error={confirm.error} />
      {!confirm.isPending && (
        <Link className="button button-primary" to="/login">
          Log in
        </Link>
      )}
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
