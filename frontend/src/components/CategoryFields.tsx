import { useQuery } from "@tanstack/react-query";
import { categoriesApi, type Category, type PaymentKind } from "../api/categories";
import type { Id } from "../api/client";

export const useCategories = () => useQuery({ queryKey: ["categories"], queryFn: categoriesApi.list });

/** The main categories without a parent, or the subcategories of one. */
export const categoriesIn = (categories: Category[], parent: Id | null) =>
  categories.filter((item) => item.parent_id === parent);

/** For money that came in, the category Income comes first. Otherwise expenses and income have the same ones. */
export function inOrderFor(kind: PaymentKind, categories: Category[]): Category[] {
  const isFirst = (item: Category) => Number(kind === "INCOME" && item.key === "OTHER_INCOME");
  return [...categories].sort((one, other) => isFirst(other) - isFirst(one));
}
