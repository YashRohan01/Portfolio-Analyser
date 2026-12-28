import { useState } from "react";
import { type Sip, sipsApi } from "../api/sips";
import { DeleteSip, EditSip } from "./EditSip";
import { LoadFirst } from "./LoadFirst";
import { RowActions } from "./RowActions";
import { Dialog } from "./ui";

type Listed = Pick<Sip, "id" | "name"> & { status?: Sip["status"] };

/** Editing and deleting a SIP, wherever it is listed. */
export function useSipActions() {
  const [open, setOpen] = useState<{ what: "edit" | "delete"; sip: Listed } | null>(null);
  const close = () => setOpen(null);
  const title = open && `${open.what === "edit" ? "Edit" : "Delete"} SIP`;
  return {
    actions: (sip: Listed) => (
      <RowActions
        of={sip.name ?? "SIP"}
        onEdit={sip.status === "STOPPED" ? undefined : () => setOpen({ what: "edit", sip })}
        onAskDelete={() => setOpen({ what: "delete", sip })}
      />
    ),
    dialogs: open && (
      <LoadFirst title={title!} of={["sip", open.sip.id]} load={() => sipsApi.get(open.sip.id)} onClose={close}>
        {(sip) =>
          open.what === "edit" ? (
            <EditSip sip={sip} onClose={close} onDeleted={close} />
          ) : (
            <Dialog title={`Delete the SIP in ${sip.name}`} onClose={close} narrow>
              <DeleteSip sip={sip} onDeleted={close} />
            </Dialog>
          )
        }
      </LoadFirst>
    ),
  };
}
