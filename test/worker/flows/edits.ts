// A flow edited and published in a test as ops do both from the console (src/domain/flows/drafts.ts).

import { env } from "cloudflare:workers";
import { expect } from "vitest";
import { publishDraft, saveDraft } from "../../../src/domain/flows/drafts.ts";
import { markOf } from "../../../src/domain/flows/draft-state.ts";
import { createLogger } from "../../../src/log.ts";
import { FlowDefinition } from "../../../src/policy/flows.ts";
import { NOW } from "../basics.ts";

const newest = async (flow: string): Promise<string> =>
  (await env.DB.prepare("SELECT definition FROM flow_versions WHERE flow_id = ?1 ORDER BY version DESC LIMIT 1")
    .bind(flow)
    .first<string>("definition")) ?? "";

/** Publishes a flow's newest version with a change made to it, `at` a time. */
export async function opsPublish(
  flow: string,
  change: (flow: FlowDefinition) => FlowDefinition,
  at: Date = NOW,
): Promise<void> {
  const edit = { id: flow, actor: { kind: "staff", id: "ops@example.com" }, now: at, requestId: "test" } as const;
  const text = await newest(flow);
  const definition = change(FlowDefinition.parse(JSON.parse(text)));
  expect(await saveDraft(env.DB, { ...edit, based_on: await markOf(text), definition })).toEqual({ kind: "done" });
  const draft = { ...edit, based_on: await markOf(await newest(flow)) };
  expect(await publishDraft(env.DB, { ...draft, others: {}, callsOn: true }, createLogger())).toEqual({ kind: "done" });
}
