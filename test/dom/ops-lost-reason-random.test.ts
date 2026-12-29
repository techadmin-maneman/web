// Why a client is not going ahead (apps/ops/src/clients/LostReason.tsx), chosen, changed and undone by chance, the same for
// each seed, while answers and reads are lost: a Save that closes its panel has its reason kept, and an Undo gives back
// what the panel showed as it was opened. Every person and word is made up.

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type ClientRecord, putBack, saveFresh } from "../../apps/ops/src/api.ts";
import { VisitRecords } from "../../apps/ops/src/clients/Visits.tsx";
import { clients } from "../../apps/ops/src/content/clients.ts";
import { oneUndo } from "../../packages/ui/one-undo.ts";
import { EDITING, SAID } from "../../packages/ui/words.ts";
import { RECORD } from "../../e2e/ops/fixtures/clients.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { answered } from "./render-hook.ts";

vi.mock("../../apps/ops/src/lib/access.ts", () => ({ useAccess: () => ({ mayCall: () => true }) }));
drawMessages(oneUndo(putBack, saveFresh));

const copy = clients.visits.lostReason;
const REASONS = [
  { code: "price", label: "The price" },
  { code: "far", label: "Too far" },
  { code: "later", label: "Not yet" },
];
const CODES = ["", ...REASONS.map(({ code }) => code)];

/** What becomes of a write: kept and answered, kept with its answer lost, lost on its way, or refused. */
const FATES = ["kept", "kept", "kept", "answer lost", "lost", "refused"] as const;

/** What the server holds, and each key it has answered for. */
let held: string;
let keys: Map<string, string>;
let fate: (typeof FATES)[number];
let isReadLost: boolean;

const refusal = (code: string, status: number) => Response.json({ error: { code, request_id: "r" } }, { status });

function answer(_url: string, init: RequestInit): Promise<Response> {
  const { lost_reason: reason } = JSON.parse(init.body as string) as { lost_reason: string | null };
  const key = new Headers(init.headers).get("Idempotency-Key") ?? "";
  if (fate === "lost") return Promise.reject(new TypeError("lost"));
  if (fate === "refused") return Promise.resolve(refusal("unavailable", 503));
  const before = keys.get(key);
  if (before !== undefined && before !== (reason ?? "")) return Promise.resolve(refusal("idempotency_key_reused", 409));
  // A write already answered for is not made again.
  if (before === undefined) held = reason ?? "";
  keys.set(key, reason ?? "");
  return fate === "kept"
    ? Promise.resolve(Response.json({ lost_reason: reason }))
    : Promise.reject(new TypeError("answer lost"));
}

const visitsNow = (): ClientRecord["visits"] => ({
  upcoming: [],
  past: RECORD.visits.past.slice(0, 1).map((visit) => ({
    ...visit,
    type: "consultation",
    lost_reason: REASONS.find(({ code }) => code === held) ?? null,
  })),
});

/** The visits as last read, kept while their tab is left, as the page keeps them. */
let read: ClientRecord["visits"];
let draw: () => void;
const readAgain = () => {
  if (!isReadLost) read = visitsNow();
  draw();
  return Promise.resolve();
};

function Page() {
  const [, setNth] = useState(0);
  draw = () => {
    setNth((nth) => nth + 1);
  };
  return createElement(VisitRecords, {
    ...{ personId: RECORD.id, visits: read, name: RECORD.name },
    ...{ onCode: () => undefined, onChanged: readAgain, lostReasons: REASONS },
  });
}

let page: HTMLElement;
let root: Root;
const settled = (work: () => void) =>
  act(async () => {
    work();
    await answered();
  });
beforeEach(() => {
  openDialogsAsJsdomCan();
  vi.stubGlobal("fetch", contractChecked("ops", answer));
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

/** A button that can be pressed: one in a message on its way out cannot. */
const button = (...names: readonly string[]) =>
  [...document.querySelectorAll("button")].find(
    (each) =>
      each.closest("[inert]") === null && names.includes(each.getAttribute("aria-label") ?? each.textContent.trim()),
  );
const box = () => document.querySelector("select");

it.each(Array.from({ length: 40 }, (_, nth) => nth + 1))(
  "keeps the reason last said, by chance: seed %i",
  async (seed) => {
    let at = seed;
    /** A number below `most`, the same for the same seed. */
    const pick = (most: number): number => {
      at = (at * 48_271) % 2_147_483_647;
      return at % most;
    };
    [held, keys, fate, isReadLost] = [CODES[pick(4)] ?? "", new Map<string, string>(), "kept", false];
    read = visitsNow();
    await settled(() => {
      root.render(createElement(Page));
    });
    /** What the panel showed as it was opened, and what an Undo offered now gives back. */
    let [shown, back] = ["", ""];
    const did: string[] = [];
    for (let step = 0; step < 40; step += 1) {
      fate = FATES[pick(FATES.length)] ?? "kept";
      isReadLost = pick(3) === 0;
      const select = box();
      const undo = button(SAID.undo, SAID.again);
      const doing = pick(6);
      if (select === null && undo !== undefined && doing < 3) {
        did.push(`Undo to "${back}", ${fate}`);
        await settled(() => {
          undo.click();
        });
        if (fate === "kept") expect(held, did.join("; ")).toBe(back);
      } else if (select === null && doing === 3) {
        // Another tab and back: the same visits, drawn anew.
        did.push("left and came back");
        await settled(() => {
          root.render(createElement("i"));
        });
        await settled(() => {
          root.render(createElement(Page));
        });
      } else if (select === null) {
        await settled(() => {
          button(copy.label, copy.change)?.click();
        });
        shown = box()?.value ?? "no panel";
        expect(CODES).toContain(shown);
      } else if (doing === 0) {
        did.push("closed");
        await settled(() => {
          button(EDITING.cancel)?.click();
        });
      } else {
        const code = CODES[pick(4)] ?? "";
        act(() => {
          select.value = code;
          select.dispatchEvent(new Event("change", { bubbles: true }));
        });
        did.push(`"${shown}" to "${code}", ${fate}${isReadLost ? ", not read again" : ""}`);
        await settled(() => {
          button(EDITING.save)?.click();
        });
        if (box() === null) {
          expect(held, did.join("; ")).toBe(code);
          back = shown;
        }
      }
    }
  },
);
