// The AI calls a team reviews, over the console's API (src/routes/ops/call-reviews.ts).

import type { components } from "../api-schema.ts";
import { client } from "../api.ts";

type Schemas = components["schemas"];
export type CallList = Schemas["CallsToReview"];
export type CallListed = CallList["calls"][number];
export type CallTab = "waiting" | "reviewed";

export const callsApi = {
  calls: (tab: CallTab, city: string | null) =>
    client.get("/api/calls", { query: { tab, ...(city === null ? {} : { city }) } }),
};

export type CallWeek = Schemas["CallWeek"];
export type KindInWeek = CallWeek["kinds"][number];
export const weeksApi = {
  week: (week: string | null, city: string | null) =>
    client.get("/api/call-weeks", {
      query: { ...(week === null ? {} : { week }), ...(city === null ? {} : { city }) },
    }),
};
