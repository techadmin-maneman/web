// A move to another day that ops ask the client to confirm (docs/decisions/0115-a-move-to-another-day-waits-for-the-client.md):
// proposed with the dispatch board's checks, the visit left where it is; accepted by the client, which moves the visit
// with those checks run again; withdrawn by ops; or moot once the visit has moved since, by ops or by the client.

import type { BookingWindow } from "../../config/scheduling.ts";
import { HOUR_MS } from "../../lib/durations.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { queueMessage } from "../messages/queued-messages.ts";
import { alertStatement } from "../clients/app-alerts.ts";
import { waitEndsAt } from "../flows/wait-ends.ts";
import { auditStatement, type AuditEntry } from "../platform/audit.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import { saidNoToVisits } from "../privacy/own-visit-messages.ts";
import { moveJob, planMove, type MoveInput } from "./dispatch.ts";

type Refusal = Exclude<Awaited<ReturnType<typeof planMove>>, { readonly kind: "planned" }>;

/**
 * messaged: the client was sent the proposal on WhatsApp; call: they said no to WhatsApp about
 * their visits, so ops call them.
 * same_day: the move keeps the visit's day, so the board makes it.
 */
type ProposeOutcome =
  | { readonly kind: "same_day" }
  | { readonly kind: "proposed"; readonly proposalId: string; readonly clientNotice: "messaged" | "call" }
  | Refusal;

interface ProposeDeps {
  /** Queues the client's message. */
  readonly notify?: (messageId: string) => Promise<unknown>;
  /** The proposal's audit entry, by its ID, written in the proposal's own batch. */
  readonly audit?: (proposalId: string) => AuditEntry;
}

/**
 * Asks the client to confirm a move to another day: the board's checks, then the proposal written, and any proposal
 * open on the visit before it withdrawn, with its audit entry, in the same batch. Nothing of the visit changes.
 */
export async function proposeMove(
  db: D1Database,
  deps: ProposeDeps,
  input: MoveInput,
  now: Date,
): Promise<ProposeOutcome> {
  const planned = await planMove(db, input, now);
  if (planned.kind !== "planned") return planned;
  const { move } = planned;
  const { job } = move;
  if (move.date === indiaDate(new Date(job.window_start))) return { kind: "same_day" };
  const id = crypto.randomUUID();
  const at = now.toISOString();
  // Open for as long as the flow of moves waits for an answer, or until the visit's own start if that is sooner; a visit
  // already missed is asked about until the new time instead, so its ask is not born closed. The setting's hours are what
  // that wait links to until ops change it, and stand where the flow has no such wait.
  const { moveProposalHours: hours } = await readOpsInputs(db, now);
  const waited = await waitEndsAt(db, { flow: "moves", wait: "answer" }, now, ({ setting }) =>
    setting === "move_proposal_hours" ? hours : null,
  );
  const openUntil = waited?.getTime() ?? now.getTime() + hours * HOUR_MS;
  const wasAt = Date.parse(job.window_start);
  const closesBy = wasAt > now.getTime() ? wasAt : move.start.getTime();
  const expiresAt = new Date(Math.min(openUntil, closesBy)).toISOString();
  const personId = job.person_id;
  const messageId = (await saidNoToVisits(db, personId)) ? null : crypto.randomUUID();
  await db.batch([
    db
      .prepare(
        "UPDATE move_proposals SET answered_at = ?2, answer = 'withdrawn' WHERE appointment_id = ?1 AND answered_at IS NULL",
      )
      .bind(job.id, at),
    db
      .prepare(
        `INSERT INTO move_proposals (id, appointment_id, technician_id, date, window_label, reason, proposed_by,
           expected_technician_id, expected_start, created_at, expires_at, message_id, starts_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)`,
      )
      .bind(
        id,
        job.id,
        move.technicianId,
        move.date,
        move.window,
        move.reason,
        move.actor,
        job.technician_id,
        job.window_start,
        at,
        expiresAt,
        messageId,
        move.start.toISOString(),
      ),
    // A client who said no to WhatsApp about their visits is asked in their app alone (ADR 0255).
    messageId === null
      ? alertStatement(db, {
          personId,
          kind: "move_proposed",
          subject: { kind: "move_proposal", id },
          onceKey: `move_proposed:${id}`,
          at,
        })
      : queueMessage(db, {
          id: messageId,
          personId,
          kind: "move_proposed",
          subject: { kind: "move_proposal", id },
          at,
        }),
    ...(deps.audit === undefined ? [] : [auditStatement(db, deps.audit(id), now)]),
  ]);
  if (messageId !== null) await deps.notify?.(messageId);
  return { kind: "proposed", proposalId: id, clientNotice: messageId === null ? "call" : "messaged" };
}

interface ProposalRow {
  id: string;
  appointment_id: string;
  technician_id: string;
  date: string;
  window_label: BookingWindow;
  /** Null for a proposal made before proposals kept their start. */
  starts_at: string | null;
  reason: MoveInput["reason"];
  proposed_by: string;
  expected_technician_id: string | null;
  expected_start: string;
  expires_at: string;
  window_start: string;
}

/**
 * accepted: the visit moved where the proposal put it. gone: that time was taken since, or the visit cannot move now,
 * so the client picks again. none: no proposal is open on the client's visit, or it has run out.
 */
type AcceptOutcome = "accepted" | "gone" | "none";

/** A proposal no move can come of any more: the visit moved since, or its time was taken. */
const madeMoot = (db: D1Database, id: string, at: string) =>
  db
    .prepare("UPDATE move_proposals SET answered_at = ?2, answer = 'moot' WHERE id = ?1 AND answered_at IS NULL")
    .bind(id, at)
    .run();

/** The client accepts the proposal open on their visit: the move, its checks run again, as the board would make it. */
export async function acceptProposal(
  db: D1Database,
  deps: ProposeDeps,
  input: { readonly appointmentId: string; readonly personId: string; readonly audit: AuditEntry; readonly now: Date },
): Promise<AcceptOutcome> {
  const { now } = input;
  const proposal = await db
    .prepare(
      `SELECT p.id, p.appointment_id, p.technician_id, p.date, p.window_label, p.starts_at, p.reason, p.proposed_by,
         p.expected_technician_id, p.expected_start, p.expires_at, a.window_start
       FROM move_proposals p JOIN appointments a ON a.id = p.appointment_id
       WHERE p.appointment_id = ?1 AND a.person_id = ?2 AND p.answered_at IS NULL`,
    )
    .bind(input.appointmentId, input.personId)
    .first<ProposalRow>();
  if (proposal === null || Date.parse(proposal.expires_at) <= now.getTime()) return "none";
  const at = now.toISOString();
  if (proposal.window_start !== proposal.expected_start) {
    await madeMoot(db, proposal.id, at);
    return "none";
  }

  const moved = await moveJob(
    db,
    deps,
    {
      appointmentId: proposal.appointment_id,
      technicianId: proposal.technician_id,
      date: proposal.date,
      window: proposal.window_label,
      startsAt: proposal.starts_at === null ? null : new Date(proposal.starts_at),
      reason: proposal.reason,
      actor: proposal.proposed_by,
      expected: { technicianId: proposal.expected_technician_id, startsAt: proposal.expected_start },
    },
    now,
  );
  if (moved.kind !== "moved") {
    await madeMoot(db, proposal.id, at);
    return "gone";
  }
  await db.batch([
    db
      .prepare(
        "UPDATE move_proposals SET answered_at = ?2, answer = 'accepted', move_id = ?3 WHERE id = ?1 AND answered_at IS NULL",
      )
      .bind(proposal.id, at, moved.moveId),
    auditStatement(db, { ...input.audit, detail: { proposal_id: proposal.id, move_id: moved.moveId } }, now),
  ]);
  return "accepted";
}

/** Ops take back a proposal still open. False when it is not open, or not in their cities. */
export async function withdrawProposal(
  db: D1Database,
  input: { readonly proposalId: string; readonly audit: AuditEntry; readonly now: Date },
): Promise<boolean> {
  const withdrawn = await db
    .prepare(
      "UPDATE move_proposals SET answered_at = ?2, answer = 'withdrawn' WHERE id = ?1 AND answered_at IS NULL RETURNING id",
    )
    .bind(input.proposalId, input.now.toISOString())
    .first();
  if (withdrawn === null) return false;
  await auditStatement(db, input.audit, input.now).run();
  return true;
}
