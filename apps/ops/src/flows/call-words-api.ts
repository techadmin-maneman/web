// A call's words, given, approved and discarded from its step's drawer, and a test of them on one of the team. Each
// change is answered with the call as it then stands, and names the words it was made from, so that one made from older
// ones is refused.

import type { components } from "../api-schema.ts";
import { client } from "../api.ts";

type Schemas = components["schemas"];
/** A call of a flow, by its step. */
export interface CallAt {
  readonly id: string;
  readonly step: string;
}

export const callWordsApi = {
  words: (at: CallAt) => client.get("/api/flows/{id}/calls/{step}/words", { path: at }),
  keep: (at: CallAt, given: Schemas["CallWordsSet"]) =>
    client.patch("/api/flows/{id}/calls/{step}/words", { path: at, body: given }),
  approve: (at: CallAt, revision: string) =>
    client.post("/api/flows/{id}/calls/{step}/words/approve", { path: at, body: { revision } }),
  discard: (at: CallAt, revision: string) =>
    client.post("/api/flows/{id}/calls/{step}/words/give-up", { path: at, body: { revision } }),
  goBack: (at: CallAt, given: Schemas["CallWordsGoBack"]) =>
    client.post("/api/flows/{id}/calls/{step}/words/go-back", { path: at, body: given }),
  test: (at: CallAt, given: Schemas["CallWordsTest"]) =>
    client.post("/api/flows/{id}/calls/{step}/test", { path: at, body: given }),
  readTest: (at: CallAt, call: string) =>
    client.get("/api/flows/{id}/calls/{step}/test/{call}", { path: { ...at, call } }),
};
