import type { Category } from "../api/categories";

const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

export type CategoryGroup = {
  main: Category;
  /** All of its subcategories when the category itself fits, otherwise those that fit. */
  parts: Category[];
  /** Whether the category itself fits, and not just something in it. */
  isMatch: boolean;
};

/** Categories with what is in them. A search covers both, so "cab" finds Party with its cab and Transport with its cab. */
export function findCategories(categories: Category[], search: string): CategoryGroup[] {
  const typed = wordsOf(search);
  const starts = (name: string, word: string) => wordsOf(name).some((own) => own.startsWith(word));
  return categories
    .filter((item) => item.parent_id === null)
    .flatMap((main): CategoryGroup[] => {
      const parts = categories.filter((item) => item.parent_id === main.id);
      if (!search.trim()) return [{ main, parts, isMatch: false }];
      if (!typed.length) return [];
      if (typed.every((word) => starts(main.name, word))) return [{ main, parts, isMatch: true }];
      // "party cab" names both, but at least one word has to be about the subcategory
      const fitting = parts.filter(
        ({ name }) => typed.some((word) => starts(name, word)) && typed.every((word) => starts(name, word) || starts(main.name, word)),
      );
      return fitting.length ? [{ main, parts: fitting, isMatch: false }] : [];
    });
}
