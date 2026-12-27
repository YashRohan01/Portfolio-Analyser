/** Coming back to a page finds it the way it was left: scrolled to the same point, with the same tab, page and filter. */
import { useEffect, useLayoutEffect, useState } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

const KEY = "scroll-places";
const GIVE_UP = 5000;

const readPlaces = (): [string, number][] => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
};
const places = new Map<string, number>(readPlaces());
const cameFrom = new Map<string, string>();
const kept = new Map<string, unknown>();
let lastPath = "";

/** For the frame around all pages. */
export function useScrollMemory() {
  const { key, pathname } = useLocation();
  const how = useNavigationType();

  useEffect(() => {
    history.scrollRestoration = "manual";
    const save = () => sessionStorage.setItem(KEY, JSON.stringify([...places].slice(-50)));
    window.addEventListener("pagehide", save);
    return () => window.removeEventListener("pagehide", save);
  }, []);

  useLayoutEffect(() => {
    const samePage = lastPath === pathname;
    if (how === "PUSH" && !samePage) cameFrom.set(key, lastPath);
    lastPath = pathname;
    const target = how === "POP" ? (places.get(key) ?? 0) : samePage ? null : 0;
    let looking = !!target;
    if (target !== null) window.scrollTo(0, target);

    // The page may still be loading and too short, so keep trying while it grows
    const retry = () => {
      if (!looking) return;
      window.scrollTo(0, target!);
      if (Math.abs(window.scrollY - target!) < 2) stop();
    };
    const observer = new ResizeObserver(retry);
    const stop = () => {
      looking = false;
      observer.disconnect();
    };
    if (looking) observer.observe(document.body);
    const timer = setTimeout(stop, GIVE_UP);
    const remember = () => !looking && places.set(key, window.scrollY);
    const byHand = ["wheel", "touchmove", "keydown", "pointerdown"];
    byHand.forEach((name) => window.addEventListener(name, stop, { passive: true }));
    window.addEventListener("scroll", remember, { passive: true });
    return () => {
      stop();
      clearTimeout(timer);
      byHand.forEach((name) => window.removeEventListener(name, stop));
      window.removeEventListener("scroll", remember);
    };
  }, [key]);
}

/** Asked when a link to a parent page is pressed: going back in history brings the scroll position with it. */
export function useCameFrom() {
  const { key } = useLocation();
  return (path: string) => cameFrom.get(key) === path.split("?")[0];
}

/** Only for tests, where every page has the same address. */
export const forgetPlaces = () => kept.clear();

/** State that is still there after going back to this visit of the page. */
export function useKept<Value>(name: string, initial: Value) {
  const id = `${useLocation().key} ${name}`;
  const [value, setValue] = useState<Value>(() => (kept.has(id) ? (kept.get(id) as Value) : initial));
  const change = (next: Value) => {
    kept.set(id, next);
    setValue(next);
  };
  return [value, change] as const;
}
