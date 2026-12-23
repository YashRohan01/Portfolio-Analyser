import { render } from "@testing-library/react";
import { expect, test } from "vitest";
import { Backdrop } from "./Backdrop";

const place = (container: HTMLElement) => container.querySelector(".backdrop")!.getAttribute("style");

test("the light has a place of its own in every group of the menu", () => {
  const groups = ["Overview", "Money", "Investments", "Analysis", "Records", undefined];
  const places = groups.map((group) => place(render(<Backdrop group={group} />).container));
  expect(new Set(places).size).toBe(groups.length);
});

test("the light stays the same element when it moves, so it glides there", () => {
  const { container, rerender } = render(<Backdrop group="Money" />);
  const [light, before] = [container.querySelector(".backdrop-place"), place(container)];
  rerender(<Backdrop group="Records" />);
  expect(container.querySelector(".backdrop-place")).toBe(light);
  expect(place(container)).not.toBe(before);
});

test("it is only decoration", () => {
  const { container } = render(<Backdrop />);
  expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");
});
