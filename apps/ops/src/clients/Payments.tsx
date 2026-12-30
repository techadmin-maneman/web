// The client's Payments tab: their money as records (./MoneyRecords.tsx), from the record the page holds; and their
// service-visit credits, which ops correct by hand, the server writing the ledger and audit entries together
// (docs/decisions/0068-a-paid-hold-is-kept.md).

import { CancelButton } from "@maneman/ui/CancelButton";
import { ActionBar } from "@maneman/ui/ActionBar";
import { Button } from "@maneman/ui/Button";
import { useMissing } from "@maneman/ui/useMissing";
import { VERBS } from "@maneman/brand/action-icons";
import { Panel } from "@maneman/ui/Panel";
import { care } from "../content/care.ts";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { Toast } from "@maneman/ui/Toast";
import { Field, ChoiceGroup, Radio, TextInput } from "@maneman/ui/Field";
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
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Refused } from "@maneman/ui/Refusal";
import { SAID } from "@maneman/ui/words";
import { whyRefused, useAsk, useUnsure } from "../lib/ask.ts";
import { clientsApi } from "./clients-api.ts";
import { DrawerButton } from "@maneman/ui/DrawerButton";

type Credits = ClientRecord["credits"];
type Reason = CreditAdjustment["reason"];

const creditCopy = clients.credits;

/** The most visits one adjustment may add or take away, as the route allows. */
const MOST_VISITS = 12;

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
                onDone={(balance) => {
                  // Null where it could not be read after it: the page reads for itself after any write.
                  if (balance !== null) onCredits(balance.visits > 0 ? balance : null);
                  say(balance === null ? SAID.saved : creditCopy.saved(balance.visits));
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
  onDone,
}: {
  clientId: string;
  credits: Credits;
  onDone: (balance: Credits) => void;
}) {
  const [typed, setTyped] = useState("");
  const [reason, setReason] = useState<Reason | "">("");
  const { asking, ask, close } = useAsk();
  const { unsure, lost, heard } = useUnsure(asking);
  const visits = visitsOf(typed);
  const missing = useMissing({ visits: visits === null ? "" : null, reason: reason === "" ? "" : null });
  // Past what may be added or taken away, said with what they hold.
  const errors = { ...creditCopy.errors, invalid_request: creditCopy.tooMany(MOST_VISITS, credits?.visits ?? 0) };

  return (
    <form onSubmit={missing.press(ask)}>
      <Field label={creditCopy.change} error={missing.at("visits")}>
        {(control) => (
          <TextInput
            {...control}
            className={styles.numberField}
            inputMode="numeric"
            autoComplete="off"
            value={typed}
            disabled={unsure}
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
        disabled={unsure}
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
      <Refused errors={errors} failed={lost} />
      <ActionBar cancel={<CancelButton />}>
        <Button type="submit" variant="primary">
          {creditCopy.save}
        </Button>
      </ActionBar>
      {asking && visits !== null && reason !== "" && (
        <ConfirmSheet
          act="free-visits.adjust"
          yes={creditCopy.adjusts(visits)}
          onYes={() =>
            whyRefused(errors, heard(clientsApi.adjustCredits(clientId, { visits, reason })), ({ body }) => {
              onDone(body);
            })
          }
          onNo={close}
        />
      )}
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
  // None can be sent while one is open or paid, so the last sent has landed, and its form went with the offer.
  useEffect(() => {
    if (advance === null) clientsApi.letAdvanceLinkGo(clientId);
  }, [advance, clientId]);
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
