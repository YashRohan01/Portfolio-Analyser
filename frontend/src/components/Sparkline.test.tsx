import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { Sparkline, sparkPoints } from "./Sparkline";

test("the line fills the box from its lowest to its highest value", () => {
  expect(sparkPoints([10, 30, 20])).toBe("0.0,28.0 44.0,0.0 88.0,14.0");
  expect(sparkPoints([5, 5])).toBe("0.0,14.0 88.0,14.0");
});

test("it says in words what the colour shows", () => {
  render(<Sparkline values={[0, -500]} />);
  expect(screen.getByRole("img", { name: "Gain changed by −₹500 in a year" })).toHaveClass("spark-down");
});

test("a holding without a history has no line", () => {
  render(<Sparkline values={[0]} />);
  expect(screen.getByText("Too new")).toBeInTheDocument();
});
