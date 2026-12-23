import { request, toQuery } from "./client";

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

export const authApi = {
  config: () => request<{ google_enabled: boolean; sign_up_open: boolean }>("/auth/config"),
  login: (email: string, password: string) => request<Token>("/auth/login", { method: "POST", form: { username: email, password } }),
  register: (details: { email: string; password: string; first_name: string; last_name: string }) =>
    request<User>("/users/create-new-user", { method: "POST", body: details }),
  linkGoogle: (password: string) => request<Token>("/auth/google/link", { method: "POST", body: { password } }),
  logout: () => request<void>("/auth/logout", { method: "POST" }),
  checkUsername: (username: string) =>
    request<{ username: string; problem: string | null }>(`/users/me/username/check${toQuery({ username })}`),
  chooseUsername: (username: string) => request<User>("/users/me/username", { method: "PUT", body: { username } }),
  me: () => request<User>("/users/me"),
  changePassword: (current_password: string | null, new_password: string) =>
    request<void>("/users/me/password", { method: "POST", body: { current_password, new_password } }),
};

export const googleLoginUrl = `${import.meta.env.VITE_API_BASE_URL ?? "/api"}/auth/google/login`;
