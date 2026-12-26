// Settings › Areas' saves (apps/ops/src/areas/useAreaSaves.ts), two at once: a row's change on its way as ops are asked
// about another. How each went is said where it was made, and neither answer touches the other's.

import { act } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import type { AreaChange, ServedPincode } from "../../apps/ops/src/api.ts";
import { useAreaSaves } from "../../apps/ops/src/areas/useAreaSaves.ts";
import { areas } from "../../apps/ops/src/content.ts";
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
    expect(hook.current().went.failed).toEqual({ code, changes: ROW });
  },
);

it("leaves the question open, and what is chosen, as the row's change is saved", async () => {
  const hook = both();
  await answer(0, SAVED);
  expect(hook.current().asking).toMatchObject({ changes: BAR });
  expect(hook.current().went.saved).toMatchObject({ changed: 1 });
  expect(onSaved).not.toHaveBeenCalled();
});

it("says the question's own refusal in it alone, at work until then", async () => {
  const hook = both();
  yes(hook);
  expect(hook.current().busy).toBe(true);
  await answer(0, { ok: false, code: "invalid_request" });
  expect(hook.current()).toMatchObject({ busy: true, refused: null });
  await answer(1, { ok: false, code: "offline" });
  expect(hook.current().refused).toBe(errorText(areas.served.errors, { code: "offline" }));
  expect(hook.current().went.failed).toEqual({ code: "invalid_request", changes: ROW });
});

it("closes the question on its own answer, and keeps the row's refusal beside what it saved", async () => {
  const hook = both();
  yes(hook);
  await answer(0, { ok: false, code: "invalid_request" });
  await answer(1, SAVED);
  expect(hook.current().asking).toBeNull();
  expect(hook.current().went).toMatchObject({ saved: { changed: 1 }, failed: { changes: ROW } });
  expect(onSaved).toHaveBeenCalledTimes(1);
});

it("gives one that needs a reason to the page, its question gone", async () => {
  const hook = both();
  yes(hook);
  await answer(1, { ok: false, code: "not_ready" });
  expect(hook.current().asking).toBeNull();
  expect(hook.current().went.failed).toEqual({ code: "not_ready", changes: BAR });
});
