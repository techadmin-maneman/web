// Every state a kind's agent can stand in, by everything somebody can change, add or take away of it at the provider: what
// the daily look does, what a call then goes by, and that "never call me again" said on it always stops us
// (docs/decisions/0457-an-agent-for-each-kind-of-call.md).

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { agentStandings } from "../../../src/domain/calls/agent-standing.ts";
import { NEVER_OURS } from "../../../src/providers/calling/bolna-agents.ts";
import { STANDINGS, type Standing } from "../../fixtures/agent-standings.ts";
import { aKind, bringTo as bring, handsOn, KIND, type STEPS_REFUSED, type World } from "./agent-table.ts";
import { run } from "./someone-to-call.ts";

export const SAID = { approved: "Second words.", before: "First words.", none: null };
/** The words a call in a state is to be told; where nothing was approved since, the first are the approved. */
const wordsOf = (standing: Standing): string | null => {
  const { goesBy } = STANDINGS[standing];
  const isFirst = standing === "in step" || standing === "with a draft that waits";
  return isFirst ? SAID.before : SAID[goesBy];
};
/** A call at any moment: it waits, or a wish not to be called again said on it stops us. */
export const isHeardOrWaits = ({ words, isStopped }: Awaited<ReturnType<World["rings"]>>) =>
  isStopped === (words !== null);

/** By files, as one test worker can only have so many of the provider's answers open. */
export const TABLES = {
  inStep: ["in step", "with a draft that waits", "with the questions of the words before", "found missing by a call"],
  onItsWay: ["first being made", "on its way", "stopped before its words were saved", "half changed"],
  waiting: ["refused", "too long", "refused before any words were live"],
  again: ["refused again"],
} as const satisfies Readonly<Record<string, readonly Standing[]>>;

/** Those with no agent there for a hand to change (./agent-table-retired.test.ts). */
export const NOT_THERE: readonly Standing[] = ["too long before any words were live"];

/** Every state of one table, by every hand at the provider. */
export function heldInEach(states: readonly Standing[], refusedAt?: keyof typeof STEPS_REFUSED): void {
  describe(`held${refusedAt === undefined ? "" : `, refused ${refusedAt},`} whatever is done at the provider`, () => {
    let made: World;
    beforeEach(async () => {
      made = await aKind();
    });
    const bringTo = (state: Standing, world: World) => bring(state, world, refusedAt);
    const standing = async () => (await agentStandings(env.DB, made.world.keeper)).get(KIND);
    describe.each(states)("an agent %s", (state) => {
      const { isSynced, fault, waits, state: says } = STANDINGS[state];
      // "on its way" is the moment after an approval, before any run: nothing of it is at the provider yet.
      const reads = async () => {
        const now = await standing();
        return {
          state: now?.state,
          waits: now?.waits,
          isSynced: now?.synced !== null,
          fault: now?.fault?.why ?? null,
          again: now?.fault?.again ?? false,
        };
      };

      it("stands as the page has it, and its calls go by the words it says", async () => {
        await bringTo(state, made);
        expect(await reads()).toEqual({ state: says, waits, isSynced, fault, again: state === "refused again" });
        const call = await made.rings();
        expect(call).toEqual({ words: wordsOf(state), isStopped: wordsOf(state) !== null });
        // The same where the answer to placing it never came.
        for (const lost of ["lost", "error"] as const) expect(await made.rings(lost)).toEqual(call);
      });

      it("is as it was after any change by hand and a look, and every call is heard on the way", async () => {
        await bringTo(state, made);
        const wrong: string[] = [];
        // A version its calls no longer have is sent again by the look, whatever else was done.
        const goesBy = state === "found missing by a call" ? SAID.before : wordsOf(state);
        const asks = await made.asksNow();
        for (const { what, does, isBeside = false, isOfResults = false } of handsOn(made, NEVER_OURS, asks).others) {
          await bringTo(state, made);
          const before = made.carries(asks);
          does(made);
          // Of a setting or the words a wish is not heard by, whatever is done to them.
          if (isOfResults && !isHeardOrWaits(await made.rings())) wrong.push(`${what}: not heard before the look`);
          const { found, left } = await made.look();
          const isOld = (await env.DB.prepare("SELECT asks_old FROM call_agents").first("asks_old")) === 1;
          const isMissing = state === "found missing by a call" ? "gone" : null;
          const told = goesBy === null || (isBeside && isOld) ? isMissing : "edited";
          if (left !== null) wrong.push(`${what}: left ${left}`);
          if ((found[0]?.found ?? null) !== told) wrong.push(`${what}: found ${JSON.stringify(found)}`);
          const said = await made.saidNow();
          if (said !== goesBy) wrong.push(`${what}: a call then says ${String(said)}`);
          const call = isOfResults ? await made.rings() : null;
          if (call !== null && (call.words !== goesBy || !isHeardOrWaits(call)))
            wrong.push(`${what}: not heard after the look`);
          if (goesBy !== null && made.carries(asks) !== before) wrong.push(`${what}: is not as it was`);
        }
        expect(wrong).toEqual([]);
      }, 60_000);

      it("has every setting changed or added there seen, each by its name, and put back", async () => {
        await bringTo(state, made);
        const asks = await made.asksNow();
        const before = made.carries(asks);
        const { settings } = handsOn(made, NEVER_OURS, asks);
        for (const { does } of settings) does(made);
        const { found, left } = await made.look();
        const kept = await env.DB.prepare("SELECT edits FROM call_agent_edits").first<string>("edits");
        const parts = (JSON.parse(kept ?? "[]") as { part: string }[]).map(({ part }) => part);
        if (SAID[STANDINGS[state].goesBy] === null && state !== "found missing by a call") {
          expect([found, left, kept]).toEqual([[], null, null]);
          return;
        }
        expect([found, left]).toEqual([[{ kind: KIND, found: "edited" }], null]);
        expect(settings.map(({ what }) => what).filter((what) => !parts.includes(what))).toEqual([]);
        expect(made.carries(asks)).toBe(before);
        expect(await made.rings()).toEqual({ words: wordsOf(state) ?? SAID.before, isStopped: true });
      });

      it.each<readonly [string, (all: World) => void]>([
        ["deleted", ({ world, agent }) => void world.agents.delete(agent().id)],
        ["renamed", ({ agent }) => void (agent().name = "Somebody's own")],
        ["copied", ({ world, agent }) => void world.addAgent(agent().name, structuredClone(world.liveOf(agent())))],
        [
          "without the version its calls go by",
          ({ world, agent }) => {
            // Another is current, or it could not be read at all.
            const theirs = structuredClone(world.liveOf(agent()));
            theirs.agent_config.agent_welcome_message = "By hand";
            for (const version of agent().versions.keys()) agent().versions.delete(version);
            agent().versions.set("theirs", theirs);
            agent().current = "theirs";
          },
        ],
        ["with an address its calls are sent to", ({ agent }) => void (agent().webhook = "https://elsewhere.example")],
      ])("is right again by the next runs where it is %s", async (what, does) => {
        await bringTo(state, made);
        does(made);
        expect(isHeardOrWaits(await made.rings())).toBe(true);
        for (let day = 0; day < 2; day += 1) {
          expect((await made.look()).left).toBeNull();
          await run("UPDATE call_agents SET try_at = NULL");
          expect(isHeardOrWaits(await made.rings())).toBe(true);
          await made.keep();
        }
        // One gone while its newest words are too long can carry none: its calls wait until those are changed.
        const isGone = ["deleted", "renamed"].includes(what) && fault === "too_long";
        expect(made.ofKind().map(({ webhook }) => webhook)).toEqual(isGone ? [] : [null]);
        const call = await made.rings();
        expect(isHeardOrWaits(call)).toBe(true);
        expect([SAID.approved, SAID.before, null]).toContain(call.words);
        if (fault === null || fault === "unreachable") expect(await reads()).toMatchObject({ state: "up_to_date" });
      });

      it("has its calls wait, or heard, through a morning the provider could not be reached", async () => {
        await bringTo(state, made);
        const results = made.agent().categories.filter(({ name }) => name !== "result");
        made.agent().categories = results;
        made.world.fails = () => "down";
        expect((await made.look()).left).toBe("unreachable");
        expect(await made.rings()).toEqual({ words: null, isStopped: false });
        made.world.fails = () => null;
        expect(await made.rings()).toEqual({ words: null, isStopped: false });
        await made.look();
        expect(isHeardOrWaits(await made.rings())).toBe(true);
      });
    });
  });
}
