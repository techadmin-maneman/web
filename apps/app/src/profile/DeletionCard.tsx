// The account's deletion card: a request to delete the account, which ops carry out or reject.

import { Button } from "@maneman/ui/Button";
import { Card } from "@maneman/ui/Card";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { typeLook } from "@maneman/ui/type";
import { longDate } from "@maneman/web-kit/dates";
import { useState } from "react";
import { api, type Profile } from "../api.ts";
import { booking, profile } from "../content.ts";
import { became } from "../lib/became.ts";
import styles from "./profile.module.css";

const copy = profile.deletion;
const QUIET = typeLook("secondary", styles.quiet);

/** The client's last request to delete their account, which ops rejected, with their reason. */
function Rejected({ rejected }: { rejected: NonNullable<Profile["deletion_rejected"]> }) {
  return (
    <>
      <p className={QUIET}>{copy.rejected(longDate(rejected.decided_at))}</p>
      {rejected.reason !== null && <p className={QUIET}>{copy.why(rejected.reason)}</p>}
      <p className={QUIET}>{copy.disagree}</p>
    </>
  );
}

interface DeletionCardProps {
  readonly deletion: Profile["deletion"];
  readonly rejected: Profile["deletion_rejected"];
  /** The law's days to act and years invoices are kept, as /api/me gives them; null where it did not. */
  readonly law: { readonly days: number; readonly years: number } | null;
  /** Reads the profile, and draws it; null where nobody answers. */
  readonly read: () => Promise<Profile | null>;
  /** Told the request as the API took it, drawn until the profile is next read. */
  readonly onRequested: (request: NonNullable<Profile["deletion"]>) => void;
}

export function DeletionCard({ deletion, rejected, law, read, onRequested }: DeletionCardProps) {
  const [isAsking, setIsAsking] = useState(false);

  const request = async () => {
    const taken: NonNullable<Profile["deletion"]>[] = [];
    const ask = async () => {
      const answer = await api.requestDeletion();
      if (answer.ok) taken.push(answer.body);
      return answer;
    };
    const isAsked = async () => {
      const now = await read();
      return now === null ? null : now.deletion !== null;
    };
    const came = await became(ask, isAsked);
    if (came === "left") return null;
    if (came !== "done") return came === "unknown" ? booking.notChecked : copy.failed;
    setIsAsking(false);
    taken.forEach(onRequested);
    return null;
  };

  return (
    <Card as="section" labelledBy="deletion">
      <div className={styles.stack}>
        <h2 className={typeLook("card", styles.name)} id="deletion">
          {copy.label}
        </h2>
        <p className={QUIET}>{copy.body(law)}</p>
        {rejected !== null && <Rejected rejected={rejected} />}
        {deletion === null ? (
          <Button
            variant="secondary"
            tone="danger"
            size="action"
            onClick={() => {
              setIsAsking(true);
            }}
          >
            {copy.request}
          </Button>
        ) : (
          <p className={QUIET} role="status">
            {copy.requested(longDate(deletion.requested_at))}
          </p>
        )}
      </div>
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
    </Card>
  );
}
