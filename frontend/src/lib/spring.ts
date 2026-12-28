/**
 * Pulling a page past its end moves the page like a spring, and it comes back by itself. The menu beside it stays where
 * it is, which is why the browser's own spring is off there: that one moves the whole window (`html` in styles.css).
 */
import { type RefObject, useEffect } from "react";
import { isStill } from "./drawing";

/** How far the page gives, in pixels, however hard it is pulled. */
const MOST = 88;
/** Milliseconds in which most of a pull is let go, and in which the page follows it. */
const LET_GO = 110;
const FOLLOW = 55;

/** The further it is pulled, the less it gives. */
export const give = (pull: number) => Math.sign(pull) * MOST * (1 - Math.exp(-Math.abs(pull) / (MOST * 2.5)));

/** One frame later: the pull wears off, unless a finger holds it, and the page follows. */
export function step({ pull, at }: { pull: number; at: number }, ms: number, isHeld: boolean) {
  const left = isHeld ? pull : pull * Math.exp(-ms / LET_GO);
  return { pull: left, at: at + (give(left) - at) * (1 - Math.exp(-ms / FOLLOW)) };
}

/** Whether something between the target and the page scrolls by itself, such as a long list. */
function hasOwnScroll(target: Element, page: Element) {
  for (let element: Element | null = target; element && element !== page; element = element.parentElement) {
    if (element.matches("dialog, [popover]")) return true;
    if (element.scrollHeight > element.clientHeight && /auto|scroll/.test(getComputedStyle(element).overflowY)) return true;
  }
  return false;
}

export function useSpring(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const page = ref.current!;
    const root = document.documentElement;
    let now = { pull: 0, at: 0 };
    let frame = 0;
    let last = 0;
    /** Where the finger was when the page reached its end. */
    let from: number | null = null;
    let finger = 0;

    /** Not on a phone, where no menu is beside the page, and not in Safari. The browser's own spring is on there. */
    const isOurs = () => getComputedStyle(root).overscrollBehaviorY === "none" && !isStill();
    /** Whether there is nothing more to scroll to. `down` is above 0 towards the end of the page. */
    const isAtEnd = (down: number) =>
      down < 0 ? window.scrollY <= 0 : window.scrollY + root.clientHeight >= root.scrollHeight - 1;
    const canPull = (event: Event, down: number) =>
      !event.defaultPrevented &&
      isAtEnd(down) &&
      isOurs() &&
      event.target instanceof Element &&
      !hasOwnScroll(event.target, page);

    const tick = (time: number) => {
      now = step(now, Math.min(time - last, 50), from !== null);
      last = time;
      const isBack = from === null && Math.abs(now.at) < 0.3 && Math.abs(give(now.pull)) < 0.3;
      if (isBack) now = { pull: 0, at: 0 };
      page.style.translate = isBack ? "" : `0 ${-now.at}px`;
      frame = isBack ? 0 : requestAnimationFrame(tick);
    };
    const pullTo = (pull: number) => {
      now.pull = pull;
      if (frame) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };

    const wheel = (event: WheelEvent) => {
      const down = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 32 : event.deltaY;
      if (!down || event.ctrlKey || event.shiftKey || Math.abs(event.deltaX) > Math.abs(down) || !canPull(event, down)) return;
      pullTo(now.pull + down);
    };
    const touchStart = (event: TouchEvent) => {
      from = null;
      finger = event.touches[0].clientY;
    };
    const touchMove = (event: TouchEvent) => {
      const y = event.touches[0].clientY;
      const down = finger - y;
      finger = y;
      if (event.touches.length > 1) return letGo(); // zooming
      if (from === null) {
        if (!down || !canPull(event, down)) return;
        from = y + down;
      }
      const pull = from - y;
      // Back past where it began, or the page has become longer
      if (!isAtEnd(pull)) return letGo();
      pullTo(pull);
    };
    const letGo = () => {
      from = null;
    };

    page.addEventListener("wheel", wheel, { passive: true });
    page.addEventListener("touchstart", touchStart, { passive: true });
    page.addEventListener("touchmove", touchMove, { passive: true });
    page.addEventListener("touchend", letGo);
    page.addEventListener("touchcancel", letGo);
    return () => {
      cancelAnimationFrame(frame);
      page.style.translate = "";
      page.removeEventListener("wheel", wheel);
      page.removeEventListener("touchstart", touchStart);
      page.removeEventListener("touchmove", touchMove);
      page.removeEventListener("touchend", letGo);
      page.removeEventListener("touchcancel", letGo);
    };
  }, [ref]);
}
