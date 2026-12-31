// An answer that comes late changes what it was asked for and nothing opened since: a consent, a phone signed out, a
// number change withdrawn and a code sent again in the client app; a code and an alert's switch in the technician's; and
// pincodes paused, added by district and added from a file in the console. Every name and number is made up.

import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { login } from "../../apps/app/src/content/login.ts";
import { profile } from "../../apps/app/src/content/profile.ts";
import { Login } from "../../apps/app/src/login/Login.tsx";
import { ConsentList } from "../../apps/app/src/profile/ConsentList.tsx";
import { NumberChangeCard } from "../../apps/app/src/profile/NumberChangeCard.tsx";
import { SessionsCard } from "../../apps/app/src/profile/SessionsCard.tsx";
import { readAndDraw } from "../../apps/app/src/profile/useProfile.ts";
import type { ServedPincode } from "../../apps/ops/src/api.ts";
import { ChosenPincodes } from "../../apps/ops/src/areas/Chosen.tsx";
import { OpenCity } from "../../apps/ops/src/areas/OpenCity.tsx";
import { useUpload } from "../../apps/ops/src/areas/FromFile.tsx";
import { areas } from "../../apps/ops/src/content/areas.ts";
import { AlertsScreen } from "../../apps/tech/src/alerts/AlertsScreen.tsx";
import { signIn } from "../../apps/tech/src/content.ts";
import { SignIn } from "../../apps/tech/src/login/SignIn.tsx";
import { SessionContext, type Session } from "../../apps/tech/src/session.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { answered, renderHook } from "./render-hook.ts";

vi.mock("@maneman/ui/useTurnstile", () => ({
  appSiteKey: () => "",
  useTurnstile: () => ({ box: () => undefined, token: () => Promise.resolve("t"), renew: () => undefined }),
}));
vi.mock("../../apps/tech/src/store/device.ts", () => ({
  deviceId: () => Promise.resolve("d4000000-0000-4000-8000-000000000001"),
  enrolled: () => Promise.resolve(),
  heardClock: () => Promise.resolve(),
}));

const REFUSED = () => Response.json({ error: { code: "internal_error", request_id: "r" } }, { status: 500 });
const TECH_CODE = { challenge_id: "c4000000-0000-4000-8000-000000000001", expires_in_s: 600, resend_in_s: 0 };
const CLIENT_CODE = { ...TECH_CODE, channel: "whatsapp", sms_in_s: 0 };
const sent = (code: object) => Response.json(code, { status: 202 });

/** Whose API a path is. */
const SURFACE = (path: string) =>
  path.startsWith("/api/tech/") ? "tech" : /^\/api\/(service-area|pincode)/.test(path) ? "ops" : "client";

let page: HTMLDivElement;
let root: Root;
/** Each call out, answered when the test says. */
let out: { path: string; answer: (response: Response) => void }[];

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
          out.push({ path: new URL(url, "https://fake.maneman.test").pathname, answer: resolve });
        }),
    ),
  );
  window.history.replaceState(null, "");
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

/** Answers the first call still out to `path`. */
async function answer(path: string, response: Response) {
  const at = out.findIndex((each) => each.path.includes(path));
  if (at < 0) throw new Error(`nothing asked of ${path}: ${out.map((each) => each.path).join()}`);
  const [call] = out.splice(at, 1);
  call?.answer(response);
  await answered();
}

async function show(element: ReactElement) {
  act(() => {
    root.render(element);
  });
  await answered();
}

async function press(found: HTMLElement | null | undefined) {
  if (found === null || found === undefined) throw new Error(`nothing to press in ${page.textContent}`);
  act(() => {
    found.click();
  });
  await answered();
}
const button = (words: string) =>
  [...page.querySelectorAll("button")].find((each) => each.textContent.trim().startsWith(words));
const switchOf = (label: string) => page.querySelector<HTMLElement>(`[role="switch"][aria-labelledby="${label}"]`);

/** Left, as a day's box takes what is typed only then. */
const leave = (box: Element) => {
  act(() => {
    box.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
};

function type(box: HTMLInputElement | HTMLSelectElement | null | undefined, value: string) {
  if (box === null || box === undefined) throw new Error("no box to type in");
  const kind = box instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement;
  act(() => {
    Object.getOwnPropertyDescriptor(kind.prototype, "value")?.set?.call(box, value);
    box.dispatchEvent(new Event(box instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
  leave(box);
}

it("leaves the referral cards' question open as another consent is recorded", async () => {
  const off = (purpose: string) => ({ purpose, granted: false, since: null });
  const consents = [off("whatsapp_launches"), off("photos_referral_cards")] as unknown as Parameters<
    typeof ConsentList
  >[0]["consents"];
  await show(createElement(ConsentList, { consents, onSwitched: () => undefined }));
  await press(switchOf("consent-whatsapp_launches"));
  await press(switchOf("consent-photos_referral_cards"));
  expect(button(profile.referralCards.confirm)).toBeDefined();
  await answer(
    "consents",
    Response.json({ purpose: "whatsapp_launches", granted: true, since: "2027-03-01T08:00:00.000Z" }),
  );
  expect(button(profile.referralCards.confirm)).toBeDefined();
});

it("leaves the question about every other phone open as one is signed out", async () => {
  const copy = profile.sessions;
  const phone = (at: number) => ({
    ...{ id: `d4000000-0000-4000-8000-00000000000${String(at)}`, device: `Phone ${String(at)}` },
    ...{ signed_in_at: "2027-03-01T08:00:00.000Z", last_used_at: "2027-03-02T08:00:00.000Z" },
    this_device: at === 1,
  });
  await show(createElement(SessionsCard));
  await answer("sessions", Response.json({ sessions: [phone(1), phone(2), phone(3)] }));
  await press(button(copy.signOutOthers));
  await press(page.querySelector<HTMLElement>(`[aria-label="${copy.signOutOf("Phone 2")}"]`));
  expect(page.textContent).toContain(copy.confirmOthers);
  await answer("sessions", REFUSED());
  expect(page.textContent).toContain(copy.confirmOthers);
});

it("does not say a withdrawal's refusal at the box for a new number", async () => {
  type Change = NonNullable<Parameters<typeof NumberChangeCard>[0]["change"]>;
  const change = {
    ...{ state: "awaiting_ops", request_id: "r-1", new_mobile: "+919800000002" },
    asked_here: true,
  } as unknown as Change;
  const card = (now: Change | null) =>
    createElement(NumberChangeCard, {
      mobile: "",
      change: now,
      decided: null,
      read: () => readAndDraw(() => undefined),
      onWithdrawn: () => undefined,
    });
  await show(card(change));
  await press(page.querySelector("button"));
  await answer("number-change", REFUSED());
  await answer("profile", REFUSED());
  expect(page.textContent).toContain("Try again");
  await show(card(null));
  expect(page.textContent).not.toContain("Try again");
});

it("leaves Help open as a code asked for before it is sent", async () => {
  await show(
    createElement(Login, {
      ended: false,
      linked: { mobile: "", signIn: null },
      onLinkTaken: () => undefined,
      onSignedIn: () => undefined,
    }),
  );
  type(page.querySelector("input"), "9800000001");
  await press(page.querySelector<HTMLElement>("button[type=submit]"));
  await answer("auth/otp", sent(CLIENT_CODE));
  await press(button(login.code.resend));
  await press(button(login.code.noBooking));
  expect(page.textContent).toContain(login.help.hint);
  await answer("auth/otp", sent(CLIENT_CODE));
  expect(page.textContent).toContain(login.help.hint);
});

it("keeps a technician at the number they went back to change as a code comes for the one before", async () => {
  await show(
    createElement(SignIn, { why: "signed_out" as never, noNetwork: false, onSignedIn: () => Promise.resolve() }),
  );
  type(page.querySelector("input"), "9800000001");
  await press(page.querySelector<HTMLElement>("button[type=submit]"));
  await answer("auth/otp", sent(TECH_CODE));
  await press(button(signIn.resend));
  await press(button(signIn.changeNumber));
  await answer("auth/otp", sent(TECH_CODE));
  expect(page.textContent).toContain(signIn.mobileLabel);
  expect(button(signIn.changeNumber)).toBeUndefined();
});

it("keeps both switches of two turned at once, answered in either order", async () => {
  const settings = { time_to_leave: true, day_ahead: true, job_changes: true, running_over: true };
  const inbox = { alerts: [], settings, leave_notice_min: 30, day_ahead_hour: 19, push_key: null };
  const session = { noNetwork: false } as Session;
  await show(createElement(SessionContext, { value: session }, createElement(AlertsScreen)));
  await answer("alerts", Response.json(inbox));
  await press(switchOf("alert-kind-day_ahead"));
  await press(switchOf("alert-kind-running_over"));
  const [first, second] = out.filter((each) => each.path.endsWith("/settings"));
  second?.answer(Response.json({ ...settings, day_ahead: false, running_over: false }));
  await answered();
  first?.answer(Response.json({ ...settings, day_ahead: false }));
  await answered();
  expect(switchOf("alert-kind-day_ahead")?.getAttribute("aria-checked")).toBe("false");
  expect(switchOf("alert-kind-running_over")?.getAttribute("aria-checked")).toBe("false");
});

const row = (pincode: string, served: boolean): ServedPincode => ({
  ...{ pincode, served, area: "Bandra West", neighbourhoods: [], city: "Mumbai", launch_on: null },
  ...{ waiting: 0, to_alert: 0, paused_until: null, deletable: false },
});

it("leaves a launch being scheduled open as the pause before it is made", async () => {
  const chosen = [row("400050", true), row("400051", false)];
  const nothing = () => undefined;
  await show(
    createElement(ChosenPincodes, {
      ...{ city: "Mumbai", chosen, shown: chosen, asking: false },
      ...{ onServe: nothing, onPaused: nothing, onDeleted: nothing, onClear: nothing },
    }),
  );
  await press(button(areas.pause.pause));
  type(page.querySelector<HTMLInputElement>("input[role=combobox]"), "2099-01-01");
  await press(button(areas.pause.pause));
  await press(button("Cancel") ?? button("Back"));
  await press(button(areas.launches.schedule));
  const day = page.querySelector("input[role=combobox]");
  expect(day).not.toBeNull();
  await answer("pause", Response.json({ changed: 1 }));
  expect(page.querySelector("input[role=combobox]") === day).toBe(true);
});

it("leaves the pincodes of a district shown since as those before them are added", async () => {
  const listed = (pincode: string, area: string) => ({
    ...{ pincode, area, district: "MUMBAI", offices: [], latitude: null, longitude: null, held: null },
  });
  const copy = areas.directory;
  await show(createElement(OpenCity, { cities: ["Mumbai"], onAdded: () => undefined }));
  await answer("states", Response.json({ states: ["MAHARASHTRA"] }));
  type(page.querySelector("select"), "MAHARASHTRA");
  await answered();
  const districts = [{ state: "MAHARASHTRA", district: "MUMBAI", pincodes: 1, held: 0 }];
  await answer("districts", Response.json({ districts }));
  await press(page.querySelector<HTMLElement>("input[type=checkbox]"));
  await press(button(copy.show));
  await answer("directory/pincodes", Response.json({ pincodes: [listed("400050", "Bandra West")] }));
  type([...page.querySelectorAll("select")].at(-1), "Mumbai");
  await press(button(copy.add(1)));
  await press(button(copy.show));
  await answer("directory/pincodes", Response.json({ pincodes: [listed("400051", "Kherwadi")] }));
  expect(page.textContent).toContain("Kherwadi");
  await answer(
    "from-directory",
    Response.json({ added: [row("400050", false)], held: [], unlisted: [] }, { status: 201 }),
  );
  expect(page.textContent).toContain("Kherwadi");
});

it("keeps the file chosen since as the one before it is added", () => {
  const read = (says: string) => ({ step: "failed", says }) as const;
  const hook = renderHook(() => useUpload());
  const [before, since] = [read("before"), read("since")];
  act(() => {
    hook.current().setUpload(before);
  });
  act(() => {
    hook.current().setUpload(since);
  });
  act(() => {
    hook.current().setUpload(null, before);
  });
  expect(hook.current().upload).toEqual(since);
  act(() => {
    hook.current().setUpload(null, since);
  });
  expect(hook.current().upload).toBeNull();
});
