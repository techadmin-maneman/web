// One switch of Privacy (./ConsentList.tsx, ./UsageLine.tsx): its name, what it covers, and beneath them what being off
// means or why a press was not kept. A press anywhere on the row turns it.

import { InlineMessage } from "@maneman/ui/InlineMessage";
import { ListRow } from "@maneman/ui/ListRow";
import { Switch } from "@maneman/ui/Switch";
import type { ReactNode } from "react";
import styles from "./consent-list.module.css";

export function SwitchRow({
  id,
  name,
  note,
  refused,
  on,
  busy,
  onToggle,
  children,
}: {
  readonly id: string;
  readonly name: string;
  readonly note: string | null;
  /** Why the last press was not kept. */
  readonly refused: string | null;
  readonly on: boolean;
  readonly busy: boolean;
  readonly onToggle: () => void;
  /** What being off means, under its note. */
  readonly children?: ReactNode;
}) {
  const hasMore = note !== null || refused !== null || children !== undefined;
  return (
    <ListRow
      title={<span id={id}>{name}</span>}
      wrap
      metaWraps
      meta={
        hasMore ? (
          <>
            {note}
            {children}
            {refused !== null && (
              <InlineMessage tone="error" inline className={styles.refused}>
                {refused}
              </InlineMessage>
            )}
          </>
        ) : undefined
      }
      end={<Switch className={styles.switch} checked={on} busy={busy} labelledBy={id} wholeRow onToggle={onToggle} />}
    />
  );
}
