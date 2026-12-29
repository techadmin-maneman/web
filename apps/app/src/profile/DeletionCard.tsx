// The account's deletion card: a request to delete the account, which ops carry out or reject.

import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { longDate } from "@maneman/web-kit/dates";
import { useState } from "react";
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

interface DeletionCardProps {
  readonly deletion: Profile["deletion"];
  readonly rejected: Profile["deletion_rejected"];
  /** The law's days to act and years invoices are kept, as /api/me gives them; null where it did not. */
  readonly law: { readonly days: number; readonly years: number } | null;
  readonly onRequested: () => void;
}

export function DeletionCard({ deletion, rejected, law, onRequested }: DeletionCardProps) {
  const copy = profile.deletion;
  const [isAsking, setIsAsking] = useState(false);

  const request = async () => {
    const answer = await api.requestDeletion();
    if (!answer.ok) return copy.failed;
    setIsAsking(false);
    onRequested();
    return null;
  };

  return (
    <section className={styles.card} aria-labelledby="deletion">
      <h2 className={typeLook("secondary", classes(strong, styles.cardLabel))} id="deletion">
        {copy.label}
      </h2>
      <p className={typeLook("secondary", styles.cardBody)}>{copy.body(law)}</p>
      {rejected !== null && <Rejected rejected={rejected} />}
      {deletion === null ? (
        <Button
          variant="secondary"
          tone="danger"
          size="action"
          className={styles.request}
          onClick={() => {
            setIsAsking(true);
          }}
        >
          {copy.request}
        </Button>
      ) : (
        <p className={typeLook("secondary", styles.cardHint)} role="status">
          {copy.requested(longDate(deletion.requested_at))}
        </p>
      )}
      {isAsking && (
        <ConfirmSheet
          act="account.delete"
          title={copy.asks}
          body={copy.confirm}
          yes={copy.yes}
          no={copy.no}
          tone="danger"
          onYes={request}
          onNo={() => {
            setIsAsking(false);
          }}
        />
      )}
    </section>
  );
}
