// Erasing a client who asks outside the app, on WhatsApp or the phone; a request made in the app is decided in Deletion
// requests. Its button opens the step they share (../deletion-requests/EraseStep.tsx). Where the API refuses for a booked
// visit or money held, the next step is to erase anyway and settle it by hand today.

import { typeLook } from "@maneman/ui/type";
import { errorText } from "@maneman/web-kit/refusal";
import { focusIfLost } from "@maneman/ui/arrival";
import { classes } from "@maneman/ui/classes";
import { Button } from "@maneman/ui/Button";
import { EmptyState } from "@maneman/ui/EmptyState";
import { longDate } from "@maneman/web-kit/dates";
import { useEffect, useRef, useState } from "react";
import { type ErasedClientRecord } from "../api.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { clients } from "../content.ts";
import { EraseStep } from "../deletion-requests/index.ts";
import { useAccess } from "../lib/access.ts";
import { useAsk } from "../lib/ask.ts";
import { heardOfAdd } from "../lib/may-be-in.ts";
import shared from "./clients.module.css";
import styles from "./erase.module.css";
import { MoneyRecords } from "./MoneyRecords.tsx";
import type { OnCode } from "./VisitCode.tsx";
import { VisitRecords } from "./Visits.tsx";
import { clientsApi } from "./clients-api.ts";
import { erasure as copy } from "../content/erasure.ts";

type Owed = keyof typeof copy.owed;
const isOwed = (code: string): code is Owed => code in copy.owed;

/** Null once erased, or why not. */
type Erases = (settledByHand: boolean) => Promise<string | null>;

/** The step after a refusal for what is owed: why nothing was erased, and to erase today all the same. */
const Anyway = ({ owed, erase, onBack }: { owed: Owed; erase: Erases; onBack: () => void }) => (
  <EraseStep
    yes={copy.anyway}
    body={<span role="alert">{copy.owed[owed]}</span>}
    lists={false}
    checks={[copy.settle[owed]]}
    sending={copy.erasing}
    onErase={() => erase(true)}
    onCancel={onBack}
  />
);

interface EraseProps {
  readonly clientId: string;
  readonly name: string;
  /** Whether they have a deletion request open, made in the app. */
  readonly requested: boolean;
  readonly onErased: () => void;
}

export function Erase({ clientId, name, requested, onErased }: EraseProps) {
  const mayErase = useAccess().mayCall("POST /api/clients/{id}/erasure");
  const { asking, ask, close } = useAsk();
  const [owed, setOwed] = useState<Owed | null>(null);
  if (!mayErase || requested) return null;

  const erase: Erases = async (settledByHand) => {
    const answer = heardOfAdd(await clientsApi.eraseClient(clientId, settledByHand));
    if (answer.ok) onErased();
    else if (isOwed(answer.code)) setOwed(answer.code);
    else return errorText(copy.errors, answer);
    return null;
  };
  const toFirst = () => {
    setOwed(null);
  };

  return (
    <section className={styles.erase} aria-label={copy.title}>
      <h3 className={typeLook("card", styles.eraseTitle)}>{copy.title}</h3>
      <div className={styles.eraseOpen}>
        <Button words variant="secondary" tone="danger" size="small" aria-label={copy.openLabel(name)} onClick={ask}>
          {copy.open}
        </Button>
      </div>
      {asking && (
        <EraseStep
          yes={copy.confirm(name)}
          body={copy.warning}
          lists
          checks={[copy.checked, copy.chatDeleted]}
          sending={copy.erasing}
          onErase={() => erase(false)}
          onCancel={close}
          next={owed !== null && <Anyway owed={owed} erase={erase} onBack={toFirst} />}
        />
      )}
    </section>
  );
}

/** What stands in for the page of a link that names no client: one mistyped, or cut short. */
export const NoClient = () => (
  <EmptyState look="next" line={clients.missing} action={<OpsLink to="/clients">{copy.done.back}</OpsLink>} />
);

/**
 * What stands in place of the client's page the moment they are erased, with what to do next. It takes the keyboard, as
 * what had it went with the page.
 */
export function Erased() {
  const here = useRef<HTMLElement>(null);
  useEffect(() => {
    focusIfLost(here.current, { preventScroll: true });
  }, []);
  return (
    <section ref={here} aria-label={copy.done.title}>
      <EmptyState
        look="next"
        line={copy.done.title}
        detail={copy.done.body}
        action={<OpsLink to="/clients">{copy.done.back}</OpsLink>}
      />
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
