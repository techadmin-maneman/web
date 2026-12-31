// The Care team's shifts, days off and who covers them (docs/decisions/0134-care-cover.md, 0139-care-shifts.md): each
// member on or off shift as they mark it, their weekly days off and leave as a Customer Care manager sets them, and the
// member covering each one who is off (src/policy/care-cover.ts). Each change to days off is audited.

import type { HrLeaveType } from "../../providers/hr/index.ts";
import { coversOf, isOff, type OffDays } from "../../policy/care-cover.ts";
import { auditStatement, type AuditAction, type AuditActor, type AuditEntry } from "../platform/audit.ts";
import { auditIfChanged, putBack, type PutBack } from "../platform/put-back.ts";
import { careTeam, onCareTeam } from "./care-people.ts";
import { read, readAll } from "../../lib/read-all.ts";

interface Leave {
  readonly id: string;
  readonly from: string;
  readonly to: string;
}

export interface RotaMember {
  readonly email: string;
  /** False for someone no longer on the Care team who still has clients, to be moved. */
  readonly on_team: boolean;
  /** The first name clients know them by; null until a manager sets it. */
  readonly name: string | null;
  readonly clients: number;
  /** 0 Sunday to 6 Saturday. */
  readonly weekly_off: number[];
  /** Leave that has not ended, the soonest first. */
  readonly leave: Leave[];
  /** Who covers them today; null while they are on, or the whole team is off. */
  readonly covered_by: string | null;
  /** Not answering now: off shift, or on a day off or leave. */
  readonly off_today: boolean;
  /** When they went on shift; null while off shift. */
  readonly on_shift_since: string | null;
  /** A weekly day off or leave today. */
  readonly day_off: boolean;
  /** Their clients' chats open now. */
  readonly open_chats: number;
  /** How many of their devices ring for a message waiting on us. */
  readonly alert_devices: number;
}

/** What is kept of the team, read at once, leave from an India date on. */
const rotaRows = (db: D1Database, today: string) =>
  readAll(db, {
    weekly: read<{ email: string; weekday: number }>(
      db.prepare("SELECT email, weekday FROM care_weekly_off ORDER BY weekday"),
    ),
    names: read<{ email: string; name: string }>(db.prepare("SELECT email, name FROM care_names")),
    owners: read<{ email: string; clients: number }>(
      db.prepare("SELECT email, COUNT(*) AS clients FROM care_owners GROUP BY email"),
    ),
    shifts: read<{ email: string; on_shift_since: string }>(
      db.prepare("SELECT email, on_shift_since FROM staff WHERE on_shift_since IS NOT NULL"),
    ),
    open: read<{ email: string; n: number }>(
      db.prepare(
        `SELECT o.email, COUNT(*) AS n FROM conversations c JOIN care_owners o ON o.person_id = c.person_id
           WHERE c.state = 'open' GROUP BY o.email`,
      ),
    ),
    devices: read<{ email: string; n: number }>(
      db.prepare("SELECT email, COUNT(*) AS n FROM staff_push_subscriptions GROUP BY email"),
    ),
    leave: read<{ id: string; email: string; from_date: string; to_date: string }>(
      db
        .prepare("SELECT id, email, from_date, to_date FROM care_leave WHERE to_date >= ?1 ORDER BY from_date")
        .bind(today),
    ),
  });

/** The team as it stands on an India date: each member's days off, and who covers whom. */
export async function careRota(db: D1Database, today: string): Promise<RotaMember[]> {
  const [team, rows] = await Promise.all([careTeam(db), rotaRows(db, today)]);
  const { weekly, names, owners, shifts, open, devices, leave } = rows;
  const onShiftSince = (email: string) => shifts.find((row) => row.email === email)?.on_shift_since ?? null;
  const openChats = (email: string) => open.find((row) => row.email === email)?.n ?? 0;
  const offOf = (email: string): OffDays => ({
    weekly: weekly.filter((row) => row.email === email).map((row) => row.weekday),
    leave: leave.filter((row) => row.email === email).map((row) => ({ from: row.from_date, to: row.to_date })),
  });
  const dayOff = new Set(team.filter((member) => isOff(today, offOf(member.email))).map((member) => member.email));
  const off = new Set(
    team
      .filter((member) => dayOff.has(member.email) || onShiftSince(member.email) === null)
      .map((member) => member.email),
  );
  const covers = coversOf(
    team.map((member) => ({ email: member.email, load: openChats(member.email) })),
    off,
  );
  const left = owners.filter((owner) => !team.some((member) => member.email === owner.email));
  const members = team.map((member) => ({
    email: member.email,
    on_team: true,
    name: names.find((row) => row.email === member.email)?.name ?? null,
    clients: member.clients,
    weekly_off: [...offOf(member.email).weekly],
    leave: leave
      .filter((row) => row.email === member.email)
      .map((row) => ({ id: row.id, from: row.from_date, to: row.to_date })),
    covered_by: covers.get(member.email) ?? null,
    off_today: off.has(member.email),
    on_shift_since: onShiftSince(member.email),
    day_off: dayOff.has(member.email),
    open_chats: openChats(member.email),
    alert_devices: devices.find((row) => row.email === member.email)?.n ?? 0,
  }));
  return [
    ...members,
    ...left.map((owner) => ({
      email: owner.email,
      on_team: false,
      name: names.find((row) => row.email === owner.email)?.name ?? null,
      clients: owner.clients,
      weekly_off: [],
      leave: [],
      covered_by: null,
      off_today: true,
      on_shift_since: null,
      day_off: false,
      open_chats: openChats(owner.email),
      alert_devices: 0,
    })),
  ];
}

/** On an India date, the member covering each one who is off. */
export async function coverOn(db: D1Database, today: string): Promise<ReadonlyMap<string, string>> {
  const rota = await careRota(db, today);
  return new Map(rota.flatMap((member) => (member.covered_by === null ? [] : [[member.email, member.covered_by]])));
}

interface Change {
  readonly actor: AuditActor;
  readonly requestId: string;
  readonly now: Date;
}

/** The audit entry for a change to a member's days off. */
const audited = (
  db: D1Database,
  change: Change,
  entry: {
    readonly action: AuditAction;
    readonly email: string;
    readonly detail: Readonly<Record<string, string | number | boolean | null>>;
  },
) =>
  auditStatement(
    db,
    {
      surface: "ops",
      actor: change.actor,
      action: entry.action,
      subject: { kind: "staff", id: entry.email },
      requestId: change.requestId,
      detail: entry.detail,
    },
    change.now,
  );

/** A member's weekly days off, replaced whole. */
export async function setWeeklyOff(
  db: D1Database,
  change: Change & { readonly email: string; readonly weekdays: readonly number[] },
): Promise<void> {
  const at = change.now.toISOString();
  await db.batch([
    db.prepare("DELETE FROM care_weekly_off WHERE email = ?1").bind(change.email),
    ...change.weekdays.map((weekday) =>
      db
        .prepare("INSERT INTO care_weekly_off (email, weekday, set_by, set_at) VALUES (?1, ?2, ?3, ?4)")
        .bind(change.email, weekday, change.actor.id, at),
    ),
    audited(db, change, {
      action: "care_rota.set",
      email: change.email,
      detail: { weekdays: change.weekdays.join(",") },
    }),
  ]);
}

/** Leave for a member, from one India date to another, both included. */
export async function addLeave(
  db: D1Database,
  change: Change & {
    readonly email: string;
    readonly from: string;
    readonly to: string;
    /** Its kind, as Frappe HR counts balances; null for none named. */
    readonly leaveType?: HrLeaveType | null;
    /** Recorded from Frappe HR, which holds it already: it waits for nothing. */
    readonly fromHr?: boolean;
  },
): Promise<string> {
  const id = crypto.randomUUID();
  const at = change.now.toISOString();
  await db.batch([
    // It waits to be sent to Frappe HR (src/domain/hr/leave-push.ts).
    db
      .prepare(
        `INSERT INTO care_leave (id, email, from_date, to_date, set_by, set_at, leave_type, hr_queued_at, hr_synced_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
      )
      .bind(
        id,
        change.email,
        change.from,
        change.to,
        change.actor.id,
        at,
        change.leaveType ?? null,
        change.fromHr === true ? null : at,
        change.fromHr === true ? at : null,
      ),
    audited(db, change, {
      action: "care_leave.add",
      email: change.email,
      detail: { from: change.from, to: change.to },
    }),
  ]);
  return id;
}

/** A member of the Care team on shift from now, or off it; their own to mark. */
export async function setOnShift(db: D1Database, email: string, on: boolean, now: Date): Promise<void> {
  await db
    .prepare("UPDATE staff SET on_shift_since = ?2 WHERE email = ?1")
    .bind(email, on ? now.toISOString() : null)
    .run();
}

/** Leave as it was when it was taken back, for `restoreLeave`. */
export interface LeaveGone {
  readonly email: string;
  readonly from: string;
  readonly to: string;
  readonly leave_type: HrLeaveType | null;
}

/** Leave taken back, as it was; null for leave we do not have, or that somebody else has just taken back. */
export async function deleteLeave(db: D1Database, change: Change & { readonly id: string }): Promise<LeaveGone | null> {
  const leave = await db
    .prepare(`SELECT email, from_date AS "from", to_date AS "to", leave_type FROM care_leave WHERE id = ?1`)
    .bind(change.id)
    .first<LeaveGone>();
  if (leave === null) return null;
  const entry: AuditEntry = {
    surface: "ops",
    actor: change.actor,
    action: "care_leave.delete",
    subject: { kind: "staff", id: leave.email },
    requestId: change.requestId,
    detail: { leave: change.id, from: leave.from, to: leave.to },
  };
  const [gone] = await db.batch([
    db.prepare("DELETE FROM care_leave WHERE id = ?1").bind(change.id),
    auditIfChanged(db, entry, change.now),
    // What Frappe HR holds of it waits to be cancelled there (src/domain/hr/leave-push.ts).
    db
      .prepare(
        `UPDATE hr_leave_links SET cancel_queued_at = ?2
         WHERE leave_kind = 'care' AND leave_id = ?1 AND changes() > 0`,
      )
      .bind(change.id, change.now.toISOString()),
  ]);
  return (gone?.meta.changes ?? 0) > 0 ? leave : null;
}

/**
 * Leave taken back written again under its own ID, and queued for Frappe HR. Its row is gone, so it is written only as
 * the entry of its taking back has it: that ID, for that person, on those days; and only for somebody on the Care team.
 */
export const restoreLeave = (
  db: D1Database,
  change: Change & LeaveGone & { readonly id: string },
): Promise<PutBack> => {
  const taken = `EXISTS (SELECT 1 FROM audit_log WHERE subject_kind = 'staff' AND subject_id = ?2
      AND action = 'care_leave.delete' AND json_extract(detail, '$.leave') = ?1
      AND json_extract(detail, '$.from') = ?3 AND json_extract(detail, '$.to') = ?4)
    AND NOT EXISTS (SELECT 1 FROM care_leave WHERE id = ?1)`;
  const { id, email, from, to } = change;
  return putBack(db, {
    update: db
      .prepare(
        `INSERT INTO care_leave (id, email, from_date, to_date, set_by, set_at, leave_type, hr_queued_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?6
         WHERE ${taken} AND EXISTS (SELECT 1 FROM staff s WHERE s.email = ?2 AND s.active = 1 AND ${onCareTeam("s.email")})`,
      )
      .bind(id, email, from, to, change.actor.id, change.now.toISOString(), change.leave_type),
    takenOff: db.prepare(`SELECT 1 WHERE ${taken}`).bind(id, email, from, to),
    entry: {
      surface: "ops",
      actor: change.actor,
      action: "care_leave.restore",
      subject: { kind: "staff", id: email },
      requestId: change.requestId,
      detail: { from, to },
    },
    now: change.now,
    // What waited to be cancelled in Frappe stands again; its links stay, as a later taking back cancels through them.
    after: [
      db
        .prepare(
          `UPDATE hr_leave_links SET cancel_queued_at = NULL, cancel_error = NULL
           WHERE leave_kind = 'care' AND leave_id = ?1 AND EXISTS (SELECT 1 FROM care_leave WHERE id = ?1)`,
        )
        .bind(id),
    ],
  });
};
