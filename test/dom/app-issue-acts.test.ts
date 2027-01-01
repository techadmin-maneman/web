// What is added to a report once it is filed (apps/app/src/issues/sent-once.ts): an update, a reopening or a photograph
// whose answer was lost is looked for in the log, so none is sent twice, and none is taken for another.

import { beforeEach, expect, it, vi } from "vitest";
import type { Issue } from "../../apps/app/src/api.ts";
import { addOnce } from "../../apps/app/src/issues/sent-once.ts";
import { rememberSignedIn } from "../../apps/app/src/lib/signed-out.ts";
import { somebodyIn } from "./app-somebody-in.ts";

const calls = vi.hoisted(() => ({ problems: vi.fn() }));
vi.mock("../../apps/app/src/api.ts", async (original) => {
  const real = await original<typeof import("../../apps/app/src/api.ts")>();
  return { ...real, api: { ...real.api, ...calls } };
});

const LOST = { ok: false, status: 0, code: "offline" } as const;
const REFUSED = { ok: false, status: 429, code: "rate_limited" } as const;
/** How a write goes, and whether the log can be read after it. */
type Way = "taken" | "kept" | "not kept" | "not read" | "refused";

let reports = 0;
let reference: string;
let words: string[];
let photos: number;
let readable: boolean;
const shownNow = () =>
  ({ reference, photos, state: "open", events: words.map((text) => ({ kind: "you", text })) }) as unknown as Issue;

beforeEach(somebodyIn);
beforeEach(() => {
  [reference, words, photos, readable] = [`MM-ISS-${String(++reports).padStart(4, "0")}`, ["It lifts"], 0, true];
  calls.problems.mockImplementation(() =>
    Promise.resolve(readable ? { ok: true, body: { issues: [shownNow()] } } : LOST),
  );
});

/** Sent once, by `way`; `shown` is the page's copy, which a read since may not have reached. */
async function add(added: string | Blob, way: Way, shown = shownNow()) {
  const send = vi.fn(() => {
    readable = way !== "not read";
    if (way === "refused") return Promise.resolve(REFUSED);
    if (way === "taken" || way === "kept") {
      if (typeof added === "string") words.push(added);
      else photos += 1;
    }
    return Promise.resolve(way === "taken" ? ({ ok: true } as const) : LOST);
  });
  const { came } = await addOnce({ shown, reference }, added, send);
  return [came, send.mock.calls.length];
}
const A = new Blob(["front"]);
const B = new Blob(["crown"]);

it.each([
  ["words", "Any news?"],
  ["a photograph", A],
])("%s: done where the log has it, and sent again only once it is known not to", async (_, added) => {
  expect(await add(added, "taken")).toEqual(["done", 1]);
  expect(await add(added, "kept")).toEqual(["done", 1]);
  expect(await add(added, "refused")).toEqual(["refused", 1]);
  expect(await add(added, "not kept")).toEqual(["refused", 1]);
  expect(await add(added, "not read")).toEqual(["unknown", 1]);
  // The log still not read: nothing is sent.
  expect(await add(added, "taken")).toEqual(["unknown", 0]);
  readable = true;
  expect(await add(added, "taken")).toEqual(["done", 1]);
});

it("one that landed after all is done as it is pressed again, and the same once more is another", async () => {
  expect(await add("Any news?", "not read")).toEqual(["unknown", 1]);
  [readable, words] = [true, [...words, "Any news?"]];
  expect(await add("Any news?", "taken")).toEqual(["done", 0]);
  expect(await add("Any news?", "taken")).toEqual(["done", 1]);
  expect(words.filter((each) => each === "Any news?")).toHaveLength(2);
});

it("a photograph is never taken for another sent between, nor for one the page has not read yet", async () => {
  expect(await add(A, "not kept")).toEqual(["refused", 1]);
  expect(await add(B, "taken")).toEqual(["done", 1]);
  expect(await add(A, "taken")).toEqual(["done", 1]);
  const old = { ...shownNow(), photos: 0 };
  expect(await add(B, "not kept", old)).toEqual(["refused", 1]);
});

it("nothing is sent, or said to be done, once somebody else is in", async () => {
  rememberSignedIn();
  expect(await add("Any news?", "taken")).toEqual(["left", 0]);
});
