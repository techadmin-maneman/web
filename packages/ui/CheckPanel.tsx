// The check before a change is sent: what it was beside what it will be, and only the second press sends it
// (docs/decisions/0071-what-ops-see-before-a-setting-changes.md), asked as every question is (./ConfirmSheet.tsx), in the
// words of `review` (./words.ts).

import type { Act } from "./asks.ts";
import { ConfirmSheet } from "./ConfirmSheet.tsx";
import type { ReactNode, SyntheticEvent } from "react";
import { goToUnread } from "./marked.ts";
import { askedIn, DISMISS, review } from "./words.ts";
import { typeLook } from "./type.ts";
import look from "./confirm-sheet.module.css";

interface Props {
  /** Which act it asks of (./asks.ts). */
  readonly act?: Act;
  /** A one-press action's question, "Pause Acme?"; a change made in boxes is "Review the change". */
  readonly question?: string;
  /** Each change, the old beside the new. */
  readonly lines?: readonly string[];
  /** What the change does that ops may not mean, in amber. */
  readonly warnings?: readonly string[];
  /** What lines alone cannot say, under them: a list of every figure a rule moves, say. */
  readonly children?: ReactNode;
  readonly busy: boolean;
  /** Why it was refused, said in the question, which stays. */
  readonly refused?: string | null;
  /** False when there is nothing to send: the lines then say so. */
  readonly ready?: boolean;
  readonly onSend: () => void;
  readonly onBack: () => void;
}

/** One line of the check: what changes, the old beside the new. */
export function CheckLine({ children }: { children: ReactNode }) {
  return <p className={typeLook("secondary", look.line)}>{children}</p>;
}

/** A line of the check that ops may not mean, in the warning's colour. */
export function CheckWarning({ children }: { children: ReactNode }) {
  return <p className={typeLook("body", look.warning)}>{children}</p>;
}

export function CheckPanel({
  act,
  question,
  lines = [],
  warnings = [],
  children,
  busy,
  refused = null,
  ready,
  onSend,
  onBack,
}: Props) {
  const [title, body] = askedIn(question ?? review.title);
  // The boxes behind it stay live: words typed there since, for no day or time, take the check back to them.
  const press = (send: () => void) => (event: SyntheticEvent) => {
    if (goToUnread(event.currentTarget)) onBack();
    else send();
  };
  return (
    <ConfirmSheet
      act={act}
      title={title}
      body={body}
      yes={review.send}
      sending={review.sending}
      no={question === undefined ? DISMISS.back : DISMISS.cancel}
      busy={busy}
      refused={refused}
      ready={ready}
      press={press}
      onYes={onSend}
      onNo={onBack}
    >
      {lines.map((line) => (
        <CheckLine key={line}>{line}</CheckLine>
      ))}
      {children}
      {warnings.map((line) => (
        <p key={line} className={typeLook("secondary", look.warning)}>
          {line}
        </p>
      ))}
    </ConfirmSheet>
  );
}
