import { Plus } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { SipForm } from "./SipForm";
import { Speak } from "./Speak";
import { Button } from "./ui";

type Props = {
  look?: "primary" | "plain";
  /** Called when the form is closed. */
  onDone?: () => void;
};

export function AddSip({ look = "primary", onDone }: Props) {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const close = () => {
    setOpen(false);
    onDone?.();
  };
  return (
    <>
      <span className="button-pair of-page">
        <Button kind={look} onClick={() => setOpen(true)}>
          <Plus size={16} aria-hidden />
          Set up a SIP
        </Button>
        <Speak about="INVESTMENT" look={look} onType={() => setOpen(true)} onDone={onDone} />
      </span>
      {open && <SipForm onClose={close} onCreated={(sip) => navigate(`/sips/${sip.id}`)} />}
    </>
  );
}
