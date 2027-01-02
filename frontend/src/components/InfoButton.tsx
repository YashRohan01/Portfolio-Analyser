import { Info } from "lucide-react";
import { Explained } from "./Explained";

type Props = {
  /** What it explains, such as "Little overlap". */
  about: string;
  children: string;
};

/** An "i" beside a figure. It says how the figure is worked out. */
export function InfoButton({ about, children }: Props) {
  return (
    <Explained className="icon-button info-button" label={`How this is worked out: ${about}`} button={<Info size={16} aria-hidden />}>
      {children}
    </Explained>
  );
}
