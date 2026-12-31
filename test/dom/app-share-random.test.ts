// The share sheet (apps/app/src/refer/share-flow.ts, stands.ts) in random orders of presses, of the sheet closed and
// opened again, of the app left and come back to, of what another phone does, and of answers that come, are refused, are
// lost before or after the API kept what was asked, or land after our wait. Whatever the order, wherever a way to send is
// live: the picture drawn is the file that would go, and the card the invite's link shows, but for what was done elsewhere
// since the last read, which is never old. SHARE_SEEDS=4000 runs as many.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useShareFlow, type ShareFlow } from "../../apps/app/src/refer/share-flow.ts";
import { QUIET_MS } from "../../apps/app/src/refer/stands.ts";
import { randomOf } from "./app-home-network.ts";
import { EXAMPLE, filesDrawn, LINK, phoneThatShares, ShareApi, signedIn, type How } from "./app-share-api.ts";
import { contractChecked, ownFile } from "./contract-fetch.ts";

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

/** The longest the app waits for a read, a card or any other write (apps/app/src/api.ts). */
const WAITS_MS = { refer: 15_000, card: 15_000, yes: 20_000, down: 20_000, make: 60_000 } as const;
const HOW: readonly How[] = [
  ...(["answered", "answered", "answered", "answered", "answered", "answered"] as const),
  ...(["refused", "lost before", "lost after", "late"] as const),
];

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  calls.photos.mockResolvedValue({ ok: false, status: 0 });
  vi.stubGlobal(
    "fetch",
    contractChecked("client", () => ownFile(new Blob(["x".repeat(EXAMPLE)]))),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** What was asked for answers, and the page draws it. */
const drawn = (doing: () => void) =>
  act(async () => {
    doing();
    for (let turn = 0; turn < 12; turn += 1) await Promise.resolve();
  });

/** What may come next, by weight: with nothing waiting for an answer, with something, and with a late write still to land. */
type Turn = "answer" | "press" | "elsewhere" | "lands" | "return" | "reopen" | "wait";
const IDLE: readonly Turn[] = ["press", "press", "press", "press", "elsewhere", "wait", "wait", "return", "reopen"];
const WAITING: readonly Turn[] = [
  ...(["answer", "answer", "answer", "answer", "answer", "answer"] as const),
  ...(["press", "press", "elsewhere", "wait", "return"] as const),
];
const LANDS: readonly Turn[] = ["lands", "lands", "lands"];

/** The previews seen with a way to send live, theirs and the example, so a run that reaches none is not taken for a pass. */
const seen = { theirs: 0, example: 0 };

async function live(seed: number): Promise<void> {
  const random = randomOf(seed);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)] as T;
  const names: string[] = [];
  const at = (what: string) => `seed ${String(seed)}: ${what}: ${names.join(", ")}`;

  const api = new ShareApi();
  const agreed = pick([true, true, false]);
  const isTheirs = agreed && pick([true, false]);
  const state = isTheirs ? "personal" : "house";
  api.card = { state, version: 3, agreed, consented: agreed && pick([true, true, false]) };
  calls.refer.mockImplementation(api.refer);
  calls.storedCard.mockImplementation(api.storedCard);
  calls.switchConsent.mockImplementation(api.switchConsent);
  calls.revokeCard.mockImplementation(api.revokeCard);
  calls.makeCard.mockImplementation(api.makeCard);
  const held = filesDrawn();
  const phone = phoneThatShares(() =>
    random() < 0.5 ? Promise.reject(new DOMException("no", "NotAllowedError")) : Promise.resolve(),
  );

  // Behind what the sheet's own `ref`s may hold: the flow as it was last drawn.
  let flow = undefined as unknown as ShareFlow;
  let root: Root | null = null;
  const Sheet = () => {
    flow = useShareFlow();
    return null;
  };
  // What there has been no whole read since: the sheet's opening, a write of its own, a return to the app.
  const since: { unread: "opened" | "written" | "come back to" | null } = { unread: null };
  const open = () =>
    drawn(() => {
      since.unread = "opened";
      root = createRoot(document.createElement("div"));
      root.render(signedIn(createElement(Sheet)));
    });
  const close = () =>
    drawn(() => {
      root?.unmount();
      root = null;
    });
  await open();

  let yesPresses = 0;
  let clock = 0;
  let readAt = 0;
  let isInviteRead = false;
  // Whether anything was done elsewhere, or a take-down of ours landed late, that no read since has seen.
  const answers = async (how: How) => {
    const asks = api.calls[0]?.asks;
    const isRead = asks === "refer" || asks === "card";
    const changes = api.changes;
    await drawn(() => void api.next(isRead && how !== "answered" ? "lost before" : how));
    // A write of ours that was answered is always read after: it is no change from elsewhere. And a read whose card is
    // still to come has been told nothing yet.
    const isWhole = !api.calls.some((call) => call.asks === "card");
    if (isRead ? !isWhole : how !== "late") api.changes = changes;
    if (!isRead) [since.unread, isInviteRead] = ["written", false];
    else if (how === "answered") {
      isInviteRead ||= asks === "refer";
      if (isWhole && isInviteRead) [readAt, since.unread] = [clock, null];
    }
  };
  const presses: Readonly<Record<string, () => void>> = {
    "theirs picked": () => {
      flow.choose("mine");
    },
    "the example picked": () => {
      flow.choose("house");
    },
    "on to share": () => void flow.continueToShare(),
    yes: () => {
      if (!flow.busy) yesPresses += 1;
      void flow.makeTheirOwn(true);
    },
    no: () => void flow.takeTheExample(),
    "look again": () => void flow.look(),
    sent: () => void flow.send("otherApps"),
    "link copied": () => void flow.send("copyLink"),
    "sent again": () => {
      if (flow.shareFailed !== null) void flow.send(flow.shareFailed);
    },
  };
  const ON: Readonly<Record<ShareFlow["step"], readonly string[]>> = {
    choice: ["theirs picked", "the example picked", "on to share", "on to share", "look again"],
    consent: ["yes", "yes", "no"],
    share: ["sent", "link copied", "sent again", "look again"],
  };
  const elsewhere: Readonly<Record<string, () => void>> = {
    "taken down elsewhere": () => {
      api.takeDown();
    },
    "a no elsewhere": () => {
      api.takeDown({ agreed: false, consented: false });
    },
    "made elsewhere": () => {
      api.makeElsewhere();
    },
    "a late write lands": () => {
      const changes = api.changes;
      const late = api.landing.shift();
      late?.land();
      // A card of ours made late is what was asked for here, or was ended: it is never an excuse.
      if (late?.asks === "make") api.changes = changes;
    },
  };
  const wait = (ms: number) =>
    drawn(() => {
      clock += ms;
      vi.advanceTimersByTime(ms);
    });

  for (let turn = 0; turn < 45; turn += 1) {
    const [oldest] = api.calls;
    const late = api.landing.length > 0 ? LANDS : [];
    const kind = pick([...(oldest === undefined ? IDLE : WAITING), ...late]);
    if (kind === "answer") {
      const how = pick(HOW);
      names.push(`${oldest?.asks ?? ""} ${how}`);
      await answers(how);
    } else if (kind === "press") {
      const name = pick(ON[flow.step]);
      names.push(name);
      phone.handed.length = 0;
      const [canSend, picture] = [flow.canSend, flow.card.kind === "made" ? held.get(flow.card.url) : EXAMPLE];
      await drawn(() => presses[name]?.());
      for (const size of phone.handed) expect([canSend, size], at("another file handed over")).toEqual([true, picture]);
    } else if (kind === "elsewhere") {
      const name = pick(Object.keys(elsewhere));
      names.push(name);
      await drawn(() => elsewhere[name]?.());
    } else if (kind === "lands") {
      names.push("a late write lands");
      await drawn(() => elsewhere["a late write lands"]?.());
    } else if (kind === "return") {
      names.push("come back to");
      [since.unread, isInviteRead] = ["come back to", false];
      await drawn(() => document.dispatchEvent(new Event("visibilitychange")));
    } else if (kind === "reopen") {
      names.push("closed, opened");
      await close();
      await open();
    } else {
      names.push("waits");
      await wait(QUIET_MS);
      // The app gives up on each call in its own time.
      if (oldest !== undefined && api.calls[0] === oldest && WAITS_MS[oldest.asks] <= QUIET_MS * 2) {
        names.push(`${oldest.asks} given up`);
        await answers(pick(["lost before", "late"]));
      }
    }

    const writing = api.calls.filter((call) => !["refer", "card"].includes(call.asks));
    expect(writing.length, at("two writes at once")).toBeLessThanOrEqual(1);
    expect(flow.busy || writing.length === 0, at("free while a write is on its way")).toBe(true);
    expect(api.made.filter((asks) => asks === "yes").length, at("a yes with no press")).toBeLessThanOrEqual(yesPresses);
    if (since.unread === "opened") expect(flow.which, at("ticked before it was read")).toBeNull();
    if (!flow.canSend) continue;

    expect(since.unread, at("sent with no read since")).toBeNull();
    const picture = flow.card.kind === "made" ? held.get(flow.card.url) : EXAMPLE;
    expect(flow.file?.size, at("another card drawn than would go")).toBe(picture);
    seen[picture === EXAMPLE ? "example" : "theirs"] += 1;
    if (picture !== EXAMPLE) expect(flow.which, at("theirs, over the example picked")).toBe("mine");
    if (api.changes === 0) expect(api.link(), at("the link shows another")).toBe(picture);
    expect(clock - readAt, at("sent from an old read")).toBeLessThanOrEqual(QUIET_MS * 3);
  }
  for (const words of phone.copied) expect(words, at("another link copied")).toBe(LINK);
  await close();
  phone.putBack();
}

const SEEDS = Number(process.env.SHARE_SEEDS ?? 300);
const PARTS = 6;
it.each(Array.from({ length: PARTS }, (_, part) => part))(
  "sends what the screen shows, in any order: part %i",
  async (part) => {
    for (let seed = part + 1; seed <= SEEDS; seed += PARTS) await live(seed);
    expect(Math.min(seen.theirs, seen.example)).toBeGreaterThan(20);
  },
  600_000,
);
