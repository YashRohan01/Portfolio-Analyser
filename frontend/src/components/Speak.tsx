import { Mic } from "lucide-react";
import { type Spot, useAskKosh } from "../lib/askKosh";
import { canRecord } from "../lib/recorder";
import { Button } from "./ui";

type Props = Spot & { look?: "primary" | "plain" };

/** The microphone beside a button that adds something. It takes anything, like the chat. Hidden without voice. */
export function Speak({ look = "primary", ...spot }: Props) {
  const kosh = useAskKosh();
  if (!kosh || !canRecord()) return null;
  const label = spot.about === "MONEY" ? "Speak transactions" : "Speak a SIP, purchase or change";
  return (
    <Button kind={look} aria-label={label} title={label} onClick={() => kosh.listen(spot)}>
      <Mic size={16} aria-hidden />
    </Button>
  );
}
