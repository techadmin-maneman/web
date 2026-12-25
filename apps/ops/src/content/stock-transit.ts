// Receiving a transfer on its way, or sending it back, from Stock's "To send"
// (docs/decisions/0158-transfers-in-transit.md).

import { changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { keptWhole } from "@maneman/web-kit/kept-whole";

export const stockTransit = {
  receive: "Receive",
  receiveLabel: (what: string, to: string) => keptWhole(`Receive ${what} at ${to}`),
  /** Beneath the drawer's title: where it was sent from. */
  sentFrom: (from: string) => keptWhole(`From ${from}`),
  sendBack: "Send back",
  sendBackLabel: (what: string, from: string) => keptWhole(`Send ${what} back to ${from}`),
  arrived: "Arrived",
  note: "Note (optional)",
  confirm: "Record",
  received: "Received.",
  sentBack: "Sent back.",
  short: (lost: string) => keptWhole(`${lost} lost on the way.`),
  errors: {
    received: "More arrived than was sent. Check the figure.",
    units: "A label scanned wasn’t on this transfer.",
    transfer_settled: changed("Already received or sent back."),
    not_found: changed("That transfer is gone."),
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
};
