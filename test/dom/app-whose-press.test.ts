// Whose press it is (`pressedBy` and the client's `mayWrite`, apps/app/src/api.ts): once another window has signed somebody
// else in, nothing pressed before is sent for them, nor said or drawn, whichever of a press's waits it happens in.

import { act, createElement, useState, type ContextType, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, putBack, sendOwedLogOut, type NumberChange, type Profile } from "../../apps/app/src/api.ts";
import { NoteSheet } from "../../apps/app/src/booking/NoteSheet.tsx";
import { note, profile, refer } from "../../apps/app/src/content.ts";
import { rememberOwed, rememberSignedIn } from "../../apps/app/src/lib/signed-out.ts";
import { ConsentList, type Consent } from "../../apps/app/src/profile/ConsentList.tsx";
import { NumberChangeCard } from "../../apps/app/src/profile/NumberChangeCard.tsx";
import { readAndDraw } from "../../apps/app/src/profile/useProfile.ts";
import { useShareFlow, type ShareFlow } from "../../apps/app/src/refer/share-flow.ts";
import { TrackerScreen } from "../../apps/app/src/refer/TrackerScreen.tsx";
import { SessionContext } from "../../apps/app/src/session.ts";
import type { Undo } from "../../packages/ui/say.ts";
import { refusal } from "./app-home-network.ts";
import { somebodyIn } from "./app-somebody-in.ts";
import { contractChecked } from "./contract-fetch.ts";
import { historySettled, openDialogsAsJsdomCan } from "./dialogs.ts";

const calls = vi.hoisted(() => ({
  ...{ switchConsent: vi.fn(), profile: vi.fn(), note: vi.fn(), revokeCard: vi.fn(), refer: vi.fn() },
  ...{ startNumberChange: vi.fn(), verifyNumberChange: vi.fn() },
  ...{ withdrawNumberChange: vi.fn(), restoreNumberChange: vi.fn(), photos: vi.fn(), makeCard: vi.fn() },
}));
vi.mock("../../apps/app/src/api.ts", async (original) => {
  const real = await original<typeof import("../../apps/app/src/api.ts")>();
  const { makeCard, ...api } = calls;
  return { ...real, makeCard, api: { ...real.api, ...api } };
});
interface Said {
  readonly words: string;
  readonly undo?: Undo;
}
const said = vi.hoisted((): Said[] => []);
vi.mock("@maneman/ui/say", async (original) => ({
  ...(await original<typeof import("@maneman/ui/say")>()),
  say: (one: Said) => said.push(one),
}));

const LOST = { ok: false, status: 0, code: "offline" } as const;
const ID = "3f0c2a9e-6f0b-4a53-9a51-0d5f0c1b2a3d";

beforeEach(somebodyIn);
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  said.length = 0;
});
let close: () => Promise<void> = () => Promise.resolve();
afterEach(async () => {
  await close();
  vi.unstubAllGlobals();
});

// ---- What the client itself holds back ------------------------------------------

/** The calls that left the phone, and how often the page was told to look who is in. */
function onTheWire() {
  const sent: string[] = [];
  const looks = vi.fn();
  vi.stubGlobal(
    "fetch",
    contractChecked("client", (url, init) => {
      sent.push(`${init.method ?? "GET"} ${url}`);
      if (url.endsWith("/otp")) return refusal(429, "rate_limited");
      return url.endsWith("/logout") ? new Response(null, { status: 204 }) : refusal(401, "session_required");
    }),
  );
  window.addEventListener("storage", looks);
  return { sent, looks };
}

it.each([
  ["an address", () => api.saveAddress({ line1: "Palm Grove" } as never)],
  ["Pay", () => api.book(ID)],
  ["a deletion", () => api.requestDeletion()],
  ["the usage switch", () => api.measureUsage(true)],
  ["a device signed out", () => api.signOutSession(ID)],
])("%s pressed on a page that has not heard of the next person is not sent, and the page looks", async (_, press) => {
  const { sent, looks } = onTheWire();
  rememberSignedIn();
  expect(await press()).toMatchObject({ ok: false, code: "offline" });
  expect([sent, looks.mock.calls.length]).toEqual([[], 1]);
});

it("a write that waits for an Undo is looked at as it goes, not as it is pressed", async () => {
  const { sent } = onTheWire();
  let undone: () => void = () => undefined;
  void putBack(() => api.requestDeletion());
  const undo = putBack(() => new Promise<void>((done) => (undone = done)));
  const waits = api.signOutOthers();
  rememberSignedIn();
  undone();
  await undo;
  expect(await waits).toMatchObject({ code: "offline" });
  expect(sent).toEqual(["POST /api/deletion-request"]);
});

it("a sign in, and the log out still owed, are sent with a session still standing on the page", async () => {
  const { sent } = onTheWire();
  rememberOwed();
  await api.sendCode("9800000001", "token");
  void sendOwedLogOut();
  await vi.waitFor(() => {
    expect(sent).toEqual(["POST /api/auth/otp", "POST /api/auth/logout"]);
  });
  rememberSignedIn();
});

// ---- Each act, with somebody else in at each of its waits ------------------------

/** What the API holds, and whether its answers to writes are lost; each is kept all the same. */
let isLost: boolean;
let isRead: boolean;
/** Whether the API will not make a card, which has the sheet go on to take the last one down. */
let isCardRefused: boolean;
let change: NumberChange | null;
let consent: Consent;
const CHANGE: NumberChange = {
  ...{ request_id: "c1", state: "verifying", new_mobile: "+91 98xxx x0001" },
  ...{ old_verified: false, new_verified: false, asked_here: true },
};
const stored = () =>
  ({ number_change: change, consents: [consent], number_change_decided: null }) as unknown as Profile;
const invite = {
  ...{ code: "AB12CD34", link: "https://maneman.test/r/AB12CD34", named: false, invite_credits: null },
  ...{ card: { state: "personal", version: 3, consented: true }, credits: { visits: 1, earliest_expiry: null } },
  fitted: [{ first_name: "Karan", month: "2027-02", visits: 2 }],
};
const ANSWERS: Record<keyof typeof calls, (...sent: never[]) => object> = {
  switchConsent: () => ({ granted: false, since: null }),
  profile: stored,
  note: (_: string, words: string) => ({ note: words }),
  revokeCard: () => ({}),
  refer: () => invite,
  photos: () => ({ visits: [] }),
  makeCard: () => ({ version: 4 }),
  startNumberChange: () => {
    change = CHANGE;
    return { request_id: "c1", expires_in_s: 600 };
  },
  verifyNumberChange: () => ({ attempts_left: 2 }),
  withdrawNumberChange: () => {
    change = null;
    return {};
  },
  restoreNumberChange: () => {
    change = CHANGE;
    return {};
  },
};
const READS: readonly string[] = ["profile", "refer", "photos"];

/** Each wait of a press as it ends, in order; the one in which somebody else signs in; and what came for them. */
let waits: string[];
let at: number | null;
let heard: boolean;
let isOther: boolean;
let late: string[];
const signsIn = async (wait: string) => {
  const isIt = waits.length === at;
  waits.push(wait);
  if (!isIt) return;
  isOther = true;
  said.length = 0;
  if (heard) await somebodyIn();
  else rememberSignedIn();
};
const draws = (what: string) => {
  if (isOther) late.push(`drawn: ${what}`);
};
beforeEach(() => {
  for (const [name, fake] of Object.entries(calls)) {
    fake.mockReset().mockImplementation(async (...sent: never[]) => {
      const isWrite = !READS.includes(name);
      if (isOther && isWrite) late.push(`sent: ${name}`);
      const body = ANSWERS[name as keyof typeof calls](...sent);
      await signsIn(name);
      if (name === "makeCard" && isCardRefused) return { ok: false, status: 503 };
      return (isWrite ? isLost : !isRead) ? LOST : { ok: true, status: 200, body };
    });
  }
});

const press = (name: string) => {
  const found = [...document.querySelectorAll("button")].findLast((each) => each.textContent.trim() === name);
  if (found === undefined) throw new Error(`no button says ${name}`);
  act(() => {
    found.click();
  });
  return act(() => new Promise((done) => setTimeout(done, 5)));
};
function types(words: readonly string[]) {
  const boxes = [...document.querySelectorAll("dialog input")];
  act(() => {
    for (const [nth, box] of boxes.entries()) {
      Reflect.set(HTMLInputElement.prototype, "value", words[nth], box);
      box.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
}

const Switches = () =>
  createElement(ConsentList, {
    consents: [consent],
    onSwitched: () => {
      draws("a switch");
    },
  });
const Number = () => {
  const [now, setNow] = useState(stored);
  return createElement(NumberChangeCard, {
    ...{ mobile: "+91 98xxx x4417", change: now.number_change, decided: null },
    read: () =>
      readAndDraw((next) => {
        draws("the number");
        setNow(next);
      }),
    onWithdrawn: () => {
      draws("the number");
    },
  });
};
const Note = () =>
  createElement(NoteSheet, {
    ...{ visitId: "v1", technician: null, initial: "Ring twice", message: "" },
    onSaved: () => {
      draws("the note");
    },
    onClose: () => {
      draws("the note's sheet");
    },
  });
/** The invite's sheet, by what it does: what it would say, and the preview it would open on. */
let flow: ShareFlow;
const Invite = () => {
  flow = useShareFlow();
  if (flow.step === "share") draws("the invite");
  return createElement("p", { role: "alert" }, flow.said);
};
const goes = (doing: () => unknown) => () => {
  act(() => {
    void doing();
  });
  return act(() => new Promise((done) => setTimeout(done, 5)));
};
const onExample = () => (invite.card = { ...invite.card, state: "house" });
const toggles = () => {
  act(() => document.querySelector<HTMLElement>("[role=switch]")?.click());
  return act(() => new Promise((done) => setTimeout(done, 5)));
};
const asksFor = async () => {
  await press(profile.change.start);
  types(["9800000001"]);
};

interface Act {
  readonly page: () => ReactElement;
  readonly holds?: () => void;
  readonly opens?: () => Promise<unknown>;
  readonly presses: () => Promise<unknown>;
  /** Its waits, answered and with its answers lost; "Undo" is the wait before one is pressed. */
  readonly answered: readonly string[];
  readonly lost: readonly string[];
}
const WITHDRAWN = ["withdrawNumberChange", "profile", "Undo", "restoreNumberChange"];
const ACTS: Readonly<Record<string, Act>> = {
  "referral cards switched off": {
    ...{ page: () => createElement(Switches), presses: toggles },
    ...{ answered: ["switchConsent"], lost: ["switchConsent", "switchConsent", "profile"] },
  },
  "visit messages switched off": {
    ...{ page: () => createElement(Switches), presses: toggles },
    holds: () => (consent = { ...consent, purpose: "whatsapp_visits" }),
    ...{ answered: ["switchConsent"], lost: ["switchConsent", "profile"] },
  },
  "the card taken down": {
    ...{ page: () => createElement(TrackerScreen), presses: () => press(refer.revoke.open) },
    ...{ answered: ["revokeCard", "refer"], lost: ["revokeCard", "revokeCard", "refer"] },
  },
  "their own card, which could not be made": {
    ...{ page: () => createElement(Invite), presses: goes(() => flow.makeTheirOwn(false)) },
    holds: () => {
      onExample();
      isCardRefused = true;
    },
    answered: ["refer", "makeCard", "revokeCard", "refer"],
    lost: ["refer", "makeCard", "revokeCard"],
  },
  "a yes to their own card": {
    ...{ page: () => createElement(Invite), presses: goes(() => flow.makeTheirOwn(true)), holds: onExample },
    // The invite read last still shows the example, so it is made to.
    answered: ["switchConsent", "refer", "makeCard", "refer", "revokeCard", "refer"],
    lost: ["switchConsent"],
  },
  "the example, not their own": {
    ...{ page: () => createElement(Invite), presses: goes(() => flow.takeTheExample()), holds: onExample },
    ...{ answered: ["revokeCard", "refer"], lost: ["revokeCard"] },
  },
  "a note": {
    ...{ page: () => createElement(Note), presses: () => press(note.save) },
    ...{ answered: ["note", "Undo", "note"], lost: ["note"] },
  },
  "a new number": {
    ...{ page: () => createElement(Number), opens: asksFor, presses: () => press(profile.change.start) },
    ...{ answered: ["startNumberChange", "profile"], lost: ["startNumberChange", "profile"] },
  },
  "a new number, pressed again": {
    ...{ page: () => createElement(Number), presses: () => press(profile.change.start) },
    opens: async () => {
      await asksFor();
      isRead = false;
      await press(profile.change.start);
      [change, isRead] = [null, true];
    },
    ...{ answered: ["profile", "startNumberChange", "profile"], lost: ["profile", "startNumberChange", "profile"] },
  },
  "two codes": {
    ...{ page: () => createElement(Number), presses: () => press(profile.change.check) },
    holds: () => (change = CHANGE),
    opens: async () => {
      await press(profile.change.check);
      types(["111111", "222222"]);
    },
    ...{ answered: ["verifyNumberChange", "verifyNumberChange", "profile"] },
    ...{ lost: ["verifyNumberChange", "verifyNumberChange", "profile"] },
  },
  "a change withdrawn": {
    ...{ page: () => createElement(Number), presses: () => press(profile.change.withdraw) },
    holds: () => (change = CHANGE),
    ...{ answered: WITHDRAWN, lost: [...WITHDRAWN, "profile"] },
  },
};

const session = { me: { refers: true, referral_reward: null }, offline: false } as unknown as ContextType<
  typeof SessionContext
>;
const isGone = () => isOther;
const alerts = () => [...document.querySelectorAll("[role=alert]")].map((each) => each.textContent).join();

/** The act pressed, and its Undo where one is offered, with somebody else in as its `nth` wait ends. */
async function goesThrough(name: string, isLostNow: boolean, nth: number | null) {
  const each = ACTS[name];
  if (each === undefined) throw new Error(`no act is ${name}`);
  await somebodyIn();
  [isLost, isRead, change, isOther, at] = [isLostNow, true, null, false, null];
  consent = { purpose: "photos_referral_cards", granted: true, since: "2027-03-01T08:00:00.000Z" };
  [late, said.length, isCardRefused] = [[], 0, false];
  invite.card = { ...invite.card, state: "personal" };
  each.holds?.();
  const page = document.body.appendChild(document.createElement("div"));
  const root = createRoot(page);
  close = async () => {
    act(() => {
      root.unmount();
    });
    page.remove();
    await historySettled();
    close = () => Promise.resolve();
  };
  act(() => {
    root.render(createElement(SessionContext, { value: session }, each.page()));
  });
  await act(() => new Promise((done) => setTimeout(done, 5)));
  await each.opens?.();
  [waits, at] = [[], nth];
  const before = alerts();
  await each.presses();
  const undo = said[0]?.undo;
  if (undo !== undefined) {
    await signsIn("Undo");
    await act(async () => {
      const answer = await undo();
      if (isGone() && answer !== null) late.push("said by the Undo");
    });
  }
  if (isGone() && said.length > 0) late.push(`said: ${said[0]?.words ?? ""}`);
  if (isGone() && !["", before].includes(alerts())) late.push(`alert: ${alerts()}`);
  const seen = { waits, late };
  await close();
  return seen;
}

const WAYS = Object.keys(ACTS).flatMap((name) => [true, false].map((lost) => ({ name, lost })));

it.each(WAYS)("$name, answers lost $lost: nothing for the next person, whenever they sign in", async (way) => {
  const expected = ACTS[way.name]?.[way.lost ? "lost" : "answered"] ?? [];
  expect((await goesThrough(way.name, way.lost, null)).waits).toEqual(expected);
  for (heard of [true, false])
    for (const nth of expected.keys()) {
      const { waits: seen, late: came } = await goesThrough(way.name, way.lost, nth);
      expect(seen.slice(0, nth + 1)).toEqual(expected.slice(0, nth + 1));
      expect(came, `${expected[nth] ?? ""}, ${heard ? "heard" : "not heard"}`).toEqual([]);
    }
});
