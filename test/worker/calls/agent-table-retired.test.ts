// The agent of a kind retired, whatever is done to it at the provider, and a kind with no agent there at all
// (./agent-table-rows.ts).

import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { agentStandings } from "../../../src/domain/calls/agent-standing.ts";
import { NEVER_OURS } from "../../../src/providers/calling/bolna-agents.ts";
import { NOT_THERE, SAID } from "./agent-table-rows.ts";
import { aKind, bringTo, handsOn, KIND } from "./agent-table.ts";
import { run } from "./someone-to-call.ts";

const retire = () => run("UPDATE call_kinds SET retired_at = ?1, retired_by = 'neha'", "2026-10-05T05:00:00.000Z");
const bringBack = () => run("UPDATE call_kinds SET retired_at = NULL, retired_by = NULL");
const WAITED = { words: null, isStopped: false };
const HEARD = { words: SAID.before, isStopped: true };

it("rings nobody once its kind is retired, and is put right all the same for when that comes back", async () => {
  const made = await aKind();
  await bringTo("in step", made);
  const asks = await made.asksNow();
  const before = made.carries(asks);
  const wrong: string[] = [];
  for (const { what, does } of handsOn(made, NEVER_OURS, asks).others) {
    await retire();
    does(made);
    if ((await made.rings()).words !== null) wrong.push(`${what}: rang`);
    const looked = await made.look();
    if (looked.found.length > 0 || looked.left !== null) wrong.push(`${what}: told of, ${JSON.stringify(looked)}`);
    if (made.carries(asks) !== before) wrong.push(`${what}: is not as it was`);
    await bringBack();
    if (JSON.stringify(await made.rings()) !== JSON.stringify(HEARD)) wrong.push(`${what}: not heard once back`);
  }
  expect(wrong).toEqual([]);
}, 60_000);

it("has the calls of a kind brought back before the next look wait for it", async () => {
  const made = await aKind();
  await bringTo("in step", made);
  await retire();
  made.agent().categories = [];
  expect(await made.rings()).toEqual(WAITED);
  await bringBack();
  expect(await made.rings()).toEqual(WAITED);
  expect((await made.look()).found).toMatchObject([{ found: "edited" }]);
  expect(await made.rings()).toEqual(HEARD);
});

it.each(NOT_THERE)("has no agent, and its calls wait, where it is %s", async (standing) => {
  const made = await aKind();
  await bringTo(standing, made);
  expect((await agentStandings(env.DB, made.world.keeper)).get(KIND)).toMatchObject({
    ...{ state: "not_updated", waits: true, synced: null },
    fault: { why: "too_long", too_long: { longest: { id: "too-long" } } },
  });
  expect(await made.rings()).toEqual(WAITED);
  expect(await made.look()).toEqual({ found: [], left: null });
  expect(made.ofKind()).toEqual([]);
});
