// The discount code on Review (apps/app/src/booking/useHoldCode.ts, with the sheet's one line, ./sheet-actions.ts), in
// random orders of presses, one over another at times, of answers lost before or after the API did as it was asked, and of
// the time running out with a press on its way and another held. Whatever the order, once nothing is on its way the code
// drawn is the one the hold has, unless the hold could not be read; nothing is said against a code that is on; and what a
// press came to is said on the time it was pressed on alone.

import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Hold } from "../../apps/app/src/api.ts";
import type { Step } from "../../apps/app/src/booking/flow.ts";
import { useProblem } from "../../apps/app/src/booking/sheet-actions.ts";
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
const idOf = (count: number) => `a1b2c3d4-0000-4000-8000-${String(count).padStart(12, "0")}`;
const holdWith = (id: string, code: string | null) =>
  holdOf({
    id,
    ...(code === null
      ? {}
      : {
          discount: {
            code,
            amount_ex_gst: 20000,
            list_price: { amount_ex_gst: 200000, amount: 200000, gst_percent: 0 },
          },
        }),
  });

async function live(seed: number): Promise<void> {
  const random = randomOf(seed);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)] as T;
  const names: string[] = [];
  const at = () => `seed ${String(seed)}: ${names.join(", ")}`;
  /** The code on each time held, as the API has it. */
  const onIt = new Map<string, string | null>();
  let isUnread = false as boolean;
  let answers: (() => void)[] = [];
  /** Done at once; its answer waits to be let through, or is lost. */
  const change = (id: string, code: string | null) => {
    const way = pick(["answered", "answered", "lost before", "lost after", "judged"]);
    if (way === "answered" || way === "lost after") onIt.set(id, code);
    const says = holdWith(id, onIt.get(id) ?? null);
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
    contractChecked("client", (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const id = /holds\/([^/]+)/u.exec(url)?.[1] ?? "";
      if (method === "DELETE") return change(id, null);
      if (method !== "GET")
        return change(id, (JSON.parse(init?.body as string) as { code: string }).code.trim().toUpperCase());
      const isLost = pick([false, false, true]);
      if (id === drawn.id) isUnread = isLost;
      if (isLost) throw new TypeError("no network");
      return Response.json(holdWith(id, onIt.get(id) ?? null));
    }),
  );

  let held = 1;
  let drawn = holdWith(idOf(held), null);
  let step: Step = { kind: "pay", hold: drawn };
  const isOnReview = () => step.kind === "pay";
  const sheet = renderHook(() => {
    const [, once] = useOneAtATime();
    return { once, ...useProblem(step) };
  });
  /** The code's own part of Review, which goes with it: another time held draws it anew. */
  const review = () => {
    const mine = held;
    return renderHook(() => {
      const { once, setProblem } = sheet.current();
      const onHold = (hold: Hold) => {
        if (mine === held && isOnReview()) [drawn, isUnread] = [hold, false];
      };
      return useHoldCode(drawn, onHold, once, setProblem);
    });
  };
  let code = review();
  let asked: string | null = null;
  /** The time held that the last press was on, and whether it was to take a code off. */
  let pressed = null as { readonly on: number; readonly isRemoval: boolean } | null;
  const press = (isRemoval: boolean) => {
    if (answers.length > 0) return;
    pressed = { on: held, isRemoval };
    sheet.current().setProblem(null);
  };
  const apply = () => {
    if (code.current().doing !== "typing" || answers.length > 0) return;
    press(false);
    asked = pick(CODES);
    void code.current().apply(` ${asked.toLowerCase()} `);
  };
  const remove = () => {
    if (code.current().doing !== "nothing" || drawn.discount === null || answers.length > 0) return;
    press(true);
    asked = null;
    void code.current().remove();
  };
  const onReview: Readonly<Record<string, () => void>> = {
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
    leave: () => {
      if (code.current().doing === "typing") code.current().leave();
    },
    retype: () => {
      if (code.current().doing === "typing") code.current().retype();
    },
    "the count runs out": () => {
      step = { kind: "expired" };
      code.unmount();
    },
  };
  const answersCome = () => {
    for (const let_ of answers.splice(0)) let_();
  };
  /** The next time held, with a code put on it already at times. */
  const holdsAnother = () => {
    held += 1;
    [asked, isUnread] = [null, false];
    onIt.set(idOf(held), pick([null, ...CODES]));
    drawn = holdWith(idOf(held), onIt.get(idOf(held)) ?? null);
    step = { kind: "pay", hold: drawn };
    sheet.rerender();
    code = review();
  };

  for (let turn = 0; turn < 40; turn += 1) {
    const goesOn = isOnReview() ? Object.keys(onReview) : ["another time held"];
    const name = pick([...goesOn, "answers", "answers"]);
    names.push(name);
    act(() => {
      if (name === "answers") answersCome();
      else onReview[name]?.();
    });
    if (name === "another time held") holdsAnother();
    await answered();
    await answered();
    sheet.rerender();
    if (isOnReview()) code.rerender();
    expect(answers.length, `${at()}: two on their way`).toBeLessThan(2);

    const { problem } = sheet.current();
    const isHere = isOnReview() && pressed?.on === held;
    if (problem !== null) expect(isHere, `${at()}: "${problem}", and not where it was pressed`).toBe(true);
    if (!isOnReview()) continue;

    const { doing, refused } = code.current();
    const isSending = doing === "applying" || doing === "removing";
    expect(isSending, `${at()}: ${doing}`).toBe(isHere && answers.length === 1);
    if (isSending) continue;
    const has = onIt.get(drawn.id) ?? null;
    if (!isUnread) expect(drawn.discount?.code ?? null, `${at()}: not the code it has`).toBe(has);
    if (refused !== null && !isUnread) expect(has, `${at()}: refused, and as asked`).not.toBe(asked);
    if (isTyping(doing) && !isUnread) expect(has, `${at()}: typed over a code that is on`).toBeNull();
    // Taken off, or said why not.
    if (isHere && pressed?.isRemoval === true && answers.length === 0)
      expect(problem !== null, `${at()}: a code still on, and nothing said`).toBe(drawn.discount !== null);
  }
  answers = [];
  if (isOnReview()) code.unmount();
  sheet.unmount();
}

it.each(Array.from({ length: 60 }, (_, at) => at + 1))("says and draws the code as the hold has it: order %i", live);
