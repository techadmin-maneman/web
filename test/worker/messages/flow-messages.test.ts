// Which messages ops may give new words (docs/decisions/0442-new-wording-goes-to-whatsapp.md), over the flows as they are.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { isKnownTemplate } from "../../../src/config/message-templates.ts";
import { listFlows } from "../../../src/domain/flows/flows.ts";
import { flowMessages } from "../../../src/domain/messages/flow-messages.ts";
import { templateBefore } from "../../../src/domain/messages/template-rows.ts";
import { detailsOf } from "../../../src/domain/messages/template-samples.ts";
import { captureLogs, markDatabase, NOW } from "../basics.ts";
import { log } from "./visit-messages-fixtures.ts";

beforeEach(async () => {
  await markDatabase();
  captureLogs();
});

const messages = async () => flowMessages(await listFlows(env.DB, NOW, log));

/** A flow, whole or by its steps, with no lock on it, and a message it sends. */
async function anOpenOne() {
  for (const flow of await listFlows(env.DB, NOW, log)) {
    if (flow.locked || Object.keys(flow.step_locks ?? {}).length > 0) continue;
    const step = flow.in_force?.definition?.steps.find(({ kind }) => kind === "message");
    if (step?.kind === "message") return { flow: flow.id, step: step.id, message: step.template };
  }
  throw new Error("every flow is locked");
}

describe("the messages ops may give new words", () => {
  it("are those the flows send, and no other", async () => {
    const all: ReadonlyMap<string, object> = await messages();
    const { message, flow, step } = await anOpenOne();
    expect(all.get(message)).toEqual({ locked: false, aboutVisit: true, flow, step });
    expect(all.get("login_code_v1")).toMatchObject({ locked: true });
    expect(all.has("cohort_app_v1")).toBe(false);
  });

  it("have a name of its own and a sample in each language for every detail their words say", async () => {
    for (const message of [...(await messages()).keys()].filter(isKnownTemplate)) {
      const { en, hi } = (await templateBefore(env.DB, message)).forms;
      const details = detailsOf(message, [en, hi]);
      expect([message, new Set(details.map(({ name }) => name)).size]).toEqual([message, details.length]);
      expect([message, details.filter(({ name, en: said, hi: inHindi }) => !name || !said || !inHindi)]).toEqual([
        message,
        [],
      ]);
    }
  });

  it.each([
    ["their flow is locked whole", "UPDATE flows SET locked = 1 WHERE id = ?1"],
    ["their step is locked", "UPDATE flows SET step_locks = json_object(?2, 'all') WHERE id = ?1"],
    ["the locks cannot be read", "UPDATE flows SET step_locks = '[' WHERE id = ?1"],
  ])("are locked where %s", async (_what, lock) => {
    const { flow, step, message } = await anOpenOne();
    const statement = env.DB.prepare(lock);
    await (lock.includes("?2") ? statement.bind(flow, step) : statement.bind(flow)).run();
    const all: ReadonlyMap<string, { locked: boolean }> = await messages();
    expect(all.get(message)).toMatchObject({ locked: true });
  });

  it("are all locked while a locked flow's steps cannot be read", async () => {
    const flows = await listFlows(env.DB, NOW, log);
    const { message } = await anOpenOne();
    const unread = { id: "unread", locked: true, step_locks: {}, in_force: { definition: null }, draft: null };
    const read = (one: typeof unread): ReadonlyMap<string, { locked: boolean }> => flowMessages([...flows, one]);
    expect(read({ ...unread, locked: false }).get(message)).toMatchObject({ locked: false });
    expect(read(unread).get(message)).toMatchObject({ locked: true });
  });

  it("keep their words open where only the step's place is locked", async () => {
    const { flow, step, message } = await anOpenOne();
    await env.DB.prepare("UPDATE flows SET step_locks = json_object(?2, 'place') WHERE id = ?1").bind(flow, step).run();
    const all: ReadonlyMap<string, { locked: boolean }> = await messages();
    expect(all.get(message)).toMatchObject({ locked: false });
  });
});
