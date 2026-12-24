// A message's words, given, approved and discarded from its step's drawer (./MessageDrawer.tsx). Each call is answered
// with the message as it then stands, and names the words it was made from, so that one made from older ones is refused.

import type { components } from "../api-schema.ts";
import { client } from "../api.ts";

type Given = components["schemas"]["MessageWordsSet"];

export const messageWordsApi = {
  add: (message: components["schemas"]["OwnMessageAdd"]) => client.post("/api/flow-messages", { body: message }),
  own: () => client.get("/api/flow-messages"),
  set: (message: string, given: components["schemas"]["OwnMessageSet"]) =>
    client.patch("/api/flow-messages/{message}", { path: { message }, body: given }),
  words: (message: string) => client.get("/api/message-words/{message}", { path: { message } }),
  keep: (message: string, given: Given) =>
    client.patch("/api/message-words/{message}", { path: { message }, body: given }),
  approve: (message: string, revision: string) =>
    client.post("/api/message-words/{message}/approve", { path: { message }, body: { revision } }),
  discard: (message: string, revision: string) =>
    client.post("/api/message-words/{message}/give-up", { path: { message }, body: { revision } }),
  testers: () => client.get("/api/step-testers"),
  test: (message: string, given: components["schemas"]["MessageWordsTest"]) =>
    client.post("/api/message-words/{message}/test", { path: { message }, body: given }),
  goBack: (message: string, revision: string) =>
    client.post("/api/message-words/{message}/go-back", { path: { message }, body: { revision } }),
};
