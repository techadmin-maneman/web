// A word to the client in the phone's queue (apps/tech/src/store/outbox.ts): the last one pressed is the one that waits, sent
// with the visit's start as it was drawn. Every other step is kept once.

import "fake-indexeddb/auto";
import { afterEach, expect, it, vi } from "vitest";
import { wipe } from "../../../apps/tech/src/store/db.ts";
import { keepStartAtCheckIn } from "../../../apps/tech/src/store/jobs.ts";
import { events, queue, replay } from "../../../apps/tech/src/store/outbox.ts";
import { lastWent } from "../../../apps/tech/src/store/words.ts";
import { api } from "./tech-outbox-replay-fixtures.ts";

const DRAWN = "2030-09-20T10:30:00.000Z";
const word = (minutes: number) => ({ preset: "on_the_way", minutes }) as const;

afterEach(async () => {
  vi.unstubAllGlobals();
  await wipe();
});

it("keeps the last word pressed of a visit, and no other visit's in its place", async () => {
  await queue("update", "a", word(20), DRAWN);
  await queue("update", "b", word(10), DRAWN);
  const last = await queue("update", "a", word(45), DRAWN);
  expect(last.body).toEqual(word(45));
  expect((await events()).map(({ job_id, body }) => [job_id, body])).toEqual([
    ["b", word(10)],
    ["a", word(45)],
  ]);
});

it("keeps any other step once, as it was first pressed", async () => {
  const first = await queue("checklist", "a", { done: ["scalp"] });
  expect(await queue("checklist", "a", { done: [] })).toMatchObject({ id: first.id, body: { done: ["scalp"] } });
  expect(await events()).toHaveLength(1);
});

it("keeps the later word where the first is answered after it was pressed", async () => {
  await queue("update", "a", word(20), DRAWN);
  let calls = 0;
  let pressed: Promise<unknown> = Promise.resolve();
  api(() => {
    calls += 1;
    if (calls === 1) pressed = queue("update", "a", word(45), DRAWN);
    return calls === 1 ? { status: 200, json: { sent: true } } : "offline";
  });
  await replay();
  await pressed;
  expect((await events()).map(({ body }) => body)).toEqual([word(45)]);
});

it("sends a word with the start it was drawn at, not the one an early check-in left", async () => {
  await keepStartAtCheckIn("a", "2030-09-19T10:30:00.000Z");
  await queue("update", "a", word(20), DRAWN);
  const sent = api(() => ({ status: 200, json: { sent: true } }));
  await replay();
  expect(sent[0]?.startsAt).toBe(DRAWN);
});

it.each([
  ["sent the client", true, word(20)],
  ["did not", false, undefined],
])("notes a word as gone at the visit's start only where the API answers that it %s", async (_it, sent, went) => {
  await queue("update", "a", word(20), DRAWN);
  api(() => ({ status: 200, json: { sent } }));
  await replay();
  expect(lastWent("a", DRAWN)?.word).toEqual(went);
  expect(lastWent("b", DRAWN)).toBeUndefined();
});
