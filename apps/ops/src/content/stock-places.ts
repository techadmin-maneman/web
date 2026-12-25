// The Stock page's Places panel (docs/decisions/0155-the-stock-place-tree.md). No design draws it; every word here is
// ours. On hand reads the kinds of place from it too.

import { changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { keptWhole } from "@maneman/web-kit/kept-whole";

export const stockPlaces = {
  title: "Places",
  columns: ["Place", "Kind", "Area"],
  /** How many items a place holds any of, as the redesign's Places counts them. */
  itemsHeld: "Items held",
  kinds: { warehouse: "Warehouse", hub: "Hub", stockroom: "Stockroom", kit: "Technician kit" },
  closed: "Closed",
  /** A row's name, read as what pressing it does. */
  open: (name: string) => keptWhole(`Open ${name}`),
  add: {
    title: "Add a place",
    kind: "Kind",
    name: "Name",
    under: "Under",
    zone: "Zone",
    city: "City",
    add: "Add",
  },
  change: {
    name: "Name",
    under: "Under",
    open: "Open again",
    deliveryAddress: "Delivery address",
    notSet: "Not set",
    /** Taking away the address of a place an order is still to arrive at. */
    awaited: "An order is due here. Keep the address.",
  },
  closing: {
    open: "Close place",
    label: (name: string) => keptWhole(`Close ${name}`),
    warning: (name: string) => keptWhole(`Close ${name}? Nothing can be sent to it.`),
    confirm: "Close",
    sending: "Closing…",
    /** Closing a place an order is still to arrive at. */
    awaited: "An order is due here. Keep it open.",
    /** Closing a place a transfer is on its way to. */
    in_transit: "A transfer is still to arrive here. Keep it open until it does.",
  },
  errors: {
    name: "Another place has that name.",
    delivery_address: "Use 5 to 400 characters.",
    parent_id: "Choose an open place above it.",
    zone: "Choose a zone from the list.",
    city: "Choose a city from the list.",
    active: "Empty it and move the places under it first.",
    not_found: changed("That place is gone."),
    invalid_request: "Fill in Name and Under.",
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
};
