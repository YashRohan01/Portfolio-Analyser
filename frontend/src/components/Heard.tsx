import type { ReactNode } from "react";

/** The words that were heard, and what to look at because of them. */
export function Heard({ words, notes = [] }: { words: string; notes?: ReactNode[] }) {
  return (
    <div className="heard">
      <p>
        <span className="hint">Heard</span> “{words}”
      </p>
      {notes.length > 0 && (
        <ul className="heard-notes" aria-label="Please check">
          {notes.map((note, index) => (
            <li key={index}>{note}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
