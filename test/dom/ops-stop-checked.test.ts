// A phone stopped, and a technician switched off, on the technician's page (apps/ops/src/technicians/TechnicianScreen.tsx)
// where the roster read after it says otherwise, as sign-in was allowed again elsewhere, or says so only once the page
// has stopped waiting. Every name and phone is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Technician } from "../../apps/ops/src/api.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { technicians } from "../../apps/ops/src/content/technicians.ts";
import { PageHead } from "../../apps/ops/src/frame/PageHead.tsx";
import { READ_WAITS_MS } from "../../apps/ops/src/lib/may-be-in.ts";
import { TechnicianScreen } from "../../apps/ops/src/technicians/TechnicianScreen.tsx";
import { RAVI, TECHNICIANS } from "../../e2e/ops/fixtures/technicians.ts";
import { forgetSaid, hearSaid, saidNow } from "../../packages/ui/say.ts";
import { forgetKept } from "../../packages/ui/useLoad.ts";
import { contractChecked, notTheApi } from "./contract-fetch.ts";
import { historySettled, openDialogsAsJsdomCan } from "./dialogs.ts";

const copy = technicians.phones;
const [IMRAN, ...OTHERS] = TECHNICIANS.technicians;
const PHONE = IMRAN?.devices[0];
if (IMRAN === undefined || PHONE === undefined) throw new Error("the fixture has no technician with a phone");
const AT = "2027-09-22T06:00:00.000Z";

/** The roster with Imran's first phone, and whether they may sign in, as given. */
const rosterOf = (phone: Partial<Technician["devices"][number]>, sign_in_stopped_at: string | null) => ({
  ...TECHNICIANS,
  technicians: [{ ...IMRAN, sign_in_stopped_at, devices: [{ ...PHONE, ...phone }] }, ...OTHERS],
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
let stops: number;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  openDialogsAsJsdomCan();
  forgetSaid();
  hearSaid();
  forgetKept();
  roster = BEFORE;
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
      if (url.endsWith("/reach")) return Response.json({ radius_km: 12 });
      const read = url === "/api/technicians" ? await roster : null;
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
  expect(button(REVOKE)).toBeDefined();
});

it.each([
  { where: "in neither list", off: [], says: true },
  { where: "switched off", off: [{ ...RAVI, id: IMRAN.id, name: IMRAN.name }], says: false },
])("says whether the stop is unsure where the roster has them $where", async ({ off, says }) => {
  await drawn("phones");
  roster = { ...BEFORE, technicians: OTHERS, switched_off: off };
  await revoke();
  expect(saidNow()?.words === `${IMRAN.name}: ${copy.errors.unconfirmed}`).toBe(says);
});

it("keeps an edit saved since on the page when a slow roster comes, and still says its no", async () => {
  await drawn("phones");
  const comes = slow();
  await revoke();
  await passes(READ_WAITS_MS);
  const edited = { ...ALLOWED, technicians: ALLOWED.technicians.map((each) => ({ ...each, radius_km: 12 })) };
  roster = edited;
  await drawn("hours");
  await press(`${EDITING.change} ${technicians.hours.reach}`);
  act(() => {
    const box = document.querySelector<HTMLInputElement>("input[inputmode='numeric']");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, "12");
    box?.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await press(EDITING.save);
  expect(page.textContent).toContain(technicians.hours.notes.own);
  await comes(ALLOWED);
  expect(page.textContent).toContain(technicians.hours.notes.own);
  await drawn("phones");
  expect(saysUnsure()).toBe(true);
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
