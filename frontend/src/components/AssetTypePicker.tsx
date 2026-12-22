import { useState } from "react";
import type { AssetKind } from "../api/assets";
import { useDebounced } from "../lib/useDebounced";
import { Field } from "./ui";

/** Every type under its group. Typing narrows the list. */
export function AssetTypePicker({ types, onPick }: { types: AssetKind[]; onPick: (key: string) => void }) {
  const [text, setText] = useState("");
  const words = useDebounced(text, 250).toLowerCase().split(/\s+/).filter(Boolean);
  const shown = types.filter((item) => words.every((word) => `${item.name} ${item.about} ${item.group}`.toLowerCase().includes(word)));
  const groups = [...new Set(shown.map((item) => item.group))];
  return (
    <div className="picker">
      <Field label="What do you own?" hint="Try FD, PPF, gold or bond">
        {(field) => (
          <input
            {...field}
            placeholder="e.g. fixed deposit"
            type="search"
            autoComplete="off"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        )}
      </Field>
      {!shown.length && (
        <p className="hint">Nothing in the list matches “{text}”. Try a shorter word such as deposit, bond, gold or pension.</p>
      )}
      <div className="type-list">
        {groups.map((group) => (
          <section key={group}>
            <h3>{group}</h3>
            <ul className="options">
              {shown
                .filter((item) => item.group === group)
                .map((item) => (
                  <li key={item.key}>
                    <button type="button" onClick={() => onPick(item.key)}>
                      {item.name}
                      <span className="sub">{item.about}</span>
                    </button>
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
