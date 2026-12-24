// What each message says in Hindi (src/config/hindi-templates.ts), before the demo and after it. NOW is Monday 21 September 2026, 12 noon in India. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { HINDI_TEXTS } from "../../../src/config/hindi-templates.ts";
import { composeSiteNotice, type SiteNoticeKind } from "../../../src/domain/booking/site-notices.ts";
import { composeLaunchAlert, composeWaitlistConfirmation } from "../../../src/domain/booking/waitlist.ts";
import { composeMoveProposed } from "../../../src/domain/messages/move-proposal-text.ts";
import { composeTechnicianUpdate } from "../../../src/domain/messages/technician-updates.ts";
import { composeVisitMessage, paidInApp, type Composed } from "../../../src/domain/messages/visit-message-text.ts";
import { composeBookingRefunded } from "../../../src/domain/money/auto-refunds.ts";
import { hindiParams } from "../../../src/policy/hindi-messages.ts";
import { aConsent, aHold, anAddress, aPayment, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { captureLogs, markDatabase, NOW } from "../basics.ts";
import { PERSON, THURSDAY_NOON, VISIT } from "./visit-messages-fixtures.ts";

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  await aTechnician({ id: "t1" });
  await aPerson({ id: PERSON });
  for (const purpose of ["whatsapp_visits", "whatsapp_launches", "contact"]) await aConsent(PERSON, { purpose });
});

/** The message as WhatsApp sends it in Hindi; null for one that goes in English alone. */
function hindi(composed: Composed): string | null {
  if ("skip" in composed) throw new Error(composed.skip);
  const text = HINDI_TEXTS[composed.template];
  if (text === undefined) return null;
  const params = hindiParams(composed);
  return text.replace(/\{\{(\d+)\}\}/g, (_match, position: string) => params[Number(position) - 1] ?? "?");
}

const visit = (row: Parameters<typeof aVisit>[0] = {}) =>
  aVisit({
    id: VISIT,
    person_id: PERSON,
    type: "consultation",
    window_start: THURSDAY_NOON,
    technician_id: "t1",
    ...row,
  });
const visitMessage = async (kind: Parameters<typeof composeVisitMessage>[1]) =>
  hindi(await composeVisitMessage(env.DB, kind, VISIT, PERSON));

describe("a consultation's messages, in Hindi", () => {
  it("say its day and hours, and who comes", async () => {
    await visit();
    expect(await visitMessage("consultation_confirmation")).toBe(
      "नमस्ते Rohit, आपकी बुकिंग हो गई।\nआपका मुफ़्त कंसल्टेशन गुरु 24 सितंबर, दोपहर 12 से 12:30 बजे के बीच, आपके घर पर है। बदलने के लिए Mane Man ऐप खोलें।",
    );
    expect(await visitMessage("visit_reminder")).toBe(
      "नमस्ते Rohit, कल मिलते हैं।\nगुरु 24 सितंबर को दोपहर 12 से 12:30 बजे के बीच आपके टेक्नीशियन के साथ आपका डेमो है। कुछ सवालों के जवाब दें, ताकि टेक्नीशियन तैयारी कर सकें।\nसमय बदलना हो तो Mane Man ऐप खोलें।",
    );
    expect(await visitMessage("visit_moved")).toBe(
      "नमस्ते Rohit, आपकी बुकिंग का समय बदल गया है।\nआपके टेक्नीशियन के साथ आपका डेमो अब गुरु 24 सितंबर, दोपहर 12 से 12:30 बजे के बीच है। इसे Mane Man ऐप में देखें।",
    );
  });

  it("say your technician when none is allotted", async () => {
    await visit({ technician_id: null });
    expect(await visitMessage("consultation_soon")).toBe(
      "नमस्ते Rohit, थोड़ी देर में मिलते हैं।\nआपके टेक्नीशियन के साथ आपका डेमो आज दोपहर 12 से 12:30 बजे के बीच, आपके घर पर है।",
    );
  });

  it("say it is a consultation and fit where it is both, and how the fit is paid", async () => {
    await visit({ type: "first_fit", one_visit: "booked" });
    const confirmed = await composeVisitMessage(env.DB, "consultation_confirmation", VISIT, PERSON);
    expect(hindi(paidInApp(confirmed, true))).toContain("आपका कंसल्टेशन और फ़िट गुरु 24 सितंबर");
    expect(hindi(paidInApp(confirmed, false))).toBeNull();
    expect(await visitMessage("visit_reminder")).toContain("आपके टेक्नीशियन के साथ आपका डेमो और फ़िट है");
  });

  it("say it is cancelled", async () => {
    await visit({ status: "cancelled" });
    await env.DB.prepare(
      `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, refund_amount, created_at)
       VALUES ('c1', ?1, ?2, 'cancelled', 'free', ?3, 0, ?4)`,
    )
      .bind(VISIT, PERSON, THURSDAY_NOON, NOW.toISOString())
      .run();
    expect(await visitMessage("cancel_confirmation")).toBe(
      "नमस्ते Rohit, आपकी बुकिंग रद्द हो गई है।\nगुरु 24 सितंबर का आपका डेमो अब बुक नहीं है।",
    );
  });

  it("say the technician is on the way", async () => {
    await visit({ window_start: NOW.toISOString() });
    await env.DB.prepare(
      `INSERT INTO technician_updates (id, appointment_id, technician_id, preset, minutes, written_at, created_at)
       VALUES ('u1', ?1, 't1', 'on_the_way', 20, ?2, ?2)`,
    )
      .bind(VISIT, NOW.toISOString())
      .run();
    expect(hindi(await composeTechnicianUpdate(env.DB, "u1", PERSON, NOW))).toBe(
      "नमस्ते Rohit, आपके टेक्नीशियन रास्ते में हैं, पहुंचने में करीब 20 मिनट लगेंगे।",
    );
  });

  it.each([
    ["charged", ""],
    ["waived", " आपको कुछ नहीं देना है।"],
  ])("say no one was home, and that nothing is owed where ops rule so (%s)", async (decision, owed) => {
    await visit({ status: "terminated" });
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO checkins (id, appointment_id, technician_id, at, lat, lng, radius_m, passed, created_at)
         VALUES ('c1', ?1, 't1', ?2, 28.4, 77.0, 200, 1, ?2)`,
      ).bind(VISIT, "2026-09-24T06:35:00.000Z"),
      env.DB.prepare(
        `INSERT INTO no_show_cases (id, checkin_id, appointment_id, wait_started_at, wait_ends_at, closed_at, decision,
           created_at)
         VALUES ('n1', 'c1', ?1, '2026-09-24T06:35:00.000Z', ?2, ?2, ?3, ?2)`,
      ).bind(VISIT, "2026-09-24T06:50:00.000Z", decision),
    ]);
    expect(await visitMessage("no_show_decided")).toBe(
      `नमस्ते Rohit, आपसे मुलाकात नहीं हो पाई।
गुरु 24 सितंबर को आपके डेमो के लिए आपके टेक्नीशियन ने 15 मिनट इंतज़ार किया, पर आपसे बात नहीं हो पाई।${owed}`,
    );
  });

  it.each([
    ["first_fit", "फ़िट"],
    ["service", "सर्विस अपॉइंटमेंट"],
    ["replacement", "रिप्लेसमेंट"],
  ] as const)("name what follows the demo too (%s)", async (type, named) => {
    await visit({ type });
    expect(await visitMessage("visit_reminder")).toContain(
      `गुरु 24 सितंबर को दोपहर 12 से 12:30 बजे के बीच आपके टेक्नीशियन के साथ आपका ${named} है।`,
    );
  });

  it("say where a refund goes back to", async () => {
    await visit({ type: "service", status: "cancelled" });
    await aPayment({ id: "pay1", person_id: PERSON, appointment_id: VISIT, method: "netbanking" });
    await env.DB.prepare(
      `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, refund_amount, payment_id,
         created_at)
       VALUES ('c1', ?1, ?2, 'cancelled', 'free', ?3, 200000, 'pay1', ?4)`,
    )
      .bind(VISIT, PERSON, THURSDAY_NOON, NOW.toISOString())
      .run();
    const composed = await composeVisitMessage(env.DB, "cancel_confirmation", VISIT, PERSON);
    expect(composed).toMatchObject({
      template: "visit_cancelled_refund_v1",
      hindi: { 2: "सर्विस अपॉइंटमेंट", 8: "बैंक अकाउंट" },
    });
  });
});

describe("a move ops ask for, in Hindi", () => {
  const proposed = async () => {
    await env.DB.prepare(
      `INSERT INTO move_proposals (id, appointment_id, technician_id, date, window_label, starts_at, reason, proposed_by,
         expected_start, created_at, expires_at)
       VALUES ('p1', ?1, 't1', '2026-09-25', 'morning', '2026-09-25T06:00:00.000Z', 'x', 'ops@localhost', ?2, ?3, ?2)`,
    )
      .bind(VISIT, THURSDAY_NOON, NOW.toISOString())
      .run();
    return hindi(await composeMoveProposed(env.DB, "p1", PERSON, NOW));
  };

  it("says the consultation's day, and the one it would move to", async () => {
    await visit();
    expect(await proposed()).toBe(
      "नमस्ते Rohit, हमें आपकी बुकिंग का समय बदलना होगा।\nगुरु 24 सितंबर का आपका डेमो: क्या शुक्र 25 सितंबर, सुबह 11:30 से दोपहर 12 बजे के बीच, आपके टेक्नीशियन के साथ ठीक रहेगा? Mane Man ऐप में हां करें या दूसरा समय चुनें।",
    );
  });

  it("names a service visit", async () => {
    await visit({ type: "service" });
    expect(await proposed()).toContain("गुरु 24 सितंबर का आपका सर्विस अपॉइंटमेंट: क्या शुक्र 25 सितंबर");
  });
});

describe("a booking that did not go through, in Hindi", () => {
  const givenBack = async (row: Partial<Parameters<typeof aHold>[0]>) => {
    const { id = "" } = await aHold({ person_id: PERSON, technician_id: "t1", state: "released", ...row });
    return hindi(await composeBookingRefunded(env.DB, id, PERSON));
  };

  it("says the consultation is not booked, or stays where it was", async () => {
    expect(await givenBack({ type: "consultation" })).toBe(
      "नमस्ते Rohit, आपकी बुकिंग नहीं हो पाई।\nगुरु 24 सितंबर का आपका डेमो बुक नहीं हुआ है।",
    );
    expect(await givenBack({ type: "consultation", move_kind: "move" })).toBe(
      "नमस्ते Rohit, आपकी बुकिंग नहीं बदली है।\nहम आपका डेमो बदलकर गुरु 24 सितंबर को नहीं कर पाए, इसलिए वह पहले जैसा ही है।",
    );
    expect(await givenBack({ type: "first_fit", one_visit: 1 })).toContain("आपका डेमो और फ़िट बुक नहीं हुआ है");
  });

  it("names a service visit", async () => {
    expect(await givenBack({ type: "service" })).toContain("गुरु 24 सितंबर का आपका सर्विस अपॉइंटमेंट बुक नहीं हुआ है");
  });
});

describe("what a booking form tells a number we know, in Hindi", () => {
  const notice = async (kind: SiteNoticeKind) =>
    hindi(await composeSiteNotice(env.DB, { kind, personId: PERSON }, NOW));

  it("is the consultation it has already", async () => {
    await visit();
    expect(await notice("consultation_exists")).toBe(
      "नमस्ते Rohit, आपकी बुकिंग पहले से है, इसलिए दोबारा बुक नहीं किया।\nगुरु 24 सितंबर को दोपहर 12 से 12:30 बजे के बीच आपका डेमो है। देखने या बदलने के लिए Mane Man ऐप खोलें।",
    );
  });

  it("is that its visits are booked in the app", async () => {
    await visit({ type: "first_fit", status: "completed", window_start: "2026-08-01T03:30:00.000Z" });
    expect(await notice("book_in_app")).toContain("इस नंबर पर Mane Man अकाउंट है");
  });

  it("is where we come, or that we don't come there", async () => {
    await anAddress(PERSON, { pincode: "121001" });
    expect(await notice("address_on_account")).toContain("हम आपके अकाउंट वाले पते पर आएंगे");
    expect(await notice("address_not_served")).toContain("आपके पते का पिनकोड 121001 है, जहां हम अभी नहीं आते।");
  });
});

describe("a place people wait for, in Hindi", () => {
  const ENTRY = "22222222-2222-4222-8222-222222222222";
  const area = (named: boolean, served = 0) =>
    env.DB.prepare(
      `INSERT INTO serviceable_pincodes (pincode, area, city, served, area_named_by)
       VALUES ('121001', 'Faridabad', 'Faridabad', ?1, ?2)`,
    )
      .bind(served, named ? "ops@localhost" : null)
      .run();
  const listed = async (launchAlert: number) => {
    await env.DB.prepare(
      `INSERT INTO waitlist_entries (id, pincode, person_id, contact_consent_at, launch_alert, created_at)
       VALUES (?1, '121001', ?2, ?3, ?4, ?3)`,
    )
      .bind(ENTRY, PERSON, NOW.toISOString(), launchAlert)
      .run();
    return hindi(await composeWaitlistConfirmation(env.DB, ENTRY, PERSON));
  };

  it("is its name, with word of the launch promised to one who asked", async () => {
    await area(true);
    expect(await listed(1)).toBe(
      "नमस्ते Rohit, आप फ़रीदाबाद की लिस्ट में हैं। वहां आना शुरू करते ही हम आपको WhatsApp करेंगे।",
    );
  });

  it("is its pincode until ops name it", async () => {
    await area(false);
    expect(await listed(0)).toBe("नमस्ते Rohit, आप पिनकोड 121001 की लिस्ट में हैं। हम अभी वहां नहीं आते।");
  });

  it("is where we now come", async () => {
    await area(false, 1);
    expect(hindi(await composeLaunchAlert(env.DB, "121001", PERSON, "local"))).toBe(
      "नमस्ते Rohit, Mane Man अब फ़रीदाबाद में भी है। नीचे अपना मुफ़्त कंसल्टेशन बुक करें।",
    );
  });
});
