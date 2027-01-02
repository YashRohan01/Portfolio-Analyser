import { App } from "@capacitor/app";

/** What the back button does: close what is open on top, then go back a page, then leave the app. */
export function goBack() {
  const menu = [...document.querySelectorAll<HTMLElement>("[popover]")].filter((one) => one.matches(":popover-open")).at(-1);
  if (menu) return menu.hidePopover();
  const dialog = [...document.querySelectorAll("dialog[open]")].at(-1);
  // The same event as the Escape key, so a dialog can still ask before it throws something away
  if (dialog) return void dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
  // The router counts its pages. Android's own answer leaves out pages that opened without a touch
  if (history.state?.idx > 0) return history.back();
  void App.minimizeApp();
}

/** The same as in AndroidManifest.xml. Another app can also hand over any other link, and that leads nowhere. */
const LINKS = ["/invites", "/confirm-email"];

/** The path inside the app that a link such as https://kosh…/invites#token leads to. */
export function pathOf(link: string): string | null {
  try {
    const { protocol, pathname, search, hash } = new URL(link);
    return protocol === "https:" && LINKS.includes(pathname) ? pathname + search + hash : null;
  } catch {
    return null;
  }
}

function openLink(link: string) {
  const path = pathOf(link);
  if (!path || path === location.pathname + location.search + location.hash) return;
  history.replaceState({ idx: history.state?.idx }, "", path);
  location.reload();
}

export async function startPhoneBehaviour() {
  await App.addListener("backButton", goBack);
  await App.addListener("appUrlOpen", ({ url }) => openLink(url));
}
