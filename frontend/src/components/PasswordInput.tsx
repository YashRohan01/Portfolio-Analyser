import { type InputHTMLAttributes, useState } from "react";

/** A password box with a button that shows what was typed. */
export function PasswordInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const [shown, setShown] = useState(false);
  return (
    <span className="password">
      <input placeholder="Your password" {...props} type={shown ? "text" : "password"} />
      <button
        type="button"
        className="text-button plain"
        aria-label={shown ? "Hide password" : "Show password"}
        onClick={() => setShown(!shown)}
      >
        {shown ? "Hide" : "Show"}
      </button>
    </span>
  );
}
