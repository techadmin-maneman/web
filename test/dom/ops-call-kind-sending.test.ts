// A change of a kind of call whose answer was lost (apps/ops/src/call-kinds/sending.ts): done once the kind read again has
// it, new when it is asked for again after that, and never said to have failed where nothing told. Every word is made up.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { kindsApi, type Kind } from "../../apps/ops/src/call-kinds/kinds-api.ts";
import { sendOver, type Sent } from "../../apps/ops/src/call-kinds/sending.ts";
import { newKind } from "../../src/policy/call-kinds.ts";
import { contractChecked, notTheApi } from "./contract-fetch.ts";

const did = { by: "asha@team.test", at: "2026-12-20T11:02:00.000Z" };
const REVISION = "11111111-1111-4111-8111-000000000001";
const MINE = "Ask one thing at a time.";
const START: Kind = {
  ...{ id: "demo_booking", name: "Demo booking", team: "growth", mine: true, retired: null, keeps: false },
  ...{ used_by: [], held_by: [], history: [], files: [], too_long: null, agent: null, revision: REVISION, draft: null },
  live: { version: 1, shape: newKind("growth"), set: did, approved: did },
};

/** The kind as the API has it, and the answers it gives again to a write sent under the same key. */
let kind: Kind;
let answers: Map<string | null, Kind>;
let isLost: boolean;
/** Whether the next read of the kind is lost too. */
let isDeaf: boolean;
const lost = () => Promise.reject(new TypeError("the answer was lost"));
beforeEach(() => {
  isDeaf = false;
  kind = START;
  answers = new Map();
  isLost = false;
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "GET") {
        if (!isDeaf) return Promise.resolve(Response.json({ kind }));
        isDeaf = false;
        return lost();
      }
      const key = new Headers(init?.headers).get("Idempotency-Key");
      const again = answers.get(key);
      if (again !== undefined) return Promise.resolve(Response.json({ kind: again }));
      const draft = { version: 2, shape: { ...newKind("growth"), brief: MINE }, set: did, approved: null };
      kind = url.endsWith("/retire") ? { ...kind, retired: did } : { ...kind, draft };
      answers.set(key, kind);
      if (!isLost) return Promise.resolve(Response.json({ kind }));
      isLost = false;
      return lost();
    }),
  );
});

const onKind = () => undefined;
const retire = (): Promise<Sent> =>
  sendOver(kind, { write: () => kindsApi.retire(kind.id), isIn: (now) => now.retired !== null, onKind });
const change = (): Promise<Sent> =>
  sendOver(kind, {
    write: () => kindsApi.change(kind.id, { revision: REVISION, brief: MINE }),
    isIn: (now) => now.draft?.shape.brief === MINE,
    onKind,
  });

describe("a change of a kind of call whose answer was lost", () => {
  it.each([
    ["retired and brought back since, is retired", retire, () => kind.retired !== null],
    ["changed and its draft discarded since, is changed", change, () => kind.draft?.shape.brief === MINE],
  ])("%s when asked for again word for word", async (_, send, isDone) => {
    isLost = true;
    expect(await send()).toEqual({ ok: true });
    expect(isDone()).toBe(true);
    kind = START;
    expect(await send()).toEqual({ ok: true });
    expect(isDone()).toBe(true);
  });

  it.each([
    ["retired, and brought back by somebody else, is retired", retire, () => kind.retired !== null],
    ["changed, and its draft discarded by somebody else, is changed", change, () => kind.draft !== null],
  ])("%s when asked for again, where the read after it was lost too", async (_, send, isDone) => {
    [isLost, isDeaf] = [true, true];
    expect(await send()).toMatchObject({ ok: false, failure: { code: "unconfirmed" } });
    kind = START;
    expect(await send()).toEqual({ ok: true });
    expect(isDone()).toBe(true);
  });

  it("is not made twice where it was in, and is told so once the kind is read", async () => {
    [isLost, isDeaf] = [true, true];
    await retire();
    const writes = answers.size;
    expect(
      await sendOver(START, { write: () => kindsApi.retire(kind.id), isIn: (now) => now.retired !== null, onKind }),
    ).toEqual({ ok: true });
    expect(answers.size).toBe(writes);
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    "is done whenever it is said to be, whatever is lost and whoever undoes it: seed %d",
    async (seed) => {
      let at = seed;
      const next = () => (at = (at * 48_271) % 2_147_483_647) / 2_147_483_647;
      for (let turn = 0; turn < 60; turn += 1) {
        if (next() < 1 / 3) kind = START;
        [isLost, isDeaf] = [next() < 1 / 2, next() < 1 / 2];
        const wasClear = !isLost && !isDeaf;
        const [send, isDone] =
          next() < 1 / 2 ? [retire, () => kind.retired !== null] : [change, () => kind.draft?.shape.brief === MINE];
        const sent = await send();
        const when = { seed, turn };
        if (sent.ok) expect({ ...when, isDone: isDone() }).toEqual({ ...when, isDone: true });
        else
          expect({ ...when, wasClear, code: sent.failure.code }).toEqual({
            ...when,
            wasClear: false,
            code: "unconfirmed",
          });
      }
    },
  );

  it("is told to be checked, not to have failed, where the kind cannot be read again either", async () => {
    vi.stubGlobal("fetch", contractChecked("ops", notTheApi));
    expect(await retire()).toMatchObject({ ok: false, failure: { code: "unconfirmed" }, now: null, first: null });
  });
});
