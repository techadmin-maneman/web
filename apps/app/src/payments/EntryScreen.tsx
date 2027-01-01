// One payment or refund: the amount, GST included, with its GST
// split beneath once GST applies, the facts, and its tax documents. A payment's
// are the visit's tax invoice, from Books, where one will come, and the
// receipt. A refund's is its voucher and its destination. A document not yet
// raised says so, in words that fit how long it has been, with
// "Ask us for it", which asks ops on WhatsApp until the app can tell the
// client itself. A refund past its working days says it is late.

import { DocumentButton } from "@maneman/ui/DocumentLink";
import { OpenDocument } from "./OpenDocument.tsx";
import { CLIENT_ICONS } from "@maneman/brand/icons";
import { cardLook } from "@maneman/ui/Card";
import { useLoad } from "@maneman/ui/useLoad";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { fullDate, indiaDate } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import { useCallback, useState } from "react";
import { api, documentUrl, receiptUrl, type EntryDetail } from "../api.ts";
import { includingGst, messages, payments, titles } from "../content.ts";
import { Shell } from "../frame/Shell.tsx";
import { apiNow } from "@maneman/web-kit/clock";
import { priceFigures } from "../lib/money.ts";
import { whatsappWith } from "../lib/whatsapp.ts";
import { WhatsAppButton } from "../lib/WhatsAppButton.tsx";
import { Loading } from "@maneman/ui/States";
import { NotFound } from "../frame/NotFound.tsx";
import { PageFailed } from "../frame/PageFailed.tsx";
import {
  chargeEvidence,
  documentsOf,
  entryAmount,
  entryNamed,
  entryStatus,
  entryTitle,
  entryWhat,
  methodName,
  missingInvoice,
  openRefundLine,
  refundIsLate,
} from "./entry.ts";
import { DescriptionList, Fact } from "@maneman/ui/DescriptionList";
import { typeLook } from "@maneman/ui/type";
import styles from "./entry-screen.module.css";

type Missing = "invoice" | "invoiceAfterVisit" | "invoiceLate" | "receipt";

function Document(props: { name: string; href: string | null; missing: Missing; entry: string }) {
  const [asked, setAsked] = useState(false);
  if (props.href !== null) {
    return (
      <OpenDocument url={props.href} notReady={payments.unavailable[props.missing]}>
        <span>{props.name}</span>
        <VisuallyHidden>{payments.newTab}</VisuallyHidden>
      </OpenDocument>
    );
  }
  return (
    <>
      <DocumentButton
        icon={CLIENT_ICONS.receipt}
        aria-expanded={asked}
        onClick={() => {
          setAsked(true);
        }}
      >
        <span>{props.name}</span>
      </DocumentButton>
      {asked && (
        <div className={styles.unavailable} role="status">
          <p className={typeLook("body")}>{payments.unavailable[props.missing]}</p>
          <WhatsAppButton className={styles.notify} href={whatsappWith(messages.document(props.name, props.entry))}>
            {payments.unavailable.notify}
          </WhatsAppButton>
        </div>
      )}
    </>
  );
}

type PaymentCode = NonNullable<Extract<EntryDetail, { kind: "payment" }>["discount_code"]>;

/** The code a payment was made with, and what it took off the price shown, GST included, where that is known. */
function discountOf(code: PaymentCode): string {
  return payments.discount.fact(code.code, code.took_off === null ? null : rupees(code.took_off));
}

/** A payment's documents: its visit's invoice, where one will come, and its receipt. */
function PaymentDocuments({ entry, today }: { entry: Extract<EntryDetail, { kind: "payment" }>; today: string }) {
  const named = entryNamed(entry);
  return documentsOf(entry).map((document) =>
    document === "invoice" ? (
      <Document
        key={document}
        name={payments.invoice}
        href={entry.documents.invoice === null ? null : documentUrl(entry.documents.invoice)}
        missing={missingInvoice(entry, today)}
        entry={named}
      />
    ) : (
      <Document
        key={document}
        name={payments.receipt}
        href={entry.documents.receipt === null ? null : receiptUrl(entry.documents.receipt)}
        missing="receipt"
        entry={named}
      />
    ),
  );
}

function Detail({ entry }: { entry: EntryDetail }) {
  const rows = payments.rows;
  const method = methodName(entry.kind === "refund" ? entry.destination : entry.method, "long");
  const today = indiaDate(new Date(apiNow()).toISOString());
  const late = refundIsLate(entry, today);
  const { split } = priceFigures(entry);
  return (
    <div className={styles.page}>
      <div className={cardLook("paper", styles.detail)} data-ground="card">
        <p className={typeLook("display", styles.bigAmount)}>{entryAmount(entry)}</p>
        {entry.kind === "payment" && split !== null && (
          <p className={typeLook("secondary", styles.including)}>{includingGst}</p>
        )}
        {split !== null && <p className={typeLook("secondary", styles.including)}>{split}</p>}
        <DescriptionList className={styles.facts}>
          <Fact term={rows.date} details={fullDate(entry.date)} />
          {entry.kind === "refund" && <Fact term={rows.for} details={entryWhat(entry)} />}
          {method !== null && <Fact term={entry.kind === "refund" ? rows.destination : rows.method} details={method} />}
          <Fact term={rows.status} details={late ? payments.lateRefund : entryStatus(entry, true)} />
          {entry.kind === "payment" &&
            entry.open_refunds.map((refund) => (
              <Fact key={refund.id} term={payments.refund} details={openRefundLine(refund, today)} />
            ))}
          {entry.kind === "payment" && entry.charge !== null && (
            <Fact term={payments.charge[entry.charge.change]} details={chargeEvidence(entry.charge)} />
          )}
          {entry.kind === "payment" && entry.no_show !== null && (
            <Fact
              term={payments.noShow.label}
              details={payments.noShow.fact(
                entry.no_show.waited_minutes,
                payments.noShow.decision[entry.no_show.decision],
              )}
            />
          )}
          {entry.kind === "payment" && entry.discount_code !== null && (
            <Fact term={payments.discount.label} details={discountOf(entry.discount_code)} />
          )}
          {entry.kind === "payment" && entry.reference !== null && (
            <Fact term={rows.reference} details={entry.reference} />
          )}
        </DescriptionList>
        {late && (
          <WhatsAppButton
            className={styles.notify}
            href={whatsappWith(messages.lateRefund(entryWhat(entry), fullDate(entry.date)))}
          >
            {payments.message}
          </WhatsAppButton>
        )}
      </div>
      {entry.kind === "payment" && (
        <section className={cardLook("paper", styles.documents)} aria-labelledby="documents" data-ground="card">
          <h2 className={typeLook("card", styles.title)} id="documents">
            {payments.documents}
          </h2>
          <PaymentDocuments entry={entry} today={today} />
        </section>
      )}
    </div>
  );
}

export function EntryScreen({ id }: { id: string }) {
  const [loaded, retry] = useLoad(useCallback(() => api.entry(id), [id]));
  const title = loaded.state === "loaded" ? entryTitle(loaded.value) : titles.entry;
  return (
    <Shell header={{ kind: "back", title, to: "/profile/payments" }} tab={null} ground="page">
      {loaded.state === "loading" && <Loading />}
      {loaded.state === "failed" && loaded.notFound && (
        <NotFound message={payments.notFound} back={payments.back} to="/profile/payments" />
      )}
      {loaded.state === "failed" && !loaded.notFound && <PageFailed onRetry={retry} />}
      {loaded.state === "loaded" && <Detail entry={loaded.value} />}
    </Shell>
  );
}
