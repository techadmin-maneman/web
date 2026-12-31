// The share sheet's own card (apps/app/src/refer/share-flow.ts), read again as the preview is reached and as the app comes
// back into view: one taken down, or no longer agreed to, is neither drawn nor sent after that read.

import { act, createElement, type ContextType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Refer } from "../../apps/app/src/api.ts";
import { useShareFlow, type ShareFlow } from "../../apps/app/src/refer/share-flow.ts";
import { SessionContext } from "../../apps/app/src/session.ts";
import { answered } from "./render-hook.ts";

const calls = vi.hoisted(() => ({ refer: vi.fn(), photos: vi.fn(), storedCard: vi.fn() }));
vi.mock("../../apps/app/src/api.ts", async (original) => {
  const real = await original<typeof import("../../apps/app/src/api.ts")>();
  return { ...real, storedCard: calls.storedCard, api: { ...real.api, refer: calls.refer, photos: calls.photos } };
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
function Probe() {
  flow = useShareFlow(OURS);
  return null;
}
beforeEach(async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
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
  const refusedAs = (name: string) => () => Promise.reject(new DOMException("no", name));
  await act(() => flow.sharing(refusedAs("InvalidStateError")));
  expect(flow.shareFailed).toBeNull();
  await act(() => flow.sharing(refusedAs("NotAllowedError")));
  expect(flow.shareFailed).not.toBeNull();
});
