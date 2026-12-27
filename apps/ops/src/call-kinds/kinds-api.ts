// The kinds of call, over the console's API (src/routes/ops/call-kinds.ts).

import { urlOf } from "@maneman/web-kit/api";
import type { components } from "../api-schema.ts";
import { client } from "../api.ts";

type Schemas = components["schemas"];
export type KindList = Schemas["CallKindList"];
export type Kind = Schemas["CallKindAnswer"]["kind"];
export type KindListed = KindList["kinds"][number];
export type Shape = Schemas["CallKindShape"];
/** How its callers did on its newest words and on those calls go by. */
export type Tries = Schemas["CallKindTries"];
/** An item of the library, as a kind names what it uses. */
export type KindFile = Kind["files"][number];
/** The parts of a kind a change gives, each whole. */
export type KindGiven = Omit<Schemas["CallKindSet"], "revision">;

export const kindsApi = {
  kinds: () => client.get("/api/call-kinds"),
  kind: (kind: string) => client.get("/api/call-kinds/{kind}", { path: { kind } }),
  add: (given: Schemas["CallKindAdd"]) => client.post("/api/call-kinds", { body: given }),
  change: (kind: string, given: Schemas["CallKindSet"]) =>
    client.patch("/api/call-kinds/{kind}", { path: { kind }, body: given }),
  /** With one test call whole: the one named, however it stands, else the last that was scored. */
  tries: (kind: string, named?: string) =>
    client.get("/api/call-kinds/{kind}/tries", { path: { kind }, query: { try: named } }),
  ring: (kind: string, given: Schemas["CallKindTry"]) =>
    client.post("/api/call-kinds/{kind}/tries", { path: { kind }, body: given }),
  addCaller: (kind: string, given: Schemas["CallerKept"]) =>
    client.post("/api/call-kinds/{kind}/callers", { path: { kind }, body: given }),
  /** `tries` names each test call that counted as the draft was read. */
  approve: (kind: string, revision: string, tries: string[]) =>
    client.post("/api/call-kinds/{kind}/approve", { path: { kind }, body: { revision, tries } }),
  discard: (kind: string, revision: string) =>
    client.post("/api/call-kinds/{kind}/discard", { path: { kind }, body: { revision } }),
  goBack: (kind: string, revision: string, version: number) =>
    client.post("/api/call-kinds/{kind}/go-back", { path: { kind }, body: { revision, version } }),
  retire: (kind: string) => client.post("/api/call-kinds/{kind}/retire", { path: { kind } }),
  restore: (kind: string) => client.post("/api/call-kinds/{kind}/restore", { path: { kind } }),
  /** Has its agent sent to the call provider again, where it was refused. */
  tryAgain: (kind: string) => client.post("/api/call-kinds/{kind}/try-again", { path: { kind } }),
  /** Once a kind is seen as it stands, a change of it made again word for word is a new one. */
  letGo: (kind: string) => {
    client.letGo(urlOf("/api/call-kinds/{kind}", { kind }, undefined));
  },
};
