// The share sheet (apps/app/src/refer): each way an invite could once have sent, or said, what was not so, by its name.
// The random run (./app-share-random.test.ts) holds the same rules in any order.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { booking, refer } from "../../apps/app/src/content.ts";
import { ShareSheet } from "../../apps/app/src/refer/ShareSheet.tsx";
import { useShareFlow, type ShareFlow } from "../../apps/app/src/refer/share-flow.ts";
import { QUIET_MS } from "../../apps/app/src/refer/stands.ts";
import { EXAMPLE, filesDrawn, phoneThatShares, ShareApi, signedIn, type How } from "./app-share-api.ts";
import { contractChecked, ownFile } from "./contract-fetch.ts";
import { historySettled, openDialogsAsJsdomCan } from "./dialogs.ts";

const calls = vi.hoisted(() => ({
  ...{ refer: vi.fn(), photos: vi.fn(), switchConsent: vi.fn(), revokeCard: vi.fn() },
  ...{ storedCard: vi.fn(), makeCard: vi.fn() },
}));
vi.mock("../../apps/app/src/api.ts", async (original) => {
  const real = await original<typeof import("../../apps/app/src/api.ts")>();
  const { storedCard, makeCard, ...api } = calls;
  return { ...real, storedCard, makeCard, api: { ...real.api, ...api } };
});
vi.mock("../../apps/app/src/refer/invite-house.jpg", () => ({ default: "example.jpg" }));

let api: ShareApi;
let held: Map<string, number>;
let phone: ReturnType<typeof phoneThatShares>;
let shares: () => Promise<void>;
let flow: ShareFlow;
let root: Root;
let exampleComes: Promise<Response>;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  api = new ShareApi();
  calls.refer.mockImplementation(api.refer);
  calls.storedCard.mockImplementation(api.storedCard);
  calls.switchConsent.mockImplementation(api.switchConsent);
  calls.revokeCard.mockImplementation(api.revokeCard);
  calls.makeCard.mockImplementation(api.makeCard);
  calls.photos.mockResolvedValue({ ok: false, status: 0 });
  exampleComes = Promise.resolve(ownFile(new Blob(["x".repeat(EXAMPLE)])));
  vi.stubGlobal(
    "fetch",
    contractChecked("client", () => exampleComes),
  );
  held = filesDrawn();
  shares = () => Promise.resolve();
  phone = phoneThatShares(() => shares());
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  phone.putBack();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const does = (doing: () => unknown) =>
  act(async () => {
    void doing();
    for (let turn = 0; turn < 12; turn += 1) await Promise.resolve();
  });
/** Answers what waits, the first as each of `hows` says, and all that follows. */
async function answer(...hows: How[]) {
  for (let nth = 0; api.calls.length > 0; nth += 1) await does(() => api.next(hows[nth]));
}
const Probe = () => {
  flow = useShareFlow();
  return null;
};
async function open(card: Partial<ShareApi["card"]> = {}) {
  api.card = { ...api.card, ...card };
  root = createRoot(document.createElement("div"));
  await does(() => {
    root.render(signedIn(createElement(Probe)));
  });
  await answer();
}
const comesBack = () => does(() => document.dispatchEvent(new Event("visibilitychange")));
/** The step, the picture drawn, the file that would go, and what the link shows. */
const screen = () => [
  flow.step,
  flow.card.kind === "made" ? held.get(flow.card.url) : EXAMPLE,
  flow.canSend ? flow.file?.size : "nothing goes",
  api.link(),
];
const THEIRS = { state: "personal" } as const;
const onExample = ["share", EXAMPLE, EXAMPLE, EXAMPLE];
const onCard = (version: number) => ["share", version, version, version];
const refuses = () => Promise.reject(new DOMException("no", "NotAllowedError"));

async function toTheirs() {
  await open(THEIRS);
  await does(() => flow.continueToShare());
  await answer();
}

it("Try again after a share that failed sends what is drawn now, not the card held from before", async () => {
  await toTheirs();
  shares = refuses;
  await does(() => flow.send("otherApps"));
  expect(flow.shareFailed).toBe("otherApps");
  api.takeDown();
  await comesBack();
  await answer();
  expect(screen()).toEqual(onExample);
  await does(() => flow.send(flow.shareFailed ?? "copyLink"));
  expect(phone.handed).toEqual([3, EXAMPLE]);
});

it("a card made whose answer was lost is not said not to have been made, and is found by the same button", async () => {
  await open();
  await does(() => {
    flow.choose("mine");
  });
  await does(() => flow.continueToShare());
  await answer("answered", "lost after");
  expect([flow.step, flow.said]).toEqual(["choice", booking.notChecked]);
  await does(() => flow.continueToShare());
  await answer();
  expect(screen()).toEqual(onCard(4));
  expect(api.made.filter((asks) => asks === "make")).toHaveLength(1);
});

it("a card agreed to on an older notice is theirs to send, with nothing asked again", async () => {
  await open({ ...THEIRS, consented: false });
  expect(flow.which).toBe("mine");
  await does(() => flow.continueToShare());
  await answer();
  expect(screen()).toEqual(onCard(3));
  expect(api.made).not.toContain("yes");
});

it("their photographs do not go once the invite was read again and the example drawn, nor while it is read", async () => {
  await toTheirs();
  api.takeDown();
  await comesBack();
  await does(() => flow.send("otherApps"));
  await does(() => flow.send("copyLink"));
  expect([phone.handed, phone.copied]).toEqual([[], []]);
  await answer();
  await does(() => flow.send("otherApps"));
  expect(phone.handed).toEqual([EXAMPLE]);
});

it("a card made, its answer and the read after it both lost, then the example: the link shows the example", async () => {
  await open({ agreed: false, consented: false });
  await does(() => {
    flow.choose("mine");
  });
  expect(flow.step).toBe("consent");
  await does(() => flow.makeTheirOwn(true));
  await answer("answered", "answered", "answered", "lost before");
  expect([flow.step, flow.said, api.link()]).toEqual(["consent", booking.notChecked, 4]);
  await does(() => flow.takeTheExample());
  await answer();
  expect(screen()).toEqual(onExample);
});

it.each([
  ["the invite was being read", 0],
  ["their card was on its way", 1],
])("a return to the app while %s is not dropped", async (_while, answered) => {
  await open(THEIRS);
  await does(() => flow.continueToShare());
  for (let nth = 0; nth < answered; nth += 1) await does(() => api.next());
  await comesBack();
  await does(() => api.next());
  // Seen before it was taken down, on another phone.
  if (answered === 0) await does(() => api.next());
  api.takeDown();
  expect(flow.canSend).toBe(false);
  await answer();
  expect(screen()).toEqual(onExample);
});

it("a card refused, the invite then not read: nothing older is gone on with", async () => {
  await open();
  await does(() => {
    flow.choose("mine");
  });
  await does(() => flow.continueToShare());
  await answer("answered", "refused", "answered", "lost before");
  expect([flow.step, flow.said]).toEqual(["choice", booking.notChecked]);
  await does(() => flow.continueToShare());
  await answer("answered", "refused");
  expect([...screen(), flow.said]).toEqual([...onExample, refer.cardFailed]);
});

it("the example, chosen in a sheet opened after a card began to be made: the card is ended", async () => {
  await open();
  await does(() => {
    flow.choose("mine");
  });
  await does(() => flow.continueToShare());
  await answer("answered", "late");
  act(() => {
    root.unmount();
  });
  await open();
  await does(() => {
    flow.choose("house");
  });
  await does(() => flow.continueToShare());
  await answer();
  await does(() => {
    api.landing[0]?.land();
  });
  expect(screen()).toEqual(onExample);
});

it("the example's own file never comes: the words can go, and the link shows the example that is drawn", async () => {
  exampleComes = new Promise(() => undefined);
  await open();
  await does(() => flow.continueToShare());
  await answer();
  expect([flow.canSend, flow.file, flow.card.kind, api.link()]).toEqual([true, null, "house", EXAMPLE]);
});

it("a card that stands after a take-down is not called the example: it could not be checked, and is taken down again", async () => {
  await open(THEIRS);
  await does(() => {
    flow.choose("house");
  });
  await does(() => flow.continueToShare());
  await does(() => api.next());
  api.makeElsewhere();
  await answer();
  expect([flow.step, flow.said]).toEqual(["choice", booking.notChecked]);
  await does(() => flow.continueToShare());
  await answer();
  expect(screen()).toEqual(onExample);
});

it("a check, or a yes, takes no card down: the example alone does, whatever was read", async () => {
  await open({ agreed: false, consented: false });
  await does(() => {
    flow.choose("mine");
  });
  await does(() => flow.makeTheirOwn(true));
  await answer();
  await comesBack();
  await answer();
  expect(api.made).not.toContain("down");
  act(() => {
    root.unmount();
  });
  api = Object.assign(new ShareApi(), { card: { state: "house", version: 3, agreed: false, consented: false } });
  calls.refer.mockImplementation(api.refer);
  calls.revokeCard.mockImplementation(api.revokeCard);
  await open();
  await does(() => flow.continueToShare());
  await answer();
  expect(api.made).toEqual(["refer", "down", "refer"]);
});

it("a card made on their other phone since this one read is taken down before the example goes", async () => {
  await open();
  api.makeElsewhere();
  await does(() => flow.continueToShare());
  await answer();
  expect(screen()).toEqual(onExample);
});

it("a yes taken back elsewhere: the card held does not go while the invite is read on the way back, nor where that fails", async () => {
  await toTheirs();
  api.takeDown({ agreed: false, consented: false });
  await comesBack();
  expect(flow.canSend).toBe(false);
  await answer("lost before");
  expect([flow.canSend, flow.isKnown]).toEqual([false, false]);
  await does(() => flow.send("otherApps"));
  expect(phone.handed).toEqual([]);
  await does(() => flow.look());
  await answer();
  expect(screen()).toEqual(onExample);
});

it("a yes taken back on another phone is seen by a sheet that stays in view", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  await toTheirs();
  api.takeDown({ agreed: false, consented: false });
  const inView = () => does(() => vi.advanceTimersByTime(QUIET_MS));
  await inView();
  // Quietly: nothing waits for it.
  expect([flow.busy, flow.canSend, api.calls.length]).toEqual([false, true, 1]);
  await answer("lost before");
  expect([flow.canSend, flow.isKnown]).toEqual([false, false]);
  await inView();
  await answer();
  expect(screen()).toEqual(onExample);
});

it("a card made on another phone brings the choice back, the example ticked, and is never drawn unasked", async () => {
  await open();
  await does(() => flow.continueToShare());
  await answer();
  api.makeElsewhere();
  await comesBack();
  await answer();
  expect([flow.step, flow.which, flow.canSend]).toEqual(["choice", "house", false]);
  await does(() => flow.continueToShare());
  await answer();
  expect(screen()).toEqual(onExample);
});

it("a card that could not be made is no longer said so once theirs, made on another phone, brings the choice back", async () => {
  await open({ agreed: true, consented: true });
  await does(() => {
    flow.choose("mine");
  });
  await does(() => flow.continueToShare());
  await answer("answered", "refused");
  expect([flow.step, flow.said]).toEqual(["share", refer.cardFailed]);
  api.makeElsewhere();
  await comesBack();
  await answer();
  expect([flow.step, flow.which, flow.said]).toEqual(["choice", "house", null]);
});

it("after a take-down kept with its answers lost, theirs picked again is a card that draws", async () => {
  await open(THEIRS);
  await does(() => {
    flow.choose("house");
  });
  await does(() => flow.continueToShare());
  await answer("lost after");
  expect([flow.said, api.link()]).toEqual([booking.notChecked, EXAMPLE]);
  await does(() => {
    flow.choose("mine");
  });
  await does(() => flow.continueToShare());
  await answer();
  expect(screen()).toEqual(onCard(5));
});

it("says nothing of a share backed out of, or pressed again under the phone's own sheet", async () => {
  await toTheirs();
  for (const name of ["AbortError", "InvalidStateError"]) {
    shares = () => Promise.reject(new DOMException("no", name));
    await does(() => flow.send("otherApps"));
    expect(flow.shareFailed).toBeNull();
  }
});

it.each([
  ["made", () => undefined],
  ["taken down", () => (api.card = { ...api.card, state: "personal" })],
])("the sheet cannot be left while their card is being %s, and says so to a screen reader", async (what, before) => {
  openDialogsAsJsdomCan();
  before();
  const page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  const closed = vi.fn();
  await does(() => {
    root.render(signedIn(createElement(ShareSheet, { onClose: closed })));
  });
  const button = (name: string) =>
    [...page.querySelectorAll("button")].find((each) => (each.getAttribute("aria-label") ?? each.textContent) === name);
  const radio = (nth: number) => page.querySelectorAll<HTMLInputElement>("input[type=radio]")[nth];
  expect([radio(0)?.checked, radio(1)?.checked]).toEqual([false, false]);
  await answer();
  await does(() => radio(what === "made" ? 0 : 1)?.click());
  // Half a second after what is drawn changed, a press counts.
  await act(() => new Promise((done) => setTimeout(done, 550)));
  const next = [...page.querySelectorAll("button")].find((each) => each.textContent.startsWith(refer.card.next));
  await does(() => next?.click());
  if (what === "made") await does(() => api.next());
  expect(api.calls.map((call) => call.asks)).toEqual([what === "made" ? "make" : "down"]);
  expect(button(refer.close)?.disabled).toBe(true);
  expect(page.querySelector("dialog")?.getAttribute("aria-busy")).toBe("true");
  expect(page.querySelector("[role=status]")?.textContent ?? "").toBe(what === "made" ? refer.composing : "");
  await answer();
  expect(button(refer.close)?.disabled).toBe(false);
  expect(closed).not.toHaveBeenCalled();
  await does(() => button(refer.close)?.click());
  page.remove();
  await historySettled();
});

it("nothing is said to have failed as the sheet opens, not even for a moment, before its first read is answered", async () => {
  const page = document.body.appendChild(document.createElement("div"));
  openDialogsAsJsdomCan();
  const drawn: string[] = [];
  const watcher = new MutationObserver((changes) => {
    // What is taken out again too: a line drawn and gone before anything can look.
    for (const { addedNodes, removedNodes } of changes)
      for (const node of [...addedNodes, ...removedNodes]) drawn.push(node.textContent ?? "");
  });
  watcher.observe(page, { childList: true, subtree: true });
  root = createRoot(page);
  await does(() => {
    root.render(signedIn(createElement(ShareSheet, { onClose: vi.fn() })));
  });
  expect(drawn.join()).toContain(refer.card.next);
  expect(drawn.join()).not.toContain(booking.notChecked);
  await answer("lost before");
  expect(page.querySelector("[role=alert]")?.textContent).toContain(booking.notChecked);
  watcher.disconnect();
  page.remove();
});

it("the ways to send wait while the invite is read, and are drawn as not to be used once that read has failed", async () => {
  openDialogsAsJsdomCan();
  const page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  await does(() => {
    root.render(signedIn(createElement(ShareSheet, { onClose: vi.fn() })));
  });
  await answer();
  // Half a second after what is drawn changed, a press counts.
  const settled = () => act(() => new Promise((done) => setTimeout(done, 550)));
  await settled();
  await does(() => page.querySelector<HTMLElement>("[data-panel-foot] button")?.click());
  await answer();
  const ways = () =>
    [...page.querySelectorAll<HTMLElement>("section a, section button")].map((way) =>
      ["aria-busy", "aria-disabled", "data-settling"].filter((name) => way.getAttribute(name) === "true").join(),
    );
  expect(ways()).toEqual(["", "", ""]);
  await comesBack();
  const waits = "aria-disabled,data-settling";
  expect(ways()).toEqual([`aria-busy,${waits}`, waits, waits]);
  await answer("lost before");
  expect(ways()).toEqual(["aria-disabled", "aria-disabled", "aria-disabled"]);
  await settled();
  // A phone that sends no file would open WhatsApp on the link.
  Reflect.deleteProperty(navigator, "canShare");
  const press = new MouseEvent("click", { bubbles: true, cancelable: true });
  await does(() => page.querySelector("section a")?.dispatchEvent(press));
  await does(() => {
    for (const way of page.querySelectorAll<HTMLElement>("section button")) way.click();
  });
  expect([press.defaultPrevented, phone.handed, phone.copied]).toEqual([true, [], []]);
  // Its Try again keeps its place, and the keyboard, while it reads.
  const again = [...page.querySelectorAll<HTMLElement>("[role=alert] ~ button")].at(0);
  again?.focus();
  await does(() => again?.click());
  expect([again?.isConnected, again?.getAttribute("aria-busy"), document.activeElement === again]).toEqual([
    ...[true, "true", true],
  ]);
  await answer();
  expect(again?.isConnected).toBe(false);
  page.remove();
  await historySettled();
});
