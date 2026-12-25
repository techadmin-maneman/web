// Where a consent was given (src/policy/consents.ts)
// (docs/decisions/0094-where-a-consent-was-given.md).

import { describe, expect, it } from "vitest";
import { STOP_LINKS } from "../../../src/config/message-templates.ts";
import { TIMED_KINDS } from "../../../src/policy/timed-messages.ts";
import {
  APP_SWITCH_SOURCES,
  CONSENT_PURPOSES,
  CONSENT_SOURCES,
  consentOfMessage,
  isStopReply,
  screenAsks,
} from "../../../src/policy/consents.ts";
import { FLOW_READS } from "../apps/ops/flow-reads.ts";

describe("where a consent was given", () => {
  it("records where a consent was given: the site, a booking, the profile or the technician", () => {
    expect(CONSENT_SOURCES).toEqual(
      expect.arrayContaining(["site_booking", "app_booking", "app_profile", "technician"]),
    );
  });

  it("has no place for ops to give one; the erasure only withdraws", () => {
    expect(CONSENT_SOURCES.filter((source) => source.startsWith("ops"))).toEqual([]);
    expect(CONSENT_SOURCES).toContain("erasure");
  });

  it("lets the client app name only its own screens", () => {
    expect(APP_SWITCH_SOURCES).toEqual(["app_profile", "app_booking", "app_share_sheet"]);
  });

  it("records a screen only against a purpose that screen asks for", () => {
    const askedOn = (screen: (typeof APP_SWITCH_SOURCES)[number]) =>
      CONSENT_PURPOSES.filter((purpose) => screenAsks(screen, purpose));
    expect(askedOn("app_profile")).toEqual(CONSENT_PURPOSES);
    expect(askedOn("app_booking")).toEqual(["whatsapp_visits"]);
    expect(askedOn("app_share_sheet")).toEqual(["photos_referral_cards"]);
  });
});

describe("the consent a message of a flow goes under", () => {
  const sent = FLOW_READS.flatMap(({ definition }) =>
    definition.steps.flatMap((step) => (step.kind === "message" ? [step.template] : [])),
  );
  const under = (consent: ReturnType<typeof consentOfMessage>) =>
    [...new Set(sent.filter((template) => consentOfMessage(template) === consent))].sort();

  // Each as its own sender asks (src/domain).
  it("is about launches for the nudges, and being contacted for the waitlist's own", () => {
    expect(under("whatsapp_launches")).toEqual([
      "fit_last_nudge_v1",
      "fit_nudge_v1",
      "own_patch_nudge_v1",
      "own_patch_welcome_v1",
      "referral_nudge_v1",
      "review_request_v1",
    ]);
    expect(under("contact")).toEqual(["waitlist_listed_v1"]);
    expect(under("contact_and_launches")).toEqual(["waitlist_listed_alert_v1"]);
    expect(under("launches_if_asked")).toEqual(["launch_alert_v1"]);
  });

  it("is none for money, and for what a person asked for or is owed", () => {
    expect(under(null)).toEqual([
      "advance_link_v1",
      "booking_refunded_v3",
      "concern_answered_v1",
      "concern_received_v1",
      "custom_order_paid_v1",
      "custom_order_refunded_v1",
      "deletion_done_v1",
      "deletion_rejected_v1",
      "fit_refunded_v1",
      "friend_fitted_each_v1",
      "friend_fitted_thanks_v1",
      "friend_fitted_v2",
      "friend_fitted_yours_v1",
      "link_paid_v1",
      "login_code_v1",
      "move_refunded_v1",
      "no_show_charged_fee_v1",
      "no_show_dispute_refunded_v1",
      "no_show_waived_refund_v1",
      "payment_link_v1",
      "recall_notice_v2",
      "referral_rejected_referrer_v1",
      "tryon_result_v1",
      "upi_received_v1",
      "visit_booked_at_visit_v1",
      "visit_booked_v1",
      "visit_cancelled_refund_v1",
    ]);
  });

  it("is the one a timed message's own stop link takes back", () => {
    for (const [template, kind] of Object.entries(TIMED_KINDS)) {
      const stops = STOP_LINKS[kind];
      if (stops !== undefined) expect([template, consentOfMessage(template)]).toEqual([template, stops]);
      // A promotional message waits by its stop link while a call may hold their wish that we stop (src/queues/messaging.ts).
      if (consentOfMessage(template) === "whatsapp_launches")
        expect([template, stops]).toEqual([template, "whatsapp_launches"]);
    }
  });
});

// A person who replied "stop" kept getting messages.
describe("a WhatsApp reply that asks us to stop", () => {
  it.each([
    "STOP",
    "stop",
    "Stop.",
    " STOP! ",
    "stop all",
    "Unsubscribe",
    "बंद करें",
    "बंद करें।",
    "बन्द करें",
    "बंद करो 🙏",
    "बंद करो ❤️",
    "ये मैसेज बंद करें",
    "स्टॉप!",
  ])("is %j", (text) => {
    expect(isStopReply(text)).toBe(true);
  });

  it.each([
    "Please stop by at 5",
    "Don't stop",
    "stopped",
    "",
    "OK",
    "Booking बंद करें",
    "9 AM visit बंद करें",
    "12 बंद करो",
    "बुकिंग बंद करें",
    "बंद मत करो",
  ])("is not %j", (text) => {
    expect(isStopReply(text)).toBe(false);
  });
});
