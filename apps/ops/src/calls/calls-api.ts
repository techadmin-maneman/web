// The AI calls a team reviews, over the console's API (src/routes/ops/call-reviews.ts).

import type { components } from "../api-schema.ts";
import { client } from "../api.ts";
import { calledOf } from "../lib/called.ts";

type Schemas = components["schemas"];
type CallList = Schemas["CallsToReview"];
export type CallListed = CallList["calls"][number];
export type CallTab = "waiting" | "reviewed";
export type Call = Schemas["ReviewedCall"];
export type Line = Call["lines"][number];
export type LineAnswer = Line["answer"];
export type LastSaid = NonNullable<Call["last"]>;
export type Verdict = Schemas["CallReview"]["verdict"];

/** What the person of a call is called: their name, else their number, as wherever the console names somebody. */
export const nameOf = ({ person, mobile }: Pick<CallListed, "person" | "mobile">): string => calledOf(person, mobile);

export const callsApi = {
  calls: (tab: CallTab, city: string | null) =>
    client.get("/api/calls", { query: { tab, ...(city === null ? {} : { city }) } }),
  call: (id: string) => client.get("/api/calls/{id}", { path: { id } }),
  /** `over` is how many reviews of it the page has read, so somebody else's is never passed over unseen. */
  review: (id: string, over: number, verdict: Verdict) =>
    client.post("/api/calls/{id}/review", { path: { id }, body: { over, verdict } }),
  note: (id: string, note: string) => client.post("/api/calls/{id}/note", { path: { id }, body: { note } }),
  keepCaller: (id: string, caller: Schemas["CallerKept"]) =>
    client.post("/api/calls/{id}/keep-caller", { path: { id }, body: caller }),
};

/** What the list of those waiting is kept under, for the list itself and for a call's place in it. */
export const waitingKey = (tab: CallTab, city: string | null): string => `calls ${tab} ${city ?? ""}`;

export type CallWeek = Schemas["CallWeek"];
export type KindInWeek = CallWeek["kinds"][number];
export type KindWeeks = Schemas["CallKindWeeks"];

const asking = (week: string | null, city: string | null) => ({
  ...(week === null ? {} : { week }),
  ...(city === null ? {} : { city }),
});
export const weeksApi = {
  week: (week: string | null, city: string | null) => client.get("/api/call-weeks", { query: asking(week, city) }),
  kind: (kind: string, week: string | null, city: string | null) =>
    client.get("/api/call-weeks/{kind}", { path: { kind }, query: asking(week, city) }),
};
