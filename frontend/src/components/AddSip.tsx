import { Plus } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { SipForm } from "./SipForm";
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
      <Button kind={look} onClick={() => setOpen(true)}>
        <Plus size={16} aria-hidden />
        Set up a SIP
      </Button>
      {open && <SipForm onClose={close} onCreated={(sip) => navigate(`/sips/${sip.id}`)} />}
    </>
  );
}
