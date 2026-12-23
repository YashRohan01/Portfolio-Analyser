import type { Id } from "../api/client";
import { readFileSync } from "node:fs";
import { Fuel, House, Shapes } from "lucide-react";
import { expect, test } from "vitest";
import type { Category } from "../api/categories";
import { categoryColor, categoryIcon, ICONS } from "./categoryIcons";

/** The list in the backend: main categories stand at the start of a line, their subcategories further in. */
const LIST = readFileSync("../backend/app/services/merchant_list.py", "utf8");
const LINES = [...LIST.matchAll(/^( +)BuiltIn\("([A-Z_]+)"/gm)].map(([, space, key]) => ({ key, isMain: space.length === 4 }));

test("every built-in category and subcategory has a picture, and no picture is left over", () => {
  expect(LINES.length).toBeGreaterThan(100);
  expect(Object.keys(ICONS).sort()).toEqual(LINES.map((item) => item.key).sort());
});

test("pictures that stand next to each other are different", () => {
  const groups: string[][] = [LINES.filter((item) => item.isMain).map((item) => item.key)];
  for (const { key, isMain } of LINES) isMain ? groups.push([]) : groups.at(-1)?.push(key);
  for (const keys of groups) expect(new Set(keys.map((key) => ICONS[key])).size, keys.join()).toBe(keys.length);
});

test("the user's own categories look like the one with the same name, or like the one they are in", () => {
  const make = (id: Id, key: string | null, name: string, parent_id: Id | null = null): Category => ({
    id,
    key,
    name,
    parent_id,
    kind: "EXPENSE",
    is_hidden: false,
  });
  const fuel = make("4", null, "fuel", "3");
  const plants = make("5", null, "Plants", "1");
  const trip = make("3", null, "Goa trip");
  const all = [make("1", "HOME", "Home"), make("2", "FUEL", "Fuel", "9"), trip, fuel, plants];
  expect(categoryIcon(fuel, all)).toBe(Fuel);
  expect(categoryIcon(plants, all)).toBe(House);
  expect(categoryIcon(trip, all)).toBe(Shapes);
  expect(categoryColor(plants, all)).toBe(categoryColor(all[0], all));
  expect(categoryColor(trip, all)).not.toBe(categoryColor(all[0], all));
});
