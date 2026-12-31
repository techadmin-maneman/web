// Operations · Supply plan in the console (apps/ops/src/supply-plan/; docs/decisions/0180-supply-plan.md): transfers
// and orders each with the figures behind it, approved at a quantity or a run of them together, rejected with why,
// decided ones saying what came of them, and the plan drafted again. Every name is made up.

import { act, createElement } from "react";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PageHead } from "../../apps/ops/src/frame/PageHead.tsx";
import { SupplyPlanScreen } from "../../apps/ops/src/supply-plan/SupplyPlanScreen.tsx";
import { supplyPlan as copy } from "../../apps/ops/src/content/supply-plan.ts";
import { dotted } from "../../packages/web-kit/kept-whole.ts";
import { answered } from "./render-hook.ts";
import { contractChecked } from "./contract-fetch.ts";
import { drawMessages } from "./draw-messages.ts";
import { QuestionDrawer } from "../../packages/ui/QuestionDrawer.tsx";
import { QuestionPlace } from "../../packages/ui/question-place.ts";

drawMessages();

/** Every item's lead time within the forecast, which looks 56 days ahead. */
const FORECAST_REACH = { past_horizon: [], forecast_days: 56 };

const LOAN = {
  id: "pl-1",
  kind: "transfer",
  consumable_code: "solvent",
  name: "Solvent",
  unit: "ml",
  sku: "bottle",
  sku_size: 100,
  city: "Gurgaon",
  from: "Delhi stockroom",
  to: "Gurgaon stockroom",
  to_kit: false,
  supplier: null,
  unit_price: null,
  currency: null,
  proposed: 5,
  quantity: null,
  usable: 0,
  need: 10,
  safety: 5,
  state: "proposed",
  reject_reason: null,
  po_number: null,
};
const ORDER = {
  ...LOAN,
  id: "pl-2",
  kind: "order",
  city: null,
  from: null,
  to: null,
  supplier: "Kesh Supplies",
  unit_price: 45000,
  currency: "INR",
  proposed: 24,
};

let page: HTMLDivElement;
let root: Root;
let posted: { path: string; body: unknown }[];
/** What the next write leaves the plan as, and the plan as the last one left it, which every read after it answers. */
let next: unknown;
let stands: unknown;
/** The writes refused, by path, as someone else had decided the line. */
let refused: readonly string[];
/** The writes made, by path, whose answer is a fault of the server's. */
let faulty: readonly string[];

/** A button on the page, or in the drawer a line opens, which is drawn in the document's body. */
const buttons = (text: string) =>
  [...document.body.querySelectorAll("button")].filter((each) => each.textContent.trim() === text);
const button = (text: string) => buttons(text)[0];

async function press(element: HTMLButtonElement | undefined) {
  await act(async () => {
    element?.click();
    await answered();
  });
}

function type(input: HTMLInputElement | null, value: string) {
  act(() => {
    if (input === null) return;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  openDialogsAsJsdomCan();
  posted = [];
  next = { ...FORECAST_REACH, lines: [LOAN, ORDER] };
  stands = next;
  refused = [];
  faulty = [];
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: RequestInit) => {
      const address = new URL(url, "https://ops.maneman.test");
      if (init?.method === "POST") {
        posted.push({ path: address.pathname, body: typeof init.body === "string" ? JSON.parse(init.body) : null });
        if (refused.includes(address.pathname)) {
          return Promise.resolve(Response.json({ error: { code: "order_state", request_id: "r-2" } }, { status: 409 }));
        }
        if (faulty.includes(address.pathname)) {
          faulty = [];
          return Promise.resolve(
            Response.json({ error: { code: "internal_error", request_id: "r-3" } }, { status: 500 }),
          );
        }
        stands = next;
        return Promise.resolve(Response.json(stands));
      }
      if (address.pathname === "/api/supply-plan") return Promise.resolve(Response.json(stands));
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

/** The page in a head with room for its actions, as the frame draws it: Draft again is the page's own. */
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
        createElement(QuestionPlace, { value: QuestionDrawer }, createElement(SupplyPlanScreen)),
      ),
    );
  });
  await answered();
}

describe("the supply plan", () => {
  it("lists transfers and orders with the figures behind each, and approves one at the quantity typed", async () => {
    await show();
    expect(page.textContent).toContain("Delhi stockroom");
    expect(page.textContent).toContain("Kesh Supplies");
    const cells = [...page.querySelectorAll("tr")].map((row) =>
      [...row.children].map((cell) => cell.textContent.replaceAll("\u00a0", " ")),
    );
    expect(cells).toContainEqual(["Solvent", "Delhi stockroom", "10 ml", "5 ml", "0 ml", "5 bottles"]);
    expect(cells).toContainEqual(["Solvent", "10 ml", "5 ml", "0 ml", "24 bottles", "Rs. 10,800"]);
    next = {
      ...FORECAST_REACH,
      lines: [
        { ...LOAN, state: "approved", quantity: 4 },
        { ...ORDER, state: "approved", quantity: 24, po_number: 7 },
      ],
    };
    await press(button("Solvent"));
    const quantity = document.body.querySelector<HTMLInputElement>('dialog input[inputmode="numeric"]');
    type(quantity, "4");
    await press(button(copy.approve));
    expect(posted).toEqual([]);
    const asked = document.querySelector("[data-question]")?.textContent.replaceAll("\u00a0", " ");
    expect(asked).toContain("Approve Solvent?");
    expect(asked).toContain("4 bottles · To Gurgaon stockroom");
    await press(buttons(copy.approve).at(-1));
    expect(posted).toEqual([{ path: "/api/supply-plan/lines/pl-1/approve", body: { quantity: 4 } }]);
    expect(document.body.textContent).toContain(copy.approvedSaid.transfer);
    expect(page.textContent).toContain(copy.draftedAs(copy.order(7)));
  });

  it.each([
    [{ ...LOAN, state: "approved", quantity: 4 }, "4 bottles", copy.states.approved],
    [{ ...ORDER, state: "rejected", reject_reason: "Bought last week" }, "24 bottles", "Bought last week"],
  ])(
    "opens a decided line to what it rested on and what became of it, with nothing to press",
    async (line, ...said) => {
      stands = { ...FORECAST_REACH, lines: [line] };
      await show();
      await press(
        document.querySelector<HTMLButtonElement>(`[aria-label="${copy.decided.open("Solvent")}"]`) ?? undefined,
      );
      const drawer = document.querySelector("dialog");
      for (const words of [copy.line.proposed, ...said])
        expect(drawer?.textContent.replaceAll("\u00a0", " ")).toContain(words);
      expect(drawer?.querySelector("input")).toBeNull();
      expect([...buttons(copy.approve), ...buttons(copy.reject)]).toEqual([]);
    },
  );

  it("rejects a line with why, and drafts the plan again", async () => {
    await show();
    next = { ...FORECAST_REACH, lines: [LOAN, { ...ORDER, state: "rejected", reject_reason: "Bought last week" }] };
    // The order's line, the second named Solvent.
    await press(buttons("Solvent")[1]);
    await press(button(copy.reject));
    // A step of the line's own drawer.
    expect(document.querySelectorAll("dialog")).toHaveLength(1);
    type(document.body.querySelector<HTMLInputElement>('dialog input[maxlength="200"]'), "Bought last week");
    await press(button(copy.confirmReject));
    expect(page.textContent).toContain(dotted(copy.states.rejected, "Bought last week"));
    next = { ...FORECAST_REACH, lines: [] };
    await press(button(copy.draft));
    expect(page.textContent).toContain(copy.none);
    expect(posted.map((each) => each.path)).toEqual(["/api/supply-plan/lines/pl-2/reject", "/api/supply-plan/draft"]);
  });

  it("keeps the lines approved before one that is refused, and says why it stopped", async () => {
    const tape = { ...LOAN, id: "pl-3", consumable_code: "tape_strips", name: "Tape strips" };
    stands = { ...FORECAST_REACH, lines: [LOAN, tape, ORDER] };
    await show();
    next = { ...FORECAST_REACH, lines: [{ ...LOAN, state: "approved", quantity: 5 }, tape, ORDER] };
    refused = ["/api/supply-plan/lines/pl-3/approve"];
    await press(button(copy.group.approveAll(2)));
    expect(posted).toEqual([]);
    await press(buttons(copy.group.approveAll(2)).at(-1));
    await answered();
    expect(posted.map((each) => each.path)).toEqual([
      "/api/supply-plan/lines/pl-1/approve",
      "/api/supply-plan/lines/pl-3/approve",
    ]);
    const transfers = page.querySelector('section[aria-labelledby="plan-transfer"]');
    // Said in the question, which stays over the line still to approve.
    expect(document.querySelector("dialog [role=alert]")?.textContent).toBe(copy.errors.order_state);
    expect(transfers?.textContent).toContain("Tape strips");
    expect(transfers?.textContent).not.toContain("Solvent");
    expect(page.querySelector("#plan-decided")?.closest("section")?.textContent).toContain("Solvent");
    expect(document.body.textContent).not.toContain(copy.group.approved(2));
  });

  it("asks of the lines left by their new number where one may have gone in, and says so", async () => {
    const tape = { ...LOAN, id: "pl-3", consumable_code: "tape_strips", name: "Tape strips" };
    const [solvent, strips] = [LOAN, tape].map((line) => ({ ...line, state: "approved", quantity: 5 }));
    stands = { ...FORECAST_REACH, lines: [LOAN, tape] };
    await show();
    next = { ...FORECAST_REACH, lines: [solvent, tape] };
    faulty = ["/api/supply-plan/lines/pl-3/approve"];
    await press(button(copy.group.approveAll(2)));
    await press(buttons(copy.group.approveAll(2)).at(-1));
    await answered();
    expect(document.querySelector("dialog [role=alert]")?.textContent).toBe(copy.errors.unconfirmed);
    expect(document.querySelector("dialog h2")?.textContent).toBe(copy.group.check(1, "Gurgaon stockroom"));
    next = { ...FORECAST_REACH, lines: [solvent, strips] };
    await press(buttons(copy.approve).at(-1));
    await answered();
    expect(document.querySelector("dialog")).toBeNull();
    expect(posted.map((each) => each.path)).toEqual([
      "/api/supply-plan/lines/pl-1/approve",
      "/api/supply-plan/lines/pl-3/approve",
      "/api/supply-plan/lines/pl-3/approve",
    ]);
    expect(document.body.textContent).toContain(copy.group.approved(2));
  });

  it("names a kit by whose it is, apart from a stockroom of the same name", async () => {
    const room = { ...LOAN, to: "Imran Qureshi" };
    stands = { ...FORECAST_REACH, lines: [room, { ...room, id: "pl-3", to_kit: true }] };
    await show();
    const heads = [...page.querySelectorAll('th[scope="colgroup"]')].map((head) => head.textContent);
    expect(heads).toEqual(["Imran Qureshi", copy.kitOf("Imran Qureshi")]);
  });
});
