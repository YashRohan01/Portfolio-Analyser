import { useQuery } from "@tanstack/react-query";
import { categoriesApi, type Category, type CategoryKind } from "../api/categories";
import { categoryIcon } from "../lib/categoryIcons";
import { Choose } from "./Choose";
import { Field } from "./ui";

export const useCategories = () => useQuery({ queryKey: ["categories"], queryFn: categoriesApi.list });

/** The main categories without a parent, or the subcategories of one. */
export const categoriesIn = (categories: Category[], parent: number | null) =>
  categories.filter((item) => item.parent_id === parent);

type Props = {
  categories: Category[];
  kind: CategoryKind;
  /** A subcategory, or a main category when no subcategory is chosen. */
  value: number | null;
  onChange: (id: number | null) => void;
  /** What the category says while nothing is chosen. */
  none: string;
  hint?: string;
  required?: boolean;
};

/** The category, and once there is one, what it was exactly. */
export function CategoryFields({ categories, kind, value, onChange, none, hint, required }: Props) {
  const chosen = categories.find((item) => item.id === value);
  const mainId = chosen?.parent_id ?? chosen?.id ?? null;
  const choices = (parent: number | null, first: string, current: number | null) => [
    { value: "", label: first },
    ...categoriesIn(categories, parent)
      .filter((item) => item.kind === kind && (!item.is_hidden || item.id === current))
      .map((item) => ({ value: String(item.id), label: item.name, icon: categoryIcon(item, categories) })),
  ];
  const parts = mainId === null ? [] : choices(mainId, "Not sure", value);
  const idOf = (text: string) => (text ? Number(text) : null);
  const main = (
    <Field label="Category" hint={hint}>
      {(field) => (
        <Choose
          {...field}
          required={required}
          value={mainId === null ? "" : String(mainId)}
          choices={choices(null, none, mainId)}
          onChange={(next) => onChange(idOf(next))}
        />
      )}
    </Field>
  );
  if (parts.length < 2) return main;
  return (
    <div className="field-row">
      {main}
      <Field label="Subcategory">
        {(field) => (
          <Choose
            {...field}
            value={value === mainId ? "" : String(value)}
            choices={parts}
            onChange={(next) => onChange(idOf(next) ?? mainId)}
          />
        )}
      </Field>
    </div>
  );
}
