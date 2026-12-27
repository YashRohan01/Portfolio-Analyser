import { useQuery } from "@tanstack/react-query";
import type { LucideIcon } from "lucide-react";
import { type CSSProperties, type ReactNode, useState } from "react";
import { request } from "../api/client";
import { useGhost } from "./Skeleton";
import { initialsOf, logoAddresses } from "../lib/logos";

export type LogoProps = {
  /** The fund house, bank or company. */
  name: string;
  isin?: string | null;
  /** Shown instead of the first letters when there is no picture. */
  icon?: { icon: LucideIcon; color: string };
};

const useClientId = () =>
  useQuery({
    queryKey: ["logo-source"],
    queryFn: () => request<{ client_id: string | null }>("/logos/source"),
    staleTime: Infinity,
    retry: false,
  }).data?.client_id;

/** Sits beside the name, so it is hidden from screen readers. Without a picture it shows the first letters. */
export function Logo({ name, isin, icon }: LogoProps) {
  const client = useClientId();
  const addresses = useGhost() ? [] : logoAddresses(name, isin, client);
  const [failed, setFailed] = useState<string[]>([]);
  const address = addresses.find((item) => !failed.includes(item));
  if (!address && icon) {
    return (
      <span className="logo logo-icon" style={{ "--color": icon.color } as CSSProperties} aria-hidden>
        <icon.icon size={18} />
      </span>
    );
  }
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
export function WithLogo({ children, ...logo }: LogoProps & { children: ReactNode }) {
  return (
    <span className="with-logo">
      <Logo {...logo} />
      <span>{children}</span>
    </span>
  );
}
