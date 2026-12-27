// Where a test call stands in its drawer (apps/ops/src/call-kinds/trying.ts): each answer, and a thousand runs of them in
// any order, against what is true of the phone.

import { expect, it } from "vitest";
import {
  afterPress,
  afterRead,
  gaveUp,
  TO_RING,
  type Trying,
  type TryRead,
} from "../../apps/ops/src/call-kinds/trying.ts";

const sending = (id: string): Trying => ({ at: "sending", id });
const ringing = (id: string, lost = 0): Trying => ({ at: "ringing", id, isPlaced: false, lost });
const read = (id: string, state: TryRead["state"]) => ({ latest: { id, state } as TryRead });
const cameOf = (now: Trying) => (now.at === "form" ? (now.came?.why ?? null) : now.at);

it.each([
  ["window_closed", undefined, "closed"],
  ["superseded", undefined, "changed"],
  ["invalid_request", ["brief"], "changed"],
  ["invalid_request", ["to"], "refused"],
  ["invalid_request", ["caller"], "refused"],
  ["in_progress", undefined, "refused"],
  ["unavailable", undefined, "refused"],
  ["offline", undefined, "ringing"],
  ["unconfirmed", undefined, "ringing"],
])("takes a press refused as %s, for %s, as %s", (code, fields, came) => {
  expect(cameOf(afterPress(sending("a"), { ok: false, code, fields }))).toBe(came);
});

it("looks for one whose press was not answered, and says it never went out where three reads find none", () => {
  let now = afterPress(sending("a"), { ok: false, code: "unconfirmed" });
  now = afterRead(afterRead(now, "a", { latest: null }), "a", { latest: null });
  expect(now).toEqual(ringing("a", 2));
  expect(cameOf(afterRead(now, "a", null))).toBe("ringing");
  expect(cameOf(afterRead(now, "a", { latest: null }))).toBe("not_placed");
});

/** A seeded run of numbers from 0 to 1, the same each time. */
function chance(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

it("never leaves one that may ring but for its own end, whatever comes and in whatever order", () => {
  const ENDS = ["scored", "not_scored", "nobody", "not_placed", "not_known"] as const;
  for (let seed = 1; seed <= 1000; seed += 1) {
    const next = chance(seed);
    const pick = <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)] as T;
    let now = TO_RING;
    let nth = 0;
    /** Every call pressed, by whether it is known to be over. */
    const over = new Map<string, boolean>();
    /** Whether we were last told that the one asked after rings. */
    let isPlaced = false;
    for (let step = 0; step < 30; step += 1) {
      const was = now;
      const own = was.at === "sending" || was.at === "ringing" ? was.id : null;
      const id = pick([own ?? "none", `t${String(Math.max(0, nth - 1))}`]);
      const turn = pick(["press", "answer", "lost", "reading", "failed", "ends", "late", "again"] as const);
      if (turn === "press" && was.at === "form") {
        now = sending(`t${String((nth += 1))}`);
        over.set(`t${String(nth)}`, false);
      }
      const open = pick(["placing", "calling"] as const);
      if (turn === "answer") now = afterPress(was, { ok: true, body: { state: open } });
      if (turn === "lost") now = afterPress(was, { ok: false, code: pick(["unconfirmed", "offline"]) });
      if (turn === "reading") now = afterRead(was, id, read(id, open));
      if (was.at === "sending") isPlaced = turn === "answer" && open === "calling";
      if (was.at === "ringing" && turn === "reading" && id === own) isPlaced = open === "calling";
      if (turn === "failed") now = afterRead(was, id, null);
      if (turn === "ends") {
        now = afterRead(was, id, read(id, pick(ENDS)));
        if (over.has(id)) over.set(id, true);
      }
      if (turn === "late") now = gaveUp(was, id);
      if (turn === "again" && was.at === "ended") now = TO_RING;
      const isLeft = own !== null && (now.at === "form" || now.at === "ended");
      if (isLeft && turn !== "late") expect([seed, step, over.get(own)]).toEqual([seed, step, true]);
      if (isLeft && turn === "late")
        expect([seed, step, cameOf(now)]).toEqual([seed, step, isPlaced ? "later" : "not_known"]);
      if (now.at === "ended" && was.at !== "ended") expect(now.tried.id).toBe(own);
    }
  }
});
