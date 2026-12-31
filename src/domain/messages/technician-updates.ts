// A technician's word to the client from the job card (docs/decisions/0145-technician-presets.md): on the way, at the
// gate, or running late, sent from our number. Recorded once by the phone's event ID, and sent as a message about the
// visit, unless the client said no to them. Word that reaches us too late to help is kept, unsent.

import { MINUTE_MS } from "../../lib/durations.ts";
import { firstNameOf } from "../../lib/names.ts";
import type { TemplateName } from "../../config/message-templates.ts";
import { unnamedTechnician } from "../../policy/hindi-messages.ts";
import { unlessSaidNo, YOUR_TECHNICIAN, type Composed } from "./visit-message-text.ts";

export const PRESETS = ["on_the_way", "at_gate", "running_late"] as const;
export type Preset = (typeof PRESETS)[number];

const TEMPLATES: Readonly<Record<Preset, TemplateName>> = {
  on_the_way: "technician_on_the_way_v1",
  at_gate: "technician_at_gate_v1",
  running_late: "technician_running_late_v1",
};

/** How long after the phone queued it a word still helps: at the gate for ten minutes, the others for thirty. */
export const STILL_HELPS_MINUTES: Readonly<Record<Preset, number>> = { on_the_way: 30, at_gate: 10, running_late: 30 };

const tooLate = (preset: Preset, writtenAt: Date, now: Date): boolean =>
  now.getTime() - writtenAt.getTime() > STILL_HELPS_MINUTES[preset] * MINUTE_MS;

/** Whether a word written at `writtenAt` still tells the client something at `now`, in the app as on WhatsApp. */
export const stillHelps = (preset: Preset, writtenAt: Date, now: Date): boolean => !tooLate(preset, writtenAt, now);

/** A second tap of the same word for the same visit within this long tells the client nothing new. */
const REPEAT_MINUTES = 10;

/** The words of this kind the client has of the visit: this very one, from an earlier try of it, and any a moment ago. */
async function saidJustNow(
  db: D1Database,
  update: {
    readonly eventId: string;
    readonly appointmentId: string;
    readonly preset: Preset;
    readonly writtenAt: Date;
  },
): Promise<readonly { readonly id: string; readonly minutes: number | null }[]> {
  const since = new Date(update.writtenAt.getTime() - REPEAT_MINUTES * MINUTE_MS).toISOString();
  const { results } = await db
    .prepare(
      `SELECT u.id, u.minutes FROM technician_updates u
       JOIN outbound_messages m ON m.subject_kind = 'technician_update' AND m.subject_id = u.id
       WHERE u.appointment_id = ?1 AND u.preset = ?2 AND (u.id = ?3 OR u.written_at >= ?4)
         AND m.state NOT IN ('skipped', 'failed')`,
    )
    .bind(update.appointmentId, update.preset, update.eventId, since)
    .all<{ id: string; minutes: number | null }>();
  return results;
}

/**
 * Records the word and its message, once however often the phone sends it. The message's ID to queue, null where none is
 * to go; and whether the client is told: by that message, or already, by an earlier try or a tap of the same words.
 */
export async function recordTechnicianUpdate(
  db: D1Database,
  update: {
    readonly eventId: string;
    readonly appointmentId: string;
    readonly personId: string;
    readonly technicianId: string;
    readonly preset: Preset;
    readonly minutes: number | null;
    readonly writtenAt: Date;
    readonly now: Date;
  },
): Promise<{ readonly messageId: string | null; readonly sent: boolean }> {
  const late = tooLate(update.preset, update.writtenAt, update.now);
  const repeated = !late && (await saidJustNow(db, update)).some((said) => said.id !== update.eventId);
  const skipped = late || repeated;
  const why = late ? "the word reached us too late to tell the client" : "the same word went to the client just now";
  const messageId = crypto.randomUUID();
  const at = update.now.toISOString();
  const [recorded] = await db.batch([
    db
      .prepare(
        `INSERT INTO technician_updates (id, appointment_id, technician_id, preset, minutes, written_at, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT DO NOTHING`,
      )
      .bind(
        update.eventId,
        update.appointmentId,
        update.technicianId,
        update.preset,
        update.minutes,
        update.writtenAt.toISOString(),
        at,
      ),
    db
      .prepare(
        `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at,
           last_error)
         SELECT ?1, ?2, ?3, 'technician_update', 'technician_update', ?4, ?5, ?6, ?7
         WHERE NOT EXISTS (SELECT 1 FROM outbound_messages m WHERE m.subject_kind = 'technician_update'
           AND m.subject_id = ?4)`,
      )
      .bind(
        messageId,
        at,
        update.personId,
        update.eventId,
        skipped ? "skipped" : "queued",
        skipped ? null : at,
        skipped ? why : null,
      ),
  ]);
  if ((recorded?.meta.changes ?? 0) === 1 && !skipped) return { messageId, sent: true };
  // Read again: another try of this word may have been recorded since the first look.
  const said = await saidJustNow(db, update);
  return { messageId: null, sent: said.some(({ id, minutes }) => id === update.eventId || minutes === update.minutes) };
}

/** The message a word sends, or why none goes, as the visit and the client's consent stand now. */
export async function composeTechnicianUpdate(
  db: D1Database,
  updateId: string,
  personId: string,
  now: Date,
): Promise<Composed> {
  const update = await db
    .prepare(
      `SELECT u.preset, u.minutes, u.written_at, a.status, p.name
       FROM technician_updates u JOIN appointments a ON a.id = u.appointment_id
       JOIN people p ON p.id = a.person_id
       WHERE u.id = ?1 AND a.person_id = ?2`,
    )
    .bind(updateId, personId)
    .first<{
      preset: Preset;
      minutes: number | null;
      written_at: string;
      status: string;
      name: string;
    }>();
  if (update === null) return { skip: "no such word, or not this client's visit" };
  if (["completed", "cancelled", "terminated"].includes(update.status)) return { skip: "the visit has closed" };
  if (tooLate(update.preset, new Date(update.written_at), now)) return { skip: "too late to help the client" };
  return unlessSaidNo(db, personId, {
    template: TEMPLATES[update.preset],
    // A visit's params, as the visit messages number them: {{1}} the first name, {{5}} the technician, {{9}} minutes.
    params: [firstNameOf(update.name), "", "", "", YOUR_TECHNICIAN, "", "", "", String(update.minutes ?? "")],
    hindi: unnamedTechnician(5),
  });
}
