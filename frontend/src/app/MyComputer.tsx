import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError } from "../api/client";
import { Form } from "../components/Form";
import { Dialog, Field } from "../components/ui";
import { isApp, phone } from "./phone";

const WEBSITE_PORT = "5173";

const ON_THE_INTERNET = /^[^/:]+\.[a-z]{2,}(\/|$)/i; // kosh.onrender.com, but not 192.168.1.5 or a port at home

/** The backend behind what somebody typed: 192.168.1.5 is the website there, which passes /api on. Null when it is no address. */
export function backendAt(typed: string): string | null {
  const text = typed.trim();
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `${ON_THE_INTERNET.test(text) ? "https" : "http"}://${text}`);
    const isBackend = url.port === "8000";
    if (url.protocol === "http:" && !url.port) url.port = WEBSITE_PORT;
    return url.origin + (isBackend ? "" : "/api");
  } catch {
    return null;
  }
}

/** Not in the app of the Play Store: which computer Kosh runs on. A released app always knows. */
export function MyComputer() {
  const server = useQuery({ queryKey: ["server"], queryFn: () => phone.server(), enabled: isApp });
  const [isOpen, setOpen] = useState(false);
  if (!server.data?.can_change) return null;
  return (
    <>
      <p className="auth-switch">
        Kosh runs at {new URL(server.data.address).host}.{" "}
        <button type="button" className="link" onClick={() => setOpen(true)}>
          Change
        </button>
      </p>
      {isOpen && <Move onClose={() => setOpen(false)} />}
    </>
  );
}

function Move({ onClose }: { onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const address = backendAt(typed);
  const move = useMutation({
    mutationFn: async () => {
      await phone.moveServer({ address: address! }).catch(() => {
        throw new ApiError(
          0,
          `Kosh doesn't answer at ${new URL(address!).host}. Check that it runs there with KOSH_OPEN_ON=0.0.0.0, and that the phone is in the same Wi-Fi.`,
        );
      });
      location.reload(); // everything on the screen came from the old one
    },
  });
  return (
    <Dialog title="Where Kosh runs" onClose={onClose} narrow form>
      <Form
        submit="Connect"
        onSubmit={() => move.mutate()}
        busy={move.isPending}
        error={move.error}
        blocked={!address && "Type an address such as 192.168.1.5"}
      >
        <Field
          label="Address of your computer"
          hint="On Windows, open a terminal and run ipconfig. The address is beside IPv4 Address."
        >
          {(field) => (
            <input
              {...field}
              placeholder="e.g. 192.168.1.5"
              inputMode="url"
              autoCapitalize="none"
              autoComplete="off"
              required
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
            />
          )}
        </Field>
      </Form>
    </Dialog>
  );
}
