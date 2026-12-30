// The code on a hair patch asked of the client (apps/app/src/home/fit-answers.ts), under Home read again at any moment:
// presses, answers late or lost, a code put on or taken off elsewhere, and a price that goes, in seeded random orders.
// Whatever the order, one call is out at a time, no code is typed over one already on, a refusal is not said once Home
// shows the thing done, the rows add up, and the panel ends on what the API holds.

import { act, createElement, type ContextType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { booking, live } from "../../apps/app/src/content.ts";
import { FitApprovalPanel } from "../../apps/app/src/home/FitApprovalPanel.tsx";
import { SessionContext } from "../../apps/app/src/session.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

const LOST = { ok: false, status: 0, code: "offline" };
const LIST = 2_500_000;
const OFF = 100_000;

const price = (amount: number) => ({ amount, amount_ex_gst: amount, gst_percent: 0 });
/** The approval as the API gives it, with `code` on it, or with no price that day. */
const approvalOf = (code: string | null, priced = true) => ({
  ...{ state: "asked", asks: 1, product: "natural", product_name: "Mane Man Natural", add_ons: [], parts: null },
  ...{ code, advance: null, advance_paid_on: null },
  price: priced ? price(code === null ? LIST : LIST - OFF) : null,
  list_price: priced ? price(LIST) : null,
  list_parts: priced ? { hair_system: price(2_300_000), service_visit: price(200_000) } : null,
});

/** What the API holds, and the one call out: what it does there, and its answer. */
const server = vi.hoisted(() => ({
  code: null as string | null,
  out: [] as { act: () => unknown; answer: (given: unknown) => void }[],
}));
const calling = vi.hoisted(
  () => (act: () => unknown) =>
    new Promise((answer) => {
      server.out.push({ act, answer });
    }),
);
vi.mock("../../apps/app/src/api.ts", async (real) => ({
  ...(await real<object>()),
  api: {
    enterFitCode: (_: string, code: string) =>
      calling(() => {
        if (server.code !== null) return { ok: false, status: 409, code: "already_discounted" };
        server.code = code;
        return { ok: true, status: 200, body: approvalOf(code) };
      }),
    removeFitCode: () =>
      calling(() => {
        const none = server.code === null;
        server.code = null;
        return none ? { ok: false, status: 404, code: "not_found" } : { ok: true, status: 204 };
      }),
  },
}));

let page: HTMLDivElement;
let root: Root;

const read = (priced = true) => {
  const visit = { id: "v1", type: "first_fit", fit_approval: approvalOf(server.code, priced) } as never;
  const session = { me: {}, refresh: vi.fn() } as unknown as ContextType<typeof SessionContext>;
  act(() => {
    root.render(
      createElement(
        SessionContext,
        { value: session },
        createElement(FitApprovalPanel, { visit, technician: "Imran" }),
      ),
    );
  });
};
const start = (code: string | null) => {
  server.code = code;
  server.out = [];
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  read();
};
const stop = () => {
  act(() => {
    root.unmount();
  });
  page.remove();
};

const sheet = () => document.querySelector<HTMLDialogElement>("dialog[open]");
const named = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const add = () => named(booking.priceTable.addCode);
const cross = () => named(booking.priceTable.removeCode);
const alerts = () => [...document.querySelectorAll('[role="alert"]')].map((each) => each.textContent).join();
const press = (button: Element | null | undefined) => {
  act(() => {
    (button as HTMLButtonElement | null | undefined)?.click();
  });
};
const type = (words: string) => {
  const box = sheet()?.querySelector("input");
  if (!box) return;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, words);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const inSheet = (words: string) =>
  [...(sheet()?.querySelectorAll("button") ?? [])].find((b) => b.textContent === words);
const apply = () => {
  press(sheet()?.querySelector('button[type="submit"]'));
};
/** Answers the call out: done there and said, done and its answer lost, or never reached. */
const answer = async (how: "said" | "lost" | "never") => {
  const [call] = server.out.splice(0, 1);
  if (call === undefined) return;
  const given = how === "never" ? LOST : call.act();
  await act(async () => {
    call.answer(how === "said" ? given : LOST);
    await Promise.resolve();
  });
};

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
});
afterEach(stop);

const errors = booking.pay.code.errors;

it("puts a code on from the sheet and takes it off again, the keyboard going to the row's other button", async () => {
  start(null);
  act(() => {
    add()?.focus();
  });
  press(add());
  apply();
  expect(server.out).toHaveLength(0);
  expect(sheet()?.textContent).toContain("Enter a code");
  type("tenoff");
  apply();
  apply();
  expect(server.out).toHaveLength(1);
  await answer("never");
  expect(alerts()).toBe(errors.offline);
  expect(sheet()?.querySelector("input")?.value).toBe("tenoff");
  apply();
  await answer("said");
  expect(sheet()).toBeNull();
  expect(document.activeElement).toBe(cross());
  expect(page.textContent).toContain("−Rs. 1,000");
  press(cross());
  press(cross());
  expect(server.out).toHaveLength(1);
  await answer("said");
  expect(document.activeElement).toBe(add());
  // The parts stay, though Home has not been read again.
  expect(page.textContent).toContain("Rs. 23,000");
  expect(page.textContent).toContain(live.fitApproval.pay("Rs. 25,000"));
});

it("drops what was typed on Cancel, and keeps it while Home is read again with nothing changed", () => {
  start(null);
  press(add());
  type("ten");
  read();
  expect(sheet()?.querySelector("input")?.value).toBe("ten");
  press(inSheet("Cancel"));
  expect(sheet()).toBeNull();
  press(add());
  expect(sheet()?.querySelector("input")?.value).toBe("");
});

it("mends a lost answer by the next read, and says nothing where the read came first", async () => {
  start(null);
  press(add());
  type("tenoff");
  apply();
  await answer("lost");
  expect(alerts()).toBe(errors.offline);
  read();
  expect([sheet(), alerts(), cross() !== null]).toEqual([null, "", true]);

  press(cross());
  server.out[0]?.act();
  read();
  await answer("never");
  expect([alerts(), add() !== null]).toEqual(["", true]);
});

/** The same numbers for the same seed. */
const randomOf = (seed: number) => () => {
  seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
  return seed / 2_147_483_648;
};
const paise = (words = "") => Number(words.replace(/[^\d]/g, "")) * 100 * (words.startsWith("−") ? -1 : 1);

/** What the browser says of a sheet's own history entry comes after the press that closed it, as between two presses. */
const landed = () =>
  act(async () => {
    await new Promise((done) => {
      setTimeout(done, 2);
    });
  });

/** What holds after every step, whatever came before it. */
function holds(at: string) {
  expect(server.out.length, `${at}: one call at a time`).toBeLessThanOrEqual(1);
  const typing = sheet() !== null && server.out.length === 0;
  const on = cross() !== null;
  expect(typing && on, `${at}: typed over a code`).toBe(false);
  if (alerts() !== "") expect(sheet() !== null, `${at}: ${alerts()}`).toBe(!on);
  const cells = [...page.querySelectorAll('[role="cell"]')].map((cell) => paise(cell.textContent));
  const total = cells.pop() ?? 0;
  expect(
    cells.reduce((sum, each) => sum + each, 0),
    `${at}: adds up`,
  ).toBe(total);
}

it("holds in any order of presses, reads and answers", async () => {
  for (let seed = 1; seed <= 60; seed += 1) {
    const random = randomOf(seed);
    const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)] as T;
    start(pick([null, "OLD"]));
    const steps: Readonly<Record<string, () => unknown>> = {
      add: () => {
        press(add());
      },
      apply: () => {
        type("tenoff");
        apply();
      },
      cancel: () => {
        press(inSheet("Cancel"));
      },
      remove: () => {
        press(cross());
      },
      read: () => {
        read();
      },
      unpriced: () => {
        read(false);
      },
      elsewhere: () => {
        server.code = pick([null, "OTHER"]);
      },
      said: () => answer("said"),
      lost: () => answer("lost"),
      never: () => answer("never"),
    };
    const done: string[] = [];
    for (let step = 0; step < 25; step += 1) {
      const name = pick(Object.keys(steps));
      done.push(name);
      const wasOpen = sheet() !== null;
      await steps[name]?.();
      if (wasOpen && sheet() === null) await landed();
      holds(`seed ${String(seed)}, ${done.join(" ")}`);
    }
    while (server.out.length > 0) await answer(pick(["said", "lost"]));
    read();
    expect(cross() !== null, `seed ${String(seed)}, ${done.join(" ")}: as the API holds it`).toBe(server.code !== null);
    if (seed < 60) stop();
  }
});
