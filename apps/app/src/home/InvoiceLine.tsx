// An invoice just issued, as a row on Home that opens it: beneath the prompt, or the only one.

import { CLIENT_ICONS } from "@maneman/brand/icons";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { plainDay } from "@maneman/web-kit/plain-date";
import { documentUrl, type Me } from "../api.ts";
import { home, payments, visits } from "../content.ts";
import { visitName } from "../lib/visit.ts";
import { useOpenDocument } from "../payments/index.ts";
import styles from "./home.module.css";

export function InvoiceLine({ invoice }: { invoice: NonNullable<Me["invoice"]> }) {
  const copy = home.prompt;
  const meta = copy.invoiceFor(visitName(invoice.type), plainDay(invoice.date));
  // It has been said to be ready, so one the API has not got yet is only one that did not open.
  const { open, refusal } = useOpenDocument(documentUrl(invoice.visit_id), payments.notOpened);
  return (
    <>
      <ListRows>
        <ListRow
          icon={CLIENT_ICONS.receipt}
          title={copy.invoiceReady}
          meta={meta}
          onClick={open}
          label={`${copy.invoiceReady}, ${meta}, ${visits.detail.invoice.newTab}`}
          chevron={false}
        />
      </ListRows>
      {refusal !== null && (
        <InlineMessage tone="error" className={styles.invoiceRefusal}>
          {refusal}
        </InlineMessage>
      )}
    </>
  );
}
