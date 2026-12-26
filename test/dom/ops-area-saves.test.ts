// Settings › Areas' saves (apps/ops/src/areas/useAreaSaves.ts), two at once: a row's change on its way as ops are asked
// about another. How each went is said where it was made, and neither answer touches the other's.

import { act } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import type { AreaChange, ServedPincode } from "../../apps/ops/src/api.ts";
import { useAreaSaves } from "../../apps/ops/src/areas/useAreaSaves.ts";
import { areas } from "../../apps/ops/src/content/areas.ts";
import { errorText } from "../../packages/web-kit/refusal.ts";
import { renderHook } from "./render-hook.ts";

type Answered = { ok: true; body: { changed: number; alerted: number } } | { ok: false; code: string };

const sent = vi.hoisted(() => [] as { changes: unknown; answer: (how: unknown) => void }[]);
vi.mock("../../apps/ops/src/areas/areas-api.ts", () => ({
  areasApi: {
    setServiceArea: (changes: unknown) =>
      new Promise((answer) => {
        sent.push({ changes, answer });
      }),
  },
}));

const pincodes = [
  { pincode: "122001", area: "One", city: "Gurgaon", served: true, waiting: 0 },
  { pincode: "122002", area: "Two", city: "Gurgaon", served: true, waiting: 0 },
] as unknown as ServedPincode[];
const ROW = [{ pincode: "122001", served: false }] as unknown as AreaChange[];
const BAR = [{ pincode: "122002", served: false }] as unknown as AreaChange[];
/** The row's own pincode, asked about as its change is on its way. */
const ROW_AGAIN = [{ pincode: "122001", served: false }] as unknown as AreaChange[];
const SAVED: Answered = { ok: true, body: { changed: 1, alerted: 0 } };

const answer = (at: number, how: Answered) =>
  act(async () => {
    sent[at]?.answer(how);
    await Promise.resolve();
  });

const onSaved = vi.fn();

/** A row's change on its way, and ops asked about the chosen ones. */
function both() {
  const hook = renderHook(() => useAreaSaves(pincodes, () => undefined, onSaved));
  act(() => {
    hook.current().commit(ROW);
  });
  act(() => {
    hook.current().commit(BAR, "Stop serving 1 pincode?");
  });
  return hook;
}

const yes = (hook: ReturnType<typeof both>) => {
  act(() => {
    const { asking, send } = hook.current();
    if (asking !== null) void send(asking.changes, asking);
  });
};

beforeEach(() => {
  sent.length = 0;
  onSaved.mockClear();
});

it.each(["invalid_request", "not_ready"])(
  "says the row's refusal (%s) on the page, and nothing in the question",
  async (code) => {
    const hook = both();
    await answer(0, { ok: false, code });
    expect(hook.current()).toMatchObject({ refused: null, busy: false, asking: { changes: BAR } });
    expect(hook.current().went.failed).toMatchObject([{ code, changes: ROW }]);
  },
);

it("leaves the question open, and what is chosen, as the row's change is saved", async () => {
  const hook = both();
  await answer(0, SAVED);
  expect(hook.current().asking).toMatchObject({ changes: BAR });
  expect(hook.current().went.saved).toMatchObject({ changed: 1 });
  expect(onSaved.mock.calls).toEqual([[ROW, true]]);
});

it("says the question's own refusal in it alone, at work until then", async () => {
  const hook = both();
  yes(hook);
  expect(hook.current().busy).toBe(true);
  await answer(0, { ok: false, code: "invalid_request" });
  expect(hook.current()).toMatchObject({ busy: true, refused: null });
  await answer(1, { ok: false, code: "offline" });
  expect(hook.current().refused).toBe(errorText(areas.served.errors, { code: "offline" }));
  expect(hook.current().went.failed).toMatchObject([{ code: "invalid_request", changes: ROW }]);
});

it("closes the question on its own answer, and keeps the row's refusal beside what it saved", async () => {
  const hook = both();
  yes(hook);
  await answer(0, { ok: false, code: "invalid_request" });
  await answer(1, SAVED);
  expect(hook.current().asking).toBeNull();
  expect(hook.current().went).toMatchObject({ saved: { changed: 1 }, failed: [{ changes: ROW }] });
  expect(onSaved.mock.calls).toEqual([[BAR, false]]);
});

it("gives one that needs a reason to the page, its question gone", async () => {
  const hook = both();
  yes(hook);
  await answer(1, { ok: false, code: "not_ready" });
  expect(hook.current().asking).toBeNull();
  expect(hook.current().went.failed).toMatchObject([{ code: "not_ready", changes: BAR }]);
});

it.each<[string, Answered]>([
  ["both saved", SAVED],
  ["both refused", { ok: false, code: "offline" }],
])("names each of two rows sent close together: %s", async (_, how) => {
  const hook = renderHook(() => useAreaSaves(pincodes, () => undefined, onSaved));
  act(() => {
    hook.current().commit(ROW);
    hook.current().commit(BAR);
  });
  await answer(0, how);
  const first = hook.current().went;
  await answer(1, how);
  const { saved, failed } = hook.current().went;
  if (how.ok) expect([first.saved?.of, saved?.of]).toEqual(["122001", "122002"]);
  else expect(failed.map((each) => each.of)).toEqual(["122001", "122002"]);

  act(() => {
    hook.current().commit(ROW);
  });
  await answer(2, SAVED);
  expect(hook.current().went.saved?.of).toBeNull();
});

it("lets go of what a file was asked or refused with the file, and of nothing else", async () => {
  const hook = both();
  const letGo = (of: AreaChange[]) => {
    act(() => {
      hook.current().putAside((changes) => changes === of);
    });
  };
  await answer(0, { ok: false, code: "offline" });
  letGo(ROW);
  expect(hook.current().went.failed).toEqual([]);
  expect(hook.current().asking).toMatchObject({ changes: BAR });
  letGo(BAR);
  expect(hook.current().asking).toBeNull();
});

it("closes a question about a pincode saved since, as its yes would send what was asked before", async () => {
  const hook = renderHook(() => useAreaSaves(pincodes, () => undefined, onSaved));
  act(() => {
    hook.current().commit(ROW);
  });
  act(() => {
    hook.current().commit(ROW_AGAIN, "Stop serving 1 pincode?");
  });
  expect(hook.current().out).toEqual([ROW]);
  await answer(0, SAVED);
  expect(hook.current().asking).toBeNull();
  expect(hook.current().out).toEqual([]);
});
