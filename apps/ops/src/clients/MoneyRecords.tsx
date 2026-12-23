// A client's money as records: what they paid and had back, with what that comes to; the payment links they were sent;
// and each finished visit's invoice. Their Payments tab draws them (./Payments.tsx), and an erased client's page
// (./Erase.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { RowButton } from "@maneman/ui/Button";
import { classes } from "@maneman/ui/classes";
import { EmptyState } from "@maneman/ui/EmptyState";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { NoValue } from "@maneman/ui/NoValue";
import { Panel } from "@maneman/ui/Panel";
import {
  ACTIONS,
  CellDetail,
  columnWidth,
  FIGURE,
  givesWay,
  Table,
  TableScroll,
  type ColumnWidth,
} from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd, TableTotal } from "@maneman/ui/TableTools";
import { Toast } from "@maneman/ui/Toast";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { WholeWords } from "@maneman/ui/WholeWords";
import { indiaDate, longDate } from "@maneman/web-kit/dates";
import { dotted } from "@maneman/web-kit/kept-whole";
import { rupees } from "@maneman/web-kit/money";
import { plainDate } from "@maneman/web-kit/plain-date";
import { useState, type ReactNode } from "react";
import type { ClientInvoice, ClientPayment, ClientPaymentLink } from "../api.ts";
import { clients } from "../content.ts";
import { ledger } from "../content/ledger.ts";
import styles from "./clients.module.css";
import form from "@maneman/ui/forms.module.css";
import { LinkStateCell, StateCell } from "./PaymentState.tsx";
import { RefundPayment } from "./RefundPayment.tsx";

const copy = clients.payments;
const linkCopy = clients.links;
/** The Payment links panel's heading, where the focus lands when the button that changed it goes. */
export const LINKS_TITLE_ID = "client-links";
const invoiceCopy = clients.invoices;

/** What a row was for: the visit it paid for, or the booking that is to be one, with its day; a late fee, or a refund. */
function whatOf(entry: ClientPayment): { readonly what: string; readonly day: string | null } {
  if (entry.kind === "refund") return { what: copy.refund, day: null };
  if (entry.purpose === "late_fee") return { what: copy.lateFee, day: null };
  if (entry.purpose === "advance") return { what: copy.advance, day: null };
  const paidFor = entry.visit ?? entry.booking;
  const type = paidFor?.type ?? null;
  if (paidFor === null || type === null) return { what: copy.unlinked, day: null };
  return { what: clients.visits.types[type], day: copy.visitDay(plainDate(paidFor.date)) };
}

/** The discount code a visit's payment was made with, and what it took off before GST; null for none. */
function codeOf(entry: ClientPayment): string | null {
  if (entry.kind === "refund" || entry.discount_code === null) return null;
  const { code, amount_off: off } = entry.discount_code;
  return clients.visits.code.applied(code, off === null ? null : rupees(off));
}

/** How it was paid, as Razorpay names it, "UPI" or "Card"; null for a refund, which goes back the way it came. */
const methodOf = (entry: ClientPayment): string | null =>
  entry.kind === "refund" || entry.method === null ? null : (ledger.methods[entry.method] ?? entry.method);

/** The payment's reference, and beneath it the bank's own for one made by UPI at the visit. */
function ReferenceCell({ entry }: { entry: ClientPayment }) {
  if (entry.kind === "refund") return <NoValue />;
  return (
    <>
      {entry.reference ?? <NoValue />}
      {entry.utr !== null && <CellDetail>{copy.utr(entry.utr)}</CellDetail>}
    </>
  );
}

/** What they have paid, less what was refunded, in paise. A refund that failed never left. */
export const paidToDate = (payments: readonly ClientPayment[]): number =>
  payments.reduce((sum, each) => {
    if (each.kind === "payment") return sum + each.amount;
    return each.status === "failed" ? sum : sum - each.amount;
  }, 0);

/** What it was for; as the table narrows, the visit's day goes beneath with how it was paid, so every row has two lines. */
function WhatLines({ entry }: { entry: ClientPayment }) {
  const { what, day } = whatOf(entry);
  const beneath = dotted(day, methodOf(entry));
  return (
    <>
      {/* In one span, which a phone's card keeps as one. */}
      <span>
        {what}
        {day !== null && <span className={givesWay(METHOD)}> {day}</span>}
      </span>
      {/* An advance's hair system, on a line of its own. */}
      {entry.kind === "payment" && entry.hair_system !== null && <CellDetail>{entry.hair_system}</CellDetail>}
      <CellDetail once={METHOD}>{beneath === "" ? <NoValue /> : beneath}</CellDetail>
    </>
  );
}

/** As the table narrows, how each was paid stands beneath what it was for, then its reference too. */
const METHOD = "second";
const REFERENCE = "third";

const PAYMENT_COLUMNS: readonly Column<ClientPayment>[] = [
  { label: copy.columns.date, width: "short", day: (entry) => entry.date },
  { label: copy.columns.reference, width: "amount", givesWay: REFERENCE },
  { label: copy.columns.what },
  { label: copy.columns.method, width: "count", givesWay: METHOD },
  {
    label: copy.columns.amount,
    figure: true,
    width: "short",
    total: (entries) => rupees(paidToDate(entries)),
  },
  { label: copy.columns.state, width: "short" },
];

function PaymentTable({ payments }: { payments: readonly ClientPayment[] }) {
  const view = useTableView(payments, PAYMENT_COLUMNS);
  if (payments.length === 0) return <EmptyState look="panel" line={copy.none} />;
  return (
    <>
      {payments.length > 1 && <Narrowing view={view} label={copy.narrow} />}
      <TableScroll labelledBy="client-payments">
        <Table>
          <thead>
            <tr>
              <SortHeads view={view} />
              <th scope="col" className={columnWidth("fit")}>
                <VisuallyHidden>{copy.refundColumn}</VisuallyHidden>
              </th>
            </tr>
          </thead>
          <tbody>
            {view.shown.map((entry) => {
              const method = methodOf(entry);
              const reference = entry.kind === "refund" ? null : entry.reference;
              const code = codeOf(entry);
              return (
                <tr key={entry.id}>
                  <td>{plainDate(entry.date)}</td>
                  <td className={givesWay(REFERENCE)}>
                    <ReferenceCell entry={entry} />
                  </td>
                  <td>
                    <WhatLines entry={entry} />
                    {code !== null && (
                      <CellDetail>
                        <WholeWords text={code} />
                      </CellDetail>
                    )}
                    <CellDetail once={REFERENCE}>{reference ?? <NoValue />}</CellDetail>
                    {entry.kind === "payment" && entry.utr !== null && (
                      <CellDetail once={REFERENCE}>{copy.utr(entry.utr)}</CellDetail>
                    )}
                  </td>
                  <td className={givesWay(METHOD)}>{method ?? <NoValue />}</td>
                  <td className={FIGURE}>{rupees(entry.amount)}</td>
                  <td>
                    <StateCell entry={entry} />
                  </td>
                  <td className={ACTIONS}>
                    {entry.kind === "payment" && (
                      <RefundPayment entry={entry} titleId="client-payments" inFull={entry.purpose === "advance"} />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          {/* The whole of it has a name of its own; what a period comes to is a total. */}
          <TableTotal view={view} after={1} label={view.narrowed ? undefined : clients.glance.paid} />
        </Table>
      </TableScroll>
      <TableEnd view={view} />
    </>
  );
}

/** "Natural hair patch, visit of 25 Sep 2027". */
const linkWhatOf = (link: ClientPaymentLink): string =>
  link.purpose === "advance"
    ? linkCopy.advance(link.product)
    : linkCopy.what(link.product, link.visit_date === null ? null : plainDate(link.visit_date));

const LINK_COLUMNS = ["sent", "reference", "for", "amount", "state"] as const;
const LINK_WIDTHS: Readonly<Partial<Record<(typeof LINK_COLUMNS)[number], ColumnWidth>>> = {
  sent: "short",
  reference: "amount",
  amount: "short",
  state: "short",
};

/** How the last copy went: the address the browser would not copy, or null where it did. */
interface Copied {
  readonly count: number;
  readonly refused: string | null;
}

function CopySaid({ refused }: { refused: string | null }) {
  if (refused === null) return <Toast>{linkCopy.copied}</Toast>;
  return (
    <InlineMessage tone="error" className={form.error}>
      {linkCopy.notCopied(refused)}
    </InlineMessage>
  );
}

function LinkTable({ links }: { links: readonly ClientPaymentLink[] }) {
  const [copied, setCopied] = useState<Copied | null>(null);
  const copyOf = async (url: string) => {
    const refused = await navigator.clipboard.writeText(url).then(
      () => null,
      () => url,
    );
    setCopied((last) => ({ count: (last?.count ?? 0) + 1, refused }));
  };
  if (links.length === 0) return <EmptyState look="panel" line={linkCopy.none} />;
  return (
    <>
      <TableScroll labelledBy={LINKS_TITLE_ID}>
        <Table>
          <thead>
            <tr>
              {LINK_COLUMNS.map((column) => (
                <th
                  key={column}
                  scope="col"
                  className={classes(
                    column === "amount" && FIGURE,
                    columnWidth(LINK_WIDTHS[column]),
                    column === "reference" && givesWay(REFERENCE),
                  )}
                >
                  {linkCopy.columns[column]}
                </th>
              ))}
              <th scope="col" className={columnWidth("fit")}>
                <VisuallyHidden>{linkCopy.copyColumn}</VisuallyHidden>
              </th>
            </tr>
          </thead>
          <tbody>
            {links.map((link) => {
              const url = link.state === "open" ? link.short_url : null;
              return (
                <tr key={link.id}>
                  <td>{link.sent_at === null ? linkCopy.unsent : plainDate(indiaDate(link.sent_at))}</td>
                  <td className={givesWay(REFERENCE)}>{link.reference ?? <NoValue />}</td>
                  <td>
                    {linkWhatOf(link)}
                    <CellDetail once={REFERENCE}>{link.reference ?? <NoValue />}</CellDetail>
                  </td>
                  <td className={FIGURE}>{rupees(link.amount)}</td>
                  <td>
                    <LinkStateCell link={link} />
                  </td>
                  <td className={ACTIONS}>
                    {url !== null && (
                      <RowButton
                        icon={ACTION_ICONS.copy}
                        aria-label={linkCopy.copyLabel(linkWhatOf(link))}
                        onClick={() => void copyOf(url)}
                      >
                        {linkCopy.copy}
                      </RowButton>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </TableScroll>
      {copied !== null && <CopySaid key={copied.count} refused={copied.refused} />}
    </>
  );
}

function invoiceStateOf(invoice: ClientInvoice): string {
  if (invoice.issued_at !== null) return invoiceCopy.sentOn(longDate(invoice.issued_at));
  return invoiceCopy.states[invoice.state];
}

function InvoiceTable({ invoices }: { invoices: readonly ClientInvoice[] }) {
  if (invoices.length === 0) return <EmptyState look="panel" line={invoiceCopy.none} />;
  return (
    <Table>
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

/** The payments always; the links where there are any, or a way to send one; the invoices where there are any. */
export function MoneyRecords({
  payments,
  links,
  invoices,
  linkActions,
}: {
  payments: readonly ClientPayment[];
  links: readonly ClientPaymentLink[];
  invoices: readonly ClientInvoice[];
  /** The Payment links panel's head button; the panel shows with none while there is one. */
  linkActions?: ReactNode;
}) {
  return (
    <>
      <Panel titleId="client-payments" title={copy.title}>
        <PaymentTable payments={payments} />
      </Panel>
      {(links.length > 0 || linkActions !== undefined) && (
        <Panel titleId={LINKS_TITLE_ID} title={linkCopy.title} actions={linkActions}>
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
