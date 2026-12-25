// A kind whose calls may not go as a wish not to be called would not be heard on them, or nobody can say
// (src/domain/calls/hearing-stops.ts): it holds up no other kind's calls, and its own go again once the wish would be.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { agentStandings } from "../../../src/domain/calls/agent-standing.ts";
import { aKind, bringTo, KIND, OTHER_KIND, type World } from "./agent-table.ts";
import { approve } from "./made-up-agents.ts";
import { after } from "./someone-to-call.ts";

describe("a kind whose agent would not hear a wish not to be called", () => {
  let made: World;
  const stateOf = (call: string) =>
    env.DB.prepare("SELECT state, tries FROM calls WHERE id = ?1").bind(call).first<{ state: string; tries: number }>();
  const standing = async () => (await agentStandings(env.DB, made.world.keeper)).get(KIND);
  const takeOut = () => {
    made.agent().categories = made.agent().categories.filter(({ name }) => name !== "result");
  };

  beforeEach(async () => {
    made = await aKind();
    await bringTo("in step", made);
  });

  describe("with ten of its calls due before one of another kind", () => {
    let call: string;
    beforeEach(async () => {
      await approve(OTHER_KIND, { brief: "Second words." }, after(-9));
      await made.keep();
      for (let nth = 0; nth < 10; nth += 1) await made.callDue(KIND, after(-60));
      ({ call } = await made.callDue(OTHER_KIND, after(-30)));
    });

    it.each<readonly [string, () => void]>([
      [
        "whose provider does not say",
        () => {
          const path = `/agent/${made.agent().id}/extraction-categories`;
          made.world.fails = (_method, asked) => (asked === path ? "down" : null);
        },
      ],
      ["who took that question out", takeOut],
    ])("has the other's placed at once: one %s", async (_what, does) => {
      does();
      await made.minute(0);
      expect(await stateOf(call)).toEqual({ state: "placed", tries: 1 });
      expect(await stateOf("call-001")).toEqual({ state: "due", tries: 0 });
    });
  });

  it("asks of every kind side by side, so that one slow to answer costs a minute its own time alone", async () => {
    await approve(OTHER_KIND, { brief: "Second words." }, after(-9));
    await made.keep();
    await made.callDue(KIND);
    await made.callDue(OTHER_KIND);
    let [open, most] = [0, 0];
    made.hooks.slow = async (path) => {
      if (!path.endsWith("/extraction-categories")) return;
      most = Math.max(most, (open += 1));
      await new Promise((resolve) => setTimeout(resolve, 5));
      open -= 1;
    };
    await made.minute(0);
    expect(most).toBe(2);
  });

  it("says its calls wait, and lets them go once the question is back, whoever put it there", async () => {
    const theirs = made.agent().categories;
    takeOut();
    const { call } = await made.callDue();
    await made.minute(0);
    expect([await stateOf(call), await standing()]).toMatchObject([
      { state: "due", tries: 0 },
      { state: "getting_ready", waits: true },
    ]);
    made.agent().categories = theirs;
    await made.minute(1);
    expect([await stateOf(call), await standing()]).toMatchObject([
      { state: "placed", tries: 1 },
      { state: "up_to_date", waits: false },
    ]);
  });

  it("is not said to wait once the daily look has put the question back", async () => {
    takeOut();
    await made.callDue();
    await made.minute(0);
    expect(await made.look()).toMatchObject({ found: [{ found: "edited" }], left: null });
    expect(await standing()).toMatchObject({ state: "up_to_date", waits: false });
  });

  it("still waits where the provider would not have the question put back", async () => {
    takeOut();
    await made.callDue();
    await made.minute(0);
    made.world.fails = (method, path) => (method === "POST" && path === "/dispositions/" ? "refused" : null);
    expect((await made.look()).found).toContainEqual({ kind: KIND, found: "refused" });
    expect(await standing()).toMatchObject({ waits: true });
  });
});
