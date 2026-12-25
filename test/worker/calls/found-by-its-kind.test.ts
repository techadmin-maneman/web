// What a call found out, as the Timeline and the person's own data tell it: by the version of its kind it went on, which
// may ask what its flow's step has no copy of (docs/decisions/0461-what-a-call-is-told.md). Everyone here is made up.

import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { readPersonData } from "../../../src/domain/privacy/data-export.ts";
import { callLines } from "../../../src/domain/timeline/call-lines.ts";
import type { EndedCall } from "../../../src/providers/calling/index.ts";
import { aCallOfAKind, kindSays } from "./a-kind-to-call-by.ts";
import { PERSON, run } from "./someone-to-call.ts";

const OPENINGS = { opening_en: "Hello, this is Asha.", opening_hi: "नमस्ते, मैं आशा।" };
const FINDS = [
  { key: "bald", name: "Wears a patch", type: "yes_no" as const },
  { key: "holds", name: "What holds them back", type: "one_of" as const, options: ["Time", "Family"] },
];

/** Their call, of a kind that asks more than its step has a copy of, over with what they said. */
async function over(ended: Partial<EndedCall>) {
  const line = await aCallOfAKind({ ...OPENINGS, told: ["first_name"], finds: FINDS });
  await run("UPDATE people SET name = 'Karan Bhatia' WHERE id = ?1", PERSON);
  await line.minute(0);
  line.ends(ended);
  await line.minute(3);
}
const found = async () => (await callLines(env.DB, PERSON)).map((line) => ("found" in line ? line.found : null));
const theirs = async () => (await readPersonData(env.DB, env.BACKUPS, PERSON)).calls;

it("tells an answer its kind has and its step has no copy of", async () => {
  await over({ answers: { bald: true, holds: "Family" } });
  expect(await found()).toEqual([
    [
      { name: "Wears a patch", type: "yes_no", answer: true },
      { name: "What holds them back", type: "one_of", answer: "Family" },
    ],
  ]);
  expect(await theirs()).toMatchObject([{ answers: "Wears a patch: Yes\nWhat holds them back: Family" }]);
});

it("keeps to the version it went on once the kind asks something else", async () => {
  await over({ answers: { bald: false } });
  await kindSays({ ...OPENINGS, finds: [{ key: "bald", name: "Has a patch on", type: "yes_no" }] });
  expect(await found()).toEqual([
    [
      { name: "Wears a patch", type: "yes_no", answer: false },
      { name: "What holds them back", type: "one_of", answer: null },
    ],
  ]);
  expect(await theirs()).toMatchObject([{ answers: "Wears a patch: No" }]);
});

it("tells the name they gave where it is not the one we have, and of none where they gave none", async () => {
  await over({
    answers: {},
    saidName: "kabir",
    transcript: [
      { who: "assistant", said: "May I know your name?" },
      { who: "person", said: "My name is Kabir" },
    ],
  });
  expect((await found())[0]?.at(-1)).toEqual({ name: "First name", type: "words", answer: "Kabir" });
  expect(await theirs()).toMatchObject([{ answers: "First name: Kabir" }]);
  await run("UPDATE calls SET answers = NULL");
  expect((await found())[0]?.map(({ name }) => name)).toEqual(["Wears a patch", "What holds them back"]);
});
