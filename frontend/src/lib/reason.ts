import { type RefObject, useLayoutEffect } from "react";

const GAP = 8;
const EDGE = 8;

/** Above the button and in line with its right end, or below it where there is no room above. */
export function placeReason(button: DOMRect, reason: { width: number; height: number }, screen: { width: number }) {
  const above = button.top - GAP - reason.height;
  return {
    top: above >= EDGE ? above : button.bottom + GAP,
    left: Math.max(EDGE, Math.min(button.right, screen.width - EDGE) - reason.width),
  };
}

/** Keeps a short explanation beside its button, over everything else, and closes it when something else is tapped. */
export function useReason(isShown: boolean, close: () => void, button: RefObject<HTMLElement | null>, reason: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const box = reason.current;
    if (!isShown || !box) return;
    box.showPopover?.();
    const place = () => {
      const width = document.documentElement.clientWidth;
      const { top, left } = placeReason(button.current!.getBoundingClientRect(), { width: box.offsetWidth, height: box.offsetHeight }, { width });
      box.style.top = `${top}px`;
      box.style.left = `${left}px`;
    };
    place();
    const sizes = new ResizeObserver(place); // fields can grow by their errors, and the list gets shorter
    sizes.observe(box);
    const form = button.current!.closest("form");
    if (form) sizes.observe(form);
    const outside = (event: Event) => {
      if (!(event.target instanceof Node) || !button.current?.contains(event.target)) close();
    };
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    document.addEventListener("pointerdown", outside);
    return () => {
      sizes.disconnect();
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      document.removeEventListener("pointerdown", outside);
      box.hidePopover?.();
    };
  }, [isShown]);
}
