import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError } from "../api/client";
import { ChooseMany } from "../components/Choose";
import { Form } from "../components/Form";
import { Segments } from "../components/Segments";
import { ErrorNote, Field, Loading } from "../components/ui";
import { type Figure, phone, type WidgetButton, type WidgetSetup } from "./phone";

/** Keep these names in step with MyView.kt. */
const FIGURES: { value: Figure; label: string }[] = [
  { value: "TODAY", label: "Spent today" },
  { value: "MONTH", label: "Spent this month" },
  { value: "BALANCES", label: "Balances" },
  { value: "WEALTH", label: "Wealth" },
  { value: "PORTFOLIO", label: "Portfolio" },
  { value: "NEXT_PAYMENT", label: "Next payment" },
  { value: "NEXT_SIP", label: "Next SIP" },
];
const MOST = 6;

const BUTTONS: { value: WidgetButton; label: string }[] = [
  { value: "SPEAK", label: "Speak an expense" },
  { value: "TYPE", label: "Type an expense" },
  { value: "NONE", label: "No button" },
];

const START: WidgetSetup = { figures: ["TODAY", "MONTH", "BALANCES"], account_ids: [], button: "SPEAK", hides_amounts: false };

/** Opened by Android when "My view" is put on the home screen, and later to change it. */
export function WidgetSetupPage() {
  const widget = useQuery({ queryKey: ["widget"], queryFn: phone.widget, staleTime: Number.POSITIVE_INFINITY });
  return (
    <main className="widget-setup">
      <h1>Set up your widget</h1>
      {widget.isPending && <Loading what="this widget" />}
      <ErrorNote error={widget.error} />
      {widget.data && <Fields start={widget.data.setup ?? START} accounts={widget.data.accounts} />}
    </main>
  );
}

function Fields({ start, accounts }: { start: WidgetSetup; accounts: { id: string; name: string }[] }) {
  const [setup, setSetup] = useState(start);
  const change = (part: Partial<WidgetSetup>) => setSetup((now) => ({ ...now, ...part }));
  const { figures } = setup;
  const save = useMutation({
    mutationFn: () =>
      phone.saveWidget(setup).catch(() => {
        throw new ApiError(0, "The widget could not be saved. Try again.");
      }),
  });
  const names = figures.map((figure) => FIGURES.find((item) => item.value === figure)!.label);
  return (
    <Form
      submit="Save widget"
      onSubmit={() => save.mutate()}
      busy={save.isPending}
      error={save.error}
      blocked={!figures.length && "Choose at least one figure"}
    >
      <fieldset className="checks">
        <legend>Figures, in the order you tick them</legend>
        {FIGURES.map(({ value, label }) => {
          const chosen = figures.includes(value);
          return (
            <label key={value}>
              <input
                type="checkbox"
                checked={chosen}
                disabled={!chosen && figures.length === MOST}
                onChange={() => change({ figures: chosen ? figures.filter((item) => item !== value) : [...figures, value] })}
              />
              {label}
            </label>
          );
        })}
      </fieldset>
      {!!names.length && (
        <p className="hint" role="status">
          {names.length === 1
            ? `Every size shows ${names[0].toLowerCase()}.`
            : `The small size shows ${names[0].toLowerCase()}, the wide one the first three, and the large one all of them with a graph.`}
        </p>
      )}
      {figures.includes("BALANCES") && accounts.length > 1 && (
        <Field label="Accounts to add up">
          {(field) => (
            <ChooseMany
              {...field}
              all="All accounts"
              values={setup.account_ids}
              choices={accounts.map(({ id, name }) => ({ value: id, label: name }))}
              onChange={(account_ids) => change({ account_ids })}
            />
          )}
        </Field>
      )}
      <div className="field">
        <span className="field-label">Button</span>
        <Segments label="Button" options={BUTTONS} value={setup.button} onChange={(button) => change({ button })} />
      </div>
      <fieldset className="checks">
        <legend>Privacy</legend>
        <label>
          <input type="checkbox" checked={setup.hides_amounts} onChange={(event) => change({ hides_amounts: event.target.checked })} />
          Hide amounts until I tap them
        </label>
      </fieldset>
    </Form>
  );
}
