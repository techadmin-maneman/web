// No WhatsApp message names the technician (docs/decisions/0420-the-demo-and-the-hair-patch.md): every template, in
// English and in Hindi, filled from a visit with a technician on it. NOW is Monday 21 September 2026, 12 noon in India.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { HINDI_TEXTS } from "../../../src/config/hindi-templates.ts";
import { isKnownTemplate, renderMessage, TEMPLATES, type TemplateName } from "../../../src/config/message-templates.ts";
import { composeMoveProposed } from "../../../src/domain/messages/move-proposal-text.ts";
import { composeTechnicianUpdate } from "../../../src/domain/messages/technician-updates.ts";
import { composeVisitMessage, type Composed } from "../../../src/domain/messages/visit-message-text.ts";
import { hindiParams } from "../../../src/policy/hindi-messages.ts";
import { aConsent, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { captureLogs, markDatabase, NOW } from "../helpers.ts";
import { PERSON, THURSDAY_NOON, VISIT } from "./visit-messages-fixtures.ts";

const TECHNICIAN = "Zubin Marker";
const NAMED = /Zubin|Marker/;
/** The most params a template takes: a visit's, as src/config/message-templates.ts numbers them. */
const MOST_PARAMS = 10;

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  await aTechnician({ id: "t1", name: TECHNICIAN, initials: "ZM" });
  await aPerson({ id: PERSON });
  await aConsent(PERSON, { purpose: "whatsapp_visits" });
});

type Message = Exclude<Composed, { skip: string }>;

function written(composed: Composed): Message {
  if ("skip" in composed) throw new Error(composed.skip);
  return composed;
}

/** A template filled with a message's params, in English and, where it has a Hindi text, in Hindi. */
function filled(name: TemplateName, message: Message): string[] {
  const padded = [...message.params, ...Array<string>(MOST_PARAMS).fill("")].slice(0, MOST_PARAMS);
  const english = renderMessage(name, padded);
  if (english === null) throw new Error(`${name} takes more than ${String(MOST_PARAMS)} params`);
  const hindi = HINDI_TEXTS[name];
  const inHindi = hindiParams({ ...message, params: padded });
  return hindi === undefined ? [english] : [english, renderMessage(name, inHindi, hindi) ?? ""];
}

const onTheVisit = () =>
  aVisit({ id: VISIT, person_id: PERSON, window_start: THURSDAY_NOON, technician_id: "t1", type: "consultation" });

async function ruledNoShow(decision: "charged" | "waived") {
  await env.DB.batch([
    env.DB.prepare("UPDATE appointments SET status = 'terminated' WHERE id = ?1").bind(VISIT),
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
}

describe("the technician, in a WhatsApp message", () => {
  it.each([
    "consultation_confirmation",
    "visit_reminder",
    "visit_moved",
    "arrival_notice",
    "consultation_soon",
  ] as const)("is named by no template filled as a %s is", async (kind) => {
    await onTheVisit();
    const message = written(await composeVisitMessage(env.DB, kind, VISIT, PERSON));
    for (const name of Object.keys(TEMPLATES).filter(isKnownTemplate)) {
      for (const text of filled(name, message)) expect(text, name).not.toMatch(NAMED);
    }
  });

  it.each(["charged", "waived"] as const)("starts a sentence as Your technician in a no-show %s", async (decision) => {
    await onTheVisit();
    await ruledNoShow(decision);
    const message = written(await composeVisitMessage(env.DB, "no_show_decided", VISIT, PERSON));
    const [english, hindi] = filled(message.template, message);
    expect(english).toContain("\nYour technician waited 15 minutes");
    expect(hindi).toContain("आपके टेक्नीशियन ने 15 मिनट");
  });

  it("is not named where a move is proposed", async () => {
    await onTheVisit();
    await env.DB.prepare(
      `INSERT INTO move_proposals (id, appointment_id, technician_id, date, window_label, starts_at, reason, proposed_by,
         expected_start, created_at, expires_at)
       VALUES ('p1', ?1, 't1', '2026-09-25', 'morning', '2026-09-25T06:00:00.000Z', 'x', 'ops@localhost', ?2, ?3, ?2)`,
    )
      .bind(VISIT, THURSDAY_NOON, NOW.toISOString())
      .run();
    const message = written(await composeMoveProposed(env.DB, "p1", PERSON, NOW));
    const [english, hindi] = filled(message.template, message);
    expect(english).toContain("with your technician instead?");
    expect(hindi).toContain("आपके टेक्नीशियन के साथ");
  });

  it.each([
    ["on_the_way", "Hi Rohit, your technician is on the way, about 20 minutes."],
    ["at_gate", "Hi Rohit, your technician is at your gate."],
    ["running_late", "Hi Rohit, your technician is running about 20 minutes late. Sorry for the wait."],
  ])("is not named in their own word from the job card (%s)", async (preset, text) => {
    await onTheVisit();
    await env.DB.prepare(
      `INSERT INTO technician_updates (id, appointment_id, technician_id, preset, minutes, written_at, created_at)
       VALUES ('u1', ?1, 't1', ?2, 20, ?3, ?3)`,
    )
      .bind(VISIT, preset, NOW.toISOString())
      .run();
    const message = written(await composeTechnicianUpdate(env.DB, "u1", PERSON, NOW));
    expect(filled(message.template, message)[0]).toBe(text);
  });
});
