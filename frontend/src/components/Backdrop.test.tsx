import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { Backdrop } from "./Backdrop";

const setup = () => {
  const { container } = render(
    <>
      <Backdrop />
      <aside>Menu</aside>
      <main className="page">
        <h1>Title</h1>
        <div style={{ backgroundColor: "rgb(13, 13, 13)" }}>
          <p>In a card</p>
        </div>
      </main>
    </>,
  );
  return container.querySelector<HTMLElement>(".backdrop-light")!;
};
const over = (name: string, init = {}) => fireEvent.pointerOver(screen.getByText(name), { pointerType: "mouse", ...init });

test("the light is on over the empty page, and off over cards and the menu", () => {
  const light = setup();
  expect(light).not.toHaveAttribute("data-lit");
  over("Title");
  expect(light).toHaveAttribute("data-lit");
  over("In a card");
  expect(light).not.toHaveAttribute("data-lit");
  over("Title");
  over("Menu");
  expect(light).not.toHaveAttribute("data-lit");
});

test("it goes out when the mouse leaves the window", () => {
  const light = setup();
  over("Title");
  fireEvent.pointerLeave(document.documentElement);
  expect(light).not.toHaveAttribute("data-lit");
});

test("on a touch screen it goes out when the finger is lifted", () => {
  const light = setup();
  over("Title", { pointerType: "touch" });
  expect(light).toHaveAttribute("data-lit");
  fireEvent.pointerUp(screen.getByText("Title"), { pointerType: "touch" });
  expect(light).not.toHaveAttribute("data-lit");
});
