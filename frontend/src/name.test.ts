import { globSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

test("the app is called Kosh everywhere, never by its old name", () => {
  const files = ["index.html", ...globSync("src/**/*.{ts,tsx,css}", { exclude: ["src/name.test.ts"] })];
  expect(files.filter((file) => /kosha/i.test(readFileSync(file, "utf8")))).toEqual([]);
  expect(readFileSync("index.html", "utf8")).toContain("<title>Kosh</title>");
});
