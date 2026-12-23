import { useQuery } from "@tanstack/react-query";
import { categoriesApi, type Category } from "../api/categories";
import type { Id } from "../api/client";

export const useCategories = () => useQuery({ queryKey: ["categories"], queryFn: categoriesApi.list });

/** The main categories without a parent, or the subcategories of one. */
export const categoriesIn = (categories: Category[], parent: Id | null) =>
  categories.filter((item) => item.parent_id === parent);
