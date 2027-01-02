import { useEffect, useRef, useState } from "react";
import { type EntryInput, entriesApi } from "../api/entries";
import type { VoiceDraft } from "../api/voice";
import { saveTurn } from "../lib/turn";
import { useSave } from "../lib/useSave";
import { Progress } from "./Form";
import { type MoneyAnswers, MoneyForm, NEXT } from "./MoneyForm";
import { Button } from "./ui";

/** Saves several transactions, each as one of its own. */
export const useSaveSeveral = (onSaved: (count: number) => void) =>
  useSave(
    async (entries: EntryInput[]) => {
      await entriesApi.addSeveral(entries);
      return entries.length;
    },
    (count) => {
      saveTurn.used();
      onSaved(count);
    },
    (entries) => savedText(entries.length),
  );

export const savedText = (count: number) => (count === 1 ? "Transaction added" : `${count} transactions added`);

type Props = { drafts: VoiceDraft[]; onSaved: (count: number) => void; onClose: () => void };

/** Transactions that were told together, one after the other in the usual form. The last one saves them all. */
export function SeveralMoney({ drafts, onSaved, onClose }: Props) {
  const [items, setItems] = useState<{ place: number; draft: VoiceDraft; kept?: MoneyAnswers }[]>(() =>
    drafts.map((draft, place) => ({ place, draft })),
  );
  const [at, setAt] = useState(0);
  const save = useSaveSeveral(onSaved);
  const count = items.length;
  const isLast = at === count - 1;
  const { place, draft, kept } = items[at];

  // So that a screen reader says which one it is, and the next one starts at its top
  const top = useRef<HTMLDivElement>(null);
  const last = useRef(place);
  useEffect(() => {
    if (last.current === place) return;
    last.current = place;
    top.current?.focus();
  }, [place]);

  const keep = (answers: MoneyAnswers) => items.map((item, index) => (index === at ? { ...item, kept: answers } : item));
  const go = (to: number, answers: MoneyAnswers) => {
    save.reset();
    setItems(keep(answers));
    setAt(to);
  };
  return (
    <MoneyForm
      title={count === 1 ? "Add transaction" : `Add ${count} transactions`}
      spoken={draft}
      onClose={onClose}
      top={
        count > 1 && (
          <div ref={top} tabIndex={-1} className="which">
            <Progress what="Transaction" titles={items.map((item) => (count > FEW ? "" : nameOf(item)))} at={at} />
          </div>
        )
      }
      step={{
        at: place,
        kept,
        submit: !isLast ? NEXT : count === 1 ? "Save" : `Save all ${count}`,
        busy: save.isPending,
        error: save.error,
        onBack: at > 0 ? (answers) => go(at - 1, answers) : undefined,
        onNext: (answers) => {
          if (!isLast) return go(at + 1, answers);
          save.mutate(
            keep(answers).map((item) => item.kept as EntryInput),
            { onError: saveTurn.refused },
          );
        },
        aside: count > 1 && (
          <Button
            onClick={() => {
              setItems(items.filter((_, index) => index !== at));
              setAt(Math.min(at, count - 2));
            }}
          >
            Leave out
          </Button>
        ),
      }}
    />
  );
}

/** More names than this don't fit beside each other. */
const FEW = 3;

const nameOf = ({ draft, kept }: { draft: VoiceDraft; kept?: MoneyAnswers }) => (kept ?? draft).payee ?? draft.note ?? "";
