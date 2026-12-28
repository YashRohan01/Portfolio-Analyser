import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ApiError } from "../api/client";
import { familyApi, type InviteView } from "../api/family";
import { useAuth } from "../auth/AuthContext";
import { rememberPlace } from "../auth/addresses";
import { Handoff, Unknown, useKnown } from "../components/Skeleton";
import { Button, ErrorNote } from "../components/ui";
import { longDate } from "../lib/format";
import { toast } from "../lib/toasts";
import { AuthShell } from "./AuthPages";
import { inviteOutline } from "../lib/outlines";

/** Where the link in an invite's email leads. The token is behind the #, so it is never sent along with the address. */
export function InvitePage() {
  const { user, logout } = useAuth();
  const { hash } = useLocation();
  const navigate = useNavigate();
  const [token] = useState(() => hash.slice(1));
  const comeBack = () => rememberPlace(`/invites#${token}`);
  const invite = useQuery({
    queryKey: ["invite", token],
    queryFn: () => familyApi.viewInvite(token),
    enabled: !!user && !!token,
    staleTime: Infinity,
    retry: false,
  });

  if (!token)
    return (
      <AuthShell title="This link is not complete">
        <p>Open the invite with the button in its email, or copy the whole link from there.</p>
        <p className="auth-switch">
          <Link to="/">Go to Kosh</Link>
        </p>
      </AuthShell>
    );
  if (!user)
    return (
      <AuthShell
        title="You are invited to a family"
        lead="Log in with the email address the invite was sent to. Then you can read it and decide."
      >
        <Link className="button button-primary" to="/login" onClick={comeBack}>
          Log in to see the invite
        </Link>
      </AuthShell>
    );
  if (!invite.error) return <Answer data={invite.data} token={token} />;
  const isOther = invite.error instanceof ApiError && invite.error.status === 403;
  return (
    <AuthShell title="Your invite" lead={`You are logged in as ${user.email}.`}>
      <ErrorNote error={invite.error} />
      {isOther && (
        <Button
          kind="primary"
          onClick={async () => {
            comeBack();
            await logout();
            navigate("/login");
          }}
        >
          Log in with another account
        </Button>
      )}
      <p className="auth-switch">
        <Link to="/">Go to your dashboard</Link>
      </p>
    </AuthShell>
  );
}

function Answer({ data, token }: { data: InviteView | undefined; token: string }) {
  const known = useKnown(data, inviteOutline);
  const waiting = !data;
  const queries = useQueryClient();
  const navigate = useNavigate();
  const done = (to: string, text: string) => () => {
    toast(text);
    queries.removeQueries({ queryKey: ["invite"] });
    void queries.invalidateQueries();
    navigate(to, { replace: true });
  };
  const accept = useMutation({
    mutationFn: () => familyApi.accept(token),
    onSuccess: done("/family", `You joined ${known.family_name}`),
  });
  const decline = useMutation({ mutationFn: () => familyApi.decline(token), onSuccess: done("/", "Invite declined") });
  const busy = accept.isPending || decline.isPending;
  return (
    <AuthShell
      title={
        <>
          Join <Unknown waiting={waiting}>{known.family_name}</Unknown>?
        </>
      }
      lead={
        <>
          <Unknown waiting={waiting}>{known.invited_by}</Unknown> invited you. The invite ends on{" "}
          <Unknown waiting={waiting}>{longDate(known.expires_on)}</Unknown>.
        </>
      }
    >
      <Handoff data={data} outline={inviteOutline} what="your invite">
        {({ members, leaves_first: current }) => (
          <>
            <div className="stack">
              <p>
                <b>If you accept, you share with each other:</b> every fund, stock, deposit and other asset, with its amounts and its past.
                People who join later see yours too.
              </p>
              <p>
                <b>What you can hide:</b> any investment or single transaction, with or without its amount. You can choose under Family
                portfolio before you accept, or at any time after. Once you are in, you can also choose for each person.
              </p>
              <p>
                <b>What stays private:</b> your bank accounts, spending, statements and loans.
              </p>
              <p>
                <b>In the family now:</b> {members.join(", ")}. You can leave at any time, and they stop seeing your holdings at once.
              </p>
            </div>
            {current && (
              <p className="notice">
                You are in the family “{current}”, and can only be in one. Leave it under Family portfolio, then open the link in the email
                again.
              </p>
            )}
            <ErrorNote error={accept.error ?? decline.error} />
            <div className="actions">
              <Button disabled={busy} onClick={() => decline.mutate()}>
                {decline.isPending ? "Declining…" : "Decline"}
              </Button>
              {current ? (
                <Button kind="primary" onClick={() => navigate("/family")}>
                  Go to your family
                </Button>
              ) : (
                <Button kind="primary" disabled={busy} onClick={() => accept.mutate()}>
                  {accept.isPending ? "Joining…" : "Accept and share"}
                </Button>
              )}
            </div>
          </>
        )}
      </Handoff>
    </AuthShell>
  );
}
