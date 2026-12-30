import { useState } from "react";
import { BANKS, WALLETS } from "../lib/banks";
import { Combobox } from "./Combobox";

type Props = { value: string; onChange: (value: string) => void; /** Wallets come from an app instead of a bank. */ isWallet?: boolean };

/** The bank of an account, from a list with logos. A bank that isn't in the list is kept as it was typed. */
export function BankField({ value, onChange, isWallet }: Props) {
  const [typed, setTyped] = useState(""); // what is in the box since the list was last used, to search by
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  const fits = (name: string) => words.every((word) => name.toLowerCase().includes(word));
  const what = isWallet ? "App" : "Bank";
  return (
    <Combobox
      label={`${what}, optional`}
      hint="Its logo then marks the account"
      example={isWallet ? "Choose an app" : "Choose a bank"}
      browse
      logo={value ? { name: value } : undefined}
      text={value}
      onText={(text) => {
        setTyped(text);
        onChange(text);
      }}
      options={(isWallet ? WALLETS : BANKS).filter(fits).map((name) => ({ key: name, title: name, logo: { name } }))}
      chosen={value}
      onPick={(name) => {
        setTyped("");
        onChange(String(name));
      }}
      empty={`${what} not in the list. The name is kept as you typed it.`}
      longest={60}
    />
  );
}
