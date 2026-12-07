// The client's Payments tab: payments and refunds, payment links and each finished visit's invoice, from the record the
// page holds; and their service-visit credits, which ops correct by hand, the server writing the ledger and audit
// entries together (docs/decisions/0068-a-paid-hold-is-kept.md).

import { FormActions } from "@maneman/ui/FormActions";
import { SubmitButton } from "@maneman/ui/SubmitButton";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Panel } from "@maneman/ui/Panel";
import { NoValue } from "@maneman/ui/NoValue";
import { care } from "../content/care.ts";
import { ledger } from "../content/ledger.ts";
import form from "@maneman/ui/forms.module.css";
import { plainDate } from "@maneman/web-kit/plain-date";
import { Toast } from "@maneman/ui/Toast";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Field, ChoiceGroup, Radio, TextInput } from "@maneman/ui/Field";
import { errorText } from "@maneman/web-kit/refusal";
import { Button } from "@maneman/ui/Button";
import { classes } from "@maneman/ui/classes";
import { ACTIONS, Table } from "@maneman/ui/Table";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { longDate } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import { useState } from "react";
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
import { RefundPayment } from "./RefundPayment.tsx";
import { LinkStateCell, StateCell } from "./PaymentState.tsx";
import { Refusal } from "@maneman/ui/Refusal";
import { clientsApi } from "./clients-api.ts";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { WholeWords } from "@maneman/ui/WholeWords";

type Credits = ClientRecord["credits"];
type Reason = CreditAdjustment["reason"];

const copy = clients.payments;
const linkCopy = clients.links;
const invoiceCopy = clients.invoices;
const creditCopy = clients.credits;

/** The most visits one adjustment may add or take away, as the route allows. */
const MOST_VISITS = 12;

/** What a row was for: the visit it paid for, or the booking that is to be one, a late fee, or a refund. */
function whatOf(entry: ClientPayment): string {
  if (entry.kind === "refund") return copy.refund;
  if (entry.purpose === "late_fee") return copy.lateFee;
  const paidFor = entry.visit ?? entry.booking;
  const type = paidFor?.type ?? null;
  if (paidFor === null || type === null) return copy.unlinked;
  return copy.visit(clients.visits.types[type], plainDate(paidFor.date));
}

/** The discount code a visit's payment was made with, and what it took off before GST; null for none. */
function codeOf(entry: ClientPayment): string | null {
  if (entry.kind === "refund" || entry.discount_code === null) return null;
  const { code, amount_off: off } = entry.discount_code;
  return copy.code(clients.visits.code.applied(code, off === null ? null : rupees(off)));
}

/** How it was paid, as Razorpay names it, "UPI" or "Card"; a refund goes back the way its payment came. */
function MethodCell({ entry }: { entry: ClientPayment }) {
  if (entry.kind === "refund" || entry.method === null) return <NoValue />;
  return <>{ledger.methods[entry.method] ?? entry.method}</>;
}

function CodeLine({ entry }: { entry: ClientPayment }) {
  const code = codeOf(entry);
  return code === null ? null : (
    <span className={styles.closedLine}>
      <WholeWords text={code} />
    </span>
  );
}

/** What they have paid, less what was refunded, in paise. */
export const paidToDate = (payments: readonly ClientPayment[]): number =>
  payments.reduce((sum, each) => sum + (each.kind === "payment" ? each.amount : -each.amount), 0);

function PaymentTable({ payments }: { payments: readonly ClientPayment[] }) {
  if (payments.length === 0) return <EmptyState look="panel" line={copy.none} />;
  return (
    <Table className={styles.table}>
      <thead>
        <tr>
          {(["date", "what", "method", "amount", "state"] as const).map((column) => (
            <th key={column} scope="col" className={column === "amount" ? styles.figureCell : undefined}>
              {copy.columns[column]}
            </th>
          ))}
          <th scope="col">
            <VisuallyHidden>{copy.refundColumn}</VisuallyHidden>
          </th>
        </tr>
      </thead>
      <tbody>
        {payments.map((entry) => (
          <tr key={entry.id}>
            <td>{plainDate(entry.date)}</td>
            <td>
              {whatOf(entry)}
              <CodeLine entry={entry} />
            </td>
            <td>
              <MethodCell entry={entry} />
            </td>
            <td className={styles.figureCell}>{rupees(entry.amount)}</td>
            <td className={styles.quietCell}>
              <StateCell entry={entry} />
            </td>
            <td className={ACTIONS}>{entry.kind === "payment" && <RefundPayment entry={entry} />}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row" colSpan={3}>
            {clients.glance.paid}
          </th>
          <td className={styles.figureCell}>{rupees(paidToDate(payments))}</td>
          <td />
          <td />
        </tr>
      </tfoot>
    </Table>
  );
}

/** "Natural hair system, visit of 25 Sep 2027". */
const linkWhatOf = (link: ClientPaymentLink): string =>
  linkCopy.what(link.product, link.visit_date === null ? null : plainDate(link.visit_date));

/** An open link's address, to read out to the client or send them again. */
function CopyLink({ url, what }: { url: string; what: string }) {
  const [copied, setCopied] = useState(false);
  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // The address stays on the row to be selected by hand.
      setCopied(false);
    }
  };
  return (
    <span className={styles.linkLine}>
      <span className={styles.linkUrl}>{url}</span>
      <Button icon={ACTION_ICONS.copy} variant="outline" size="small" onClick={() => void copyUrl()}>
        {copied ? linkCopy.copied : linkCopy.copy}
        <VisuallyHidden>{` · ${what}`}</VisuallyHidden>
      </Button>
    </span>
  );
}

function LinkTable({ links }: { links: readonly ClientPaymentLink[] }) {
  if (links.length === 0) return <EmptyState look="panel" line={linkCopy.none} />;
  return (
    <Table className={classes(styles.table, styles.links)}>
      <thead>
        <tr>
          {(["sent", "for", "amount", "state"] as const).map((column) => (
            <th key={column} scope="col" className={column === "amount" ? styles.figureCell : undefined}>
              {linkCopy.columns[column]}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {links.map((link) => (
          <tr key={link.id}>
            <td>{link.sent_at === null ? linkCopy.unsent : longDate(link.sent_at)}</td>
            <td>{linkWhatOf(link)}</td>
            <td className={styles.figureCell}>{rupees(link.amount)}</td>
            <td className={styles.quietCell}>
              <LinkStateCell link={link} />
              {link.state === "open" && link.short_url !== null && (
                <CopyLink url={link.short_url} what={linkWhatOf(link)} />
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

function invoiceStateOf(invoice: ClientInvoice): string {
  if (invoice.issued_at !== null) return invoiceCopy.sentOn(longDate(invoice.issued_at));
  return invoiceCopy.states[invoice.state];
}

function InvoiceTable({ invoices }: { invoices: readonly ClientInvoice[] }) {
  if (invoices.length === 0) return <EmptyState look="panel" line={invoiceCopy.none} />;
  return (
    <Table className={styles.table}>
      <thead>
        <tr>
          {invoiceCopy.columns.map((column) => (
            <th key={column} scope="col">
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {invoices.map((invoice) => (
          <tr key={invoice.visit_id}>
            <td>{copy.visit(clients.visits.types[invoice.type], plainDate(invoice.date))}</td>
            <td className={styles.quietCell}>{invoiceStateOf(invoice)}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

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
      <div className={styles.addressRow}>
        <dt className={styles.metaKey}>{creditCopy.left}</dt>
        <dd className={styles.addressValue}>
          {credits === null ? creditCopy.none : creditCopy.visits(credits.visits)}
        </dd>
      </div>
      {expiry !== null && (
        <div className={styles.addressRow}>
          <dt className={styles.metaKey}>{creditCopy.useBy}</dt>
          <dd className={styles.addressValue}>{longDate(expiry)}</dd>
        </div>
      )}
      {credits !== null && credits.from.length > 0 && (
        <div className={styles.addressRow}>
          <dt className={styles.metaKey}>{creditCopy.from}</dt>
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
          <DrawerButton icon={ACTION_ICONS.handCoins} label={creditCopy.adjust} title={creditCopy.title}>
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
      onSubmit={(event) => {
        event.preventDefault();
        if (visits !== null && reason !== "") void send({ visits, reason });
      }}
    >
      <Field label={creditCopy.change}>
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
      <ChoiceGroup className={styles.reasons} legend={creditCopy.reason} disabled={sending} ruled>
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
      <FormActions>
        <SubmitButton disabled={sending || visits === null || reason === ""}>
          {sending ? creditCopy.saving : creditCopy.save}
        </SubmitButton>
      </FormActions>
      {adjusting.step === "failed" && (
        <Refusal className={styles.error} said={creditRefusal(adjusting.code, credits?.visits ?? 0)} />
      )}
    </form>
  );
}

export function Payments({
  clientId,
  payments,
  links,
  invoices,
  credits,
  onCredits,
}: {
  clientId: string;
  payments: readonly ClientPayment[];
  links: readonly ClientPaymentLink[];
  invoices: readonly ClientInvoice[];
  credits: Credits;
  onCredits: (credits: Credits) => void;
}) {
  return (
    <div className={styles.visits}>
      <MoneyRecords payments={payments} links={links} invoices={invoices} />
      <CreditSection clientId={clientId} credits={credits} onCredits={onCredits} />
    </div>
  );
}

/** What the client paid and had back, with what that comes to; the payment links they were sent, and each finished
 * visit's invoice, where there are any. */
export function MoneyRecords({
  payments,
  links,
  invoices,
}: {
  payments: readonly ClientPayment[];
  links: readonly ClientPaymentLink[];
  invoices: readonly ClientInvoice[];
}) {
  return (
    <>
      <Panel titleId="client-payments" title={copy.title}>
        <PaymentTable payments={payments} />
      </Panel>
      {links.length > 0 && (
        <Panel titleId="client-links" title={linkCopy.title}>
          <LinkTable links={links} />
        </Panel>
      )}
      {invoices.length > 0 && (
        <Panel titleId="client-invoices" title={invoiceCopy.title}>
          <InvoiceTable invoices={invoices} />
        </Panel>
      )}
    </>
  );
}
