import { useMutation } from "@tanstack/react-query";
import { Mail, Send, Trash2, Users } from "lucide-react";
import { useState } from "react";
import { type Family, familyApi, type Invite, type Person } from "../api/family";
import { longDate } from "../lib/format";
import { counted } from "../lib/parts";
import { useSave } from "../lib/useSave";
import { Form } from "./Form";
import { HoldButton } from "./HoldButton";
import { Menu } from "./Menu";
import { Table } from "./Table";
import { Button, Dialog, Ending, ErrorNote, Field, Fold, Title } from "./ui";

export function Avatar({ name }: { name: string }) {
  const [first, ...others] = name.split(" ").filter(Boolean);
  return (
    <span className="avatar" aria-hidden>
      {[first, others.at(-1)].map((word) => word?.[0] ?? "").join("").toUpperCase()}
    </span>
  );
}

/** Who is in the family, who is invited, and leaving it. */
export function FamilyMembers({ family }: { family: Family }) {
  const remove = useSave(familyApi.removeMember, undefined, "Taken out of the family");
  const me = family.members.find((member) => member.is_you);
  return (
    <>
      <section className="card">
        <Title icon={Users}>{counted(family.members.length, "member")}</Title>
        <ErrorNote error={remove.error} />
        <Table
          size="small"
          rows={family.members}
          rowKey={(item) => item.id}
          columns={[
            {
              label: "Name",
              bare: true,
              cell: (item) => (
                <div className="with-avatar">
                  <Avatar name={item.name} />
                  <div>
                    {item.name}
                    {item.is_you && " (you)"}
                    {item.username && <span className="sub">@{item.username}</span>}
                  </div>
                </div>
              ),
            },
            { label: "Role", cell: (item) => (item.role === "OWNER" ? "Runs the family" : "Member") },
            { label: "Joined", cell: (item) => longDate(item.joined_on) },
            family.is_owner &&
              family.members.length > 1 && {
                label: "Actions",
                kind: "actions",
                cell: (item) =>
                  !item.is_you && (
                    <Menu
                      label={`Actions for ${item.name}`}
                      busy={remove.isPending}
                      items={[{ label: "Hold to take out", icon: Trash2, hold: true, onSelect: () => remove.mutate(item.id) }]}
                    />
                  ),
              },
          ]}
        />
      </section>
      {family.invites.length > 0 && <Invites invites={family.invites} />}
      {family.is_owner && <Rename family={family} />}
      {me && <Leave family={family} id={me.id} />}
    </>
  );
}

function stateOf(invite: Invite): string {
  if (!invite.is_emailed) return "The email was not sent. Send it again.";
  if (invite.is_expired) return `Ended on ${longDate(invite.expires_on)}. Send it again for a new link.`;
  return `Waiting for an answer until ${longDate(invite.expires_on)}`;
}

function Invites({ invites }: { invites: Invite[] }) {
  const send = useSave(familyApi.sendAgain, undefined, "New link made");
  const cancel = useSave(familyApi.cancelInvite, undefined, "Invite taken back");
  return (
    <section className="card">
      <Title icon={Mail}>Open invites</Title>
      <ErrorNote error={send.error ?? cancel.error} />
      <Table
        size="small"
        rows={invites}
        rowKey={(item) => item.id}
        columns={[
          { label: "Invited", bare: true, cell: (item) => item.who },
          { label: "Status", cell: stateOf },
          {
            label: "Actions",
            kind: "actions",
            cell: (item) => (
              <Menu
                label={`Actions for the invite to ${item.who}`}
                busy={send.isPending || cancel.isPending}
                items={[
                  { label: "Send again", icon: Send, onSelect: () => send.mutate(item.id) },
                  { label: "Hold to take back", icon: Trash2, hold: true, onSelect: () => cancel.mutate(item.id) },
                ]}
              />
            ),
          },
        ]}
      />
    </section>
  );
}

function Rename({ family }: { family: Family }) {
  const [name, setName] = useState(family.name);
  const rename = useSave(familyApi.rename, undefined, "Name changed");
  return (
    <Fold card title="Name of the family" summary={family.name}>
      <Form
        className="narrow"
        submit="Save name"
        onSubmit={() => rename.mutate(name.trim())}
        busy={rename.isPending}
        error={rename.error}
        blocked={name.trim() === family.name && "This is the name now"}
      >
        <FamilyName value={name} onChange={setName} />
      </Form>
    </Fold>
  );
}

export function FamilyName({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  return (
    <Field label="Name of the family" hint="Everybody you invite sees it.">
      {(field) => (
        <input
          {...field}
          placeholder="e.g. The Sharmas"
          autoComplete="off"
          maxLength={60}
          required
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}

function Leave({ family, id }: { family: Family; id: string }) {
  const leave = useSave(familyApi.removeMember, undefined, `You left ${family.name}`);
  const next = family.members.find((member) => !member.is_you);
  const after = !next
    ? "You are the only member, so the family ends and its open invites stop working."
    : family.is_owner
      ? `The others stop seeing your holdings at once, and you theirs. ${next.name} then runs the family.`
      : "The others stop seeing your holdings at once, and you theirs. You need a new invite to come back.";
  return (
    <Fold card title="Leave the family">
      <ErrorNote error={leave.error} />
      <div className="endings">
        <Ending text={`${after} Your own portfolio stays as it is.`}>
          <HoldButton className="button button-danger" disabled={leave.isPending} onConfirm={() => leave.mutate(id)}>
            Hold to leave
          </HoldButton>
        </Ending>
      </div>
    </Fold>
  );
}

/** Finds the person first, so the invite doesn't go to a stranger because of a typing mistake. */
export function InviteDialog({ emailReady, onClose }: { emailReady: boolean; onClose: () => void }) {
  const [who, setWho] = useState("");
  const [person, setPerson] = useState<Person | null>(null);
  const find = useMutation({ mutationFn: familyApi.find, onSuccess: setPerson });
  const [unsent, setUnsent] = useState(false);
  const invite = useSave(familyApi.invite, (sent) => (sent.is_emailed ? onClose() : setUnsent(true)), "Invite saved");

  if (unsent)
    return (
      <Dialog title="The email was not sent" onClose={onClose} narrow>
        <p>The invite is saved, but its email could not be sent. Check the SMTP settings of the server, then press “Send again” under Members.</p>
        <div className="actions">
          <Button kind="primary" onClick={onClose}>
            Got it
          </Button>
        </div>
      </Dialog>
    );
  return (
    <Dialog title="Invite somebody" onClose={onClose} narrow>
      {!person ? (
        <Form submit="Find" onSubmit={() => find.mutate(who.trim())} busy={find.isPending} busyText="Looking…" error={find.error}>
          <Field label="Username or email" hint="Write it in full. They need a Kosh account first.">
            {(field) => (
              <input
                {...field}
                placeholder="e.g. priya_sharma or priya@example.com"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={254}
                required
                value={who}
                onChange={(event) => setWho(event.target.value)}
              />
            )}
          </Field>
        </Form>
      ) : (
        <Form
          submit="Send invite"
          onSubmit={() => invite.mutate(person.who)}
          busy={invite.isPending}
          busyText="Sending…"
          error={invite.error}
          onBack={() => {
            setPerson(null);
            find.reset();
            invite.reset();
          }}
        >
          <div className="found with-avatar">
            <Avatar name={person.name} />
            <div>
              {person.name}
              <span className="sub">{person.who}</span>
            </div>
          </div>
          <p className="hint">
            They get an email with a link that works for 7 days. Once they accept, everybody in the family sees each other's holdings,
            except what somebody hides under Privacy. Until then nothing is shared.
          </p>
          {!emailReady && <NoEmail />}
        </Form>
      )}
    </Dialog>
  );
}

export const NoEmail = () => (
  <p className="notice">
    Email is not set up on this server yet, so nothing is sent. Add the SMTP values to backend/.env. Until then, the link of each new invite
    is written in the backend's log.
  </p>
);
