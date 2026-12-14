// An Instagram account taken off the client it was linked to by mistake (docs/decisions/0414-instagram-in-the-inbox.md), in
// a drawer that says what becomes of the chat and of their record. The form to link it stands in its place then.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { FormActions } from "@maneman/ui/FormActions";
import { Note } from "@maneman/ui/Note";
import { Refused } from "@maneman/ui/Refusal";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import type { Failure } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { care } from "../content/care.ts";
import { useAccess } from "../lib/access.ts";
import { careApi, type ChatThread } from "./care-api.ts";

const copy = care.instagram;
const ERRORS = { ...copy.errors, taken: copy.unlink.taken };

interface UnlinkProps {
  readonly conversationId: string;
  /** Whom the account is taken off, and their name, "" for one who has given none. */
  readonly personId: string;
  readonly name: string;
  readonly onThread: (thread: ChatThread, said: string) => void;
}

function Unlink({
  conversationId,
  personId,
  name,
  onThread,
  onCancel,
}: UnlinkProps & { readonly onCancel: () => void }) {
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const unlink = () =>
    once(async () => {
      setFailure(null);
      const answer = await careApi.unlinkChat(conversationId, personId);
      if (answer.ok) onThread(answer.body, copy.unlink.done);
      else setFailure(answer);
    });
  return (
    <>
      <Note>{copy.unlink.note(name)}</Note>
      <FormActions>
        <Button icon={ACTION_ICONS.unlink} variant="danger" size="small" busy={busy} onClick={() => void unlink()}>
          {busy ? copy.unlink.going : copy.unlink.go}
        </Button>
        <CancelButton disabled={busy} onClick={onCancel} />
      </FormActions>
      <Refused failed={failure} errors={ERRORS} />
    </>
  );
}

/** Offered to whoever reaches every city, as the chat has none once it is nobody's. */
export function UnlinkAccount(props: UnlinkProps) {
  if (!useAccess().mayCall("POST /api/conversations/{id}/client/unlink")) return null;
  return (
    <DrawerButton icon={ACTION_ICONS.unlink} label={copy.unlink.open(props.name)}>
      {(close) => (
        <Unlink
          {...props}
          onThread={(thread, said) => {
            // Closed with it, or what is said of it would be drawn in the drawer, and go as that does.
            close();
            props.onThread(thread, said);
          }}
          onCancel={close}
        />
      )}
    </DrawerButton>
  );
}
