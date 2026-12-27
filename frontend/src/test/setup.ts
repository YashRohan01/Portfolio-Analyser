import "@testing-library/jest-dom/vitest";
import { configure } from "@testing-library/react";
import { forgetPlaces } from "../lib/place";

// The outline of a page has the same words as the page, but nobody sees or hears them
configure({ defaultIgnore: "script, style, .ghost *" });

afterEach(() => {
  forgetPlaces();
  localStorage.clear(); // folds remember whether they were open
});

// jsdom has <dialog> but not its open and close methods.
HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
HTMLDialogElement.prototype.close = function () {
  this.open = false;
};
// jsdom does no layout, so graphs are never measured.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
// jsdom hides popovers but can't open them.
HTMLElement.prototype.showPopover = function () {
  this.style.display = "block";
};
HTMLElement.prototype.hidePopover = function () {
  this.style.display = "";
};
