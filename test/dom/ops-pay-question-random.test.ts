// A month's pay sent by presses, seeded runs (apps/ops/src/technician-pay/SendToPayroll.tsx, with the key kept by
// packages/web-kit/api.ts): the month moves, people cannot be read, the question is closed and opened again, and each
// send goes, is refused in part, is lost on its way there or back, or finds one still running. What goes is always what
// the question showed, once; a lost send goes again under its own key; and every answer is said in its own words over
// the figures as they then stand. A failure names its seed.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { technicianPay } from "../../apps/ops/src/content/technician-pay.ts";
import { SendToPayroll } from "../../apps/ops/src/technician-pay/SendToPayroll.tsx";
import { DISMISS, states } from "../../packages/ui/words.ts";
import { plainSpaces } from "../../packages/web-kit/kept-whole.ts";
import { rupees } from "../../packages/web-kit/money.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

openDialogsAsJsdomCan();
Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
Reflect.set(Element.prototype, "scrollIntoView", () => undefined);

const SEEDS = 100;
const STEPS = 14;
const MONTH = "2026-08";
const { errors, statement: copy } = technicianPay;
const AUGUST = copy.monthName(MONTH);
const SEND = copy.payroll.sendMonth(AUGUST);

const reached = {
  ...{ went: 0, "refused in part": 0, "someone unread": 0, moved: 0, "more unread": 0, "another's send": 0 },
  ...{
    "lost, never came": 0,
    "lost, carried out": 0,
    "still running": 0,
    replayed: 0,
    "not read": 0,
    "tried again": 0,
  },
};

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

interface Figures {
  readonly total: number;
  readonly unread: number;
}
interface Press extends Figures {
  readonly key: string;
  /** What the press is to say; null where all went and the question closes. */
  readonly says: readonly string[] | null;
  /** Whether its answer leaves it unknown what became of it. */
  readonly isLost: boolean;
}

/** Payroll, as the API stands before it: the month as it is, what went, and the answer kept for each key. */
function payroll(next: () => number) {
  const kept = new Map<string, { readonly body: object; says: readonly string[] | null; isRunning: boolean }>();
  const month = { total: 100_000, unread: 0 };
  const went: number[] = [];
  const presses: Press[] = [];
  let isDown = false;
  const refusal = (status: number, code: string) => Response.json({ error: { code, request_id: "r-1" } }, { status });
  const toSend = () => ({
    ...{ month: MONTH, people: 3, holiday_pay: 0, expenses: 0, without_rate: [], not_in_frappe: [] },
    ...{ ...month, expenses_unread: false },
  });
  /** The send itself: what it answers, and the words for it. */
  const send = (agreed: Figures): { body: object; says: readonly string[] | null } | "pay_unread" | "pay_changed" => {
    if (month.unread > agreed.unread) return "pay_unread";
    if (month.total !== agreed.total) return "pay_changed";
    went.push(month.total);
    const refused = next() < 0.3 ? 2 : 0;
    const left = [
      ...(refused > 0 ? [copy.payroll.refused(refused)] : []),
      ...(month.unread > 0 ? [copy.payroll.unread(month.unread)] : []),
    ];
    reached[refused > 0 ? "refused in part" : month.unread > 0 ? "someone unread" : "went"] += 1;
    const sent = { sent_at: "2026-09-01T00:42:00.000Z", sent_by: "finance@maneman.test", lines_sent: 3 };
    const names = { without_rate: [], not_in_frappe: [] };
    return {
      body: {
        ...{ ...sent, ...names, refused: refused + month.unread, refused_only: refused },
        ...{ unread: month.unread, expenses_unread: false },
      },
      says: left.length === 0 ? null : left,
    };
  };
  const answer = (key: string, agreed: Figures): Response | Error => {
    const says = (words: string | readonly string[] | null, isLost = false) =>
      presses.push({ ...agreed, key, says: typeof words === "string" ? [words] : words, isLost });
    const before = kept.get(key);
    if (before?.isRunning === true) {
      before.isRunning = false;
      reached["still running"] += 1;
      says(errors.in_progress, true);
      return refusal(409, "idempotency_in_progress");
    }
    if (before !== undefined) {
      reached.replayed += 1;
      says(before.says);
      return Response.json(before.body);
    }
    const fate = next();
    if (fate < 0.1) {
      reached["another's send"] += 1;
      says(errors.in_progress);
      return refusal(409, "in_progress");
    }
    if (fate < 0.25) {
      reached["lost, never came"] += 1;
      says(errors.unconfirmed, true);
      return new TypeError("Failed to fetch");
    }
    const done = send(agreed);
    const isLost = fate < 0.5;
    if (typeof done !== "string") kept.set(key, { ...done, isRunning: isLost && next() < 0.5 });
    if (isLost) {
      reached["lost, carried out"] += 1;
      says(errors.unconfirmed, true);
      return new TypeError("Failed to fetch");
    }
    if (typeof done === "string") {
      reached[done === "pay_changed" ? "moved" : "more unread"] += 1;
      says(errors[done]);
      return refusal(409, done);
    }
    says(done.says);
    return Response.json(done.body);
  };
  const fake = (url: string, init: RequestInit): Promise<Response> => {
    const { pathname } = new URL(url, "https://ops.maneman.test");
    if (pathname === "/api/technician-pay/statement")
      return Promise.resolve(Response.json({ month: MONTH, lines: [], payroll: null }));
    if (pathname === "/api/technician-pay/payroll")
      return Promise.resolve(isDown ? refusal(503, "unavailable") : Response.json(toSend()));
    const { agreed } = JSON.parse(typeof init.body === "string" ? init.body : "{}") as { agreed: Figures };
    const given = answer(new Headers(init.headers).get("Idempotency-Key") ?? "", agreed);
    return given instanceof Error ? Promise.reject(given) : Promise.resolve(given);
  };
  return {
    ...{ fake, month, went, presses },
    goDown: (down: boolean) => {
      isDown = down;
    },
  };
}

const buttons = () => [...document.body.querySelectorAll("button")];
const named = (words: string) => buttons().find((each) => each.textContent.trim() === words);
async function press(words: string): Promise<void> {
  const found = named(words);
  if (found === undefined) throw new Error(`No button reads "${words}"`);
  act(() => {
    found.click();
  });
  await answered();
  await answered();
}
const asked = () => plainSpaces(document.body.querySelector("dialog[open]")?.textContent ?? "");
const covers = ({ total }: Figures) => plainSpaces(copy.payroll.covers(3, rupees(total)));

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each(Array.from({ length: SEEDS }, (_, seed) => seed + 1))(
  "sends what the question showed, seed %i",
  async (seed) => {
    const next = numbers(seed);
    const api = payroll(next);
    vi.stubGlobal("fetch", contractChecked("ops", api.fake));
    const page = document.createElement("div");
    document.body.append(page);
    const root = createRoot(page);
    let whole = 0;
    act(() => {
      root.render(
        createElement(SendToPayroll, {
          month: MONTH,
          onRead: () => undefined,
          onSent: (isWhole: boolean) => {
            whole += Number(isWhole);
          },
        }),
      );
    });
    /** The figures the question shows; null while it has none. */
    let shown: Figures | null = null;
    /** The key each lost send went with, by what it was agreed on: the same send goes again under it. */
    const lost = new Map<string, string>();
    const spent = new Set<string>();

    for (let step = 0; step < STEPS; step += 1) {
      if (next() < 0.25) {
        api.month.total += next() < 0.5 ? 5_000 : -5_000;
        api.month.unread = next() < 0.3 ? 2 : 0;
      }
      if (asked() === "") {
        const isDown = next() < 0.15;
        api.goDown(isDown);
        await press(copy.payroll.send);
        shown = isDown ? null : { ...api.month };
        reached["not read"] += Number(isDown);
        if (shown !== null) expect(asked()).toContain(covers(shown));
        continue;
      }
      if (next() < 0.15) {
        await press(DISMISS.cancel);
        expect(asked()).toBe("");
        continue;
      }
      const before = { presses: api.presses.length, went: api.went.length, whole };
      await press(SEND);
      if (shown === null) {
        expect(api.presses, "sent with no figures shown").toHaveLength(before.presses);
        await press(DISMISS.cancel);
        continue;
      }
      expect(api.presses, "one press, one send").toHaveLength(before.presses + 1);
      const made = api.presses.at(-1);
      if (made === undefined) throw new Error("no send");
      expect({ total: made.total, unread: made.unread }, "agreed on what was shown").toEqual(shown);
      for (const sum of api.went.slice(before.went)) expect(sum).toBe(shown.total);
      const terms = JSON.stringify(shown);
      if (lost.has(terms)) expect(made.key, "a lost send goes again under its key").toBe(lost.get(terms));
      else expect(spent, "a send that was answered never lends its key").not.toContain(made.key);
      spent.add(made.key);
      if (made.isLost) lost.set(terms, made.key);
      else lost.delete(terms);

      if (made.says === null) {
        expect(asked(), "closed once all went").toBe("");
        expect(whole).toBe(before.whole + 1);
        continue;
      }
      expect(whole).toBe(before.whole);
      // What could not be read is said by the figures once they are read again, where someone was refused too.
      const isRefused = made.says.length > 1;
      for (const line of isRefused ? made.says.slice(0, 1) : made.says) expect(asked()).toContain(plainSpaces(line));
      // Read again after an answer that moved them; as they stood after one that says nothing of the month.
      if (!made.says.some((line) => [errors.unconfirmed, errors.in_progress].includes(line))) shown = { ...api.month };
      expect(asked(), "the figures beside what it says").toContain(covers(shown));
      if (named(states.retry) !== undefined && next() < 0.5) {
        if (next() < 0.5) api.month.unread = 0;
        await press(states.retry);
        shown = { ...api.month };
        reached["tried again"] += 1;
        expect(asked()).toContain(covers(shown));
        const still = shown.unread > 0 ? [plainSpaces(copy.payroll.unread(shown.unread))] : [];
        for (const line of made.says.map(plainSpaces).filter((each) => !still.includes(each)))
          expect(asked(), "nothing of the send before, over figures read since").not.toContain(line);
      }
    }
    act(() => {
      root.unmount();
    });
    page.remove();
    await answered();
  },
);

afterAll(() => {
  expect(Object.entries(reached).filter(([, times]) => times === 0)).toEqual([]);
});
