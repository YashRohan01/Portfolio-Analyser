import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Eye, EyeOff, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { categoriesApi, type Category, type CategoryKind, type Rule, type RuleInput } from "../api/categories";
import { Page } from "../components/Layout";
import { Menu } from "../components/Menu";
import { useCategories } from "../components/MoneyForm";
import { Pager } from "../components/Pager";
import { RowActions } from "../components/RowActions";
import { Segments } from "../components/Segments";
import { CardSkeleton } from "../components/Skeleton";
import { Table } from "../components/Table";
import { Button, Dialog, ErrorNote, Field } from "../components/ui";
import { useDebounced } from "../lib/useDebounced";
import { useSave } from "../lib/useSave";

const PAGE = 30;
const KINDS = [
  { value: "EXPENSE", label: "Expenses" },
  { value: "INCOME", label: "Income" },
] as const satisfies readonly { value: CategoryKind; label: string }[];

export function RulesPage() {
  const [adding, setAdding] = useState(false);
  return (
    <Page
      title="Categories and rules"
      actions={
        <Button kind="primary" onClick={() => setAdding(true)}>
          <Plus size={16} aria-hidden />
          Add rule
        </Button>
      }
    >
      <Rules />
      <CategoryList />
      {adding && <RuleForm onClose={() => setAdding(false)} />}
    </Page>
  );
}

function Rules() {
  const [text, setText] = useState("");
  const [offset, setOffset] = useState(0);
  const [editing, setEditing] = useState<Rule | null>(null);
  const q = useDebounced(text.trim());
  const rules = useQuery({
    queryKey: ["rules", q, offset],
    queryFn: () => categoriesApi.rules({ q, limit: PAGE, offset }),
    placeholderData: keepPreviousData,
  });
  const remove = useSave(categoriesApi.removeRule, undefined, "Rule deleted");
  if (rules.isPending) return <CardSkeleton rows={4} />;
  return (
    <section className="card">
      <div className="section-head">
        <h2>Your rules</h2>
        {(!!rules.data?.total || text) && (
          <div className="toolbar">
            <input
              type="search"
              aria-label="Search rules"
              placeholder="Search rules"
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setOffset(0);
              }}
            />
          </div>
        )}
      </div>
      <p className="hint">
        Your answer about a payee comes first, then your own words, then the built-in list of merchants such as Swiggy and Zepto.
      </p>
      <ErrorNote error={rules.error ?? remove.error} />
      {rules.data && !rules.data.total && (
        <p>{q ? "No rule matches." : "When you choose “Always this” for a payee, the answer is kept here. You can also add rules yourself."}</p>
      )}
      {!!rules.data?.total && (
        <>
          <Table
            size="small"
            rows={rules.data.items}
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
              { label: "Category", cell: (rule) => rule.category_name ?? <span className="chip">Ask each time</span> },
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
          <Pager offset={offset} size={PAGE} total={rules.data.total} onChange={setOffset} />
        </>
      )}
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
  const [kind, setKind] = useState<CategoryKind>(existing?.kind ?? "EXPENSE");
  const [match, setMatch] = useState<Rule["match"]>(existing?.match ?? "KEYWORD");
  const [text, setText] = useState(existing?.text ?? "");
  const [categoryId, setCategoryId] = useState<number | null>(existing?.category_id ?? null);
  const [past, setPast] = useState<RuleInput["apply_to"]>("UNCATEGORISED");
  const categories = useCategories();
  const shown = (categories.data ?? []).filter((item) => item.kind === kind && (!item.is_hidden || item.id === categoryId));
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
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <Segments
          label="For"
          options={KINDS}
          value={kind}
          onChange={(next) => {
            setKind(next);
            setCategoryId(null);
          }}
        />
        <Segments label="When the payee" options={MATCHES} value={match} onChange={setMatch} />
        <Field
          label={match === "KEYWORD" ? "Word" : "Payee"}
          hint={match === "KEYWORD" ? "Whole words only, so “Ola” doesn't match “Cola”" : "The full name as you enter it"}
        >
          {(field) => (
            <input {...field} type="text" required maxLength={60} value={text} onChange={(event) => setText(event.target.value)} />
          )}
        </Field>
        <Field label="Category">
          {(field) => (
            <select
              {...field}
              required={match === "KEYWORD"}
              value={categoryId ?? ""}
              onChange={(event) => setCategoryId(Number(event.target.value) || null)}
            >
              <option value="">{match === "PAYEE" ? "Ask me each time" : "Choose a category"}</option>
              {shown.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        {categoryId !== null && (
          <div className="field">
            <span className="field-label">Change past transactions too</span>
            <Segments label="Change past transactions too" options={PAST} value={past} onChange={setPast} />
          </div>
        )}
        <ErrorNote error={save.error} />
        <Button type="submit" kind="primary" disabled={save.isPending}>
          {existing ? "Save changes" : "Save rule"}
        </Button>
      </form>
    </Dialog>
  );
}

function CategoryList() {
  const [kind, setKind] = useState<CategoryKind>("EXPENSE");
  const [naming, setNaming] = useState<Category | "new" | null>(null);
  const categories = useCategories();
  const change = useSave(
    ({ id, is_hidden }: Category) => categoriesApi.change(id, { is_hidden: !is_hidden }),
    undefined,
    (item) => `${item.name} ${item.is_hidden ? "shown again" : "hidden"}`,
  );
  if (categories.isPending) return <CardSkeleton rows={8} />;
  return (
    <section className="card">
      <div className="section-head">
        <h2>Categories</h2>
        <div className="toolbar">
          <Segments label="Categories for" options={KINDS} value={kind} onChange={setKind} />
          <Button onClick={() => setNaming("new")}>
            <Plus size={16} aria-hidden />
            Add category
          </Button>
        </div>
      </div>
      <ErrorNote error={categories.error ?? change.error} />
      <ul className="tiles">
        {categories.data
          ?.filter((item) => item.kind === kind)
          .map((item) => (
            <li key={item.id}>
              <span>
                {item.name}
                {item.is_hidden && <span className="sub">Hidden from forms</span>}
              </span>
              <Menu
                label={`Actions for ${item.name}`}
                busy={change.isPending}
                items={[
                  { label: "Rename", icon: Pencil, onSelect: () => setNaming(item) },
                  item.is_hidden
                    ? { label: "Show in forms", icon: Eye, onSelect: () => change.mutate(item) }
                    : { label: "Hide from forms", icon: EyeOff, onSelect: () => change.mutate(item) },
                ]}
              />
            </li>
          ))}
      </ul>
      {naming && <CategoryForm existing={naming === "new" ? undefined : naming} kind={kind} onClose={() => setNaming(null)} />}
    </section>
  );
}

function CategoryForm({ existing, kind, onClose }: { existing?: Category; kind: CategoryKind; onClose: () => void }) {
  const [name, setName] = useState(existing?.name ?? "");
  const save = useSave<void, Category>(
    () => (existing ? categoriesApi.change(existing.id, { name }) : categoriesApi.add({ kind, name })),
    onClose,
    existing ? "Category renamed" : "Category added",
  );
  return (
    <Dialog title={existing ? "Rename category" : "Add category"} onClose={onClose} narrow>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Name">
          {(field) => (
            <input {...field} type="text" required maxLength={60} value={name} onChange={(event) => setName(event.target.value)} />
          )}
        </Field>
        <ErrorNote error={save.error} />
        <Button type="submit" kind="primary" disabled={save.isPending}>
          Save category
        </Button>
      </form>
    </Dialog>
  );
}
