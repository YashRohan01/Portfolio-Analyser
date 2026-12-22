import { Plus } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { SipForm } from "./SipForm";
import { Button } from "./ui";

export function AddSip() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  return (
    <>
      <Button kind="primary" onClick={() => setOpen(true)}>
        <Plus size={16} aria-hidden />
        Set up a SIP
      </Button>
      {open && <SipForm onClose={() => setOpen(false)} onCreated={(sip) => navigate(`/sips/${sip.id}`)} />}
    </>
  );
}
