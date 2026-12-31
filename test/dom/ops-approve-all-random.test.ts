// Several supply plan lines approved by chance, the same for each seed (apps/ops/src/supply-plan/ApproveAll.tsx): each
// answered, lost before or after it was written, or failed once written, and pressed again. Whatever comes, a line is
// decided once, at what was proposed, and the question asks of those not answered for alone. Every line is made up.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { ApproveAll } from "../../apps/ops/src/supply-plan/ApproveAll.tsx";
import type { Line, Plan } from "../../apps/ops/src/supply-plan/plan-line.ts";
import { supplyPlan as copy } from "../../apps/ops/src/content/supply-plan.ts";
import { QuestionDrawer } from "../../packages/ui/QuestionDrawer.tsx";
import { QuestionPlace } from "../../packages/ui/question-place.ts";
import { PageRefresh } from "../../packages/ui/refresh.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const LINE: Line = {
  ...{ id: "pl-0", kind: "order", consumable_code: "solvent", name: "Solvent", unit: "ml", sku: "bottle" },
  ...{ sku_size: 100, city: null, from: null, to: null, to_kit: false, supplier: "Kesh Supplies" },
  ...{ unit_price: 45_000, currency: "INR", proposed: 5, quantity: null, usable: 0, need: 10, safety: 5 },
  ...{ state: "proposed", reject_reason: null, po_number: null },
};
const FATES = ["done", "done", "lost", "landed", "failed"] as const;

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

/** The API's part: a key played back once written under it, let go by a fault, and a line decided once. */
function makeApi(lines: readonly Line[], next: () => number) {
  const decided = new Map<string, number>();
  const kept = new Set<string>();
  /** The lines whose approval the console was told of. */
  const told = new Set<string>();
  const trail: string[] = [];
  const plan = (): Plan => ({
    ...{ past_horizon: [], forecast_days: 56 },
    lines: lines.map((line) => ({
      ...line,
      ...(decided.has(line.id) ? { state: "approved", quantity: decided.get(line.id) ?? 0 } : {}),
    })),
  });
  const refused = (code: string, status: number) => Response.json({ error: { code, request_id: "r-1" } }, { status });
  const api = (url: string, init: RequestInit) => {
    const id = url.split("/").at(-2) ?? "";
    const key = new Headers(init.headers).get("Idempotency-Key") ?? "";
    const fate = FATES[Math.floor(next() * FATES.length)] ?? "done";
    trail.push(`${id} ${fate}`);
    if (fate === "lost") return Promise.reject(new TypeError("Failed to fetch"));
    if (!kept.has(key)) {
      if (decided.has(id)) return refused("order_state", 409);
      decided.set(id, (JSON.parse(init.body as string) as { quantity: number }).quantity);
      if (fate === "failed") return refused("internal_error", 500);
      kept.add(key);
    }
    if (fate === "landed") return Promise.reject(new TypeError("Failed to fetch"));
    told.add(id);
    return Response.json(plan());
  };
  return { api, decided, told, trail };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each(Array.from({ length: 40 }, (_, seed) => seed))("decides each line once, seed %i", async (seed) => {
  openDialogsAsJsdomCan();
  const next = numbers(seed);
  const lines = Array.from({ length: 2 + Math.floor(next() * 4) }, (_, at) => ({
    ...LINE,
    ...{ id: `pl-${String(seed)}-${String(at)}`, proposed: at + 1 },
  }));
  const { api, decided, told, trail } = makeApi(lines, next);
  vi.stubGlobal("fetch", contractChecked("ops", api));
  const [said, refreshed]: [string[], string[]] = [[], []];
  const page = document.body.appendChild(document.createElement("div"));
  const root = createRoot(page);
  const asks = createElement(ApproveAll, {
    group: { where: "Kesh Supplies", lines },
    onSome: () => undefined,
    onAll: (_plan, words) => {
      said.push(words);
    },
    onNo: () => undefined,
  });
  const refresh = (note: string | null) => {
    refreshed.push(note ?? "");
  };
  act(() => {
    root.render(
      createElement(PageRefresh, { value: refresh }, createElement(QuestionPlace, { value: QuestionDrawer }, asks)),
    );
  });
  for (let press = 0; press < 40 && said.length + refreshed.length === 0; press += 1) {
    await act(async () => {
      [...document.querySelectorAll<HTMLButtonElement>("dialog [role=group] button")].at(-1)?.click();
      await answered();
    });
    let turns = lines.length;
    while (turns-- > 0) await act(answered);
    if (said.length > 0) break;
    const left = lines.filter(({ id }) => !told.has(id)).length;
    expect(document.querySelector("dialog h2")?.textContent, trail.join(", ")).toBe(
      copy.group.check(left, "Kesh Supplies"),
    );
  }
  // Done, all of them are; or one was decided already, by a press that failed once written, and the page is read again.
  if (said.length > 0)
    expect([decided.size, said], trail.join(", ")).toEqual([lines.length, [copy.group.approved(lines.length)]]);
  else expect(refreshed, trail.join(", ")).toEqual([copy.errors.order_state]);
  for (const line of lines) if (decided.has(line.id)) expect(decided.get(line.id)).toBe(line.proposed);
  act(() => {
    root.unmount();
  });
  page.remove();
});
