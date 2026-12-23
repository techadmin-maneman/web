// What may be done with a step's words, at the foot of its drawer, by WhatsApp or by phone (./MessageDrawer.tsx,
// ./CallDrawer.tsx): approved, tried on one of the team, discarded, and what came of the last of it.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Notice } from "@maneman/ui/Notice";
import { useState, type ReactNode, type RefObject } from "react";
import { said as copy } from "../content/said.ts";
import styles from "./said.module.css";

interface Discarding {
  /** What is asked before they go. */
  readonly body: string;
  readonly onYes: () => void;
}

/** The new words discarded in both languages, asked once. */
function Discard({ busy, body, onYes }: Discarding & { readonly busy: boolean }) {
  const [isAsked, setAsked] = useState(false);
  return (
    <>
      <Button
        variant="outline"
        size="small"
        icon={ACTION_ICONS.undo2}
        busy={busy}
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

/** What came of a discard or a going back that was too late. */
export function Late({ words }: { words: string }) {
  return (
    <div className={styles.note}>
      <Notice tone="warning">
        <span role="alert">{words}</span>
      </Notice>
    </div>
  );
}

/** The keyboard back on what opened a drawer in this one's place, once this one is drawn again. */
export function giveBack(opener: RefObject<HTMLButtonElement | null>): void {
  requestAnimationFrame(() => opener.current?.focus());
}

interface Props {
  readonly words: {
    /** Null where there is nothing to approve. */
    readonly approve: unknown;
    readonly openApproval: (isOn: boolean) => void;
    readonly mayTest: boolean;
    readonly busy: boolean;
    readonly refusal: string | null;
  };
  /** Null where there are no new words to let go. */
  readonly discard: Discarding | null;
  /** Who the last test went to; null where none has. */
  readonly sentTo?: string | null;
  readonly remove: ReactNode;
  readonly onTest: () => void;
  readonly approver: RefObject<HTMLButtonElement | null>;
  readonly tester: RefObject<HTMLButtonElement | null>;
}

export function SaidFoot({ words, discard, sentTo = null, remove, onTest, approver, tester }: Props) {
  const { approve, mayTest, busy, refusal } = words;
  return (
    <>
      {approve !== null && (
        <Button
          ref={approver}
          variant="primary"
          size="small"
          disabled={busy}
          onClick={() => {
            words.openApproval(true);
          }}
        >
          {copy.approve.title}
        </Button>
      )}
      {mayTest && (
        <Button
          ref={tester}
          variant="outline"
          size="small"
          icon={ACTION_ICONS.send}
          disabled={busy}
          onClick={() => {
            onTest();
          }}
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
