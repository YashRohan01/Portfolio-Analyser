import { useEffect, useRef } from "react";
import { isStill } from "../lib/drawing";

/** Whether the page shows through here: nothing between this element and the page has a surface of its own. */
export function isEmpty(target: EventTarget | null) {
  if (!(target instanceof Element) || !target.closest(".page")) return false;
  for (let element: Element | null = target; element && !element.matches(".page"); element = element.parentElement) {
    const { backgroundColor } = getComputedStyle(element);
    if (backgroundColor && !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(backgroundColor)) return false;
  }
  return true;
}

/**
 * A slight green light under the mouse, wherever the page is empty. It goes out over a card, a button or the menu.
 * On a touch screen it lights up under the finger. It lies behind everything, and only draws while it moves.
 */
export function Backdrop() {
  const light = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = light.current!;
    let frame = 0;
    let last = 0;
    let x = 0;
    let y = 0;
    let to = { x: 0, y: 0 };

    const put = () => {
      element.style.transform = `translate(${x}px, ${y}px)`;
    };
    // Follows a little behind the mouse, and stops when it is there
    const tick = (now: number) => {
      const share = 1 - Math.exp((last - now) / 90);
      last = now;
      x += (to.x - x) * share;
      y += (to.y - y) * share;
      const there = Math.hypot(to.x - x, to.y - y) < 0.5;
      if (there) ({ x, y } = to);
      put();
      frame = there ? 0 : requestAnimationFrame(tick);
    };
    const isLit = () => element.hasAttribute("data-lit");
    /** Goes to the pointer: at once while nothing of the light can be seen, and otherwise in one movement. */
    const follow = (event: PointerEvent) => {
      to = { x: event.clientX, y: event.clientY };
      if (event.pointerType !== "mouse" || isStill() || getComputedStyle(element).opacity === "0") {
        ({ x, y } = to);
        put();
      } else if (!frame) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    };
    // Over a card it stays where it was, and fades there
    const move = (event: PointerEvent) => {
      if (isLit()) follow(event);
    };
    const enter = (event: PointerEvent) => {
      const empty = isEmpty(event.target);
      if (empty) follow(event);
      element.toggleAttribute("data-lit", empty);
    };
    const goOut = () => element.removeAttribute("data-lit");
    const lift = (event: PointerEvent) => event.pointerType !== "mouse" && goOut();

    const root = document.documentElement;
    window.addEventListener("pointerover", enter, { passive: true });
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerup", lift);
    window.addEventListener("pointercancel", goOut);
    root.addEventListener("pointerleave", goOut);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointerover", enter);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", lift);
      window.removeEventListener("pointercancel", goOut);
      root.removeEventListener("pointerleave", goOut);
    };
  }, []);

  return (
    <div className="backdrop" aria-hidden>
      <div ref={light} className="backdrop-light" />
    </div>
  );
}
