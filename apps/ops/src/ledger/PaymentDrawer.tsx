// One payment, read only, in the drawer its date opens, as Tasks' Done opens a task (../tasks/DoneTasks.tsx): the row's
// own values, and Books' words where it refused the payment.

import { DescriptionList } from "@maneman/ui/DescriptionList";
import { Drawer } from "@maneman/ui/Drawer";
import { dotted } from "@maneman/web-kit/kept-whole";
import { useId, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CLOSE } from "../content.ts";
import { ledger as copy } from "../content/ledger.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { BooksSaid } from "../lib/BooksBadge.tsx";
import { personPath } from "../route.ts";
import type { Ledger } from "./ledger-api.ts";

export function PaymentDrawer(props: {
  readonly payment: Ledger["payments"][number];
  /** The row's cells, as its table draws them. */
  readonly cells: readonly ReactNode[];
  readonly date: string;
  readonly onDismiss: () => void;
}) {
  const { payment, cells, date } = props;
  const { person, reference } = payment;
  const titleId = useId();
  const [, , client, what, method, amount, refunded, status, books] = copy.payments.columns;
  const [, , nobody, paidFor, paidBy, paid, given, stands] = cells;
  return createPortal(
    <Drawer
      titleId={titleId}
      title={person?.name ?? reference ?? date}
      sub={person === null ? date : dotted(date, reference)}
      close={CLOSE}
      onDismiss={props.onDismiss}
    >
      <DescriptionList
        layout="list"
        items={[
          {
            term: client,
            details: person === null ? nobody : <OpsLink to={personPath(person.id)}>{person.name}</OpsLink>,
          },
          { term: what, details: paidFor },
          { term: method, details: paidBy },
          { term: amount, details: paid },
          { term: refunded, details: given },
          { term: status, details: stands },
          { term: books, details: <BooksSaid books={payment.books} refused={payment.books_refused} /> },
        ]}
      />
    </Drawer>,
    document.body,
  );
}
