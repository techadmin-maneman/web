// The kinds of call, over the console's API (src/routes/ops/call-kinds.ts).

import type { components } from "../api-schema.ts";
import { client } from "../api.ts";

type Schemas = components["schemas"];
export type KindList = Schemas["CallKindList"];
export type KindListed = KindList["kinds"][number];

export const kindsApi = {
  kinds: () => client.get("/api/call-kinds"),
  add: (given: Schemas["CallKindAdd"]) => client.post("/api/call-kinds", { body: given }),
};
