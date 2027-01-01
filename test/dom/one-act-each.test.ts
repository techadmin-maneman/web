// An answer is said at the press it answers, and closes nothing else begun meanwhile: a launch looked at in Areas
// (apps/ops/src/areas/Waiting.tsx), who has a task (apps/ops/src/tasks/TaskActions.tsx), and a client's report, its
// photograph and its words (apps/app/src/issues/IssueActions.tsx). Every name and number is made up.

import { act, createElement, type ContextType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ChatThread } from "../../apps/ops/src/care/care-api.ts";
import type { Issue } from "../../apps/app/src/api.ts";
import { issues, live } from "../../apps/app/src/content.ts";
import { FitApprovalPanel } from "../../apps/app/src/home/FitApprovalPanel.tsx";
import { SignOffPanel } from "../../apps/app/src/home/SignOffPanel.tsx";
import { IssueActions } from "../../apps/app/src/issues/IssueActions.tsx";
import { SessionContext } from "../../apps/app/src/session.ts";
import { ARJUN } from "../../e2e/ops/fixtures/chats.ts";
import type { Task } from "../../apps/ops/src/api.ts";
import { useLaunch } from "../../apps/ops/src/areas/Waiting.tsx";
import { StaffNotes } from "../../apps/ops/src/clients/StaffNotes.tsx";
import { clientAlerts, staffNotes } from "../../apps/ops/src/content/client-notes.ts";
import { useWriting } from "../../apps/ops/src/care/Composer.tsx";
import { ClientAlerts } from "../../apps/ops/src/clients/ClientAlerts.tsx";
import { CustomOrders } from "../../apps/ops/src/clients/CustomOrders.tsx";
import { dispatch, tasks } from "../../apps/ops/src/content.ts";
import { numberChanges } from "../../apps/ops/src/content/decisions.ts";
import { askLink } from "../../apps/ops/src/content/common.ts";
import { customOrders } from "../../apps/ops/src/content/custom-orders.ts";
import type { Notice } from "../../apps/ops/src/dispatch/landing.ts";
import { useClientCalls } from "../../apps/ops/src/dispatch/useBoardCalls.ts";
import { NumberChangesScreen } from "../../apps/ops/src/number-changes/NumberChangesScreen.tsx";
import { contractChecked, spoiltOnItsWay } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { OwnerBar } from "./in-task-bar.ts";
import { answered, renderHook } from "./render-hook.ts";
import { DISMISS, LEAVING, states, withoutRetry } from "../../packages/ui/words.ts";

vi.mock("../../apps/app/src/issues/small-photo.ts", () => ({ readable: (file: File) => Promise.resolve(file) }));

const ANIL = "anil@maneman.in";
const SUBJECT = "Manoj Iyer";
const ID = (at: number) => `96000000-0000-4000-8000-00000000000${String(at)}`;
let clients = 0;
/**
 * A client no other case reads: a write has the page read again a moment later, and that read, left unanswered as its
 * case ends, would be shared by the next to ask for the same.
 */
const aClient = () => `22000000-0000-4000-8000-0000000001${String((clients += 1)).padStart(2, "0")}`;
const REFUSED = () => Response.json({ error: { code: "internal_error", request_id: "r" } }, { status: 500 });

/** Whose API a path is. */
const SURFACE = (path: string) => (/^\/api\/(visits|me)\//.test(path) ? "client" : "ops");

let page: HTMLDivElement;
let root: Root;
/** Each call out, by its path, answered when the test says. */
let out: { path: string; answer: (response: Response) => void }[];

const answer = async (path: string, response: Response) => {
  await act(async () => {
    out.find((each) => each.path.includes(path))?.answer(response);
    await Promise.resolve();
  });
  await answered();
};
const button = (words: string) =>
  [...document.querySelectorAll("button")].find((each) => each.textContent.trim().startsWith(words));
const press = async (words: string) => {
  act(() => {
    button(words)?.click();
  });
  await answered();
};

drawMessages();

beforeEach(() => {
  openDialogsAsJsdomCan();
  out = [];
  vi.stubGlobal(
    "fetch",
    contractChecked(
      SURFACE,
      (url) =>
        new Promise<Response>((resolve) => {
          out.push({ path: new URL(url, "https://ops.maneman.test").pathname, answer: resolve });
        }),
    ),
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

it.each(["taken", "refused"])("asks about the launch pressed last, the one before it %s late", async (how) => {
  type Area = Parameters<ReturnType<typeof useLaunch>["preview"]>[0];
  const area = (pincode: string) => ({ pincode, waiting: 1, launched_at: null }) as unknown as Area;
  const hook = renderHook(() => useLaunch("2027-03-01", () => undefined));
  act(() => {
    void hook.current().preview(area("122001"));
    void hook.current().preview(area("122002"));
  });
  const looked = (pincode: string, alerts: number) =>
    Response.json({ pincode, waiting: 1, in_city: 0, alerts, launched: false, city_off: false });
  await answer("122002", looked("122002", 2));
  await answer("122001", how === "taken" ? looked("122001", 9) : REFUSED());
  expect(hook.current().launching).toMatchObject({ area: { pincode: "122002" }, preview: { alerts: 2 } });
  expect(hook.current().refused).toBeNull();
});

it.each(["taken", "refused"])(
  "opens no other step of a task while Take is on its way, and does once it is %s",
  async (how) => {
    const task = {
      id: "96000000-0000-4000-8000-000000000071",
      person: { id: "22000000-0000-4000-8000-000000000030", name: SUBJECT },
      facts: { group: "recall_call" },
      detail: null,
      since: "2027-09-16T07:30:00.000Z",
      due: "2027-09-17T07:30:00.000Z",
      owner: null,
    } as unknown as Task;
    const onOwner = vi.fn();
    act(() => {
      root.render(
        createElement(OwnerBar, {
          ...{ group: "recall_call", task, subject: SUBJECT, owner: null, me: ANIL, staff: [ANIL], mayOwn: true },
          ...{ closable: true, onOwner, onClosed: () => undefined },
        }),
      );
    });
    await press(tasks.owner.take);
    await press(tasks.owner.give);
    expect(document.querySelector("dialog[open]")).toBeNull();
    await answer("owner", how === "taken" ? Response.json({ owner: ANIL }) : REFUSED());
    expect(onOwner).toHaveBeenCalledTimes(how === "taken" ? 1 : 0);
    await press(tasks.owner.give);
    // The step loads as it is first opened.
    await vi.waitFor(async () => {
      await answered();
      expect(document.querySelector("dialog[open]") !== null).toBe(true);
    });
    // Pressed again now, it would undo what is being done.
    expect(document.querySelector("[data-messages] [role=alert]")).toBeNull();
  },
);

it("says a photograph's refusal beneath it, and sends no update while it is on its way", async () => {
  const issue: Issue = {
    ...{ kind: "report", id: ID(7), reference: "MM-ISS-0042", category: "itching", state: "open", visit_id: null },
    ...{ raised_at: "2030-09-19T04:30:00.000Z", text: "It itches.", photos: 0, events: [] },
  };
  act(() => {
    root.render(createElement(IssueActions, { issue, reference: "MM-ISS-0042", onChanged: () => undefined }));
  });
  const box = page.querySelector("textarea");
  act(() => {
    if (box === null) return;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(box, "It lifts at the left.");
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const pick = page.querySelector<HTMLInputElement>('input[type="file"]');
  act(() => {
    if (pick === null) return;
    Object.defineProperty(pick, "files", { value: [new File(["photo"], "a.jpg", { type: "image/jpeg" })] });
    pick.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await answered();
  await press(issues.page.send);
  expect(out.map(({ path }) => path)).toEqual(["/api/me/problems/MM-ISS-0042/photos"]);
  await answer("photo", REFUSED());
  // No answer that says: the log is read, and has none.
  await act(async () => {
    out.at(-1)?.answer(Response.json({ issues: [issue] }));
    await answered();
  });
  const refusal = page.querySelector("[role=alert]");
  expect(refusal?.textContent).toBe(issues.page.failed);
  expect((refusal?.compareDocumentPosition(box as Node) ?? 0) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // The next act's own, sent once the last is settled by the log.
  await press(issues.page.send);
  expect(page.querySelectorAll("[role=alert]")).toHaveLength(0);
});

/** A panel of Home's card, for the visit under way. */
const onHome = (panel: typeof SignOffPanel | typeof FitApprovalPanel, visit: object) => {
  const session = { me: { guarantee_days: 30 }, refresh: () => undefined } as unknown as ContextType<
    typeof SessionContext
  >;
  const drawn = createElement(panel, {
    visit: { id: "v-1", type: "first_fit", ...visit } as never,
    technician: "Imran",
  });
  act(() => {
    root.render(createElement(SessionContext, { value: session }, drawn));
  });
};
const failedLines = () => [...page.querySelectorAll("[role=alert]")].map((each) => each.textContent);

it("holds Not right while Happy is on its way, and does not say one's refusal under the other", async () => {
  const copy = live.signOff;
  onHome(SignOffPanel, { sign_off: { state: "asked", asks: 1, flag_text: null, signed_at: null } });
  for (const box of page.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')) {
    act(() => {
      box.click();
    });
  }
  await press(copy.happy);
  await press(copy.notRight);
  expect(page.querySelector("textarea")).toBeNull();
  await answer("sign-off", REFUSED());
  expect(failedLines()).toEqual([copy.failed]);
  await press(copy.notRight);
  expect(page.querySelector("textarea")).not.toBeNull();
  expect(failedLines()).toEqual([]);
});

it("does not say a payment failed while the hair patch is being sent back", async () => {
  const copy = live.fitApproval;
  const price = { amount: 100, amount_ex_gst: 100, gst_percent: 0 };
  onHome(FitApprovalPanel, {
    fit_approval: { state: "asked", price, list_price: price, parts: null, add_ons: [], code: null, advance: null },
  });
  await press(copy.pay("Rs. 1"));
  await answer("fit-approval/pay", REFUSED());
  expect(failedLines()).toEqual([copy.failed]);
  await press(copy.notThisOne);
  expect(failedLines()).toEqual([]);
});

it("keeps the note begun while a reply was on its way", async () => {
  const hook = renderHook(() =>
    useWriting(
      { conversation: { id: "c-1" }, items: [] } as unknown as ChatThread,
      false,
      () => undefined,
      () => undefined,
    ),
  );
  act(() => {
    hook.current().setText("On our way.");
  });
  act(() => {
    void hook.current().send();
  });
  await answered();
  act(() => {
    hook.current().setText("Prefers mornings");
  });
  await answer("", Response.json({ conversation: ARJUN, items: [], close_reason: null, piece_report: null }));
  expect(hook.current().busy).toBe(false);
  expect(hook.current().text).toBe("Prefers mornings");
});

it.each(["taken", "refused"])(
  "holds a note's drawer while its change is on its way, %s with nothing typed lost",
  async (how) => {
    const note = (id: string, body: string) => ({ id, body, written_by: ANIL, written_at: "2027-03-01T05:00:00.000Z" });
    const notes = [note(ID(1), "Parks at the back"), note(ID(2), "Has a dog")];
    act(() => {
      root.render(createElement(StaffNotes, { clientId: aClient() }));
    });
    await answer("notes", Response.json({ notes }));
    await press(staffNotes.change);
    const box = () => document.querySelector<HTMLTextAreaElement>("dialog[open] textarea");
    expect(page.querySelector("ul textarea")).toBeNull();
    expect(box()?.value).toBe("Parks at the back");
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(box(), "Parks by the gate");
      box()?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    out = [];
    await press(staffNotes.save);
    await press(DISMISS.cancel);
    expect(box()?.value).toBe("Parks by the gate");
    const changed = [note(ID(3), "Parks by the gate"), notes[1]];
    await answer("notes", how === "taken" ? Response.json({ notes: changed }, { status: 201 }) : REFUSED());
    if (how === "taken") {
      expect(box()).toBeNull();
      expect(document.querySelector("[data-messages]")?.textContent).toContain("Saved");
      expect(page.textContent).toContain("Parks by the gate");
      return;
    }
    expect(box()?.value).toBe("Parks by the gate");
    await press(DISMISS.cancel);
    expect(document.body.textContent).toContain(LEAVING.asks.changing);
    expect(box()?.value).toBe("Parks by the gate");
  },
);

it.each([
  { how: "whose answer never came", first: () => spoiltOnItsWay(502) },
  {
    how: "that failed once written",
    first: () => Response.json({ error: { code: "internal_error", request_id: "r" } }, { status: 500 }),
  },
])("holds the box of a note's change $how, and never says somebody else made it", async ({ first }) => {
  const note = { id: ID(1), body: "Parks at the back", written_by: ANIL, written_at: "2027-03-01T05:00:00.000Z" };
  act(() => {
    root.render(createElement(StaffNotes, { clientId: aClient() }));
  });
  await answer("notes", Response.json({ notes: [note] }));
  await press(staffNotes.change);
  const box = () => document.querySelector<HTMLTextAreaElement>("dialog[open] textarea");
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(box(), "Parks by the gate");
    box()?.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const superseded = Response.json({ error: { code: "superseded", request_id: "r" } }, { status: 409 });
  for (const reply of [first(), superseded]) {
    out = [];
    await press(staffNotes.save);
    await answer("notes", reply);
    expect([box()?.value, box()?.disabled]).toEqual(["Parks by the gate", true]);
    expect(document.body.textContent).toContain(staffNotes.errors.unconfirmed);
    expect(document.body.textContent).not.toContain(staffNotes.errors.superseded);
  }
});

const CLIENT = "22000000-0000-4000-8000-000000000030";
const messages = () => document.querySelector("[data-messages]")?.textContent ?? "";
const drawer = () => document.querySelector("dialog[open] h2")?.textContent;

it("keeps the custom order being raised as another's payment link is sent", async () => {
  const order = {
    ...{ id: "co-1", number: 7, product: "essential", base_width_in: 7.5, base_length_in: 9, colour: "1B" },
    ...{ grey_percent: 30, density_percent: 120, note: null, supplier_id: "sup-1", supplier_price: 15000 },
    ...{ currency: "USD", amount: 4500000, promised_on: null, status: "awaiting_payment", short_url: null },
    ...{ link_sent_at: null, paid_at: null, paid_by: null, po_number: null, po_id: null, piece_at: null },
    ...{ refund_reason: null, raised_at: "2027-03-01T05:00:00.000Z", may_cancel: true },
  };
  const book = (link_sent_at: string | null) => ({
    orders: [{ ...order, link_sent_at }],
    suppliers: [{ id: "sup-1", name: "Lumina Hair Co", currency: "USD" }],
    ...{ profile_ready: true, first_fit_paid_at: null },
  });
  act(() => {
    root.render(createElement(CustomOrders, { clientId: CLIENT }));
  });
  await answer("custom-orders", Response.json(book(null)));
  await press(customOrders.sendAgain);
  const { title, yes } = askLink("Rs. 45,000");
  expect(drawer()).toBe(title);
  await press(yes);
  await press(customOrders.raise.open);
  await answer("send-link", Response.json(book("2027-03-01T05:20:00.000Z")));
  expect(messages()).toContain(customOrders.sent);
  expect(drawer()).toBe(customOrders.raise.title);
});

it("keeps the number change opened since open, as the one before it is approved", async () => {
  const change = (at: number, name: string) => ({
    ...{ id: ID(at), name, person_id: `22000000-0000-4000-8000-00000000003${String(at)}`, new_number_held_by: null },
    ...{ old_mobile: "+919800000001", new_mobile: "+919800000002" },
    ...{ requested_at: "2027-03-01T05:00:00.000Z", due: "2027-03-03T05:00:00.000Z" },
  });
  act(() => {
    root.render(createElement(NumberChangesScreen));
  });
  await answer("number-changes", Response.json({ changes: [change(1, SUBJECT), change(2, "Dev Rao")] }));
  await press(numberChanges.queue.confirm);
  await press("Dev Rao");
  expect(drawer()).toBe("Dev Rao");
  await answer(`${ID(1)}/decision`, Response.json({ state: "confirmed" }));
  expect(messages()).toContain(numberChanges.queue.confirmed(SUBJECT));
  expect(drawer()).toBe("Dev Rao");
});

it.each(["taken", "refused"])("keeps another client's call to make over the board, a call %s late", async (how) => {
  const still: Notice = { tone: "done", text: "Moved. Call Dev.", call: { moveId: "m-2", name: "Dev Rao" } };
  let stands: Notice | null = { tone: "done", text: "Moved. Call Manoj.", call: { moveId: "m-1", name: SUBJECT } };
  const set = vi.fn((notice: Notice | null) => {
    stands = notice;
  });
  const hook = renderHook(() => useClientCalls(() => Promise.resolve(null), stands, set));
  act(() => {
    void hook.current().told("m-1", SUBJECT);
  });
  stands = still;
  hook.rerender(undefined);
  await answer("m-1", how === "taken" ? Response.json({ told: true }) : REFUSED());
  expect(set).not.toHaveBeenCalled();
  const { toldDone, toldErrors } = dispatch.landing;
  expect(messages()).toContain(
    how === "taken" ? toldDone(SUBJECT) : withoutRetry(`${SUBJECT}: ${toldErrors.unknown}`, states.retry),
  );
});

it("names the alert, and the note, that would not come off", async () => {
  const LONG = "Ring the bell at the side gate, as the front one has not worked since March";
  const row = (at: number, body: string) => ({ id: ID(at), body, written_at: "2027-03-01T05:00:00.000Z" });
  const raised_by = { kind: "staff", staff: ANIL };
  const [first, second] = [row(1, LONG), row(2, "Allergic to latex")];
  act(() => {
    root.render(createElement(ClientAlerts, { clientId: CLIENT }));
  });
  await answer("alerts", Response.json({ alerts: [first, second].map((each) => ({ ...each, raised_by })) }));
  await press(clientAlerts.takeOff);
  await answer(ID(1), REFUSED());
  expect(messages()).toContain(
    withoutRetry(`Ring the bell at the side gate, as the…: ${clientAlerts.errors.unknown}`, states.retry),
  );

  act(() => {
    root.render(createElement(StaffNotes, { clientId: CLIENT }));
  });
  await answer("notes", Response.json({ notes: [{ ...row(3, "Has a dog"), written_by: ANIL }] }));
  await press(staffNotes.takeOff);
  await answer(ID(3), REFUSED());
  expect(messages()).toContain(withoutRetry(`Has a dog: ${staffNotes.errors.unknown}`, states.retry));
});
