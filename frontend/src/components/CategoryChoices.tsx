import type { CSSProperties, ReactNode } from "react";
import type { Category } from "../api/categories";
import { categoryColor, categoryIcon } from "../lib/categoryIcons";
import { useCategories } from "./CategoryFields";

/** The picture of a category, in front of its name. */
export function CategoryMark({ id }: { id: number | null }) {
  const categories = useCategories().data ?? [];
  const category = categories.find((item) => item.id === id);
  if (!category) return null;
  const Icon = categoryIcon(category, categories);
  return (
    <span className="category-mark" style={{ "--color": categoryColor(category, categories) } as CSSProperties}>
      <Icon size={16} aria-hidden />
    </span>
  );
}

type Props = {
  /** Such as "Uber". */
  payee: string;
  /** The ids of the categories that fit. */
  options: number[];
  value: number | null;
  onPick: (id: number) => void;
};

/** The same payee can belong to several categories, so the user says which one it was this time. */
export function CategoryChoices({ payee, options, value, onPick }: Props) {
  const categories = useCategories().data ?? [];
  if (options.length < 2 || !categories.length) return null;
  return (
    <div className="notice" role="group" aria-label={`Which category is ${payee} in?`}>
      <p>{payee} fits more than one category. Which one is it?</p>
      <CategoryPicks options={options} value={value} onPick={onPick} />
    </div>
  );
}

type PicksProps = Omit<Props, "payee"> & { disabled?: boolean };

export function CategoryPicks({ options, value, onPick, disabled }: PicksProps): ReactNode {
  const categories = useCategories().data ?? [];
  return (
    <span className="category-picks">
      {options.map((id) => {
        const category = categories.find((item) => item.id === id);
        if (!category) return null;
        return (
          <button
            key={id}
            type="button"
            className="pick"
            aria-pressed={value === id}
            disabled={disabled}
            onClick={() => onPick(id)}
          >
            <CategoryMark id={id} />
            {nameWithMain(category, categories)}
          </button>
        );
      })}
    </span>
  );
}

/** "Party: Cabs", because a subcategory can have the same name in several categories. */
export function nameWithMain(category: Category, categories: Category[]): string {
  const main = categories.find((item) => item.id === category.parent_id);
  return main ? `${main.name}: ${category.name}` : category.name;
}
