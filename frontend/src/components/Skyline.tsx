import { useEffect, useRef } from "react";
import { isStill } from "../lib/drawing";
import { barsAt, WIDTH } from "../lib/skyline";

const REACH = 170; // how far from the pointer bars still rise, in pixels

/**
 * The three bars of the logo, repeated into a skyline behind the page. It drifts slowly, and rises and turns green
 * near the pointer. Drawn on a canvas, so nothing is laid out again and it keeps its full frame rate.
 */
export function Skyline({ paused }: { paused: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const isPaused = useRef(paused);
  isPaused.current = paused;
  const resume = useRef<() => void>(() => {});

  useEffect(() => {
    const element = canvas.current!;
    const pen = element.getContext?.("2d");
    if (!pen) return;
    const still = isStill();
    let frame = 0;
    let last = 0;
    let time = still ? 20 : 0;
    let width = 0;
    let height = 0;
    const pointer = { x: 0, target: 0, near: 0, goal: 0 };

    const draw = () => {
      pen.clearRect(0, 0, width, height);
      for (const bar of barsAt(time, width, { x: pointer.x, strength: pointer.near, reach: REACH })) {
        const tall = bar.height * height;
        pen.fillStyle = `color-mix(in oklab, #00c278 ${Math.round(bar.glow * 100)}%, #171717)`;
        pen.beginPath();
        pen.roundRect(bar.x, height - tall, WIDTH, tall + WIDTH, WIDTH / 2);
        pen.fill();
      }
    };
    const tick = (now: number) => {
      const passed = Math.min(0.05, (now - last) / 1000);
      last = now;
      time += passed;
      // The pointer is followed a little behind, so the wave feels heavy
      pointer.x += (pointer.target - pointer.x) * Math.min(1, passed * 6);
      pointer.near += (pointer.goal - pointer.near) * Math.min(1, passed * 4);
      draw();
      frame = isPaused.current ? 0 : requestAnimationFrame(tick);
    };
    const start = () => {
      if (still || frame || isPaused.current) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };
    resume.current = start;

    const fit = () => {
      const scale = Math.min(devicePixelRatio || 1, 2);
      width = element.clientWidth;
      height = element.clientHeight;
      element.width = width * scale;
      element.height = height * scale;
      pen.setTransform(scale, 0, 0, scale, 0, 0);
      draw();
    };
    const follow = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      if (!pointer.goal) pointer.x = event.clientX;
      pointer.target = event.clientX;
      pointer.goal = 1;
    };
    const leave = () => {
      pointer.goal = 0;
    };
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    fit();
    start();
    window.addEventListener("pointermove", follow, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("pointermove", follow);
      document.documentElement.removeEventListener("pointerleave", leave);
    };
  }, []);

  useEffect(() => {
    if (!paused) resume.current();
  }, [paused]);

  return <canvas ref={canvas} className="skyline" aria-hidden />;
}
