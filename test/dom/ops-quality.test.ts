// Operations · Quality in the console (apps/ops/src/quality/; docs/decisions/0187-recalls.md): a lot recalled with
// why, a recall opened to where its stock is and who wears it, and one closed; failure rates grouped each way, and the
// value at risk with what to do (docs/decisions/0188-failure-rates-and-value-at-risk.md). Every name is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QualityScreen } from "../../apps/ops/src/quality/QualityScreen.tsx";
import { quality as copy } from "../../apps/ops/src/content/quality.ts";
import { CLOSE, DISMISS } from "../../packages/ui/words.ts";
import { keptWhole } from "../../packages/web-kit/kept-whole.ts";
import { answered } from "./render-hook.ts";
import { PageHead } from "../../apps/ops/src/frame/PageHead.tsx";
import { contractChecked } from "./contract-fetch.ts";
import { QuestionDrawer } from "../../packages/ui/QuestionDrawer.tsx";
import { QuestionPlace } from "../../packages/ui/question-place.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";

drawMessages();

const RECALL = {
  id: "rc-1",
  number: 1,
  lot_id: "lot-1",
  lot_code: "BAD-0921",
  consumable_code: "hs-1",
  name: "Essential 8x10",
  unit: "piece",
  sku: "piece",
  sku_size: 1,
  reason: "Supplier warned of shedding",
  raised_at: "2026-09-21T06:30:00.000Z",
  closed_at: null,
};
const DETAIL = {
  ...RECALL,
  held: [{ place_id: "central", place: "Warehouse", quantity: 2 }],
  worn: [
    {
      piece_id: "piece-1",
      piece_code: "MM-ESS-0000001-A",
      person_id: "p-1",
      person: "Rohit Malhotra",
      due_on: "2026-09-21",
    },
  ],
  clients: 1,
};
const BOOK = {
  recalls: [RECALL],
  lots: [{ id: "lot-2", lot_code: "OK-1", consumable_code: "hs-1", name: "Essential 8x10" }],
};

const GROUP = { name: "Essential 8x10", fitted: 8, failed: 1, rate_percent: 12.5 };
const RATES = {
  since: "2025-09-21",
  fewest_fitted: 10,
  by_code: [GROUP],
  by_lot: [{ ...GROUP, name: "Essential 8x10 · BAD-0921" }],
  by_supplier: [{ ...GROUP, name: "Lumina Hair Co" }],
  by_technician: [{ ...GROUP, name: "Imran Qureshi" }],
  by_reason: [{ ...GROUP, name: "Edges lifting" }],
};
const RISK = {
  total_value: 335000,
  lots: [
    {
      place_id: "central",
      place: "Warehouse",
      consumable_code: "solvent",
      name: "Solvent",
      unit: "ml",
      lot_id: "lot-9",
      lot_code: "SOON",
      expires_on: "2026-10-01",
      quantity: 62,
      value: 310000,
      suggestion: "move",
      move_to: "Imran Qureshi",
    },
  ],
};

let page: HTMLDivElement;
let root: Root;
let posted: { path: string; body: unknown }[];
let answers: unknown[];
/** How the next write is refused instead. */
let refusal: { status: number; code: string } | null;
/** Each recall as it now stands, by its ID. */
let recalls: Record<string, typeof DETAIL | (Omit<typeof DETAIL, "closed_at"> & { closed_at: string })>;

// Start a recall opens its form in a drawer, drawn over the page: buttons are looked for in the document.
const view = (words: string) =>
  [...page.querySelectorAll('[role="radio"]')].find((each) => each.textContent.startsWith(words));
const recallRow = () => page.querySelector(`button[aria-label="${copy.view(copy.number(1))}"]`);
const button = (text: string) =>
  [...document.body.querySelectorAll("button")].find((each) => each.textContent.trim() === text);

/** The question's own button, drawn after the one that asked. */
const yesTo = (text: string) =>
  [...document.body.querySelectorAll("button")].filter((each) => each.textContent.trim() === text).at(-1);

async function press(element: Element | null | undefined) {
  await act(async () => {
    (element as HTMLElement | null | undefined)?.click();
    await answered();
  });
  await answered();
}

function type(input: HTMLInputElement | null, value: string) {
  act(() => {
    if (input === null) return;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  window.history.replaceState(null, "", "/quality");
  openDialogsAsJsdomCan();
  posted = [];
  answers = [];
  refusal = null;
  recalls = { "rc-1": DETAIL };
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: RequestInit) => {
      const address = new URL(url, "https://ops.maneman.test");
      if (init?.method === "POST") {
        posted.push({ path: address.pathname, body: typeof init.body === "string" ? JSON.parse(init.body) : null });
        if (refusal !== null) {
          const { status, code } = refusal;
          refusal = null;
          return Promise.resolve(Response.json({ error: { code, request_id: "r-2" } }, { status }));
        }
        return Promise.resolve(Response.json(answers.shift() ?? DETAIL));
      }
      if (address.pathname === "/api/recalls") return Promise.resolve(Response.json(BOOK));
      const recall = recalls[address.pathname.replace("/api/recalls/", "")];
      if (recall !== undefined) return Promise.resolve(Response.json(recall));
      if (address.pathname === "/api/quality/failures") return Promise.resolve(Response.json(RATES));
      if (address.pathname === "/api/stock/expiry-risk") return Promise.resolve(Response.json(RISK));
      return Promise.resolve(Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 }));
    }),
  );
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

/** The page in a head with room for its actions, as the frame draws it: Start a recall is the page's own. */
async function show() {
  const actions = document.createElement("div");
  document.body.append(actions);
  const head = {
    setSub: () => undefined,
    setOver: () => undefined,
    setRecord: () => undefined,
    setHeading: () => undefined,
    setRecordHead: () => undefined,
    actions,
    aside: null,
  };
  act(() => {
    root.render(
      createElement(
        PageHead.Provider,
        { value: head },
        createElement(QuestionPlace, { value: QuestionDrawer }, createElement(QualityScreen)),
      ),
    );
  });
  await answered();
}

describe("the Quality page", () => {
  it("heads its three views with what is at risk, how often fits fail and the recalls open", async () => {
    await show();
    const figures = page.textContent;
    expect(figures).toContain("Rs. 3,350");
    expect(figures).toContain(copy.figures.lots(1));
    expect(figures).toContain(copy.figures.ofFitted(1, 8));
    expect(figures).toContain(copy.figures.raised(1));
    expect(view(copy.risk)?.getAttribute("aria-checked")).toBe("true");
  });

  it("opens the recalls from their figure alone, the keyboard on the list's title, and again while it is shown", async () => {
    await show();
    const tiles = [...page.querySelectorAll("button")].filter((each) =>
      each.textContent.includes(copy.figures.recalls),
    );
    expect(tiles).toHaveLength(1);
    for (const press of ["first", "again"]) {
      act(() => {
        tiles[0]?.focus();
        tiles[0]?.click();
      });
      expect(view(copy.recalls)?.getAttribute("aria-checked"), press).toBe("true");
      expect(document.activeElement?.id, press).toBe("quality-recalls");
    }
  });

  it("opens a recall to where its stock is and who wears it, and closes it", async () => {
    await show();
    await press(view(copy.recalls));
    expect(page.textContent).toContain(copy.number(1));
    await press(recallRow());
    const drawer = document.body.querySelector("dialog");
    expect(drawer?.textContent).toContain(copy.reach({ amount: "2 pieces", places: 1 }, 1));
    expect(drawer?.textContent).toContain("Warehouse");
    expect(drawer?.textContent).toContain("Rohit Malhotra");
    answers = [{ ...DETAIL, closed_at: "2026-09-22T06:30:00.000Z" }];
    await press(button(copy.close));
    expect(document.body.textContent).toContain(copy.askClose);
    expect(posted).toEqual([]);
    await press(yesTo(copy.close));
    expect(posted).toEqual([{ path: "/api/recalls/rc-1/close", body: null }]);
    expect(document.body.textContent).toContain(copy.closedSaid);
    expect(button(copy.close)).toBeUndefined();
    // The button has gone: the keyboard is on the drawer's title.
    expect(document.activeElement).toBe(document.body.querySelector("dialog h2"));
  });

  it("says a recall may be closed, never that it failed, where the server broke as it was", async () => {
    await show();
    await press(view(copy.recalls));
    await press(recallRow());
    refusal = { status: 500, code: "internal_error" };
    await press(button(copy.close));
    await press(yesTo(copy.close));
    expect(document.body.textContent).toContain(copy.errors.unconfirmed);
    expect(document.body.textContent).toContain(copy.askClose);
    await press(yesTo(copy.close));
    expect(posted).toHaveLength(2);
    expect(document.body.textContent).toContain(copy.closedSaid);
  });

  it("books a replacement as a step of the recall's own drawer, and Back shows the recall", async () => {
    await show();
    await press(view(copy.recalls));
    await press(recallRow());
    await press(document.body.querySelector(`button[aria-label="${copy.bookFreeLabel("Rohit Malhotra")}"]`));
    expect(document.body.querySelectorAll("dialog")).toHaveLength(1);
    const shown = () => document.body.querySelector("[data-drawer-part]:not([hidden]) h2")?.textContent;
    expect(shown()).toContain("Rohit Malhotra");
    await press(document.body.querySelector(`[data-drawer-part]:not([hidden]) button[aria-label="${DISMISS.back}"]`));
    expect(document.body.querySelectorAll("dialog")).toHaveLength(1);
    expect(shown()).toContain(copy.number(1));
  });

  it("shows a recall opened again as it now stands: closed by a colleague since", async () => {
    await show();
    await press(view(copy.recalls));
    await press(recallRow());
    expect(button(copy.close)).toBeDefined();
    await press(document.body.querySelector(`dialog button[aria-label="${CLOSE}"]`));
    expect(document.body.querySelector("dialog")).toBeNull();
    recalls["rc-1"] = { ...DETAIL, closed_at: "2026-09-22T06:30:00.000Z" };
    await press(recallRow());
    expect(button(copy.close)).toBeUndefined();
    expect(document.body.querySelector("dialog")?.textContent).toContain("Rohit Malhotra");
  });

  it("recalls a lot with why", async () => {
    await show();
    await press(button(copy.raise));
    type(document.body.querySelector<HTMLInputElement>('input[maxlength="200"]'), "Supplier warned of shedding");
    recalls["rc-2"] = { ...DETAIL, id: "rc-2", number: 2, lot_id: "lot-2", lot_code: "OK-1" };
    answers = [recalls["rc-2"]];
    await press(button(copy.confirmRaise));
    expect(posted).toEqual([]);
    // Asked at the foot of the same drawer, what was typed still in view.
    expect(document.body.querySelectorAll("dialog")).toHaveLength(1);
    expect(document.body.textContent).toContain(copy.askRaise(copy.lotLabel("Essential 8x10", "OK-1")));
    expect(document.body.querySelector<HTMLInputElement>('input[maxlength="200"]')?.value).toContain("Supplier warned");
    await press(button(copy.raiseLot("OK-1")));
    expect(posted).toEqual([
      { path: "/api/recalls", body: { lot_id: "lot-2", reason: "Supplier warned of shedding" } },
    ]);
    expect(document.body.textContent).toContain(copy.raisedSaid);
    // Its drawer opens over the recalls, whichever view it was started from.
    expect(document.body.querySelector("dialog")?.textContent).toContain(copy.lotLabel("Essential 8x10", "OK-1"));
    expect(view(copy.recalls)?.getAttribute("aria-checked")).toBe("true");
  });

  it("groups failure rates each way, and says what will expire unused and what to do", async () => {
    await show();
    expect(page.textContent).toContain(copy.moveTo("Imran Qureshi"));
    expect(page.textContent).toContain("Warehouse");
    expect(page.textContent).toContain(keptWhole("62 ml"));
    await press(view(copy.failures));
    expect(page.textContent).toContain(copy.allFitted);
    const select = [...page.querySelectorAll("select")].find((each) =>
      [...each.options].some((option) => option.value === "technician"),
    );
    act(() => {
      if (select === undefined) return;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(select, "technician");
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(page.textContent).toContain("Imran Qureshi");
    act(() => {
      if (select === undefined) return;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(select, "reason");
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(page.textContent).toContain("Edges lifting");
  });
});
