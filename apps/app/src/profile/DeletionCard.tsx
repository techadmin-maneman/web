// The account's deletion card: a request to delete the account, which ops carry out or reject.

import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Button } from "@maneman/ui/Button";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { longDate } from "@maneman/web-kit/dates";
import { useState, type ReactNode } from "react";
import { api, type Profile } from "../api.ts";
import { profile } from "../content.ts";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./profile.module.css";

/** The client's last request to delete their account, which ops rejected, with their reason. */
function Rejected({ rejected }: { rejected: NonNullable<Profile["deletion_rejected"]> }) {
  const copy = profile.deletion;
  return (
    <>
      <p className={typeLook("secondary", styles.cardBody)}>{copy.rejected(longDate(rejected.decided_at))}</p>
      {rejected.reason !== null && (
        <p className={typeLook("secondary", styles.cardBody)}>{copy.why(rejected.reason)}</p>
      )}
      <p className={typeLook("secondary", styles.cardBody)}>{copy.disagree}</p>
    </>
  );
}

/** The question asked before the request is made, and what it says where one did not go through. */
function Confirm(props: {
  readonly busy: boolean;
  readonly failed: boolean;
  readonly onYes: () => void;
  readonly onNo: () => void;
}) {
  const copy = profile.deletion;
  return (
    <div className={styles.confirm} aria-busy={props.busy}>
      <p className={typeLook("secondary", styles.cardBody)}>{copy.confirm}</p>
      {props.failed && (
        <InlineMessage tone="error" className={styles.error}>
          {copy.failed}
        </InlineMessage>
      )}
      <div className={styles.row}>
        <Button
          variant="secondary"
          tone="danger"
          size="control"
          className={styles.danger}
          busy={props.busy}
          onClick={props.onYes}
        >
          {copy.yes}
        </Button>
        <Button
          variant="secondary"
          size="control"
          className={styles.secondary}
          disabled={props.busy}
          onClick={props.onNo}
        >
          {copy.no}
        </Button>
      </div>
    </div>
  );
}

interface DeletionCardProps {
  readonly deletion: Profile["deletion"];
  readonly rejected: Profile["deletion_rejected"];
  /** The law's days to act and years invoices are kept, as /api/me gives them; null where it did not. */
  readonly law: { readonly days: number; readonly years: number } | null;
  readonly onRequested: () => void;
}

export function DeletionCard({ deletion, rejected, law, onRequested }: DeletionCardProps) {
  const copy = profile.deletion;
  const [confirming, setConfirming] = useState(false);
  const [failed, setFailed] = useState(false);
  // One request per intent; and one that did not go through says so, rather than closing as if it had.
  const [busy, once] = useOneAtATime();

  const request = () =>
    once(async () => {
      const answer = await api.requestDeletion();
      setFailed(!answer.ok);
      if (!answer.ok) return;
      setConfirming(false);
      onRequested();
    });

  /** The request: made, being confirmed, or the way to make it. */
  function current(): ReactNode {
    if (deletion !== null) {
      return (
        <p className={typeLook("secondary", styles.cardHint)} role="status">
          {copy.requested(longDate(deletion.requested_at))}
        </p>
      );
    }
    if (!confirming) {
      return (
        <Button
          variant="secondary"
          tone="danger"
          size="action"
          className={styles.request}
          onClick={() => {
            setConfirming(true);
          }}
        >
          {copy.request}
        </Button>
      );
    }
    return (
      <Confirm
        busy={busy}
        failed={failed}
        onYes={() => void request()}
        onNo={() => {
          setConfirming(false);
          setFailed(false);
        }}
      />
    );
  }

  return (
    <section className={styles.card} aria-labelledby="deletion">
      <h2 className={typeLook("secondary", classes(strong, styles.cardLabel))} id="deletion">
        {copy.label}
      </h2>
      <p className={typeLook("secondary", styles.cardBody)}>{copy.body(law)}</p>
      {rejected !== null && <Rejected rejected={rejected} />}
      {current()}
    </section>
  );
}
