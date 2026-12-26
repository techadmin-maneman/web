// "Never call me again", said on a call, is kept whatever became of the call's kind while it rang
// (docs/decisions/0461-what-a-call-is-told.md). Everyone here is made up.

import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { aCallOfAKind, KIND, kindSays } from "./a-kind-to-call-by.ts";
import { FLOW, PERSON, run } from "./someone-to-call.ts";

const OPENINGS = { opening_en: "Hello, this is Asha.", opening_hi: "नमस्ते, मैं आशा।" };
const NOES = "SELECT COUNT(*) AS n FROM consents WHERE person_id = ?1 AND granted = 0 AND purpose LIKE 'whatsapp%'";
const redefine = (definition: unknown) =>
  run("UPDATE flow_versions SET definition = ?1 WHERE flow_id = 'credits'", JSON.stringify(definition));

it.each<[string, () => Promise<unknown>]>([
  ["is as it was", () => Promise.resolve()],
  [
    "asks something else",
    () => kindSays({ ...OPENINGS, finds: [{ key: "bald", name: "Has a patch", type: "yes_no" }] }),
  ],
  ["is retired", () => run("UPDATE call_kinds SET retired_by = 'x', retired_at = '2026-10-10' WHERE id = ?1", KIND)],
  ["has no agent any more", () => run("DELETE FROM call_agents WHERE kind_id = ?1", KIND)],
  ["is the call's no more", () => redefine(FLOW)],
  ["is in a flow switched off", () => run("UPDATE flows SET is_on = 0 WHERE id = 'credits'")],
])("stops our calls and messages where the kind %s", async (_state, meanwhile) => {
  const line = await aCallOfAKind({ ...OPENINGS, told: ["first_name"] }, { tries: 3 });
  await line.minute(0);
  await meanwhile();
  line.ends({ result: "asked_not_to_be_called", saidName: "Kabir" });
  await line.minute(3);
  expect(await env.DB.prepare("SELECT source FROM call_stops").first("source")).toBe("on_call");
  expect(await env.DB.prepare(NOES).bind(PERSON).first("n")).toBe(2);
  await line.minute(24 * 60);
  expect(line.asked).toHaveLength(1);
});
