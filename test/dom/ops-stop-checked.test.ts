// A phone stopped, and a technician switched off, on the technician's page (apps/ops/src/technicians/TechnicianScreen.tsx)
// where the roster read after it says otherwise, as sign-in was allowed again elsewhere, or says so only once the page
// has stopped waiting. Every name and phone is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Technician } from "../../apps/ops/src/api.ts";
import { technicians } from "../../apps/ops/src/content/technicians.ts";
import { PageHead } from "../../apps/ops/src/frame/PageHead.tsx";
import { READ_WAITS_MS } from "../../apps/ops/src/lib/may-be-in.ts";
import { TechnicianScreen } from "../../apps/ops/src/technicians/TechnicianScreen.tsx";
import { TECHNICIANS } from "../../e2e/ops/fixtures/technicians.ts";
import { forgetSaid, hearSaid, saidNow } from "../../packages/ui/say.ts";
import { forgetKept } from "../../packages/ui/useLoad.ts";
import { contractChecked, notTheApi } from "./contract-fetch.ts";
import { historySettled, openDialogsAsJsdomCan } from "./dialogs.ts";

const copy = technicians.phones;
const [IMRAN, ...OTHERS] = TECHNICIANS.technicians;
const PHONE = IMRAN?.devices[0];
if (IMRAN === undefined || PHONE === undefined) throw new Error("the fixture has no technician with a phone");
const AT = "2027-09-22T06:00:00.000Z";

type Devices = Technician["devices"];
/** The roster with Imran's phones, the first as given, and whether they may sign in. */
const rosterOf = (phone: Partial<Devices[number]>, sign_in_stopped_at: string | null, others: Devices = []) => ({
  ...TECHNICIANS,
  technicians: [{ ...IMRAN, sign_in_stopped_at, devices: [{ ...PHONE, ...phone }, ...others] }, ...OTHERS],
});
const BEFORE = rosterOf({}, null);
const STOPPED = rosterOf({ revoked_at: AT, signed_in: false }, AT);
const ALLOWED = rosterOf({ revoked_at: AT, signed_in: false }, null);

const none = () => undefined;
const HEAD = { setSub: none, setOver: none, setHeading: none, setRecord: none, setRecordHead: none, aside: null };

let page: HTMLElement;
let actions: HTMLElement;
let root: Root;
/** What the roster answers, null for no answer; a promise is one still to come. */
let roster: object | null | Promise<object | null>;
/** What the reads after the next of them find, where that is not the same. */
let then: object | null | undefined;
let stops: number;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  openDialogsAsJsdomCan();
  forgetSaid();
  hearSaid();
  forgetKept();
  roster = BEFORE;
  then = undefined;
  stops = 0;
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", async (url) => {
      if (url.endsWith("/revoke")) {
        stops += 1;
        return Response.json({ revoked_at: AT });
      }
      if (url.endsWith("/allow-sign-in")) return Response.json({ allowed: true });
      if (url.endsWith("/deactivate")) return Response.json({ visits: [] });
      const answer = url === "/api/technicians" ? roster : null;
      if (url === "/api/technicians" && then !== undefined) [roster, then] = [then, undefined];
      const read = await Promise.resolve(answer);
      return read === null ? notTheApi() : Response.json(read);
    }),
  );
  page = document.body.appendChild(document.createElement("div"));
  actions = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});

afterEach(async () => {
  act(() => {
    root.unmount();
  });
  // A read still to settle would be lost with this clock, and the next page's never made.
  await vi.advanceTimersByTimeAsync(READ_WAITS_MS);
  await historySettled();
  page.remove();
  actions.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const passes = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const button = (words: string) =>
  [...document.querySelectorAll("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent) === words,
  );
async function press(words: string) {
  const found = button(words);
  if (found === undefined) throw new Error(`no button "${words}"`);
  act(() => {
    found.click();
  });
  await passes(600);
  await historySettled();
}
async function drawn(tab: "phones" | "hours") {
  await act(async () => {
    const screen = createElement(TechnicianScreen, { technicianId: IMRAN?.id ?? "", tab });
    root.render(createElement(PageHead, { value: { ...HEAD, actions } }, screen));
    await vi.advanceTimersByTimeAsync(10);
  });
}

const REVOKE = copy.revokeLabel(copy.label(PHONE.label ?? "", PHONE.device_id.slice(-4)), IMRAN.name);
const revoke = async () => {
  await press(REVOKE);
  await press(copy.confirm);
};
const saysUnsure = () => page.textContent.includes(copy.errors.unconfirmed);
/** The roster that is still to come, and how it comes. */
function slow() {
  let come: (body: object | null) => void = none;
  roster = new Promise<object | null>((resolve) => (come = resolve));
  return async (body: object | null) => {
    come(body);
    await passes(10);
  };
}

it("says a phone is stopped where the roster has it stopped, and offers no second stop", async () => {
  await drawn("phones");
  roster = STOPPED;
  await revoke();
  expect(document.querySelector("dialog")).toBeNull();
  expect(saysUnsure()).toBe(false);
  expect(button(REVOKE)).toBeUndefined();
});

it.each([
  { phone: "is still revoked", now: ALLOWED },
  { phone: "has signed in again", now: BEFORE },
])("offers the stop again where sign-in was allowed elsewhere and the phone $phone", async ({ now }) => {
  await drawn("phones");
  roster = now;
  await revoke();
  expect(document.querySelector("dialog")).toBeNull();
  expect(saysUnsure()).toBe(true);
  roster = STOPPED;
  await revoke();
  expect(stops).toBe(2);
  expect(saysUnsure()).toBe(false);
  expect(button(REVOKE)).toBeUndefined();
});

it("does not say a phone is stopped where the roster cannot be read, and offers the stop again", async () => {
  await drawn("phones");
  roster = null;
  await revoke();
  // The page's own read after the write, which has no answer either.
  await passes(1500);
  expect(document.querySelector("dialog")).toBeNull();
  expect(saysUnsure()).toBe(true);
  expect(page.textContent).not.toContain(copy.stopped("22 Sep 2027"));
  expect(button(REVOKE)).toBeDefined();
});

it("says a slow roster's no under the phone once it comes, with the stop offered again", async () => {
  await drawn("phones");
  const comes = slow();
  await revoke();
  await passes(READ_WAITS_MS);
  expect(document.querySelector("dialog")).toBeNull();
  expect(saysUnsure()).toBe(false);
  await comes(ALLOWED);
  expect(saysUnsure()).toBe(true);
  expect(button(REVOKE)).toBeDefined();
});

it("says a slow roster that cannot be read in the end under the phone, with the stop offered again", async () => {
  await drawn("phones");
  const comes = slow();
  await revoke();
  await passes(READ_WAITS_MS);
  expect(saysUnsure()).toBe(false);
  await comes(null);
  await passes(1500);
  expect(saysUnsure()).toBe(true);
  expect(page.textContent).not.toContain(copy.stopped("22 Sep 2027"));
  expect(page.textContent).not.toContain(copy.revoked("22 Sep 2027"));
  expect(button(REVOKE)).toBeDefined();
});

it("no longer doubts a stop once the page's own read has it stopped", async () => {
  await drawn("phones");
  [roster, then] = [null, STOPPED];
  await revoke();
  await passes(1500);
  expect(saysUnsure()).toBe(false);
  expect(page.textContent).toContain(copy.stopped("22 Sep 2027"));
  expect(button(REVOKE)).toBeUndefined();
});

const OTHER = { ...PHONE, device_id: "0000-bb22", label: "Safari on iPhone" };
const REVOKE_OTHER = copy.revokeLabel(copy.label(OTHER.label, "bb22"), IMRAN.name);
const revokeOther = async () => {
  await press(REVOKE_OTHER);
  await press(copy.confirm);
};
const BOTH_STOPPED = rosterOf({ revoked_at: AT, signed_in: false }, AT, [
  { ...OTHER, revoked_at: AT, signed_in: false },
]);

it.each([
  { comes: "cannot be read", late: null },
  { comes: "is from before it", late: rosterOf({}, null, [OTHER]) },
])("keeps what a later stop's roster says where the slow one before it $comes", async ({ late }) => {
  roster = rosterOf({}, null, [OTHER]);
  await drawn("phones");
  const comes = slow();
  await revoke();
  await passes(READ_WAITS_MS);
  roster = BOTH_STOPPED;
  await revokeOther();
  await comes(late);
  await passes(1500);
  expect(saysUnsure()).toBe(false);
  expect(page.textContent).toContain(copy.stopped("22 Sep 2027"));
  expect([button(REVOKE), button(REVOKE_OTHER)]).toEqual([undefined, undefined]);
});

it.each([
  { first: "cannot be read in the end", late: null, isOut: false },
  { first: "is still out", late: ALLOWED, isOut: true },
])("keeps the doubt of one phone as another is stopped, where the first one's roster $first", async (row) => {
  roster = rosterOf({}, null, [OTHER]);
  await drawn("phones");
  const comes = slow();
  then = null;
  await revoke();
  await passes(READ_WAITS_MS + 1500);
  if (!row.isOut) await comes(row.late);
  await revokeOther();
  if (row.isOut) await comes(row.late);
  await passes(1500);
  expect(page.textContent.split(copy.errors.unconfirmed)).toHaveLength(3);
  expect(page.textContent).not.toContain(copy.revoked("22 Sep 2027"));
  expect([button(REVOKE), button(REVOKE_OTHER)]).not.toContain(undefined);
  roster = BOTH_STOPPED;
  await revokeOther();
  expect(saysUnsure()).toBe(false);
});

it("says nothing of a slow roster once sign-in was allowed again here", async () => {
  await drawn("phones");
  const comes = slow();
  await revoke();
  await passes(READ_WAITS_MS);
  await press(copy.allow);
  await comes(ALLOWED);
  expect(saysUnsure()).toBe(false);
});

it.each([
  { late: "on still", now: BEFORE, says: true },
  { late: "off", now: { ...BEFORE, technicians: OTHERS }, says: false },
])("says once a slow roster has them $late whether a switch-off did not stand", async ({ now, says }) => {
  await drawn("hours");
  await press(technicians.head.edit);
  await press(technicians.switchOff.openLabel(IMRAN.name));
  const comes = slow();
  await press(technicians.switchOff.confirm);
  await passes(READ_WAITS_MS);
  expect(document.querySelector("dialog")).toBeNull();
  await comes(now);
  expect(saidNow()?.words === `${IMRAN.name}: ${technicians.errors.unconfirmed}`).toBe(says);
});
