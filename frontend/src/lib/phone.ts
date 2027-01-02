import { useSyncExternalStore } from "react";

/** The widths where the menu is a bar at the bottom. The same as in styles.css. */
const PHONE = "(max-width: 37.49rem)";

export const onPhone = () => typeof matchMedia === "function" && !!matchMedia(PHONE)?.matches;

const listen = (changed: () => void) => {
  const screen = matchMedia(PHONE);
  screen.addEventListener?.("change", changed);
  return () => screen.removeEventListener?.("change", changed);
};

/** Whether the page is laid out for a phone now. A phone that is turned round or unfolded changes it. */
export const usePhone = () => useSyncExternalStore(listen, onPhone);
