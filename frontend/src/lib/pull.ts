import { type PointerEvent, type RefObject, useRef } from "react";
import { isStill } from "./drawing";
import { onPhone } from "./phone";

const FAR = 110; // pixels
const FAST = 0.5; // pixels in a millisecond

/** On a phone a dialog comes up from the bottom, and pulling its head down puts it away again. Goes on that head. */
export function usePull(sheet: RefObject<HTMLElement | null>, close: () => void) {
  const from = useRef<{ y: number; at: number } | null>(null);
  const distance = (event: PointerEvent) => Math.max(0, event.clientY - from.current!.y);

  const end = (event: PointerEvent, isDone: boolean) => {
    if (!from.current || !sheet.current) return;
    const down = distance(event);
    const speed = down / Math.max(1, event.timeStamp - from.current.at);
    from.current = null;
    const element = sheet.current;
    const back = () => {
      element.style.translate = "";
      if (down > 0 && !isStill()) element.animate?.([{ translate: `0 ${down}px` }, { translate: "0 0" }], { duration: 200, easing: "ease-out" });
    };
    if (!isDone || (down < FAR && (down < 24 || speed < FAST))) return back();
    close();
    // It may still ask something first, and then it has to be back in its place
    requestAnimationFrame(() => element.isConnected && back());
  };

  return {
    onPointerDown: (event: PointerEvent) => {
      if (event.pointerType !== "touch" || !onPhone() || (event.target as Element).closest("button, a")) return;
      from.current = { y: event.clientY, at: event.timeStamp };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: PointerEvent) => {
      if (from.current && sheet.current) sheet.current.style.translate = `0 ${distance(event)}px`;
    },
    onPointerUp: (event: PointerEvent) => end(event, true),
    onPointerCancel: (event: PointerEvent) => end(event, false),
  };
}
