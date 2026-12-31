// The share sheet's own card (apps/app/src/refer/share-flow.ts), read again as the preview is reached and as the app comes
// back into view: one taken down, or no longer agreed to, is neither drawn nor sent after that read, by "Try again" either;
// and one whose making was not answered is said to be what the invite, read again, has.

import { act, createElement, type ContextType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Refer } from "../../apps/app/src/api.ts";
import { booking, refer } from "../../apps/app/src/content.ts";
import { useShareFlow, type ShareFlow } from "../../apps/app/src/refer/share-flow.ts";
import { SessionContext } from "../../apps/app/src/session.ts";
import { contractChecked, olderApi } from "./contract-fetch.ts";
import { answered } from "./render-hook.ts";

const calls = vi.hoisted(() => ({ refer: vi.fn(), photos: vi.fn(), storedCard: vi.fn(), makeCard: vi.fn() }));
vi.mock("../../apps/app/src/api.ts", async (original) => {
  const real = await original<typeof import("../../apps/app/src/api.ts")>();
  const { storedCard, makeCard } = calls;
  return { ...real, storedCard, makeCard, api: { ...real.api, refer: calls.refer, photos: calls.photos } };
});

// The app's own picture, read without a server.
vi.mock("../../apps/app/src/refer/invite-house.jpg", () => ({ default: "data:text/plain,example" }));

const invite = (state: "personal" | "house", version: number, consented = true) =>
  ({
    ...{ code: "AB12CD34", link: "https://maneman.test/r/AB12CD34", named: false, invite_credits: null },
    ...{ card: { state, version, consented }, credits: { visits: 0, earliest_expiry: null }, fitted: [] },
  }) as unknown as Refer;
const reads = (now: Refer | null) => calls.refer.mockResolvedValue(now === null ? LOST : { ok: true, body: now });
const LOST = { ok: false, status: 0 };
const OURS = invite("personal", 3);
const session = { me: { referral_reward: null } } as unknown as ContextType<typeof SessionContext>;

let flow: ShareFlow;
let root: Root;
let opened = OURS;
/** The phone's own sheet refusing what it is handed, all of which is kept. */
function refuses(name: string): ShareData[] {
  const handed: ShareData[] = [];
  Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
  Object.defineProperty(navigator, "share", {
    configurable: true,
    value: (data: ShareData) => {
      handed.push(data);
      return Promise.reject(new DOMException("no", name));
    },
  });
  return handed;
}
function Probe() {
  flow = useShareFlow(opened);
  return null;
}
beforeEach(async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  opened = OURS;
  calls.photos.mockResolvedValue(LOST);
  calls.storedCard
    .mockReset()
    .mockImplementation((_code, version) => Promise.resolve({ ok: true, body: new Blob([`card ${String(version)}`]) }));
  root = createRoot(document.createElement("div"));
  act(() => {
    root.render(createElement(SessionContext, { value: session }, createElement(Probe)));
  });
  await answered();
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  Reflect.deleteProperty(navigator, "canShare");
  Reflect.deleteProperty(navigator, "share");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const reached = async () => {
  act(() => {
    flow.continueToShare();
  });
  await answered();
  await answered();
};
const back = async () => {
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await answered();
  await answered();
};
const sends = async () => [flow.step, flow.which, flow.card.kind, await flow.file?.text()];

it.each([
  ["as it was", OURS, ["mine", "made", "card 3"]],
  ["not read", null, ["mine", "made", "card 3"]],
  ["made again", invite("personal", 4), ["mine", "made", "card 4"]],
  ["taken down", invite("house", 3), ["house", "house", "example"]],
  ["no longer agreed to", invite("personal", 3, false), ["house", "house", "example"]],
])("sends what the invite now has: %s", async (_how, now, sent) => {
  reads(now);
  await reached();
  expect(await sends()).toEqual(["share", ...sent]);
});

it.each([
  ["as it was", OURS, ["mine", "made", "card 3"], false],
  ["not read", null, ["mine", "made", "card 3"], false],
  ["taken down", invite("house", 3), ["house", "house", "example"], true],
  ["no longer agreed to", invite("personal", 3, false), ["house", "house", "example"], true],
])("looks again as the app comes back into view: %s", async (_how, now, sent, changed) => {
  reads(OURS);
  await reached();
  reads(now);
  await back();
  expect([...(await sends()), flow.changed()]).toEqual(["share", ...sent, changed]);
});

it("says nothing of a share pressed again under the phone's own sheet, and says one refused", async () => {
  refuses("InvalidStateError");
  await act(() => flow.sharing("otherApps"));
  expect(flow.shareFailed).toBeNull();
  refuses("NotAllowedError");
  await act(() => flow.sharing("otherApps"));
  expect(flow.shareFailed).toBe("otherApps");
});

it("sends the card as it now is at Try again, and none of theirs while the example is on its way", async () => {
  reads(OURS);
  await reached();
  const handed = refuses("NotAllowedError");
  await act(() => flow.sharing("otherApps"));
  reads(invite("house", 3));
  // The example is slow to come: the words go alone until it has.
  let comes: (answer: Response) => void = () => undefined;
  const example = () => new Promise<Response>((answer) => (comes = answer));
  vi.stubGlobal("fetch", contractChecked("client", example));
  await back();
  expect(flow.card.kind).toBe("house");
  await act(() => flow.sharing(flow.shareFailed ?? "copyLink"));
  // A file of the app's own, no route of the API's.
  comes(olderApi(new Response("example")));
  await answered();
  await answered();
  await act(() => flow.sharing(flow.shareFailed ?? "copyLink"));
  const files: (string | undefined)[] = [];
  for (const data of handed) files.push(await data.files?.[0]?.text());
  expect(files).toEqual(["card 3", undefined, "example"]);
});

const NONE = invite("house", 3);
it.each([
  ["is refused", 429, NONE, ["share", "house", "example"], refer.cardFailed],
  ["was lost, and it was not made", 0, NONE, ["share", "house", "example"], refer.cardFailed],
  ["was lost, and it was made", 0, invite("personal", 4), ["share", "mine", "card 4"], null],
  ["was lost, and is not to be read", 0, null, ["choice", "mine", undefined], booking.notChecked],
])("says what became of a card whose answer %s", async (_how, status, now, sent, said) => {
  opened = NONE;
  act(() => {
    root.render(createElement(SessionContext, { value: session }, createElement(Probe, { key: "agreed" })));
  });
  await answered();
  act(() => {
    flow.choose("mine");
  });
  calls.makeCard.mockResolvedValue({ ok: false, status });
  reads(now);
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:made");
  await reached();
  await vi.waitFor(() => {
    expect(flow.busy).toBe(false);
  });
  expect([flow.step, flow.which, await flow.file?.text(), flow.problem]).toEqual([...sent, said]);
});
