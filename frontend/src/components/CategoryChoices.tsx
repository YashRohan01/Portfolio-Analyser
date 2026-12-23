import type { Id } from "../api/client";
import { Tag } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import type { Category } from "../api/categories";
import { categoryColor, categoryIcon } from "../lib/categoryIcons";
import { useCategories } from "./CategoryFields";
import { useGhost } from "./Skeleton";

/** The picture of a category, in front of its name. */
export function CategoryMark({ id }: { id: Id | null }) {
  const categories = useCategories().data ?? [];
  const category = categories.find((item) => item.id === id);
  if (useGhost())
    return (
      <span className="category-mark">
        <Tag size={16} />
      </span>
    );
  if (!category) return null;
  const Icon = categoryIcon(category, categories);
  return (
    <span className="category-mark" style={{ "--color": categoryColor(category, categories) } as CSSProperties}>
      <Icon size={16} aria-hidden />
    </span>
  );
}

type Props = {
  /** The ids of the categories to choose from. */
  options: Id[];
  value: Id | null;
  onPick: (id: Id) => void;
};

/** A subcategory such as a cab can be in Party and in Transport. This shows which one is chosen, and switches with a tap. */
export function CategoryChoices({ options, value, onPick }: Props) {
  const categories = useCategories().data ?? [];
  const chosen = categories.find((item) => item.id === value);
  const ids = options.length > 1 ? options : sameNamed(chosen, categories).map((item) => item.id);
  if (ids.length < 2 || !categories.length) return null;
  const question = options.length > 1 ? "Which one is it?" : `Which ${chosen!.name} is it?`;
  return (
    <div className="field" role="group" aria-label={question}>
      <span className="field-label">{question}</span>
      <CategoryPicks options={ids} value={value} onPick={onPick} />
    </div>
  );
}

/** The subcategory and those with the same name in other categories. */
function sameNamed(category: Category | undefined, categories: Category[]): Category[] {
  if (!category?.parent_id) return [];
  const isHidden = (item: Category) => item.is_hidden || categories.some((main) => main.id === item.parent_id && main.is_hidden);
  return categories.filter(
    (item) =>
      item.id === category.id ||
      (item.parent_id !== null &&
        item.kind === category.kind &&
        item.name.toLowerCase() === category.name.toLowerCase() &&
        !isHidden(item)),
  );
}

type PicksProps = Props & { disabled?: boolean };

export function CategoryPicks({ options, value, onPick, disabled }: PicksProps): ReactNode {
  const categories = useCategories().data ?? [];
  const isGhost = useGhost();
  return (
    <span className="category-picks">
      {options.map((id) => {
        const category = categories.find((item) => item.id === id);
        if (!category && !isGhost) return null;
        return (
          <button key={id} type="button" className="pick" aria-pressed={value === id} disabled={disabled} onClick={() => onPick(id)}>
            <CategoryMark id={id} />
            {category ? nameWithMain(category, categories) : "Transport"}
          </button>
        );
      })}
    </span>
  );
}

/** "Party: Cab", because a subcategory can have the same name in several categories. */
export function nameWithMain(category: Category, categories: Category[]): string {
  const main = categories.find((item) => item.id === category.parent_id);
  return main ? `${main.name}: ${category.name}` : category.name;
}

/** The same for something that has the names with it. Empty without a category. */
export const fullName = (main: string | null, part: string | null) => (part ? `${main}: ${part}` : main);
