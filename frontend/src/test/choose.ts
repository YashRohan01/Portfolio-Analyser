import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/** Opens a list and picks an option by the start of its name, as a person would. */
export async function choose(button: HTMLElement, option: string) {
  await userEvent.click(button);
  const list = screen.getByRole("listbox");
  const found = within(list)
    .getAllByRole("option")
    .find((item) => item.textContent?.startsWith(option));
  if (!found) throw new Error(`No option starts with "${option}": ${list.textContent}`);
  await userEvent.click(found);
}

/** Everything a list offers. It is closed again afterwards. */
export async function offered(button: HTMLElement): Promise<string[]> {
  await userEvent.click(button);
  const names = within(screen.getByRole("listbox"))
    .getAllByRole("option")
    .map((item) => item.textContent ?? "");
  await userEvent.keyboard("{Escape}");
  return names;
}
