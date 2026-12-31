// The Account page's acts (apps/app/src/profile): a copy of the client's data, a concern, a device or all of them signed
// out, and a deletion, each answered, refused, or never answered and then read. Every name and date is made up.

import { act, createElement, useState, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Profile, SignedIn } from "../../apps/app/src/api.ts";
import { booking, errors, missing, profile } from "../../apps/app/src/content.ts";
import { rememberSignedIn } from "../../apps/app/src/lib/signed-out.ts";
import { DataCard } from "../../apps/app/src/profile/DataCard.tsx";
import { DeletionCard } from "../../apps/app/src/profile/DeletionCard.tsx";
import { SessionsCard } from "../../apps/app/src/profile/SessionsCard.tsx";
import { readAndDraw } from "../../apps/app/src/profile/useProfile.ts";
import { forgetKept } from "../../packages/ui/useLoad.ts";
import { SAID } from "../../packages/ui/words.ts";
import { somebodyIn } from "./app-somebody-in.ts";
import { historySettled, openDialogsAsJsdomCan } from "./dialogs.ts";

const calls = vi.hoisted(() => ({
  ...{ profile: vi.fn(), raiseGrievance: vi.fn(), requestDeletion: vi.fn(), myData: vi.fn() },
  ...{ sessions: vi.fn(), signOutSession: vi.fn(), signOutOthers: vi.fn() },
}));
vi.mock("../../apps/app/src/api.ts", async (original) => {
  const real = await original<typeof import("../../apps/app/src/api.ts")>();
  return { ...real, api: { ...real.api, ...calls } };
});
const said = vi.hoisted((): string[] => []);
vi.mock("@maneman/ui/say", async (original) => ({
  ...(await original<typeof import("@maneman/ui/say")>()),
  say: ({ words }: { words: string }) => said.push(words),
}));
const saved = vi.hoisted((): string[] => []);
vi.mock("@maneman/web-kit/save-blob", () => ({ saveBlob: (name: string) => saved.push(name) }));

/** How a write goes: taken, refused, or with no answer, though it was kept or was not; and whether what stands can be read. */
type Way = "taken" | "refused" | "kept" | "not kept" | "not read" | "limited";
let way: Way;
const LOST = { ok: false, status: 0, code: "offline" } as const;
const REFUSED = { ok: false, status: 400, code: "invalid_request" } as const;
const LIMITED = { ok: false, status: 429, code: "rate_limited" } as const;
/** What a write answers, having done it or not. */
function answers(does: () => object | undefined) {
  if (way === "refused") return Promise.resolve(REFUSED);
  if (way === "limited") return Promise.resolve(LIMITED);
  const body = way === "not kept" ? undefined : does();
  return Promise.resolve(way === "taken" ? { ok: true, status: 200, body } : LOST);
}
const reads = (body: () => object) =>
  Promise.resolve(way === "not read" ? LOST : { ok: true, status: 200, body: body() });

const ASKED_ON = "2027-01-02T06:30:00.000Z";
let held: Profile;
let devices: SignedIn[];
const deviceOf = (id: string, device: string | null, this_device = false): SignedIn => ({
  ...{ id, device, this_device, signed_in_at: ASKED_ON, last_used_at: ASKED_ON },
});

let page: HTMLElement;
let root: Root;
beforeEach(somebodyIn);
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  forgetKept();
  [said.length, saved.length, way] = [0, 0, "taken"];
  held = { grievances: [], deletion: null, deletion_rejected: null } as unknown as Profile;
  devices = [deviceOf("mine", "Chrome on Android", true), deviceOf("a", "Safari on iOS")];
  for (const call of Object.values(calls)) call.mockReset();
  calls.profile.mockImplementation(() => reads(() => held));
  calls.sessions.mockImplementation(() => reads(() => ({ sessions: devices })));
  calls.raiseGrievance.mockImplementation((text: string) =>
    answers(() => {
      const open = {
        id: "g1",
        text: text.trim(),
        state: "open",
        raised_at: ASKED_ON,
        response: null,
        answered_at: null,
      };
      held = { ...held, grievances: [open as Profile["grievances"][number]] };
      return { id: "g1", state: "open" };
    }),
  );
  calls.requestDeletion.mockImplementation(() =>
    answers(() => {
      const deletion = { state: "requested", requested_at: ASKED_ON } as const;
      held = { ...held, deletion };
      return deletion;
    }),
  );
  calls.signOutSession.mockImplementation((id: string) =>
    answers(() => {
      devices = devices.filter((each) => each.id !== id);
      return {};
    }),
  );
  calls.signOutOthers.mockImplementation(() =>
    answers(() => {
      devices = devices.filter((each) => each.this_device);
      return {};
    }),
  );
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});
afterEach(async () => {
  act(() => {
    root.unmount();
  });
  page.remove();
  await historySettled();
});

const settle = () => act(() => new Promise((done) => setTimeout(done, 5)));
async function draw(element: ReactElement) {
  act(() => {
    root.render(element);
  });
  await settle();
}
const named = (name: string) =>
  [...page.querySelectorAll("button")].filter(
    (each) => (each.getAttribute("aria-label") ?? each.textContent.trim()) === name,
  );
const tap = (name: string) => {
  const found = named(name).at(-1);
  if (found === undefined) throw new Error(`no button says ${name}`);
  act(() => {
    found.click();
  });
};
async function press(name: string) {
  tap(name);
  await settle();
}
const sheet = () => page.querySelector("dialog");
const alert = () => page.querySelector('[role="alert"]')?.textContent ?? null;

/** The cards that go by the profile, over what the API holds of it. */
function OfProfile() {
  const [now, setNow] = useState(held);
  const read = () => readAndDraw(setNow);
  return createElement(
    "div",
    null,
    createElement(DataCard, { grievances: now.grievances, answerDays: 30, read }),
    createElement(DeletionCard, {
      ...{ deletion: now.deletion, rejected: now.deletion_rejected, law: null, read },
      onRequested: (deletion) => {
        setNow((was) => ({ ...was, deletion }));
      },
    }),
  );
}

describe("a concern", () => {
  const copy = profile.data;
  const WORDS = "Please explain who sees my photographs.";
  function types(words: string) {
    const box = page.querySelector("textarea");
    act(() => {
      Reflect.set(HTMLTextAreaElement.prototype, "value", words, box);
      box?.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  const opens = async () => {
    await draw(createElement(OfProfile));
    expect(page.querySelector("textarea, input")).toBeNull();
    await press(copy.raise);
  };

  it.each(["taken", "kept"] as const)("%s: the sheet closes and it is said once", async (goes) => {
    await opens();
    types(` ${WORDS} `);
    way = goes;
    await press(copy.send);
    expect([sheet(), said, calls.raiseGrievance.mock.calls.length]).toEqual([null, [copy.sent(30)], 1]);
    expect(named(copy.raise)).toHaveLength(1);
  });

  it.each([
    ["refused", copy.failed],
    ["limited", copy.limited],
    ["not kept", copy.failed],
    ["not read", booking.notChecked],
  ] as const)("%s: says why, and keeps the words", async (goes, words) => {
    await opens();
    types(WORDS);
    way = goes;
    await press(copy.send);
    expect([alert(), page.querySelector("textarea")?.value, said]).toEqual([words, WORDS, []]);
  });

  it("empty, is marked and not sent; one in other words that stands is not taken for it", async () => {
    await opens();
    await press(copy.send);
    expect([alert(), calls.raiseGrievance.mock.calls.length]).toEqual([missing.concernWords, 0]);
    types("Another matter.");
    await press(copy.send);
    await press(copy.raise);
    types(WORDS);
    way = "not kept";
    await press(copy.send);
    expect(alert()).toBe(copy.failed);
  });
});

describe("a copy of their data", () => {
  const copy = profile.data;
  it("is fetched once however often it is pressed, and saved in place by the API's name for it", async () => {
    await draw(createElement(OfProfile));
    let arrives: (answer: object) => void = () => undefined;
    calls.myData.mockReturnValue(new Promise((done) => (arrives = done)));
    await press(copy.download);
    await press(copy.download);
    expect([calls.myData.mock.calls.length, named(copy.download)[0]?.getAttribute("aria-busy")]).toEqual([1, "true"]);
    arrives({ ok: true, body: new Blob(["<html>"]) });
    await settle();
    expect([saved, page.querySelector('[aria-busy="true"]'), alert()]).toEqual([["maneman-my-data.html"], null, null]);
  });

  it("not fetched, says so beneath the rows; fetched next, says it no more", async () => {
    await draw(createElement(OfProfile));
    calls.myData.mockResolvedValueOnce(LOST).mockResolvedValueOnce({ ok: true, body: new Blob([]) });
    await press(copy.download);
    expect([alert(), saved]).toEqual([copy.failed, []]);
    await press(copy.download);
    expect([alert(), saved.length]).toEqual([null, 1]);
  });

  it("not fetched, says so no more once a concern is begun, which it would read as being of", async () => {
    await draw(createElement(OfProfile));
    calls.myData.mockResolvedValueOnce(LOST);
    await press(copy.download);
    expect(alert()).toBe(copy.failed);
    await press(copy.raise);
    expect(alert()).toBeNull();
  });

  it("is not saved for the next person signed in while it was fetched", async () => {
    await draw(createElement(OfProfile));
    calls.myData.mockImplementation(() => {
      rememberSignedIn();
      return Promise.resolve({ ok: true, body: new Blob([]) });
    });
    await press(copy.download);
    expect([saved, alert()]).toEqual([[], null]);
  });
});

describe("a deletion", () => {
  const copy = profile.deletion;
  it.each(["taken", "kept"] as const)("%s: its line is drawn at once, with no button", async (goes) => {
    await draw(createElement(OfProfile));
    await press(copy.request);
    way = goes;
    tap(copy.yes);
    await press(copy.yes);
    expect([sheet(), named(copy.request).length, calls.requestDeletion.mock.calls.length]).toEqual([null, 0, 1]);
    expect(page.querySelector('[role="status"]')?.textContent).toContain("Deletion requested on");
  });

  it.each([
    ["refused", copy.failed],
    ["not kept", copy.failed],
    ["not read", booking.notChecked],
  ] as const)("%s: says why in the question, which stays", async (goes, words) => {
    await draw(createElement(OfProfile));
    await press(copy.request);
    way = goes;
    await press(copy.yes);
    expect([alert(), sheet() === null]).toEqual([words, false]);
  });
});

describe("where the client is signed in", () => {
  const copy = profile.sessions;
  const phone = copy.signOutOf("Safari on iOS");
  const rows = () => [...page.querySelectorAll("li:not([aria-hidden] *)")].length;

  it("holds the place of this device's row until the list comes", async () => {
    let arrives: (answer: object) => void = () => undefined;
    calls.sessions.mockReturnValue(new Promise((done) => (arrives = done)));
    await draw(createElement(SessionsCard));
    expect([page.querySelector("h2")?.textContent, page.querySelectorAll("ul[aria-hidden] li").length]).toEqual([
      copy.label,
      1,
    ]);
    arrives({ ok: true, body: { sessions: devices } });
    await settle();
    expect([page.querySelector("ul[aria-hidden]"), rows()]).toEqual([null, 2]);
  });

  it("not loaded, says so with a way to try again", async () => {
    way = "not read";
    await draw(createElement(SessionsCard));
    expect(alert()).toBe(copy.notLoaded);
    way = "taken";
    await press(errors.retry);
    expect(rows()).toBe(2);
  });

  it.each(["taken", "kept"] as const)("one signed out, %s: its row goes at once, and it is said once", async (goes) => {
    await draw(createElement(SessionsCard));
    way = goes;
    // The list read after it is still on its way.
    if (goes === "taken") calls.sessions.mockReturnValue(new Promise(() => undefined));
    await press(phone);
    expect([rows(), said, alert()]).toEqual([1, [SAID.removed], null]);
  });

  it("one the API no longer knows is gone, not refused", async () => {
    await draw(createElement(SessionsCard));
    calls.signOutSession.mockResolvedValue({ ok: false, status: 404, code: "not_found" });
    await press(phone);
    expect([rows(), said, alert()]).toEqual([1, [SAID.removed], null]);
  });

  it.each([
    ["refused", copy.failed],
    ["not kept", copy.failed],
    ["not read", booking.notChecked],
  ] as const)("one signed out, %s: says why in its row, which stays", async (goes, words) => {
    await draw(createElement(SessionsCard));
    way = goes;
    await press(phone);
    expect([rows(), said, alert()]).toEqual([2, [], words]);
  });

  it("all the others are offered from three devices, asked first, and all go", async () => {
    await draw(createElement(SessionsCard));
    expect(named(copy.signOutOthers)).toHaveLength(0);
    devices = [...devices, deviceOf("b", null)];
    act(() => {
      root.unmount();
    });
    forgetKept();
    root = createRoot(page);
    await draw(createElement(SessionsCard));
    await press(copy.signOutOthers);
    expect(calls.signOutOthers).not.toHaveBeenCalled();
    way = "not kept";
    await press(copy.yes);
    expect([alert(), sheet() === null, rows()]).toEqual([copy.failed, false, 3]);
    way = "kept";
    await press(copy.yes);
    expect([sheet(), rows(), said, named(copy.signOutOthers).length]).toEqual([null, 1, [SAID.removed], 0]);
  });
});
