// The classification that decides which queued WhatsApp messages answer the person who just acted, and which are
// automatic (src/config/message-templates.ts; ADR 0097, "Staging logins open, reminders fenced").

import { describe, expect, it } from "vitest";
import {
  COHORT_TEMPLATES,
  MESSAGE_CLASSES,
  messageClass,
  renderMessage,
  renderWithStopLink,
  STOP_LINKS,
  stopLinkPurpose,
  TEMPLATES,
} from "../../../src/config/message-templates.ts";
import { MESSAGE_KINDS } from "../../../src/config/message-kinds.ts";

describe("the message class table", () => {
  it("covers every kind, once each", () => {
    expect(Object.keys(MESSAGE_CLASSES).sort()).toEqual([...MESSAGE_KINDS].sort());
  });

  it("classes a booking, a move, a cancel and a claimed result as answering the person who acted", () => {
    for (const kind of [
      "tryon_result",
      "consultation_confirmation",
      "payment_receipt",
      "reschedule_confirmation",
      "cancel_confirmation",
      "waitlist_confirmation",
    ] as const) {
      expect(MESSAGE_CLASSES[kind], kind).toBe("answering");
    }
  });

  it("classes a scheduled message, and one to someone other than who acted, as automatic", () => {
    for (const kind of [
      "visit_reminder",
      "next_service_reminder",
      "launch_alert",
      "visit_moved", // ops moved it, not the client
      "visit_cancelled", // ops cancelled it in the console
      "arrival_notice", // the technician's own action
      "no_show_decided", // ops ruled on it
      "friend_fitted", // the friend acted; the referrer is told
      "friend_credited",
      "referral_rejected",
    ] as const) {
      expect(MESSAGE_CLASSES[kind], kind).toBe("automatic");
    }
  });

  it("defaults an unrecognised kind to automatic, so an unsure case never opens up", () => {
    expect(messageClass("something_new")).toBe("automatic");
  });

  it("reads a real kind's class through the same helper", () => {
    expect(messageClass("tryon_result")).toBe("answering");
    expect(messageClass("visit_reminder")).toBe("automatic");
  });

  // The answer to a STOP reply reaches the number that sent it, as any answer does.
  it("classes the answer to a STOP reply as answering", () => {
    expect(messageClass("messages_stopped")).toBe("answering");
  });
});

// A reminder or the launch alert gave no way to stop it without signing in.
describe("the link that stops a message", () => {
  it("ends the reminders, the nudges and the launch alert, each withdrawing the consent it was sent under", () => {
    expect(STOP_LINKS).toEqual({
      visit_reminder: "whatsapp_visits",
      next_service_reminder: "whatsapp_visits",
      credits_expiring: "whatsapp_visits",
      launch_alert: "whatsapp_launches",
      consultation_soon: "whatsapp_visits",
      fit_nudge: "whatsapp_launches",
      fit_last_nudge: "whatsapp_launches",
      review_request: "whatsapp_launches",
      referral_nudge: "whatsapp_launches",
      own_patch_welcome: "whatsapp_launches",
      own_patch_nudge: "whatsapp_launches",
      cohort_message: "whatsapp_launches",
    });
    for (const kind of Object.keys(STOP_LINKS)) expect(messageClass(kind), kind).toBe("automatic");
    expect(stopLinkPurpose("tryon_result")).toBeNull();
  });

  it("ends a cohort's message, sent under the launch alert's consent, with each template Growth may pick", () => {
    expect(COHORT_TEMPLATES).toEqual(["cohort_consultation_v1", "cohort_app_v1"]);
    const stopLink = "https://maneman.in/stop#t";
    expect(renderWithStopLink("cohort_consultation_v1", ["Arjun", "https://maneman.in/book"], { stopLink })).toBe(
      "Hi Arjun, still thinking it over?\nA free consultation at home answers every question. Book a time that suits " +
        "you: https://maneman.in/book\n\nStop these messages: https://maneman.in/stop#t",
    );
    expect(renderMessage("cohort_app_v1", ["Arjun"])).toBe(
      "Hi Arjun, pick up where you left off.\nEverything's waiting in the Mane Man app.",
    );
  });

  it("goes on a line of its own at the end of the text, and only when there is one", () => {
    const params = ["Arjun", "Sector 65", "https://maneman.in/book"];
    expect(renderWithStopLink("launch_alert_v1", params)).toBe(renderMessage("launch_alert_v1", params));
    expect(renderWithStopLink("launch_alert_v1", params, { stopLink: "https://maneman.in/stop#t" })).toBe(
      `${renderMessage("launch_alert_v1", params) ?? ""}\n\nStop these messages: https://maneman.in/stop#t`,
    );
  });
});

/** Where a text's {{2}} is not the visit: a friend's name, an area, or a count of service visits. */
const SECOND_IS_NOT_THE_VISIT: ReadonlySet<string> = new Set([
  "waitlist_listed_v1",
  "waitlist_listed_alert_v1",
  "launch_alert_v1",
  "launch_alert_v2",
  "friend_fitted_v2",
  "friend_fitted_each_v1",
  "friend_fitted_yours_v1",
  "friend_fitted_thanks_v1",
  "referral_rejected_referrer_v1",
  "credits_expiring_v2",
]);

// A phone shows a message's first line on its lock screen, to anyone near it.
// The app is named with its address, before the line that stops a reminder.
describe("a message that sends the client to the app", () => {
  it("ends with the app's address, before any stop line, and a message that names no app carries none", () => {
    const params = ["Rohit", "service visit", "Tue 22 Sep", "morning", "Imran"];
    expect(
      renderWithStopLink("visit_reminder_v1", params, {
        stopLink: "https://maneman.in/stop#t",
        appLink: "https://app.maneman.in",
      }),
    ).toBe(
      `${renderMessage("visit_reminder_v1", params) ?? ""}
Open the app: https://app.maneman.in

Stop these messages: https://maneman.in/stop#t`,
    );
    expect(renderWithStopLink("deletion_done_v1", ["Rohit"], { appLink: "https://app.maneman.in" })).toBe(
      renderMessage("deletion_done_v1", ["Rohit"]),
    );
  });
});

describe("a message's first line", () => {
  it("names no hair system, no fitting and no visit", () => {
    for (const [name, text] of Object.entries(TEMPLATES)) {
      const first = text.split("\n")[0] ?? "";
      expect(first, name).not.toMatch(/hair|fit/i);
      if (!SECOND_IS_NOT_THE_VISIT.has(name)) expect(first, name).not.toContain("{{2}}");
    }
  });
});
