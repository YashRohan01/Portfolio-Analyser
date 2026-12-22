import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { beforeEach, expect, test, vi } from "vitest";
import { useCameFrom, useKept, useScrollMemory } from "./place";

let at = 0;
beforeEach(() => {
  at = 0;
  vi.spyOn(window, "scrollY", "get").mockImplementation(() => at);
  vi.spyOn(window, "scrollTo").mockImplementation(((_: number, top: number) => {
    at = top;
  }) as typeof window.scrollTo);
});

function Frame() {
  useScrollMemory();
  return (
    <Routes>
      <Route path="/" element={<List />} />
      <Route path="/one" element={<One />} />
    </Routes>
  );
}
function List() {
  const [tab, setTab] = useKept("tab", "first");
  return (
    <>
      <button onClick={() => setTab("second")}>{tab}</button>
      <Link to="/one">Open</Link>
    </>
  );
}
function One() {
  const navigate = useNavigate();
  const cameFrom = useCameFrom();
  return <button onClick={() => cameFrom("/") && navigate(-1)}>Back to the list</button>;
}

test("going back brings the scroll position and the chosen tab with it", async () => {
  render(
    <MemoryRouter>
      <Frame />
    </MemoryRouter>,
  );
  await userEvent.click(screen.getByRole("button", { name: "first" }));
  at = 640;
  act(() => void window.dispatchEvent(new Event("scroll")));
  await userEvent.click(screen.getByRole("link", { name: "Open" }));
  expect(at).toBe(0);
  await userEvent.click(screen.getByRole("button", { name: "Back to the list" }));
  expect(at).toBe(640);
  expect(screen.getByRole("button", { name: "second" })).toBeInTheDocument();
});
