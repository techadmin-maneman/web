// A returned hair patch claimed for or written off (apps/ops/src/purchasing/ReturnedPieces.tsx): each asked first, sent
// once by the question's own answer, and its question kept with why where it was refused or no answer came. The patch
// is made up, and its photograph is taken by a stand-in.

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ReturnedPieces } from "../../apps/ops/src/purchasing/ReturnedPieces.tsx";
import type { ReturnedPiece } from "../../apps/ops/src/purchasing/types.ts";
import { purchasing as copy } from "../../apps/ops/src/content/purchasing.ts";
import { QuestionDrawer } from "../../packages/ui/QuestionDrawer.tsx";
import { QuestionPlace } from "../../packages/ui/question-place.ts";
import { PageRefresh } from "../../packages/ui/refresh.ts";
import { forgetKept } from "../../packages/ui/useLoad.ts";
import { DISMISS } from "../../packages/ui/words.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const PHOTO = "0b7f3a52-6c1d-4e8f-9a2b-3c4d5e6f7a8b";

vi.mock("../../apps/ops/src/purchasing/StockPhoto.tsx", () => ({
  StockPhoto: ({ onPhoto }: { onPhoto: (id: string) => void }) =>
    createElement(
      "button",
      {
        type: "button",
        onClick: () => {
          onPhoto(PHOTO);
        },
      },
      "Take it",
    ),
}));

const PATCH: ReturnedPiece = {
  ...{ id: "ret-1", piece_code: "MM-ESS-0000001-B", name: "Mane Man Essential 8x10 1B", reason: "Lifting" },
  ...{ returned_at: "2026-10-01T06:30:00.000Z", handed_in_at: "2026-10-02T06:30:00.000Z" },
  ...{ handed_in_to: "Gurgaon stockroom", supplier_id: "sup-1", warranty_ends_on: "2026-12-20", in_warranty: true },
};
const CLAIM_IT = copy.returns.claimLabel(PATCH.piece_code);
const WRITE_IT_OFF = copy.returns.writeOffLabel(PATCH.piece_code);

const refusal = (code: string, status: number) => Response.json({ error: { code, request_id: "r" } }, { status });

let page: HTMLDivElement;
let root: Root;
/** What each act sent is answered, where it is not simply done. */
let answers: (() => Response | Promise<Response>) | null;
/** Each act sent: its path's last part, its body, and the key it went under. */
let sent: { readonly did: string; readonly body: unknown; readonly key: string | null }[];
let said: string[];

function api(url: string, init: RequestInit): Response | Promise<Response> {
  if (init.method !== "POST") return refusal("unavailable", 503);
  sent.push({
    did: url.split("/").at(-1) ?? "",
    body: typeof init.body === "string" ? JSON.parse(init.body) : null,
    key: new Headers(init.headers).get("Idempotency-Key"),
  });
  return answers === null ? Response.json({ claims: [], more: false, returns: [] }) : answers();
}

function Host() {
  const [pieces, setPieces] = useState<readonly ReturnedPiece[]>([PATCH]);
  return createElement(ReturnedPieces, {
    pieces,
    onAnswer: (answer, words) => {
      if (answer.ok) setPieces(answer.body.returns);
      said.push(words);
    },
  });
}

const drawer = () => document.querySelector("dialog");
const press = async (words: string) => {
  const found = [...document.querySelectorAll("button")]
    .filter((each) => [each.textContent, each.getAttribute("aria-label")].includes(words))
    .at(-1);
  if (found === undefined) throw new Error(`no button "${words}"`);
  await act(async () => {
    found.click();
    await answered();
  });
};
const alert = () => document.querySelector("[role=alert]")?.textContent;

beforeEach(async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  forgetKept();
  [answers, sent, said] = [null, [], []];
  vi.stubGlobal("fetch", contractChecked("ops", api));
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  await act(async () => {
    const asks = createElement(QuestionPlace, { value: QuestionDrawer }, createElement(Host));
    root.render(createElement(PageRefresh, { value: () => undefined }, asks));
    await answered();
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

const fillWriteOff = async () => {
  await press(WRITE_IT_OFF);
  const why = drawer()?.querySelector("input");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(why, "Torn base");
    why?.dispatchEvent(new Event("input", { bubbles: true }));
    await answered();
  });
  await press("Take it");
  await press(copy.returns.confirmWriteOff);
};

it("asks before it claims for a patch, sends nothing on No, and claims once on Yes", async () => {
  await press(CLAIM_IT);
  expect(drawer()?.querySelector("h2")?.textContent).toBe(`${CLAIM_IT}?`);
  await press(DISMISS.cancel);
  expect(drawer()).toBeNull();
  expect(sent).toEqual([]);

  await press(CLAIM_IT);
  await press(CLAIM_IT);
  expect(sent.map(({ did }) => did)).toEqual(["claim"]);
  expect(said).toEqual([copy.returns.claimed]);
  expect(drawer()).toBeNull();
});

it("asks at the drawer's foot before it writes a patch off, with why and its photograph", async () => {
  await fillWriteOff();
  expect(document.querySelectorAll("dialog")).toHaveLength(1);
  expect(sent).toEqual([]);
  await press(DISMISS.cancel);
  expect(drawer()?.querySelector("input")?.value).toBe("Torn base");

  await press(copy.returns.confirmWriteOff);
  await press(WRITE_IT_OFF);
  expect(sent.map(({ did, body }) => [did, body])).toEqual([["write-off", { reason: "Torn base", photo_id: PHOTO }]]);
  expect(said).toEqual([copy.returns.writtenOff]);
  expect(drawer()).toBeNull();
});

it.each([
  ["a claim", () => press(CLAIM_IT), CLAIM_IT],
  ["a write-off", fillWriteOff, WRITE_IT_OFF],
])("keeps the question of %s with why, and sends the same press under the same key", async (_what, opens, yes) => {
  answers = () => refusal("not_permitted", 403);
  await opens();
  await press(yes);
  expect(alert()).toBe(copy.errors.not_permitted);
  expect(said).toEqual([]);

  answers = () => Promise.reject(new TypeError("Failed to fetch"));
  await press(yes);
  expect(alert()).toBe(copy.errors.unconfirmed);
  answers = null;
  await press(yes);
  expect(sent).toHaveLength(3);
  expect(sent[2]?.key).toBe(sent[1]?.key);
  expect(said).toHaveLength(1);
  expect(drawer()).toBeNull();
});
