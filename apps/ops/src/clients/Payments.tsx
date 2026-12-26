// The client's Payments tab: their money as records (./MoneyRecords.tsx), from the record the page holds; and their
// service-visit credits, which ops correct by hand, the server writing the ledger and audit entries together
// (docs/decisions/0068-a-paid-hold-is-kept.md).

import { CancelButton } from "@maneman/ui/CancelButton";
import { FormActions } from "@maneman/ui/FormActions";
import { Button } from "@maneman/ui/Button";
import { useMissing } from "@maneman/ui/useMissing";
import { VERBS } from "@maneman/brand/action-icons";
import { Panel } from "@maneman/ui/Panel";
import { care } from "../content/care.ts";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { Toast } from "@maneman/ui/Toast";
import { Field, ChoiceGroup, Radio, TextInput } from "@maneman/ui/Field";
import { errorText } from "@maneman/web-kit/refusal";
import { longDate } from "@maneman/web-kit/dates";
import { useEffect, useState } from "react";
import { focusIfLost } from "@maneman/ui/arrival";
import {
  type ClientInvoice,
  type ClientPayment,
  type ClientPaymentLink,
  type ClientRecord,
  type CreditAdjustment,
} from "../api.ts";
import { clients } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import styles from "./clients.module.css";
import { LINKS_TITLE_ID, MoneyRecords } from "./MoneyRecords.tsx";
import { SendAdvance } from "./SendAdvance.tsx";
import { Refusal } from "@maneman/ui/Refusal";
import { clientsApi } from "./clients-api.ts";
import { DrawerButton } from "@maneman/ui/DrawerButton";

type Credits = ClientRecord["credits"];
type Reason = CreditAdjustment["reason"];

const creditCopy = clients.credits;

/** The most visits one adjustment may add or take away, as the route allows. */
const MOST_VISITS = 12;

/** A change refused: past what may be added or taken away, said with what they hold; any other by its code. */
const creditRefusal = (code: string, held: number): string =>
  code === "invalid_request" ? creditCopy.tooMany(MOST_VISITS, held) : errorText(creditCopy.errors, { code });

/** Where the form is: being filled, sending, done with the balance it answered, or refused. */
type Adjusting =
  { readonly step: "open" } | { readonly step: "sending" } | { readonly step: "failed"; readonly code: string };

/** A whole number from -12 to 12 that is not nought, or null. */
function visitsOf(typed: string): number | null {
  if (!/^-?\d{1,2}$/.test(typed.trim())) return null;
  const visits = Number(typed.trim());
  return visits === 0 || Math.abs(visits) > MOST_VISITS ? null : visits;
}

/** The service visits the client holds, and, a row of its own as the redesign draws it, when the first runs out. */
function Balance({ credits }: { credits: Credits }) {
  const expiry = credits?.earliest_expiry ?? null;
  return (
    <dl className={styles.address}>
      <div className={typeLook("body", styles.addressRow)}>
        <dt className={typeLook("secondary", styles.metaKey)}>{creditCopy.left}</dt>
        <dd className={styles.addressValue}>
          {credits === null ? creditCopy.none : creditCopy.visits(credits.visits)}
        </dd>
      </div>
      {expiry !== null && (
        <div className={typeLook("body", styles.addressRow)}>
          <dt className={typeLook("secondary", styles.metaKey)}>{creditCopy.useBy}</dt>
          <dd className={styles.addressValue}>{longDate(expiry)}</dd>
        </div>
      )}
      {credits !== null && credits.from.length > 0 && (
        <div className={typeLook("body", styles.addressRow)}>
          <dt className={typeLook("secondary", styles.metaKey)}>{creditCopy.from}</dt>
          <dd className={styles.addressValue}>{credits.from.map(originWords).join("; ")}</dd>
        </div>
      )}
    </dl>
  );
}

/** One source of the visits held, in words: "1 remedy, technician late". */
function originWords(origin: NonNullable<Credits>["from"][number]): string {
  if (origin.from !== "remedy") return creditCopy.origins[origin.from](origin.visits);
  const why = origin.reason === null ? care.remedy.reasons.other : care.remedy.reasons[origin.reason];
  return creditCopy.origins.remedy(origin.visits, why.toLowerCase());
}

/** The free service visits they hold, and, where access allows, the way to add or remove some, in a drawer. */
function CreditSection({
  clientId,
  credits,
  onCredits,
}: {
  clientId: string;
  credits: Credits;
  onCredits: (credits: Credits) => void;
}) {
  const mayAdjust = useAccess().mayCall("POST /api/clients/{id}/credits");
  // What the last change left them with, said beside the balance once its drawer closes.
  const [said, say] = useSaid();
  return (
    <Panel
      titleId="credits"
      title={creditCopy.title}
      actions={
        mayAdjust && (
          <DrawerButton size="small" icon={VERBS.change} label={creditCopy.adjust} title={creditCopy.title}>
            {(close) => (
              <CreditForm
                clientId={clientId}
                credits={credits}
                onCredits={(changed) => {
                  onCredits(changed);
                  say(creditCopy.saved(changed?.visits ?? 0));
                  close();
                }}
              />
            )}
          </DrawerButton>
        )
      }
    >
      <div className={form.group}>
        <Balance credits={credits} />
      </div>
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
    </Panel>
  );
}

function CreditForm({
  clientId,
  credits,
  onCredits,
}: {
  clientId: string;
  credits: Credits;
  onCredits: (credits: Credits) => void;
}) {
  const [typed, setTyped] = useState("");
  const [reason, setReason] = useState<Reason | "">("");
  const [adjusting, setAdjusting] = useState<Adjusting>({ step: "open" });
  const visits = visitsOf(typed);
  const sending = adjusting.step === "sending";
  const missing = useMissing({ visits: visits === null ? "" : null, reason: reason === "" ? "" : null });

  const send = async (change: { visits: number; reason: Reason }) => {
    setAdjusting({ step: "sending" });
    const answer = await clientsApi.adjustCredits(clientId, change);
    if (!answer.ok) {
      setAdjusting({ step: "failed", code: answer.code });
      return;
    }
    onCredits(answer.body.visits > 0 ? answer.body : null);
  };

  return (
    <form
      onSubmit={missing.press(() => {
        if (visits !== null && reason !== "") void send({ visits, reason });
      })}
    >
      <Field label={creditCopy.change} error={missing.at("visits")}>
        {(control) => (
          <TextInput
            {...control}
            className={styles.numberField}
            inputMode="numeric"
            autoComplete="off"
            value={typed}
            disabled={sending}
            onChange={(event) => {
              setTyped(event.target.value);
            }}
          />
        )}
      </Field>
      <ChoiceGroup
        className={styles.reasons}
        legend={creditCopy.reason}
        error={missing.at("reason")}
        disabled={sending}
        ruled
      >
        {creditCopy.reasons.map((each) => (
          <Radio
            key={each.reason}
            label={each.label}
            name="credit-reason"
            value={each.reason}
            checked={reason === each.reason}
            onChange={() => {
              setReason(each.reason);
            }}
          />
        ))}
      </ChoiceGroup>
      {adjusting.step === "failed" && (
        <Refusal className={styles.error} said={creditRefusal(adjusting.code, credits?.visits ?? 0)} />
      )}
      <FormActions>
        <CancelButton />
        <Button type="submit" variant="primary" busy={sending} busyLabel={creditCopy.saving}>
          {creditCopy.save}
        </Button>
      </FormActions>
    </form>
  );
}

export function Payments({
  clientId,
  payments,
  links,
  invoices,
  advance,
  credits,
  onCredits,
}: {
  clientId: string;
  payments: readonly ClientPayment[];
  links: readonly ClientPaymentLink[];
  invoices: readonly ClientInvoice[];
  /** What an advance link sent now would be; null while one of theirs is open, or paid and kept. */
  advance: ClientRecord["advance"];
  credits: Credits;
  onCredits: (credits: Credits) => void;
}) {
  const maySend = useAccess().mayCall("POST /api/clients/{id}/advance-link");
  // Said once the drawer closes; the record reads again by itself, and the new link shows as Unpaid.
  const [said, say] = useSaid();
  // The reread takes Send advance link with it: the focus lands on the panel's heading rather than on nothing.
  useEffect(() => {
    if (said !== null) focusIfLost(document.getElementById(LINKS_TITLE_ID));
  }, [said, advance]);
  return (
    <div className={styles.visits}>
      <MoneyRecords
        payments={payments}
        links={links}
        invoices={invoices}
        linkActions={
          maySend && advance !== null ? (
            <SendAdvance
              clientId={clientId}
              offer={advance}
              onSent={() => {
                say(clients.advance.sent);
              }}
            />
          ) : undefined
        }
      />
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
      <CreditSection clientId={clientId} credits={credits} onCredits={onCredits} />
    </div>
  );
}
