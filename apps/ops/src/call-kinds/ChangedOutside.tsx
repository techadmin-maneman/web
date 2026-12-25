// What somebody changed of a kind's agent at the call provider, held beside our own words: read, and used as a draft by
// whoever may change the kind.

import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { ReadRow } from "@maneman/ui/RecordRows";
import form from "@maneman/ui/forms.module.css";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { callKinds as copy } from "../content/call-kinds.ts";
import { partsOutside, wordsOutside } from "./agent-state.ts";
import { PartRead } from "./KindChanges.tsx";
import { kindsApi, type Kind } from "./kinds-api.ts";
import { saysFirstOverPage, sendOver } from "./sending.ts";

interface Props {
  readonly kind: Kind;
  readonly onKind: (kind: Kind) => void;
  /** Closed with nothing of it left to do here, and why. */
  readonly onGone: (why: string) => void;
  readonly onClose: () => void;
}

/** Makes their words a draft, over the kind as it was read here. */
function useAsDraft({ kind, onKind, onGone, onClose }: Props, theirs: ReturnType<typeof wordsOutside>) {
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const use = () =>
    once(async () => {
      setRefusal(null);
      const sent = await sendOver(kind, {
        write: () => kindsApi.change(kind.id, { revision: kind.revision, ...theirs }),
        isIn: ({ draft }) => draft !== null && partsOutside(theirs).every((part) => draft.shape[part] === theirs[part]),
        onKind,
      });
      if (sent.ok) onClose();
      else if (sent.first !== null) onGone(saysFirstOverPage(sent.first, todayInIndia(apiNow())));
      else setRefusal(errorText(copy.changeErrors, sent.failure));
    });
  return { refusal, busy, use };
}

export function ChangedOutside(props: Props) {
  const { kind, onClose } = props;
  const [isAsked, setAsked] = useState(false);
  const { live, draft, agent, mine, files } = kind;
  const changed = agent?.changed_outside ?? null;
  const theirs = changed === null ? {} : wordsOutside(changed);
  const { refusal, busy, use } = useAsDraft(props, theirs);
  if (live === null || changed === null) return null;
  const { outside } = copy.agent;
  const parts = partsOutside(theirs);
  // What somebody wrote in the draft there now would go, so that is asked first.
  const lost = parts.filter(
    (part) => draft !== null && draft.shape[part] !== live.shape[part] && draft.shape[part] !== theirs[part],
  );
  const foot = mine ? (
    <>
      <Button
        variant="primary"
        size="small"
        busy={busy}
        onClick={() => {
          if (lost.length > 0) setAsked(true);
          else void use();
        }}
      >
        {outside.use}
      </Button>
      <CancelButton disabled={busy} onClick={onClose} />
      {refusal !== null && <InlineMessage tone="error">{refusal}</InlineMessage>}
    </>
  ) : undefined;
  return (
    <FormDrawer title={outside.title} sub={kind.name} busy={busy} foot={foot} onClose={onClose}>
      <div className={form.record}>
        <ReadRow label={outside.putBack} value={outside.putBackAt(changed.put_back, todayInIndia(apiNow()))} />
      </div>
      {parts.map((part) => (
        <PartRead
          key={part}
          title={copy.texts[part]}
          part={part}
          before={live.shape}
          now={{ ...live.shape, ...theirs }}
          files={files}
        />
      ))}
      {isAsked && (
        <ConfirmSheet
          title={outside.asks}
          body={outside.replaces(lost)}
          yes={outside.use}
          no={outside.no}
          onYes={() => {
            setAsked(false);
            void use();
          }}
          onNo={() => {
            setAsked(false);
          }}
        />
      )}
    </FormDrawer>
  );
}
