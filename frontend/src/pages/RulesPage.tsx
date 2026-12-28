import type { Id } from "../api/client";
import { Eye, EyeOff, Pencil, Plus, Tags, WandSparkles } from "lucide-react";
import { useState } from "react";
import { categoriesApi, type Category, type PaymentKind, type Rule, type RuleInput } from "../api/categories";
import { Form } from "../components/Form";
import { Page } from "../components/Layout";
import { Menu } from "../components/Menu";
import { CategoryChoices, CategoryMark } from "../components/CategoryChoices";
import { categoriesIn, useCategories } from "../components/CategoryFields";
import { CategoryPicker } from "../components/CategoryPicker";
import { usePages } from "../components/Pager";
import { RowActions } from "../components/RowActions";
import { Segments } from "../components/Segments";
import { Handoff, useKnown } from "../components/Skeleton";
import { Table } from "../components/Table";
import { Button, Dialog, ErrorNote, Field, Fold, Title } from "../components/ui";
import { useKept } from "../lib/place";
import { useDebounced } from "../lib/useDebounced";
import { useSave } from "../lib/useSave";
import { categoriesOutline, rulesOutline } from "../lib/outlines";

const KINDS = [
  { value: "EXPENSE", label: "Expenses" },
  { value: "INCOME", label: "Income" },
] as const satisfies readonly { value: PaymentKind; label: string }[];

const TABS = [
  { value: "categories", name: "Categories", icon: Tags, add: "Add category" },
  { value: "rules", name: "Rules", icon: WandSparkles, add: "Add rule" },
] as const;
type Tab = (typeof TABS)[number]["value"];

const OPTIONS = TABS.map(({ value, name, icon: Icon }) => ({
  value,
  label: (
    <>
      <Icon size={16} aria-hidden />
      {name}
    </>
  ),
}));

export function RulesPage() {
  const [tab, setTab] = useKept<Tab>("tab", "categories");
  const [adding, setAdding] = useState(false);
  const close = () => setAdding(false);
  return (
    <Page
      title="Categories and rules"
      lead="How your spending and income are sorted, and the payees that Kosh knows."
      actions={
        <Button kind="primary" onClick={() => setAdding(true)}>
          <Plus size={16} aria-hidden />
          {TABS.find((item) => item.value === tab)!.add}
        </Button>
      }
    >
      <Segments tabs label="Categories and rules" options={OPTIONS} value={tab} onChange={setTab} />
      {tab === "categories" ? <CategoryList /> : <Rules />}
      {adding && (tab === "categories" ? <CategoryForm onClose={close} /> : <RuleForm onClose={close} />)}
    </Page>
  );
}

function Rules() {
  const [text, setText] = useKept("text", "");
  const [editing, setEditing] = useState<Rule | null>(null);
  const q = useDebounced(text.trim());
  const rules = usePages(["rules", q], (page) => categoriesApi.rules({ q, ...page }));
  const remove = useSave(categoriesApi.removeRule, undefined, "Rule deleted");
  const known = useKnown(rules.data, rulesOutline);
  return (
    <section className="card">
      <div className="section-head">
        <Title icon={WandSparkles}>Your rules</Title>
        {(known.total > 0 || text) && (
          <div className="toolbar">
            <Field label="Search rules">
              {(field) => (
                <input {...field} type="search" placeholder="e.g. swiggy" value={text} onChange={(event) => setText(event.target.value)} />
              )}
            </Field>
          </div>
        )}
      </div>
      <p className="hint">
        Your answer about a payee comes first, then your own words, then the built-in list of merchants such as Swiggy and Zepto.
      </p>
      <ErrorNote error={rules.error ?? remove.error} />
      <Handoff data={rules.data} outline={rulesOutline} error={rules.error} what="your rules">
        {({ items, total }) =>
          total === 0 ? (
            <p>
              {q
                ? `No rule has “${q}” in it. Try fewer letters.`
                : "When you choose “Always this” for a payee, the answer is kept here. You can also add rules yourself."}
            </p>
          ) : (
            <>
              <Table
                size="small"
                rows={items}
                rowKey={(rule) => rule.id}
                columns={[
                  {
                    label: "Payee or word",
                    bare: true,
                    cell: (rule) => (
                      <>
                        {rule.text}
                        <span className="sub">
                          {rule.match === "PAYEE" ? "This payee" : "Any payee or note with this word"}
                          {rule.kind === "INCOME" && ", income"}
                        </span>
                      </>
                    ),
                  },
                  {
                    label: "Category",
                    cell: (rule) =>
                      rule.category_name ? (
                        <>
                          <CategoryMark id={rule.category_id} />
                          {rule.category_name}
                          {rule.subcategory_name && <span className="sub">{rule.subcategory_name}</span>}
                        </>
                      ) : (
                        <span className="chip">Ask each time</span>
                      ),
                  },
                  { label: "Transactions", kind: "number", cell: (rule) => rule.used },
                  {
                    label: "Actions",
                    kind: "actions",
                    cell: (rule) => (
                      <RowActions
                        of={rule.text}
                        onEdit={() => setEditing(rule)}
                        onDelete={() => remove.mutate(rule.id)}
                        busy={remove.isPending}
                      />
                    ),
                  },
                ]}
              />
              {rules.pager}
            </>
          )
        }
      </Handoff>
      {editing && <RuleForm existing={editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

const MATCHES = [
  { value: "KEYWORD", label: "Has this word" },
  { value: "PAYEE", label: "Is this payee" },
] as const satisfies readonly { value: Rule["match"]; label: string }[];

const PAST = [
  { value: "NONE", label: "No" },
  { value: "UNCATEGORISED", label: "Those without one" },
  { value: "ALL", label: "All of them" },
] as const satisfies readonly { value: RuleInput["apply_to"]; label: string }[];

function RuleForm({ existing, onClose }: { existing?: Rule; onClose: () => void }) {
  const [kind, setKind] = useState<PaymentKind>(existing?.kind ?? "EXPENSE");
  const [match, setMatch] = useState<Rule["match"]>(existing?.match ?? "KEYWORD");
  const [text, setText] = useState(existing?.text ?? "");
  const [categoryId, setCategoryId] = useState<Id | null>(existing?.category_id ?? null);
  const [past, setPast] = useState<RuleInput["apply_to"]>("UNCATEGORISED");
  const categories = useCategories();
  const save = useSave<void, unknown>(
    () =>
      categoriesApi.saveRule(existing?.id ?? null, {
        kind,
        match,
        text,
        category_id: categoryId,
        apply_to: categoryId ? past : "NONE",
      }),
    onClose,
    existing ? "Rule changed" : "Rule added",
  );
  return (
    <Dialog title={existing ? "Edit rule" : "Add rule"} onClose={onClose}>
      <Form submit={existing ? "Save changes" : "Save rule"} onSubmit={() => save.mutate()} busy={save.isPending} error={save.error}>
        <Segments
          label="For"
          options={KINDS}
          value={kind}
          onChange={setKind}
        />
        <Segments label="When the payee" options={MATCHES} value={match} onChange={setMatch} />
        <Field
          label={match === "KEYWORD" ? "Word" : "Payee"}
          hint={match === "KEYWORD" ? "Whole words only, so “Ola” doesn't match “Cola”" : "The full name as you enter it"}
        >
          {(field) => (
            <input
              {...field}
              type="text"
              placeholder={match === "KEYWORD" ? "e.g. petrol" : "e.g. Swiggy"}
              required
              maxLength={60}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          )}
        </Field>
        <CategoryPicker
          categories={categories.data ?? []}
          kind={kind}
          value={categoryId}
          onChange={setCategoryId}
          none={match === "PAYEE" ? "Ask me each time" : undefined}
          hint={match === "PAYEE" ? "Leave this empty to be asked each time" : undefined}
          required={match === "KEYWORD"}
        />
        <CategoryChoices options={[]} value={categoryId} onPick={setCategoryId} />
        {categoryId !== null && (
          <div className="field">
            <span className="field-label">Change past transactions too</span>
            <Segments label="Change past transactions too" options={PAST} value={past} onChange={setPast} />
          </div>
        )}
      </Form>
    </Dialog>
  );
}

/** Where else a subcategory with this name is. */
const othersNamed = (name: string, categories: Category[], not?: Category) =>
  categories.filter(
    (item) =>
      item.id !== not?.id &&
      item.parent_id !== null &&
      !item.is_hidden &&
      item.name.toLowerCase() === name.trim().toLowerCase(),
  );

const mainNames = (items: Category[], categories: Category[]) =>
  items.map((item) => categories.find((main) => main.id === item.parent_id)?.name).join(" and ");

function AlsoIn({ category, categories }: { category: Category; categories: Category[] }) {
  const others = othersNamed(category.name, categories, category);
  if (!others.length) return null;
  return <span className="sub">Also in {mainNames(others, categories)}</span>;
}

type Naming = { existing?: Category; parent?: Category };

function CategoryList() {
  const [naming, setNaming] = useState<Naming | null>(null);
  const categories = useCategories();
  const change = useSave(
    ({ id, is_hidden }: Category) => categoriesApi.change(id, { is_hidden: !is_hidden }),
    undefined,
    (item) => `${item.name} ${item.is_hidden ? "shown again" : "hidden"}`,
  );
  const menu = (item: Category) => (
    <Menu
      label={`Actions for ${item.name}`}
      busy={change.isPending}
      items={[
        { label: "Rename", icon: Pencil, onSelect: () => setNaming({ existing: item }) },
        item.is_hidden
          ? { label: "Show in forms", icon: Eye, onSelect: () => change.mutate(item) }
          : { label: "Hide from forms", icon: EyeOff, onSelect: () => change.mutate(item) },
      ]}
    />
  );
  const folds = (items: Category[], all: Category[]) =>
    items.map((main) => {
      const parts = categoriesIn(all, main.id);
      return (
        <Fold
          key={main.id}
          title={
            <span className="is-data">
              <CategoryMark id={main.id} />
              {main.name}
            </span>
          }
          summary={
            parts
              .filter((item) => !item.is_hidden)
              .map((item) => item.name)
              .join(", ") || "No subcategories yet"
          }
        >
          <ul className="tiles">
            {parts.map((item) => (
              <li key={item.id}>
                <CategoryMark id={item.id} />
                <span>
                  {item.name}
                  {item.is_hidden && <span className="sub">Hidden from forms</span>}
                  {!item.is_hidden && <AlsoIn category={item} categories={all} />}
                </span>
                {menu(item)}
              </li>
            ))}
          </ul>
          <div className="actions">
            <Button onClick={() => setNaming({ parent: main })}>
              <Plus size={16} aria-hidden />
              Add subcategory
            </Button>
            <Button onClick={() => setNaming({ existing: main })}>Rename category</Button>
            <Button onClick={() => change.mutate(main)} disabled={change.isPending}>
              {main.is_hidden ? "Show in forms" : "Hide from forms"}
            </Button>
          </div>
        </Fold>
      );
    });
  return (
    <section className="card">
      <div className="section-head">
        <Title icon={Tags}>Categories</Title>
      </div>
      <p className="hint">
        Expenses and income share these. Open one to see its subcategories, or to add your own. The same subcategory can be in several categories. Kosh then asks
        which one a payment belongs to.
      </p>
      <ErrorNote error={categories.error ?? change.error} />
      <Handoff data={categories.data} outline={categoriesOutline} error={categories.error} what="your categories">
        {(all) => {
          const mains = categoriesIn(all, null);
          const hidden = mains.filter((item) => item.is_hidden);
          return (
            <>
              <div>
                {folds(
                  mains.filter((item) => !item.is_hidden),
                  all,
                )}
              </div>
              {hidden.length > 0 && (
                <Fold title="Hidden from forms" summary={hidden.map((item) => item.name).join(", ")}>
                  {folds(hidden, all)}
                </Fold>
              )}
            </>
          );
        }}
      </Handoff>
      {naming && <CategoryForm {...naming} onClose={() => setNaming(null)} />}
    </section>
  );
}

function CategoryForm({ existing, parent, onClose }: Naming & { onClose: () => void }) {
  const [name, setName] = useState(existing?.name ?? "");
  const all = useCategories().data ?? [];
  const what = parent || existing?.parent_id ? "subcategory" : "category";
  const save = useSave<void, Category>(
    () => (existing ? categoriesApi.change(existing.id, { name }) : categoriesApi.add({ name, parent_id: parent?.id ?? null })),
    onClose,
    existing ? "Name changed" : `${name} added`,
  );
  const same = what === "subcategory" ? othersNamed(name, all, existing) : [];
  return (
    <Dialog title={existing ? `Rename ${what}` : `Add ${what}`} onClose={onClose} narrow>
      <Form submit={`Save ${what}`} onSubmit={() => save.mutate()} busy={save.isPending} error={save.error}>
        <Field label="Name" hint={parent && `Goes in ${parent.name}`}>
          {(field) => (
            <input
              {...field}
              type="text"
              placeholder={parent ? "e.g. Office canteen" : "e.g. Parties"}
              required
              maxLength={60}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </Field>
        {same.length > 0 && (
          <p className="notice" role="status">
            {name.trim()} is also in {mainNames(same, all)}. You can have both, and Kosh asks which one when a payment fits both.
          </p>
        )}
      </Form>
    </Dialog>
  );
}
