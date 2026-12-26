// The AI calls a team reviews, over the console's API (src/routes/ops/call-reviews.ts).

import type { components } from "../api-schema.ts";
import { client } from "../api.ts";

type Schemas = components["schemas"];
export type CallList = Schemas["CallsToReview"];
export type CallListed = CallList["calls"][number];
export type CallTab = "waiting" | "reviewed";
export type Call = Schemas["ReviewedCall"];
export type Line = Call["lines"][number];
export type LineAnswer = Line["answer"];
export type LastSaid = NonNullable<Call["last"]>;
export type Verdict = Schemas["CallReview"]["verdict"];

export const callsApi = {
  calls: (tab: CallTab, city: string | null) =>
    client.get("/api/calls", { query: { tab, ...(city === null ? {} : { city }) } }),
  call: (call: string) => client.get("/api/calls/{call}", { path: { call } }),
  /** `over` is how many reviews of it the page has read, so somebody else's is never passed over unseen. */
  review: (call: string, over: number, verdict: Verdict) =>
    client.post("/api/calls/{call}/review", { path: { call }, body: { over, verdict } }),
  note: (call: string, note: string) => client.post("/api/calls/{call}/note", { path: { call }, body: { note } }),
  keepCaller: (call: string, caller: Schemas["CallerKept"]) =>
    client.post("/api/calls/{call}/keep-caller", { path: { call }, body: caller }),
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
