// The Partners panel's words, on Referrals (Growth; docs/decisions/0123-partner-referral-channels.md). The panel
// imports them itself, so they stay out of the console's first load.

import { changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { counted } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";

export const partners = {
  /** The commission refused, with the most a fit may earn. */
  commissionUpTo: (most: string) => keptWhole(`Enter whole rupees, up to ${most} a fit.`),
  title: "Partners",
  none: "No partners yet.",
  add: "Add a partner",
  find: "Find a partner",
  /** A phone's row, where the columns' names are not there to say what each figure is. */
  phone: {
    figures: (referred: number, fitted: number) => keptWhole(`${String(referred)} referred · ${String(fitted)} fitted`),
  },
  columns: {
    name: "Partner",
    link: "Link",
    friend: "Friend gets",
    discount: "Discount",
    commission: "Commission",
    opens: "Opens",
    referred: "Booked",
    fitted: "Fitted",
    earned: "Earned",
    owed: "Owed",
  },
  /** A row's name, read as what pressing it does. */
  open: (name: string) => keptWhole(`Open ${name}`),
  /** Its record's values, a line each. */
  rows: {
    name: "Partner",
    friendVisits: "Free service visits for the friend",
    validDays: "Days to use them",
    days: (days: number) => keptWhole(counted(days, "day", "days")),
    daysUnit: "days",
    commission: "Commission per fit",
    discountCode: "Discount code",
    link: "Link",
    status: "Status",
    active: "Active",
    none: "None",
  },
  /** "maneman.in/r/LSK7P2QX", as the partner's counter card prints it. */
  link: (host: string, code: string) => keptWhole(`${host}/r/${code}`),
  friendGets: (visits: number, days: number) =>
    keptWhole(visits === 0 ? "Nothing" : `${counted(visits, "visit", "visits")} · ${counted(days, "day", "days")}`),
  paused: "Paused",
  qr: "QR code",
  qrLabel: (name: string) => keptWhole(`Download the QR code for ${name}`),
  /** The file the QR code saves as: "maneman-LSK7P2QX.svg". */
  qrName: (code: string) => keptWhole(`maneman-${code}.svg`),
  pausing: {
    open: "Pause",
    label: (name: string) => keptWhole(`Pause ${name}`),
    warning: (name: string) => keptWhole(`Pause ${name}? Their link stops working.`),
    confirm: "Pause",
    sending: "Pausing…",
  },
  resume: "Resume",
  resumeLabel: (name: string) => keptWhole(`Resume ${name}`),
  form: {
    addTitle: "Add a partner",
    name: "Partner",
    friendVisits: "Free service visits for the friend",
    validDays: "Days to use them",
    commission: "Commission per fit, Rs.",
    discountCode: "Discount code (optional)",
    add: "Add",
  },
  added: "Partner added.",
  errors: {
    name: "Up to 60 letters or digits.",
    friend_visits: "Between 0 and 12.",
    valid_days: "Between 30 and 1,095 days.",
    commission: "Enter whole rupees.",
    discount_code: "Use a live code that covers a first fit.",
    taken: "A partner has that name.",
    not_found: changed("Not found."),
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
};
