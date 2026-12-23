import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { fakeApi, show } from "../test/render";
import { NoteField } from "./NoteField";

afterEach(() => vi.unstubAllGlobals());

const PAST = ["Flat rent", "Flat deposit", "Dinner in Goa"];
const type = (first = "") => {
  const onSubmit = vi.fn((event) => event.preventDefault());
  const sent = fakeApi({
    "GET /entries/notes": (_: unknown, url: URL) =>
      PAST.filter((note) => note.toLowerCase().includes(url.searchParams.get("q")!)).map((note) => ({ note })),
  });
  function Typed() {
    const [note, setNote] = useState(first);
    return (
      <form onSubmit={onSubmit}>
        <NoteField value={note} onChange={setNote} />
      </form>
    );
  }
  show(<Typed />);
  return { sent, onSubmit, box: screen.getByLabelText("Note") };
};

test("a note from before is offered while typing, and a click uses it", async () => {
  const { box } = type();
  await userEvent.type(box, "flat");
  expect(await screen.findByRole("option", { name: "Flat rent" })).toBeInTheDocument();
  expect(screen.queryByRole("option", { name: "Dinner in Goa" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("option", { name: "Flat deposit" }));
  expect(box).toHaveValue("Flat deposit");
  await waitFor(() => expect(screen.queryByRole("option")).not.toBeInTheDocument());
});

test("the arrow keys choose one, and Enter alone still saves", async () => {
  const { box, onSubmit } = type();
  await userEvent.type(box, "flat");
  await screen.findByRole("option", { name: "Flat rent" });
  await userEvent.keyboard("{ArrowDown}{Enter}");
  expect(box).toHaveValue("Flat rent");
  expect(onSubmit).not.toHaveBeenCalled();
  await userEvent.type(box, " for May{Enter}");
  expect(box).toHaveValue("Flat rent for May");
  expect(onSubmit).toHaveBeenCalledOnce();
});

test("nothing is offered before something is typed, or for the same note", async () => {
  const { box, sent } = type("Flat rent");
  await waitFor(() => expect(sent).toHaveLength(1));
  await userEvent.click(box);
  await userEvent.keyboard("{ArrowDown}");
  expect(screen.queryByRole("option")).not.toBeInTheDocument();
  await userEvent.clear(box);
  await userEvent.keyboard("{ArrowDown}");
  expect(screen.queryByRole("option")).not.toBeInTheDocument();
});
