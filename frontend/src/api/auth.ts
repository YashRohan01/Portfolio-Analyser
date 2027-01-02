import { type AppSession, isApp, phone } from "../app/phone";
import { ApiError, request, toQuery } from "./client";

export type User = {
  /** Empty until it is chosen, right after the first login. */
  username: string | null;
  email: string;
  first_name: string | null;
  last_name: string | null;
  has_password: boolean;
  google_linked: boolean;
};

type Token = { access_token: string };

/** Which Google account waits for the password of the existing account. The website keeps this in a cookie. */
let linkToken: string | null = null;

async function keep(session: AppSession): Promise<Token> {
  await phone.keepSession(session);
  return session;
}

export const authApi = {
  config: () => request<{ google_enabled: boolean; sign_up_open: boolean; password_sign_up: boolean }>("/auth/config"),
  confirmEmail: (token: string) => request<void>("/auth/confirm-email", { method: "POST", body: { token } }),
  login: async (email: string, password: string): Promise<Token> =>
    isApp
      ? keep(await request<AppSession>("/auth/app/login", { method: "POST", body: { email, password } }))
      : request<Token>("/auth/login", { method: "POST", form: { username: email, password } }),
  /** With `awaits_confirmation`, an email is on its way, and the account can't be used until its link is opened. */
  register: (details: { email: string; password: string; first_name: string; last_name: string }) =>
    request<User & { awaits_confirmation: boolean }>("/users/create-new-user", { method: "POST", body: details }),
  /** Only in the app: with Android's own list of accounts. Null means the user closed it. */
  loginWithGoogle: async (): Promise<Token | "needs password" | null> => {
    const { attempt, ...ask } = await request<{ client_id: string; nonce: string; attempt: string }>("/auth/app/google");
    const { id_token } = await phone.chooseGoogleAccount(ask).catch((problem: Error) => {
      throw new ApiError(0, problem.message); // already in words for the user
    });
    if (!id_token) return null;
    const answer = await request<{ session: AppSession | null; link_token: string | null }>("/auth/app/google", {
      method: "POST",
      body: { attempt, id_token },
    });
    if (answer.session) return keep(answer.session);
    linkToken = answer.link_token;
    return "needs password";
  },
  linkGoogle: async (password: string): Promise<Token> =>
    isApp
      ? keep(await request<AppSession>("/auth/app/google/link", { method: "POST", body: { password, link_token: linkToken ?? "" } }))
      : request<Token>("/auth/google/link", { method: "POST", body: { password } }),
  logout: () => (isApp ? phone.endSession() : request<void>("/auth/logout", { method: "POST" })),
  checkUsername: (username: string) =>
    request<{ username: string; problem: string | null }>(`/users/me/username/check${toQuery({ username })}`),
  chooseUsername: (username: string) => request<User>("/users/me/username", { method: "PUT", body: { username } }),
  me: () => request<User>("/users/me"),
  changePassword: (current_password: string | null, new_password: string) =>
    request<void>("/users/me/password", { method: "POST", body: { current_password, new_password } }),
};

export const googleLoginUrl = `${import.meta.env.VITE_API_BASE_URL ?? "/api"}/auth/google/login`;
