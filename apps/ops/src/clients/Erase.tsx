// Erasing a client who asks outside the app, on WhatsApp or the phone; a request made in the app is decided in Deletion
// requests. It takes two steps, the second saying what is destroyed and what is kept once ops confirm the request came
// from the client's own number. Where the API refuses for a booked visit or money held, ops may erase anyway and settle
// it by hand today.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { typeLook } from "@maneman/ui/type";
import { CancelButton } from "@maneman/ui/CancelButton";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useFocusOnMount } from "@maneman/ui/useFocusOnMount";
import { errorText } from "@maneman/web-kit/refusal";
import { classes } from "@maneman/ui/classes";
import { Button } from "@maneman/ui/Button";
import { Checkbox } from "@maneman/ui/Field";
import { longDate } from "@maneman/web-kit/dates";
import { useRef, useState } from "react";
import { type ErasedClientRecord } from "../api.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { clients } from "../content.ts";
import { ErasureLists, erasureStyles as deletionStyles } from "../deletion-requests/index.ts";
import { useAccess } from "../lib/access.ts";
import shared from "./clients.module.css";
import styles from "./erase.module.css";
import { MoneyRecords } from "./MoneyRecords.tsx";
import type { OnCode } from "./VisitCode.tsx";
import { VisitRecords } from "./Visits.tsx";
import { Refusal } from "@maneman/ui/Refusal";
import { clientsApi } from "./clients-api.ts";
import { erasure as copy } from "../content/erasure.ts";

type Owed = keyof typeof copy.owed;

/** Where the erasure is: not begun, asked about, refused for what is owed, or failed. */
type Erasing =
  | { readonly step: "closed" }
  | { readonly step: "confirming" }
  | { readonly step: "owed"; readonly code: Owed }
  | { readonly step: "failed"; readonly code: string };

const isOwed = (code: string): code is Owed => code in copy.owed;

/**
 * A step that asks for one tick before its button is usable: the warning and the lists, or what is owed. It takes
 * focus as it opens, because it stands where the button that opened it stood.
 */
function Confirm({
  name,
  message,
  lists,
  checks,
  action,
  sending,
  onErase,
  onCancel,
}: {
  name: string;
  message: string;
  lists: boolean;
  /** Each tick erasing waits for. */
  checks: readonly string[];
  action: string;
  sending: boolean;
  onErase: () => void;
  onCancel: () => void;
}) {
  const panel = useFocusOnMount<HTMLDivElement>();
  const [ticked, setTicked] = useState<readonly string[]>([]);
  const allTicked = checks.every((check) => ticked.includes(check));

  return (
    <div className={deletionStyles.confirm} ref={panel} tabIndex={-1} role="group" aria-label={copy.confirmLabel(name)}>
      <p className={deletionStyles.warning}>{message}</p>
      {lists && <ErasureLists />}
      {checks.map((check) => (
        <Checkbox
          key={check}
          className={deletionStyles.checkLine}
          label={check}
          checked={ticked.includes(check)}
          disabled={sending}
          onChange={(event) => {
            const on = event.target.checked;
            setTicked((was) => (on ? [...was, check] : was.filter((each) => each !== check)));
          }}
        />
      ))}
      <div className={deletionStyles.actions}>
        <Button
          icon={ACTION_ICONS.userX}
          variant="destructive"
          size="small"
          disabled={sending || !allTicked}
          onClick={onErase}
        >
          {sending ? copy.erasing : action}
        </Button>
        <CancelButton disabled={sending} onClick={onCancel} />
      </div>
    </div>
  );
}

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
  const [sending, once] = useOneAtATime();
  const opener = useRef<HTMLButtonElement>(null);

  if (!mayErase || requested) return null;

  const erase = (settledByHand: boolean) =>
    once(async () => {
      const answer = await clientsApi.eraseClient(clientId, settledByHand);
      if (answer.ok) {
        onErased();
        return;
      }
      setErasing(isOwed(answer.code) ? { step: "owed", code: answer.code } : { step: "failed", code: answer.code });
    });

  /** Back to the button, and the keyboard with it, rather than to the top of the page. */
  const close = () => {
    setErasing({ step: "closed" });
    requestAnimationFrame(() => opener.current?.focus());
  };

  return (
    <section className={styles.erase} aria-label={copy.title}>
      <h3 className={typeLook("card", styles.eraseTitle)}>{copy.title}</h3>
      {erasing.step === "confirming" && (
        <Confirm
          name={name}
          message={copy.warning}
          lists
          checks={[copy.checked, copy.chatDeleted]}
          action={copy.confirm(name)}
          sending={sending}
          onErase={() => void erase(false)}
          onCancel={close}
        />
      )}
      {erasing.step === "owed" && (
        <Confirm
          key={erasing.code}
          name={name}
          message={copy.owed[erasing.code]}
          lists={false}
          checks={[copy.settle[erasing.code]]}
          action={copy.anyway}
          sending={sending}
          onErase={() => void erase(true)}
          onCancel={close}
        />
      )}
      {(erasing.step === "closed" || erasing.step === "failed") && (
        <div className={deletionStyles.actions}>
          <Button
            icon={ACTION_ICONS.userX}
            variant="destructive"
            size="small"
            ref={opener}
            aria-label={copy.openLabel(name)}
            onClick={() => {
              setErasing({ step: "confirming" });
            }}
          >
            {copy.open}
          </Button>
        </div>
      )}
      {erasing.step === "failed" && (
        <Refusal className={deletionStyles.error} said={errorText(copy.errors, { code: erasing.code })} />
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
export function ErasedRecord(props: { record: ErasedClientRecord; onCode: OnCode; onChanged: () => void }) {
  const { record } = props;
  return (
    <div className={shared.client}>
      <div className={shared.head}>
        <h2 className={typeLook("page", shared.name)}>{copy.record.title}</h2>
        <p className={typeLook("body", shared.note)}>{copy.record.on(longDate(record.erased_at))}</p>
      </div>
      <div className={classes(shared.panel, shared.visits)}>
        <VisitRecords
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
