// A visit's payment link and a demo's advance link on the Closed screen (apps/tech/src/steps/ClosedParts.tsx,
// Advance.tsx): "Not sent" only where the API said the text did not go, never where its answer was lost on the way, and
// kept while the day's limit is reached. Every name is made up.

import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Job } from "../../apps/tech/src/api.ts";
import { closeOut } from "../../apps/tech/src/content.ts";
import { SessionContext, type Session } from "../../apps/tech/src/session.ts";
import { AdvanceLink } from "../../apps/tech/src/steps/Advance.tsx";
import { PaymentLink } from "../../apps/tech/src/steps/ClosedParts.tsx";
import { forgetSaid, hearSaid, saidNow } from "../../packages/ui/say.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const { payment, advance } = closeOut;

const JOB = { id: "22222222-2222-4222-8222-222222222221", own_patch: null } as unknown as Job;
const CHANGED = { ...JOB, own_patch: {} } as unknown as Job;
/** On a network, whose answers these are. */
const SESSION = { offline: false, noNetwork: false } as unknown as Session;
const LINK = { url: "https://rzp.io/i/made", paid: false, closed: false };
const ADVANCE: NonNullable<Job["advance"]> = {
  state: "sent",
  hair_system: "Mane Man Natural",
  price: 4_500_000,
  share_percent: 20,
  amount: 900_000,
  hours: 48,
  url: "https://rzp.io/i/MMadv957",
};

const paymentLink = (link = LINK, job = JOB) => createElement(PaymentLink, { job, link });
const advanceLink = (state: "sent" | "not_sent") =>
  createElement(AdvanceLink, { job: JOB, advance: { ...ADVANCE, state }, who: "Rohit M." });

let page: HTMLDivElement;
let root: Root;
/** What each press gets, in order; the last again for any after. */
let answers: (() => Promise<Response>)[];

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  hearSaid();
  answers = [];
  vi.stubGlobal(
    "fetch",
    contractChecked("tech", () => {
      const next = answers.length > 1 ? answers.shift() : answers[0];
      return next?.();
    }),
  );
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  forgetSaid();
  vi.unstubAllGlobals();
});

const lost = () => Promise.reject(new TypeError("connection lost"));
const refused = (code: string, status: number) => () =>
  Promise.resolve(Response.json({ error: { code, request_id: "r-1" } }, { status }));
const unread = () => Promise.resolve(new Response("<h1>Too many requests</h1>", { status: 429 }));
const went = () => Promise.resolve(Response.json({ outcome: "resent" }));

const show = (what: ReactElement) => {
  act(() => {
    root.render(createElement(SessionContext, { value: SESSION }, what));
  });
};
/** Presses the last button reading `name`: a sheet's question stands after the page's own. */
const press = async (name: string) => {
  const button = [...document.body.querySelectorAll("button")].filter((each) => each.textContent === name).at(-1);
  if (button === undefined) throw new Error(`No button reads "${name}"`);
  await act(async () => {
    button.click();
    await answered();
  });
};
const state = () => page.querySelector("span")?.textContent;
/** Why it did not go, beside the button; then what went, at the window's foot. */
const said = () => page.querySelector('[role="alert"] > div')?.firstChild?.textContent ?? "";
const atTheFoot = () => saidNow()?.words;

describe.each([
  ["a payment link", () => paymentLink()],
  ["an advance link", () => advanceLink("sent")],
])("%s texted again", (_name, link) => {
  it("keeps its state when the answer is lost, as the text may have gone", async () => {
    answers = [lost];
    show(link());
    await press(payment.resend);
    expect([state(), said()]).toEqual([payment.notPaid, payment.failed.offline]);
  });

  it("keeps its state on an answer that is not the API's", async () => {
    answers = [unread];
    show(link());
    await press(payment.resend);
    expect([state(), said()]).toEqual([payment.notPaid, payment.failed.unknown]);
  });

  it("stays not sent once the API said so, through the day's limit and a lost answer, until one goes", async () => {
    answers = [refused("unavailable", 503), refused("rate_limited", 429), lost, went];
    show(link());
    await press(payment.resend);
    expect(state()).toBe(advance.notSent);
    await press(payment.resend);
    expect(state()).toBe(advance.notSent);
    await press(payment.resend);
    expect(state()).toBe(advance.notSent);
    await press(payment.resend);
    expect([state(), said(), atTheFoot()]).toEqual([payment.notPaid, "", payment.said.resent]);
  });

  it("keeps its state at the day's limit where the last text went", async () => {
    answers = [refused("rate_limited", 429)];
    show(link());
    await press(payment.resend);
    expect(state()).toBe(payment.notPaid);
  });
});

describe("a link never sent before", () => {
  it("claims nothing of an advance whose answer was lost, until the API says", async () => {
    answers = [lost, refused("unavailable", 503)];
    show(advanceLink("not_sent"));
    expect(state()).toBe(advance.notSent);
    await press(advance.send);
    await press(advance.sheet.send);
    await press(advance.sheet.send);
    expect([state(), said()]).toEqual(["", advance.failed.offline]);
    await press(advance.send);
    await press(advance.sheet.send);
    await press(advance.sheet.send);
    expect([state(), said()]).toEqual([advance.notSent, advance.failed.unavailable]);
  });

  it("claims nothing of a changed demo's link whose answer was lost", async () => {
    answers = [lost];
    show(paymentLink({ ...LINK, url: null as unknown as string }, CHANGED));
    expect(state()).toBe(payment.notMade);
    await press(payment.send);
    expect([state(), said()]).toEqual(["", payment.failed.offline]);
  });
});

describe("a link not made when it was pressed, and made since", () => {
  const NOT_MADE = { ...LINK, url: null as unknown as string };
  const unmade = (job: Job) => (job === CHANGED ? payment.send : payment.resend);
  const notTexted = () => Promise.resolve(Response.json({ outcome: "not_texted" }));

  describe.each([
    ["a one visit's", JOB],
    ["a changed demo's", CHANGED],
  ])("%s", (_name, job) => {
    it.each([
      ["refused", refused("unavailable", 503)],
      ["lost", lost],
    ])("went by itself, so a press %s before is no matter", async (_how, answer) => {
      answers = [answer, refused("rate_limited", 429)];
      show(paymentLink(NOT_MADE, job));
      await press(unmade(job));
      expect(said()).not.toBe("");
      show(paymentLink(LINK, job));
      expect([state(), said()]).toEqual([payment.notPaid, ""]);
      // Nor does the next press bring back what the first came to.
      await press(payment.resend);
      expect([state(), said()]).toEqual([payment.notPaid, payment.failed.rate_limited]);
    });

    it("stays not sent where the API had it already and could not text it", async () => {
      answers = [notTexted];
      show(paymentLink(NOT_MADE, job));
      await press(unmade(job));
      show(paymentLink(LINK, job));
      expect([state(), said()]).toEqual([advance.notSent, payment.said.not_texted]);
    });
  });

  it("stays not sent where a link that went could not be texted again, once its address is read", async () => {
    answers = [() => Promise.resolve(Response.json({ outcome: "sent" })), refused("unavailable", 503)];
    show(paymentLink(NOT_MADE, CHANGED));
    await press(payment.send);
    await press(payment.resend);
    expect(state()).toBe(advance.notSent);
    show(paymentLink(LINK, CHANGED));
    expect([state(), said()]).toEqual([advance.notSent, payment.failed.unknown]);
  });
});

it("drops why a link could not be sent once the visit is read again as paid", async () => {
  answers = [refused("unavailable", 503)];
  show(paymentLink());
  await press(payment.resend);
  expect(said()).toBe(payment.failed.unknown);
  show(paymentLink({ ...LINK, paid: true }));
  expect([state(), said()]).toEqual([payment.paid, ""]);
});
