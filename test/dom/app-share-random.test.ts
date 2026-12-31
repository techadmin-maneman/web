// The share sheet (apps/app/src/refer/share-flow.ts), in random orders of presses, of the app left and come back to, of what
// another phone does to the invite, and of answers that come, are refused, or are lost before or after the API kept what was
// asked. Whatever the order: the card drawn is the card sent, by a way pressed or by its "Try again"; theirs is sent only where
// the sheet was last told that it stands, on whichever notice it was agreed to; the example only where it was told that theirs is down, or that it could
// not be made; and a yes is sent by its own press alone.

import { act, createElement, type ContextType } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { cardUrl, type Refer } from "../../apps/app/src/api.ts";
import { useShareFlow, type ShareFlow } from "../../apps/app/src/refer/share-flow.ts";
import { SessionContext } from "../../apps/app/src/session.ts";
import { randomOf } from "./app-home-network.ts";
import { answered } from "./render-hook.ts";

const calls = vi.hoisted(() => ({
  ...{ refer: vi.fn(), photos: vi.fn(), switchConsent: vi.fn(), revokeCard: vi.fn() },
  ...{ storedCard: vi.fn(), makeCard: vi.fn() },
}));
vi.mock("../../apps/app/src/api.ts", async (original) => {
  const real = await original<typeof import("../../apps/app/src/api.ts")>();
  const { storedCard, makeCard, ...api } = calls;
  return { ...real, storedCard, makeCard, api: { ...real.api, ...api } };
});
// The app's own picture, read without a server.
vi.mock("../../apps/app/src/refer/invite-house.jpg", () => ({ default: "data:text/plain,example" }));

const CODE = "AB12CD34";
const LOST = { ok: false, status: 0 };
const REFUSED = { ok: false, status: 429 };
const session = { me: { referral_reward: null } } as unknown as ContextType<typeof SessionContext>;

/** The cards made in the page, by their links. */
const links = new Map<string, Blob>();
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  links.clear();
  let made = 0;
  vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
    const url = `blob:${String((made += 1))}`;
    links.set(url, blob as Blob);
    return url;
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => void links.delete(url));
});
afterEach(() => {
  Reflect.deleteProperty(navigator, "canShare");
  Reflect.deleteProperty(navigator, "share");
  Reflect.deleteProperty(navigator, "clipboard");
  vi.restoreAllMocks();
});

type Card = { state: "personal" | "house"; version: number; consented: boolean };

async function live(seed: number): Promise<void> {
  const random = randomOf(seed);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)] as T;
  const names: string[] = [];
  const at = () => `seed ${String(seed)}: ${names.join(", ")}`;

  // The invite as the API has it, and as the sheet was last told.
  const isTheirs = pick([true, false]);
  let card: Card = { state: isTheirs ? "personal" : "house", version: 3, consented: pick([true, false]) };
  let told = card;
  let [yeses, presses] = [0, 0];
  const invite = () =>
    ({
      ...{ code: CODE, link: `https://maneman.test/r/${CODE}`, named: false, invite_credits: null },
      ...{ card: { ...card }, credits: { visits: 0, earliest_expiry: null }, fitted: [] },
    }) as unknown as Refer;
  // What the phone's own share sheet was handed, and whether it takes it.
  const handed: (ShareData | undefined)[] = [];
  Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
  Object.defineProperty(navigator, "share", {
    configurable: true,
    value: (data?: ShareData) => {
      handed.push(data);
      return random() < 0.6 ? Promise.reject(new DOMException("no", "NotAllowedError")) : Promise.resolve();
    },
  });
  const copied: string[] = [];
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: (words: string) => {
        copied.push(words);
        return random() < 0.4 ? Promise.reject(new DOMException("no", "NotAllowedError")) : Promise.resolve();
      },
    },
  });
  /** A write: kept and answered, refused, or its answer lost before or after it is kept. */
  const write = (keep: () => void, body: () => unknown = () => null) => {
    const way = pick(["answered", "answered", "answered", "refused", "lost before", "lost after"]);
    if (way === "refused") return Promise.resolve(REFUSED);
    if (way !== "lost before") keep();
    return Promise.resolve(way === "answered" ? { ok: true, body: body() } : LOST);
  };
  calls.photos.mockResolvedValue(LOST);
  calls.refer.mockImplementation(() => {
    if (random() < 0.2) return Promise.resolve(LOST);
    told = card;
    return Promise.resolve({ ok: true, body: invite() });
  });
  calls.switchConsent.mockImplementation(() => {
    yeses += 1;
    return write(() => (card = { ...card, consented: true }));
  });
  calls.makeCard.mockImplementation(() =>
    write(
      () => (card = { state: "personal", version: card.version + 1, consented: true }),
      () => {
        told = card;
        return { version: card.version };
      },
    ),
  );
  calls.revokeCard.mockImplementation(() =>
    write(
      () => (card = { ...card, state: "house" }),
      () => {
        told = card;
        return null;
      },
    ),
  );
  calls.storedCard.mockImplementation((_code: string, version: number) => {
    const isThere = card.state === "personal" && card.version === version && random() > 0.1;
    return Promise.resolve(isThere ? { ok: true, body: new Blob([`card ${String(version)}`]) } : LOST);
  });

  let flow = undefined as unknown as ShareFlow;
  const opened = invite();
  function Sheet() {
    flow = useShareFlow(opened);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  onTestFinished(() => {
    act(() => {
      root.unmount();
    });
  });
  act(() => {
    root.render(createElement(SessionContext, { value: session }, createElement(Sheet)));
  });
  await answered();

  const steps: Readonly<Record<string, () => void>> = {
    // As its two pictures do: theirs asks first where it is not agreed to.
    "theirs chosen": () => {
      if (flow.agreed) flow.choose("mine");
      else flow.askConsent();
    },
    "the example chosen": () => {
      flow.choose("house");
    },
    "on to share": () => {
      flow.continueToShare();
    },
    yes: () => {
      presses += 1;
      void flow.makeTheirOwn(true);
    },
    no: () => void flow.takeTheExample(),
    sent: () => void flow.sharing("otherApps"),
    "link copied": () => void flow.sharing("copyLink"),
    "Try again": () => {
      if (flow.shareFailed !== null) void flow.sharing(flow.shareFailed);
    },
  };
  const elsewhere: Readonly<Record<string, () => void>> = {
    "taken down elsewhere": () => (card = { ...card, state: "house" }),
    "no longer agreed to": () => (card = { ...card, state: "house", consented: false }),
    "made again elsewhere": () => (card = { state: "personal", version: card.version + 1, consented: true }),
    "come back to": () => {
      document.dispatchEvent(new Event("visibilitychange"));
    },
  };
  const ON: Readonly<Record<ShareFlow["step"], readonly string[]>> = {
    choice: ["theirs chosen", "the example chosen", "on to share", "on to share"],
    consent: ["yes", "yes", "no"],
    composing: [],
    share: ["come back to", "sent", "link copied", "Try again"],
  };

  for (let turn = 0; turn < 14; turn += 1) {
    const name = pick([...ON[flow.step], ...ON[flow.step], pick(Object.keys(elsewhere))]);
    names.push(name);
    handed.length = 0;
    copied.length = 0;
    act(() => {
      (steps[name] ?? elsewhere[name])?.();
    });
    await vi.waitFor(async () => {
      await answered();
      expect(flow.busy, `${at()}: still at it`).toBe(false);
    });
    expect(yeses, `${at()}: a yes with no press`).toBe(presses);
    expect(flow.step, `${at()}: left making`).not.toBe("composing");
    if (flow.step !== "share") continue;

    for (const words of copied) expect(words, `${at()}: another link copied`).toBe(opened.link);
    const sent = await flow.file?.text();
    for (const data of handed) expect(await data?.files?.[0]?.text(), `${at()}: another card handed over`).toBe(sent);
    const url = flow.card.kind === "made" ? flow.card.url : null;
    const drawn = url === null ? "example" : ((await links.get(url)?.text()) ?? url);
    if (drawn === "example") {
      expect(sent, `${at()}: the example drawn`).toBe("example");
      expect(told.state, `${at()}: the example, over a card of theirs that stands`).toBe("house");
      // What another phone does is seen as the app is come back to; what this sheet did stands at the API as it is drawn.
      if (!names.some((each) => /elsewhere|no longer/.test(each))) {
        expect(card.state, `${at()}: the example, and a link that shows theirs`).toBe("house");
      }
    } else {
      // Not read, it goes as the words alone.
      const named = sent === undefined ? drawn : cardUrl(CODE, Number(sent.replace("card ", "")));
      expect([sent, named], `${at()}: drawn as another is sent`).toContain(drawn);
      expect(told, `${at()}: a card of theirs known to be gone`).toMatchObject({ state: "personal" });
    }
  }
}

it.each(Array.from({ length: 120 }, (_, at) => at + 1))("sends the card it draws, and only as agreed: order %i", live);
