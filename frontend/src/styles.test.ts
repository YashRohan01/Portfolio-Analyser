import { globSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

/** The rules every screen has to keep, checked where they are easy to break by accident. */
const css = readFileSync("src/styles.css", "utf8").replace(/\/\*[\s\S]*?\*\/|@font-face \{[^}]*\}/g, "");

test("the focus ring is never removed", () => {
  expect(css).toMatch(/:focus-visible[^}]*\{\s*outline: 2px solid/);
  expect(css).not.toMatch(/outline(-width|-style)?:\s*(none|0)\b/);
});

test("screens use svh, so they do not jump on a phone", () => {
  expect(css).toContain("100svh");
  expect(css).not.toMatch(/\d(l|d)?vh\b/);
});

test("nothing is allowed to scroll sideways", () => {
  expect(css).not.toMatch(/overflow-x:\s*(auto|scroll)/);
  expect(css).not.toMatch(/overflow:\s*(auto|scroll)/);
});

test("text is never thin", () => {
  for (const [, weight] of css.matchAll(/font-weight:\s*(\d+)/g)) expect(Number(weight)).toBeGreaterThanOrEqual(500);
});

test("animations never move the layout", () => {
  for (const [, frames] of css.matchAll(/@keyframes [\w-]+ \{((?:[^{}]*\{[^{}]*\})*)/g)) {
    for (const [, property] of frames.matchAll(/([\w-]+):/g))
      expect(["opacity", "transform", "clip-path", "stroke-dashoffset"]).toContain(property);
  }
});

test("every field to type in has an example or a value inside", () => {
  const bare = globSync("src/**/*.tsx", { exclude: ["**/*.test.tsx"] }).flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(/<input\b(?:=>|[^>])*>/g)]
      .map(([input]) => input)
      .filter((input) => !/type="(checkbox|radio|date|time|color|file)"|placeholder=|\{\.\.\.input\(/.test(input))
      .map((input) => `${file}: ${input}`),
  );
  expect(bare).toEqual([]);
});
