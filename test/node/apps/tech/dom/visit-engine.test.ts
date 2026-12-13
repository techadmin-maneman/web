// The visit engine (apps/tech/src/visit/engine.ts; docs/decisions/0244-the-visit-engine.md): each visit type's screens
// in the order the brief draws them, each feeding the API's event, and only where the card the API gives says the
// event applies. The cards' steps here are the API's own (src/policy/in-job-steps.ts).

import { describe, expect, it } from "vitest";
import { screensOf } from "../../../../../apps/tech/src/visit/engine.ts";
import { done, nextStep, signedOff, stepsOf } from "../../../../../apps/tech/src/lib/progress.ts";
import { declinedWhy, heldOf, standingOf } from "../../../../../apps/tech/src/steps/sign-off-standing.ts";
import { fitPaidFor, fitStandingOf } from "../../../../../apps/tech/src/steps/fit-approval-standing.ts";
import {
  mayCloseUnserviced,
  ownPatchOf,
  waitsToAccept,
} from "../../../../../apps/tech/src/steps/own-patch-standing.ts";
import type { Queued } from "../../../../../apps/tech/src/store/outbox.ts";
import type { Job } from "../../../../../apps/tech/src/api.ts";
import { cardStepsFor, stepBefore } from "../../../../../src/policy/in-job-steps.ts";
import type { VisitType } from "../../../../../src/config/visit-types.ts";

const jobOf = (type: VisitType, oneVisit = false) =>
  ({ type, one_visit: oneVisit, steps: cardStepsFor(type, oneVisit) }) as unknown as Job;

const order = (job: Job) => screensOf(job).map((screen) => `${screen.title} → ${screen.event}`);

describe("each visit type's screens", () => {
  it("runs a service visit as the brief draws it", () => {
    expect(order(jobOf("service"))).toEqual([
      "Before photos → before_photos",
      "Service → checklist",
      "Consumables → consumables",
      "After photos → after_photos",
      "Outcome → outcome",
    ]);
  });

  it("puts a replacement's hair system before its fitting", () => {
    expect(order(jobOf("replacement"))).toEqual([
      "Before photos → before_photos",
      "Hair patch → piece",
      "Fitting → checklist",
      "Consumables → consumables",
      "After photos → after_photos",
      "Client sign-off → sign_off",
      "Outcome → outcome",
    ]);
  });

  it("takes a first fit's hair profile before its hair system", () => {
    expect(order(jobOf("first_fit"))).toEqual([
      "Before photos → before_photos",
      "Hair profile → profile",
      "Hair patch → piece",
      "Fitting → checklist",
      "Consumables → consumables",
      "After photos → after_photos",
      "Client sign-off → sign_off",
      "Outcome → outcome",
    ]);
  });

  it("gives a consultation no consumables and no after photos", () => {
    expect(order(jobOf("consultation"))).toEqual([
      "Before photos → before_photos",
      "Scalp and hairline → checklist",
      "Hair profile → profile",
      "Outcome → outcome",
    ]);
  });

  it("runs a consultation and fit in one visit through the fit", () => {
    expect(order(jobOf("consultation", true))).toEqual([
      "Before photos → before_photos",
      "Hair profile → profile",
      "Hair patch → piece",
      "Fitting → checklist",
      "Consumables → consumables",
      "After photos → after_photos",
      "Client sign-off → sign_off",
      "Outcome → outcome",
    ]);
  });
});

describe("the steps the phone sends", () => {
  it("sends each of the card's steps once, in the screens' order", () => {
    for (const [type, oneVisit] of [
      ["service", false],
      ["replacement", false],
      ["first_fit", false],
      ["consultation", false],
      ["consultation", true],
    ] as const) {
      const job = jobOf(type, oneVisit);
      const sent = stepsOf(job);
      expect(new Set(sent).size, type).toBe(sent.length);
      expect([...sent].sort(), type).toEqual(
        job.steps.filter((step) => step !== "check_in" && step !== "start").sort(),
      );
    }
  });

  it("sends no step the API would refuse as out of order, for every visit type", () => {
    for (const [type, oneVisit] of [
      ["service", false],
      ["replacement", false],
      ["first_fit", false],
      ["consultation", false],
      ["consultation", true],
    ] as const) {
      const done = new Set<string>(["check_in", "start"]);
      for (const step of stepsOf(jobOf(type, oneVisit))) {
        // The hair profile and the sign-off are no events the API orders: each needs only the start.
        if (step !== "profile" && step !== "sign_off") {
          expect(stepBefore({ kind: step, type, done, body: {}, oneVisit }), `${type}: ${step}`).toBeNull();
        }
        done.add(step);
      }
    }
  });

  it("leaves out a screen whose step the card does not carry", () => {
    const job = { ...jobOf("replacement"), steps: jobOf("service").steps } as Job;
    expect(screensOf(job).map((screen) => screen.id)).not.toContain("hair_system");
  });
});

describe("a fit's sign-off on the phone", () => {
  const fit = { ...jobOf("replacement"), id: "job-1", sign_off: null } as unknown as Job;
  const queued = (kind: string, body: unknown): Queued =>
    ({ job_id: "job-1", kind, body, state: "waiting" }) as unknown as Queued;

  it("lets the fit close once the card says signed or declined, and not while asked or flagged", () => {
    expect(signedOff(fit, [])).toBe(false);
    for (const state of ["signed", "declined"]) {
      expect(signedOff({ ...fit, sign_off: { state } } as unknown as Job, [])).toBe(true);
    }
    for (const state of ["asked", "flagged"]) {
      expect(signedOff({ ...fit, sign_off: { state } } as unknown as Job, [])).toBe(false);
    }
  });

  it("lets it close on a decline the phone holds to send, never on an ask", () => {
    expect(signedOff(fit, [queued("sign_off_declined", { reason: "No phone" })])).toBe(true);
    expect(signedOff(fit, [queued("sign_off_request", {})])).toBe(false);
  });

  it("keeps the technician on the step while the phone holds only the ask, and moves on with a decline", () => {
    const steps = cardStepsFor("replacement", false);
    const worked = {
      ...fit,
      progress: { steps_done: steps.slice(0, steps.indexOf("sign_off")), checked_in_at: "x", started_at: "x" },
      sent_back: [],
    } as unknown as Job;
    const asked = queued("sign_off_request", {});
    expect(done(worked, [asked]).has("sign_off")).toBe(false);
    expect(nextStep(worked, [asked])).toBe("sign_off");
    const declined = queued("sign_off_declined", { reason: "No phone" });
    expect(done(worked, [asked, declined]).has("sign_off")).toBe(true);
    expect(nextStep(worked, [asked, declined])).toBe("outcome");
  });

  it("reads where it stands from the card, else from the latest write the phone holds", () => {
    const asked = queued("sign_off_request", {});
    const declined = queued("sign_off_declined", { reason: "No phone with them" });
    const card = (signOff: object) => ({ ...fit, sign_off: signOff }) as unknown as Job;
    expect(standingOf(fit, heldOf(fit, []))).toBe("unasked");
    expect(standingOf(fit, heldOf(fit, [asked]))).toBe("asked");
    // A flag on the card, then "Fixed. Ask again" held on the phone: asked.
    expect(standingOf(card({ state: "flagged" }), heldOf(fit, [asked]))).toBe("asked");
    expect(standingOf(card({ state: "flagged" }), undefined)).toBe("flagged");
    // A decline held on the phone, with its why, before the card has heard.
    expect(standingOf(fit, heldOf(fit, [asked, declined]))).toBe("declined");
    expect(declinedWhy(fit, heldOf(fit, [asked, declined]))).toBe("No phone with them");
    // The card's signed or declined is final, whatever the phone still holds.
    expect(standingOf(card({ state: "signed" }), heldOf(fit, [declined]))).toBe("signed");
    expect(
      declinedWhy(card({ state: "declined", declined_reason: "Client in a hurry" }), heldOf(fit, [declined])),
    ).toBe("Client in a hurry");
  });
});

describe("a patch we did not supply, whose client accepts a line first (ADR 0406)", () => {
  const card = (acceptedAt: string | null) =>
    ({ ...jobOf("service"), own_patch: { accepted_at: acceptedAt, asked_at: null, asks: 0 } }) as unknown as Job;

  it("waits only until they have accepted it", () => {
    expect(waitsToAccept(card(null))).toBe(true);
    expect(waitsToAccept(card("2026-12-14T04:00:00.000Z"))).toBe(false);
    expect(waitsToAccept({ ...card(null), own_patch: null })).toBe(false);
  });

  it("holds up no visit whose card the phone kept before it was on one", () => {
    const kept = jobOf("service");
    expect("own_patch" in kept).toBe(false);
    expect([waitsToAccept(kept), ownPatchOf(kept)]).toEqual([false, null]);
  });

  it("may close as one that can't be serviced only while its tasks, and what follows them, are not done", () => {
    const through = (...steps: string[]) =>
      ({
        ...card("2026-12-14T04:00:00.000Z"),
        id: "job-1",
        progress: { steps_done: steps, checked_in_at: null, started_at: null },
        sent_back: [],
      }) as unknown as Job;
    const accepted = through("before_photos");
    const held = (kind: string, state = "waiting") => ({ job_id: accepted.id, kind, body: {}, state }) as Queued;
    expect(mayCloseUnserviced(accepted, [])).toBe(true);
    expect(mayCloseUnserviced(through("before_photos", "checklist"), [])).toBe(false);
    expect(mayCloseUnserviced(accepted, [held("checklist")])).toBe(false);
    // Tasks the API refused were not done, unless the phone went on past them.
    expect(mayCloseUnserviced(accepted, [held("checklist", "refused")])).toBe(true);
    expect(mayCloseUnserviced(accepted, [held("checklist", "refused"), held("after_photos")])).toBe(false);
    const sentBack = { ...accepted, sent_back: [{ kind: "checklist", reason: "Tick the scalp check.", sent_at: "" }] };
    expect(mayCloseUnserviced(sentBack as unknown as Job, [])).toBe(false);
    // Its own close, on its way, takes nothing from under the sheet that sends it.
    expect(mayCloseUnserviced(accepted, [held("outcome")])).toBe(true);
    expect(mayCloseUnserviced({ ...accepted, own_patch: null }, [])).toBe(false);
  });
});

describe("a one visit's hair system the client pays for first (ADR 0358)", () => {
  const job = { ...jobOf("first_fit", true), id: "job-1", fit_approval: null } as unknown as Job;
  const card = (state: string, product = "natural", refunded = false) =>
    ({ ...job, fit_approval: { state, product, asks: 1, refunded } }) as unknown as Job;
  const held = (product: string): Queued =>
    ({ job_id: "job-1", kind: "fit_approval", body: { product }, state: "waiting" }) as unknown as Queued;

  it("reads the card for the hair system chosen, else the ask the phone holds for it", () => {
    expect(fitStandingOf(job, "natural", [])).toBe("unasked");
    expect(fitStandingOf(job, "natural", [held("natural")])).toBe("asked");
    // An ask held for another hair system is not this one's.
    expect(fitStandingOf(job, "natural", [held("standard")])).toBe("unasked");
    expect(fitStandingOf(card("asked"), "natural", [])).toBe("asked");
    expect(fitStandingOf(card("asked"), "standard", [])).toBe("unasked");
    expect(fitStandingOf(card("not_this_one"), "natural", [])).toBe("not_this_one");
    expect(fitStandingOf(card("not_this_one"), "natural", [held("natural")])).toBe("asked");
    // Nothing fitted that day lets the ask go; asked again, it starts over.
    expect(fitStandingOf(card("withdrawn"), "natural", [])).toBe("unasked");
  });

  it("fits only the hair system paid for or left free, and sends another only after a free one", () => {
    expect(fitStandingOf(card("paid"), "natural", [held("natural")])).toBe("paid");
    expect(fitStandingOf(card("paid"), "standard", [])).toBe("other_paid");
    expect(fitStandingOf(card("free"), "natural", [])).toBe("free");
    // Nothing was paid, so another hair system is as good as unsent.
    expect(fitStandingOf(card("free"), "standard", [])).toBe("unasked");
    expect(fitPaidFor(card("paid"), "natural")).toBe(true);
    expect(fitPaidFor(card("free"), "natural")).toBe(true);
    expect(fitPaidFor(card("paid"), "standard")).toBe(false);
    expect(fitPaidFor(card("asked"), "natural")).toBe(false);
  });

  it("reads a payment ops gave back in full as unsent, for this hair system and another", () => {
    expect(fitStandingOf(card("paid", "natural", true), "natural", [])).toBe("unasked");
    expect(fitStandingOf(card("paid", "natural", true), "standard", [])).toBe("unasked");
    expect(fitStandingOf(card("paid", "natural", true), "standard", [held("standard")])).toBe("asked");
    expect(fitPaidFor(card("paid", "natural", true), "natural")).toBe(false);
  });
});
