// The Funnel page's period as a CSV (docs/decisions/0324-the-weekly-dashboard.md): a row a channel and one for the
// total, the money and the steps from lead to fitted together, amounts in whole rupees before GST; the two revenues
// only where the read sent them, to who sees money.

import { channelNamed } from "@rules/policy/channels.ts";
import { funnel } from "../content/funnel.ts";
import type { Acquisition } from "./funnel-api.ts";
import { tierWords } from "./ToFitted.tsx";

type Row = Acquisition["totals"];

const steps = funnel.toFitted;

/** Paise as whole rupees, a plain number a spreadsheet adds up. */
const rupeesOf = (paise: number): string => String(Math.round(paise / 100));

/** Paise over a count, as whole rupees; nothing where the count is none. */
const each = (paise: number, count: number): string => (count === 0 ? "" : rupeesOf(paise / count));

/** A part of its whole as a whole per cent, "62%"; nothing where the whole is none. */
const shareOf = (part: number, whole: number): string =>
  whole === 0 ? "" : `${String(Math.round((part / whole) * 100))}%`;

function cells(name: string, row: Row): string[] {
  const { steps: step } = row;
  return [
    name,
    rupeesOf(row.spend),
    String(row.leads),
    String(row.consults_booked),
    String(row.consults_done),
    String(step.fitted),
    each(row.spend, row.leads),
    each(row.spend, row.consults_done),
    shareOf(step.fitted, row.consults_done),
    String(step.leads_fitted),
    each(row.spend, step.leads_fitted),
    steps.counts(step.tiers.map((one) => ({ name: tierWords(one.tier), clients: one.clients }))),
    step.first_reply_minutes === null ? "" : String(step.first_reply_minutes),
    String(step.no_shows),
    shareOf(step.no_shows, row.consults_done + step.no_shows),
    steps.counts(step.lost.map((one) => ({ name: one.reason, clients: one.clients }))),
    String(row.first_fits),
    ...(row.first_fit_revenue === undefined ? [] : [rupeesOf(row.first_fit_revenue)]),
    ...(row.revenue === undefined ? [] : [rupeesOf(row.revenue)]),
  ];
}

/** The revenue columns, the last two, only where the read sent revenue. */
const REVENUE_COLUMNS = 2;

/** The header, a row a channel, and the total. */
export const funnelCsvRows = (figures: Acquisition): string[][] => [
  figures.money ? [...funnel.csv.columns] : funnel.csv.columns.slice(0, -REVENUE_COLUMNS),
  ...figures.rows.map((row) => cells(channelNamed(row.channel), row)),
  cells(funnel.channels.total, figures.totals),
];
