// Erasing a client who asks outside the app, on WhatsApp or the phone; a request made in the app is decided in Deletion
// requests. It takes two steps, the second saying what is destroyed and what is kept once ops confirm the request came
// from the client's own number. Where the API refuses for a booked visit or money held, ops may erase anyway and settle
// it by hand today.

import { typeLook } from "@maneman/ui/type";
import { errorText } from "@maneman/web-kit/refusal";
import { classes } from "@maneman/ui/classes";
import { Button } from "@maneman/ui/Button";
import { longDate } from "@maneman/web-kit/dates";
import { useState } from "react";
import { type ErasedClientRecord } from "../api.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { clients } from "../content.ts";
import { EraseQuestion } from "../deletion-requests/index.ts";
import { useAccess } from "../lib/access.ts";
import shared from "./clients.module.css";
import styles from "./erase.module.css";
import { MoneyRecords } from "./MoneyRecords.tsx";
import type { OnCode } from "./VisitCode.tsx";
import { VisitRecords } from "./Visits.tsx";
import { clientsApi } from "./clients-api.ts";
import { erasure as copy } from "../content/erasure.ts";

type Owed = keyof typeof copy.owed;

/** Where the erasure is: not begun, asked about, or refused for what is owed and asked about again. */
type Erasing =
  { readonly step: "closed" } | { readonly step: "confirming" } | { readonly step: "owed"; readonly code: Owed };

const isOwed = (code: string): code is Owed => code in copy.owed;

interface EraseProps {
  readonly clientId: string;
  readonly name: string;
  /** Whether they have a deletion request open, made in the app. */
  readonly requested: boolean;
  readonly onErased: () => void;
}

export function Erase({ clientId, name, requested, onErased }: EraseProps) {
  const mayErase = useAccess().mayCall("POST /api/clients/{id}/erasure");
  const [erasing, setErasing] = useState<Erasing>({ step: "closed" });
  if (!mayErase || requested) return null;

  const owed = erasing.step === "owed" ? erasing.code : null;
  const erase = async () => {
    const answer = await clientsApi.eraseClient(clientId, owed !== null);
    if (answer.ok) onErased();
    else if (isOwed(answer.code)) setErasing({ step: "owed", code: answer.code });
    else return errorText(copy.errors, { code: answer.code });
    return null;
  };

  return (
    <section className={styles.erase} aria-label={copy.title}>
      <h3 className={typeLook("card", styles.eraseTitle)}>{copy.title}</h3>
      <div className={styles.eraseOpen}>
        <Button
          words
          variant="secondary"
          tone="danger"
          size="small"
          aria-label={copy.openLabel(name)}
          onClick={() => {
            setErasing({ step: "confirming" });
          }}
        >
          {copy.open}
        </Button>
      </div>
      {erasing.step !== "closed" && (
        <EraseQuestion
          yes={owed === null ? copy.confirm(name) : copy.anyway}
          // Said as it takes the first question's place: it is why nothing was erased.
          body={owed === null ? copy.warning : <span role="alert">{copy.owed[owed]}</span>}
          lists={owed === null}
          checks={owed === null ? [copy.checked, copy.chatDeleted] : [copy.settle[owed]]}
          sending={copy.erasing}
          onErase={erase}
          onCancel={() => {
            setErasing({ step: "closed" });
          }}
        />
      )}
    </section>
  );
}

/** What stands in for the page of a link that names no client: one mistyped, or cut short. */
export function NoClient() {
  return (
    <section className={styles.erased} aria-label={clients.missing}>
      <h2 className={typeLook("page", shared.name)}>{clients.missing}</h2>
      <OpsLink className={typeLook("body", styles.erasedBack)} to="/clients">
        {copy.done.back}
      </OpsLink>
    </section>
  );
}

/** What stands in place of the client's page the moment they are erased, with what to do next. */
export function Erased() {
  return (
    <section className={styles.erased} aria-label={copy.done.title}>
      <h2 className={typeLook("page", shared.name)}>{copy.done.title}</h2>
      <p className={typeLook("body", shared.note)}>{copy.done.body}</p>
      <OpsLink className={typeLook("body", styles.erasedBack)} to="/clients">
        {copy.done.back}
      </OpsLink>
    </section>
  );
}

/**
 * The page of a client erased since: their visits and money, as records, under the day they were erased. A visit the
 * erasure could not cancel may be cancelled or closed by hand, and a payment Razorpay would not refund refunded.
 */
export function ErasedRecord(props: { record: ErasedClientRecord; onCode: OnCode; onChanged: () => Promise<void> }) {
  const { record } = props;
  return (
    <div className={shared.client}>
      <div className={shared.head}>
        <h2 className={typeLook("page", shared.name)}>{copy.record.title}</h2>
        <p className={typeLook("body", shared.note)}>{copy.record.on(longDate(record.erased_at))}</p>
      </div>
      <div className={classes(shared.panel, shared.visits)}>
        <VisitRecords
          personId={record.id}
          visits={record.visits}
          name={copy.record.whose}
          onCode={props.onCode}
          onChanged={props.onChanged}
        />
        <MoneyRecords payments={record.payments} links={record.payment_links} invoices={record.invoices} />
      </div>
    </div>
  );
}
