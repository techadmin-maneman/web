// What someone who wears another brand's hair patch is sent on a set time, as the engine enters and reads it
// (docs/decisions/0439-the-flow-engine.md): the nudge days after their welcome, and the care guide after our first
// service. The welcome goes from the write that marks them (src/domain/visits/own-patch-messages.ts): the run about it
// begins with the welcome done.

import { OWN_PATCH_NUDGE_DAYS_AT_MOST } from "../../policy/own-patch.ts";
import { clientCityOf } from "../clients/places.ts";
import { wearsTheirOwnSql } from "../clients/own-patch-list.ts";
import { agreedToOwnPatchSql, firstOwnPatchSql, visitBookedOrServicedSql } from "../visits/own-patch-messages.ts";
import { daysBefore, doneIn, readDone } from "./after-visit.ts";
import type { Source } from "./pass.ts";

const OWN = {
  flow: "own",
  gone: "ever",
  // Both kinds of run are closed by the later of the two: the nudge, as late as ops may set it.
  closesBefore: (pass) => daysBefore(pass, OWN_PATCH_NUDGE_DAYS_AT_MOST),
} as const satisfies Partial<Source>;

const FIRST_SERVICE = {
  event: "own_patch_service_done",
  types: ["service"],
  also: firstOwnPatchSql("a"),
} as const;

/** Read however a run began, so that what ops ask or watch for is known of everyone in the flow. */
const FACTS = {
  own_patch: wearsTheirOwnSql("p.id"),
  visit_booked_or_own_service_done: visitBookedOrServicedSql("p.id"),
  person_lost: "EXISTS (SELECT 1 FROM person_attribution pa WHERE pa.person_id = p.id AND pa.lost_reason IS NOT NULL)",
  agreed_to_launches: agreedToOwnPatchSql("p.id"),
};

/** The care guide, a few hours after our first service of it. */
export const OWN_PATCH_CARE: Source = {
  ...OWN,
  waits: ["few_hours"],
  starts: doneIn(FIRST_SERVICE),
  reads: () => ({ ...readDone(FIRST_SERVICE), facts: FACTS }),
};

/** The nudge to book that service, from the reminder hour in the client's city. */
export const OWN_PATCH_NUDGE: Source = {
  ...OWN,
  waits: ["few_days"],
  // The welcome's own subject, which a merge leaves as it was, so the run it has is found again.
  starts: (_pass, { from, to }) => ({
    sql: `SELECT w.person_id, 'person' AS subject_kind, w.subject_id, 'own_patch_marked' AS event,
        w.created_at AS counted_from, w.created_at AS moment_at, w.created_at AS came_at
      FROM outbound_messages w JOIN people p ON p.id = w.person_id
      WHERE w.kind = 'own_patch_welcome' AND w.created_at >= ?5 AND w.created_at < ?6 AND p.erased_at IS NULL`,
    values: [from ?? "", to],
  }),
  reads: () => ({
    joins: `JOIN outbound_messages w ON w.person_id = r.person_id AND w.kind = 'own_patch_welcome'
      AND w.created_at = r.counted_from`,
    stands: "r.subject_kind = 'person' AND p.erased_at IS NULL",
    city: clientCityOf("p"),
    about: "r.person_id",
    moment: { name: "trigger" },
    sent: "m.person_id = r.person_id",
    facts: FACTS,
    // One still to go, or that failed, leaves the run where it is.
    known: {
      step: "welcome",
      result: "CASE w.state WHEN 'sent' THEN 'sent' WHEN 'skipped' THEN 'not_sent' END",
      at: "w.created_at",
    },
  }),
};
