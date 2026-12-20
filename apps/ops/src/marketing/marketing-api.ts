// The Marketing page's calls, made with the console's client (../api.ts): what each channel, campaign and ad cost and
// brought in the days chosen, and the people behind one of its counts (docs/decisions/0426-the-marketing-page.md).

import type { DayRange } from "@maneman/ui/calendar-days";
import type { Success } from "@maneman/web-kit/api";
import { client } from "../api.ts";
import type { paths } from "../api-schema.ts";

export type Marketing = Success<paths["/api/growth/marketing"]["get"]>;
type Leaf = Marketing["channels"][number]["rows"][number]["rows"][number];
type Raw = Leaf & { readonly rows?: readonly Raw[] };
/** A channel, campaign, link or ad, and what it is made of: nothing for an ad. */
export interface MarketingRow extends Leaf {
  readonly rows: readonly MarketingRow[];
}
export type Figures = Leaf["now"];
export type PeopleStep = paths["/api/growth/marketing/people"]["get"]["parameters"]["query"]["step"];
export type MarketingPerson = Success<paths["/api/growth/marketing/people"]["get"]>["people"][number];

/** An empty range is every day since we began. */
const daysOf = (range: DayRange) => (range.from === "" ? {} : { from: range.from, to: range.to });

/** The read's channels, every level one kind of row. */
export const treeOf = (rows: readonly Raw[]): MarketingRow[] =>
  rows.map((row) => ({ ...row, rows: treeOf(row.rows ?? []) }));

export const marketingApi = {
  read: (range: DayRange) => client.get("/api/growth/marketing", { query: daysOf(range) }),
  people: (range: DayRange, row: string, step: PeopleStep) =>
    client.get("/api/growth/marketing/people", { query: { ...daysOf(range), row, step } }),
};
