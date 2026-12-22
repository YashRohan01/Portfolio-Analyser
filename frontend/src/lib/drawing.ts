/** Charts are drawn from nothing each time they show something else. */
import type { Slice } from "../api/portfolio";

export const DRAW_TIME = 700;

export const isStill = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * A name for exactly what a chart shows. As the chart's key it makes React build the chart again when the data
 * changes, and leaves it alone when the same data arrives once more.
 */
export const drawingOf = (slices: Pick<Slice, "name" | "value">[]) => slices.map((slice) => `${slice.name}=${slice.value}`).join("|");
