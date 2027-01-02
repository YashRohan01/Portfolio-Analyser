import { createContext, type ReactNode, useContext, useEffect, useLayoutEffect, useReducer } from "react";
import { BrowserRouter } from "react-router-dom";
import { MyComputer } from "../app/MyComputer";
import { Brand } from "../components/Layout";
import { Button } from "../components/ui";
import { useAuth } from "./AuthContext";
import { isOutside, takePlace, under } from "./addresses";

/** From a page outside, such as an invite, to one of the user's own. */
const LeaveContext = createContext<() => void>(() => {});

export function GoHome() {
  const move = useContext(LeaveContext);
  useEffect(move, [move]);
  return null;
}

const DOORS = ["/", "/login", "/register"];
const here = () => location.pathname + location.search + location.hash;

/**
 * Puts all pages under the username, so a page can link to /accounts and the address says /asha/accounts.
 * The username is only for reading: what is shown is always the signed-in user's, whatever the address says.
 */
export function UserPages({ children }: { children: ReactNode }) {
  const { user, loading, problem, tryAgain } = useAuth();
  const [version, moved] = useReducer((count: number) => count + 1, 0);
  const home = user?.username ? `/${user.username}` : "";

  // Going back can lead to an address from before signing in. This listens from the moment a page
  // is there, because the router shows nothing for an address that is not under the username.
  useLayoutEffect(() => {
    const check = () => home && under(home, here()) !== here() && moved();
    window.addEventListener("popstate", check);
    return () => window.removeEventListener("popstate", check);
  }, [home]);

  if (loading) return null;
  if (problem)
    return (
      <main className="unreachable">
        <Brand />
        <h1>Kosh can't open yet</h1>
        <p>{problem}</p>
        <Button kind="primary" onClick={tryAgain}>
          Try again
        </Button>
        <MyComputer />
      </main>
    );
  if (home) {
    // Before the router looks at the address. Doing it twice changes nothing.
    const wanted = under(home, (DOORS.includes(location.pathname) && takePlace()) || here());
    if (wanted !== here()) history.replaceState(null, "", wanted);
  }
  const base = home && !isOutside(location.pathname) ? home : "";
  return (
    <BrowserRouter key={`${base} ${version}`} basename={base || undefined}>
      <LeaveContext value={moved}>{children}</LeaveContext>
    </BrowserRouter>
  );
}
