// The discount code on Review (apps/app/src/booking/useHoldCode.ts), in random orders of presses, one over another at
// times, and of answers lost before or after the API did as it was asked. Whatever the order, once nothing is on its way
// the code drawn is the one the hold has, unless the hold could not be read, and nothing is said against a code that is on.

import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Hold } from "../../apps/app/src/api.ts";
import { isTyping, useHoldCode } from "../../apps/app/src/booking/useHoldCode.ts";
import { useOneAtATime } from "../../packages/ui/useOneAtATime.ts";
import { randomOf } from "./app-home-network.ts";
import { holdOf } from "./app-holds.ts";
import { somebodyIn } from "./app-somebody-in.ts";
import { contractChecked } from "./contract-fetch.ts";
import { answered, renderHook } from "./render-hook.ts";

beforeEach(somebodyIn);
afterEach(() => {
  vi.unstubAllGlobals();
});

const CODES = ["WINTER10", "MONSOON25"];
const holdWith = (code: string | null) =>
  holdOf(
    code === null
      ? {}
      : {
          discount: {
            code,
            amount_ex_gst: 20000,
            list_price: { amount_ex_gst: 200000, amount: 200000, gst_percent: 0 },
          },
        },
  );

async function live(seed: number): Promise<void> {
  const random = randomOf(seed);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)] as T;
  const names: string[] = [];
  const at = () => `seed ${String(seed)}: ${names.join(", ")}`;
  let onIt: string | null = null;
  let isUnread = false as boolean;
  let answers: (() => void)[] = [];
  /** Done at once; its answer waits to be let through, or is lost. */
  const change = (code: string | null) => {
    const way = pick(["answered", "answered", "lost before", "lost after", "judged"]);
    if (way === "answered" || way === "lost after") onIt = code;
    const says = holdWith(onIt);
    return new Promise<Response>((resolve, reject) => {
      answers.push(() => {
        if (way.startsWith("lost")) reject(new TypeError("no network"));
        else if (way === "judged" && code !== null)
          resolve(Response.json({ error: { code: "code_not_applicable", request_id: "r-1" } }, { status: 422 }));
        else if (way === "judged") reject(new TypeError("no network"));
        else resolve(Response.json(says));
      });
    });
  };
  vi.stubGlobal(
    "fetch",
    contractChecked("client", (_url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "DELETE") return change(null);
      if (method !== "GET")
        return change((JSON.parse(init?.body as string) as { code: string }).code.trim().toUpperCase());
      isUnread = pick([false, false, true]);
      if (isUnread) throw new TypeError("no network");
      return Response.json(holdWith(onIt));
    }),
  );
  let drawn = holdWith(null);
  const code = renderHook(() => {
    const [, once] = useOneAtATime();
    const onHold = (hold: Hold) => {
      [drawn, isUnread] = [hold, false];
    };
    return useHoldCode(drawn, onHold, once, () => undefined);
  });
  let asked: string | null = null;
  const apply = () => {
    if (code.current().doing !== "typing") return;
    asked = pick(CODES);
    void code.current().apply(` ${asked.toLowerCase()} `);
  };
  const remove = () => {
    if (code.current().doing !== "nothing" || drawn.discount === null) return;
    asked = null;
    void code.current().remove();
  };
  const events: Readonly<Record<string, () => void>> = {
    add: () => {
      if (code.current().doing === "nothing" && drawn.discount === null) code.current().add();
    },
    apply,
    // Two taps before the page draws again.
    "apply twice": () => {
      apply();
      if (asked !== null) void code.current().apply(asked);
    },
    remove,
    "remove twice": () => {
      remove();
      if (asked === null && code.current().doing === "nothing" && drawn.discount !== null) void code.current().remove();
    },
    answers: () => {
      for (const let_ of answers.splice(0)) let_();
    },
    leave: () => {
      if (code.current().doing === "typing") code.current().leave();
    },
    retype: () => {
      if (code.current().doing === "typing") code.current().retype();
    },
  };
  for (let turn = 0; turn < 40; turn += 1) {
    const name = pick([...Object.keys(events), "answers", "answers"]);
    names.push(name);
    act(() => events[name]?.());
    await answered();
    await answered();
    code.rerender();
    const { doing, refused } = code.current();
    expect(answers.length, `${at()}: two on their way`).toBeLessThan(2);
    const isSending = doing === "applying" || doing === "removing";
    expect(isSending, `${at()}: ${doing}`).toBe(answers.length === 1);
    if (isSending) continue;
    if (!isUnread) expect(drawn.discount?.code ?? null, `${at()}: not the code it has`).toBe(onIt);
    if (refused !== null && !isUnread) expect(onIt, `${at()}: refused, and as asked`).not.toBe(asked);
    if (isTyping(doing) && !isUnread) expect(onIt, `${at()}: typed over a code that is on`).toBeNull();
  }
  answers = [];
  code.unmount();
}

it.each(Array.from({ length: 60 }, (_, at) => at + 1))("says and draws the code as the hold has it: order %i", live);
