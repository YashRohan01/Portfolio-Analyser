import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { request } from "../api/client";
import { useGhost } from "./Skeleton";
import { initialsOf, logoAddresses } from "../lib/logos";

type Props = {
  /** The fund house, bank or company. */
  name: string;
  isin?: string | null;
};

const useClientId = () =>
  useQuery({
    queryKey: ["logo-source"],
    queryFn: () => request<{ client_id: string | null }>("/logos/source"),
    staleTime: Infinity,
    retry: false,
  }).data?.client_id;

/** Sits beside the name, so it is hidden from screen readers. Without a picture it shows the first letters. */
export function Logo({ name, isin }: Props) {
  const client = useClientId();
  const addresses = useGhost() ? [] : logoAddresses(name, isin, client);
  const [failed, setFailed] = useState<string[]>([]);
  const address = addresses.find((item) => !failed.includes(item));
  return (
    <span className={address ? "logo" : "logo logo-letters"} aria-hidden>
      {address ? (
        <img
          key={address}
          src={address}
          alt=""
          width={24}
          height={24}
          loading="lazy"
          decoding="async"
          onError={() => setFailed((before) => [...before, address])}
        />
      ) : (
        initialsOf(name)
      )}
    </span>
  );
}

/** A name in a list, with whatever is below it, beside its logo. */
export function WithLogo({ children, ...logo }: Props & { children: ReactNode }) {
  return (
    <span className="with-logo">
      <Logo {...logo} />
      <span>{children}</span>
    </span>
  );
}
