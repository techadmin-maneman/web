// What may be done with a step's words, at the foot of its drawer, by WhatsApp or by phone (./MessageDrawer.tsx,
// ./CallDrawer.tsx): approved, tried on one of the team, discarded, and what came of the last of it.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Held } from "@maneman/ui/hold-open";
import { useContext, useState, type ReactNode, type RefObject } from "react";
import { said as copy } from "../content/said.ts";

interface Discarding {
  /** What is asked before they go. */
  readonly body: string;
  readonly onYes: () => void;
}

/** The new words discarded in both languages, asked once. */
function Discard({ busy, body, onYes }: Discarding & { readonly busy: boolean }) {
  const [isAsked, setAsked] = useState(false);
  const isHeld = useContext(Held);
  return (
    <>
      <Button
        variant="secondary"
        size="small"
        icon={ACTION_ICONS.undo2}
        busy={busy}
        disabled={isHeld && !busy}
        onClick={() => {
          setAsked(true);
        }}
      >
        {copy.discard.button}
      </Button>
      {isAsked && (
        <ConfirmSheet
          title={copy.discard.asks}
          body={body}
          yes={copy.discard.button}
          no={copy.discard.keep}
          tone="danger"
          onYes={() => {
            setAsked(false);
            onYes();
          }}
          onNo={() => {
            setAsked(false);
          }}
        />
      )}
    </>
  );
}

/** The keyboard back on what opened a drawer in this one's place, once this one is drawn again, at its top. */
export function giveBack(opener: RefObject<HTMLButtonElement | null>): void {
  requestAnimationFrame(() => opener.current?.focus({ preventScroll: true }));
}

interface Props {
  readonly words: {
    /** Null where there is nothing to approve. */
    readonly approve: unknown;
    readonly mayTest: boolean;
    readonly busy: boolean;
    readonly refusal: string | null;
  };
  /** Null where there are no new words to let go. */
  readonly discard: Discarding | null;
  /** Who the last test went to; null where none has. */
  readonly sentTo?: string | null;
  readonly remove: ReactNode;
  readonly onApprove: () => void;
  readonly onTest: () => void;
  readonly approver: RefObject<HTMLButtonElement | null>;
  readonly tester: RefObject<HTMLButtonElement | null>;
}

export function SaidFoot({ words, discard, sentTo = null, remove, onApprove, onTest, approver, tester }: Props) {
  const { approve, mayTest, busy, refusal } = words;
  // A save on its way is answered in its row, which either of these takes the place of.
  const isHeld = useContext(Held) || busy;
  return (
    <>
      {approve !== null && (
        <Button ref={approver} variant="primary" size="small" disabled={isHeld} onClick={onApprove}>
          {copy.approve.title}
        </Button>
      )}
      {mayTest && (
        <Button
          ref={tester}
          variant="secondary"
          size="small"
          icon={ACTION_ICONS.send}
          disabled={isHeld}
          onClick={onTest}
        >
          {copy.test.title}
        </Button>
      )}
      {discard !== null && <Discard busy={busy} {...discard} />}
      {remove}
      {sentTo !== null && (
        <InlineMessage tone="saved" inline>
          {copy.test.sent(sentTo)}
        </InlineMessage>
      )}
      {refusal !== null && <InlineMessage tone="error">{refusal}</InlineMessage>}
    </>
  );
}
