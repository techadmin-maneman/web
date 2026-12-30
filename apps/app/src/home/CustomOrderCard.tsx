// A hair system made to the client's profile, on Home as it comes to them (docs/decisions/0177-custom-orders-in-the-
// app.md): waiting on payment with the link to pay, paid, being made by the day promised, or arrived. Read by itself,
// so Home never waits on it. Where it cannot be read and one waits on payment, one line and Try again stand in its
// place.

import type { Ref } from "react";
import { rupees } from "@maneman/web-kit/money";
import { plainDay } from "@maneman/web-kit/plain-date";
import { api, type CustomOrder } from "../api.ts";
import { home } from "../content.ts";
import { HoldsPlace } from "./HoldsPlace.tsx";
import { PayLink } from "./PayLink.tsx";
import { ReadFailed } from "./ReadFailed.tsx";
import { typeLook } from "@maneman/ui/type";
import styles from "./home.module.css";
import { usePayableRead } from "./payable-read.ts";

const copy = home.customOrder;

type Order = CustomOrder;

function Line({
  order,
  fitBooked,
  pay,
}: {
  order: Order;
  fitBooked: boolean;
  pay: Ref<HTMLAnchorElement> | undefined;
}) {
  switch (order.status) {
    case "awaiting_payment":
      return (
        <>
          <p className={typeLook("body")}>{copy.awaitingPayment}</p>
          {order.pay_url !== null && (
            <PayLink ref={pay} className={styles.promptLink} href={order.pay_url}>
              {copy.pay(rupees(order.amount))}
            </PayLink>
          )}
        </>
      );
    case "paid":
      return <p className={typeLook("body")}>{copy.paid}</p>;
    case "ordered":
      return (
        <p className={typeLook("body")}>
          {copy.ordered(order.promised_on === null ? null : plainDay(order.promised_on))}
        </p>
      );
    case "arrived":
      return <p className={typeLook("body")}>{fitBooked ? copy.arrived : `${copy.arrived} ${copy.toBook}`}</p>;
  }
}

/** `fitBooked`: the visit it is fitted at is booked, so we are not to message them to book it. `toPay`: one waits on payment. */
export function CustomOrderCard({
  fitBooked,
  toPay,
  offline,
}: {
  readonly fitBooked: boolean;
  readonly toPay: boolean;
  readonly offline: boolean;
}) {
  const { loaded, failed, pay } = usePayableRead(api.customOrders);
  const orders = loaded.state === "loaded" ? loaded.value.orders : [];
  if (orders.length === 0) {
    if (!toPay) return null;
    if (failed === null) return <HoldsPlace className={styles.prompt} empty={loaded.state === "loaded"} />;
    return <ReadFailed line={copy.failed} offline={offline} {...failed} />;
  }
  const firstToPay = orders.find((order) => order.pay_url !== null);
  return (
    <>
      {orders.map((order) => (
        <div className={styles.prompt} key={order.number}>
          <Line order={order} fitBooked={fitBooked} pay={order === firstToPay ? pay : undefined} />
        </div>
      ))}
    </>
  );
}
