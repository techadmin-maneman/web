// A try asked for on the console (docs/decisions/0467-a-change-is-tried-first.md): whether one of the team may be rung by
// a kind's newest words now, its row, and the ring itself (./ringing-tries.ts).

import { mayCallNumber, type CallingSettings } from "../../config/calling-settings.ts";
import { createCallBudget } from "../../lib/call-budget.ts";
import { MINUTE_MS } from "../../lib/durations.ts";
import type { Logger } from "../../log.ts";
import { agentOf } from "../../policy/call-agents.ts";
import { ANSWERS_OUR_LINE, type Team } from "../../policy/call-kinds.ts";
import { callerTold, toldOfThem, withTheirName } from "../../policy/call-told.ts";
import { ringsFrom, type CallTimes } from "../../policy/calls.ts";
import { MADE_UP } from "../../policy/made-up-person.ts";
import type { AgentKeeper } from "../../providers/calling/agents.ts";
import type { CallingProvider } from "../../providers/calling/index.ts";
import { ITS_OWN } from "../flows/drafts.ts";
import { testMobileOf } from "../ops/staff-mobiles.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";
import { stillTheirs, unready, type Unready } from "./call-kind-changes.ts";
import { asKept, callKind, newestOf } from "./call-kinds.ts";
import { callRules } from "./call-rules.ts";
import { filesNow, hashOf } from "./keeping-agents.ts";
import { saidHash } from "./kind-tries.ts";
import { ringTry, type TryRung } from "./ringing-tries.ts";
import { staffFirstName } from "./test-calls.ts";

/** How long a phone with a try open takes no other, whatever is known of that one. */
const PHONE_TAKEN_MS = 15 * MINUTE_MS;
/** The outside calls one try may make: its agent, its version and its questions. */
const CALLS_AT_MOST = 40;

interface Placing {
  readonly db: D1Database;
  /** Who places the calls, and who has the agents; null while calls are off. */
  readonly provider: CallingProvider | null;
  readonly keeper: AgentKeeper | null;
  readonly settings: Pick<CallingSettings, "allowlist"> | null;
  readonly times: CallTimes;
  readonly log: Logger;
  readonly pause: (ms: number) => Promise<void>;
  /** The time as it goes: a try may wait for another's before it rings. */
  readonly clock: () => Date;
}
interface TryAsked {
  /** Named by whoever asks, so that the same press sent twice rings once. */
  readonly id: string;
  /** The kind, and the team the caller was let in by. */
  readonly kind: string;
  readonly team: Team;
  /** The newest version as it was read. */
  readonly revision: string;
  readonly caller: string;
  readonly to: string;
  readonly language: "en" | "hi";
}
type NotRung =
  "calls_off" | "closed" | "no_caller" | "nobody" | "client" | "off_allowlist" | "phone_taken" | "conflict";
export type TryPlaced =
  | { readonly state: TryRung }
  | { readonly state: "refused"; readonly why: NotRung }
  | { readonly state: "unready"; readonly why: Unready };

const refused = (why: NotRung): TryPlaced => ({ state: "refused", why });

/** Holds while no try placed since `since` is open on the phone at `mobile`, whichever record of the team has it. */
const isPhoneFree = (mobile: number, since: number): string =>
  `NOT EXISTS (SELECT 1 FROM call_tries t JOIN staff s ON s.email = t.staff
     WHERE t.state IN ('placing', 'calling') AND t.placed_at > ?${String(since)} AND s.mobile_e164 = ?${String(mobile)})`;

/** Rings the member of staff as a client would be by the kind's newest version, which no client's call goes by for it. */
export async function tryKind(
  { db, provider, keeper, settings, times, log, pause, clock }: Placing,
  { id, kind: kindId, team, revision, caller, to, language }: TryAsked,
  written: Written,
): Promise<TryPlaced> {
  const { now } = written;
  if (provider === null || keeper === null) return refused("calls_off");
  if (ringsFrom(times, now) !== "now") return refused("closed");
  const found = await testMobileOf(db, to);
  if (typeof found === "string") return refused(found);
  const { mobileE164 } = found;
  if (!mayCallNumber(settings, mobileE164)) return refused("off_allowlist");
  const kind = await callKind(db, kindId);
  if (kind?.team !== team || kind.retired !== null) return refused("conflict");
  if (newestOf(kind).revision !== revision) return refused("conflict");
  const { shape, version } = newestOf(kind);
  const why = await unready(db, shape);
  if (why !== null) return { state: "unready", why };
  const [filesOf, rules] = await Promise.all([filesNow(db), callRules(db)]);
  const made = agentOf(kindId, shape, filesOf(shape), rules);
  if (made.state !== "made") return { state: "unready", why: { outcome: "files" } };

  const kept = asKept(shape);
  const since = new Date(now.getTime() - PHONE_TAKEN_MS).toISOString();
  const entry = opsEntry(
    written,
    "call_kind.test",
    { kind: "call_kind", id: kindId },
    { version, caller, to, language },
  );
  const [row] = await db.batch([
    db
      .prepare(
        `INSERT INTO call_tries
           (id, kind_id, caller_id, staff, language, shape, worked, said, sent_hash, provider, state, placed_at,
            moves_too)
         SELECT ?1, ?2, c.id, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 'placing', ?12, ?16 FROM call_callers c
         WHERE c.id = ?4 AND c.kind_id = ?2 AND ${stillTheirs(2)} AND ${isPhoneFree(14, 15)}
           AND ?13 = (SELECT revision FROM call_kind_versions WHERE kind_id = ?2 ORDER BY version DESC LIMIT 1)
         ON CONFLICT (id) DO NOTHING`,
      )
      .bind(
        ...[id, kindId, team, caller, to, language],
        ...[kept.shape, kept.worked, await saidHash(shape), await hashOf(keeper, made.spec), provider.name],
        ...[now.toISOString(), revision, mobileE164, since, kept.moves_too],
      ),
    auditStatementWhen(db, entry, now, ITS_OWN),
  ]);
  if (row?.meta.changes !== 1) {
    const stands = await db
      .prepare(
        `SELECT EXISTS (SELECT 1 FROM call_callers WHERE id = ?1 AND kind_id = ?2) AS caller, ${isPhoneFree(3, 4)} AS free`,
      )
      .bind(caller, kindId, mobileE164, since)
      .first<{ caller: number; free: number }>();
    if (stands?.caller === 0) return refused("no_caller");
    return refused(stands?.free === 0 ? "phone_taken" : "conflict");
  }

  const isNamed = shape.told.includes("first_name");
  const firstName = staffFirstName(to);
  // Told of nobody real, as a client of the kind would be told of: only the name is theirs whom it rings.
  const told = toldOfThem(shape.told, { ...MADE_UP, first_name: firstName, full_name: firstName });
  const known = { told, isHeld: true, isGiven: isNamed };
  const state = await ringTry(
    { db, provider, keeper, budget: createCallBudget(CALLS_AT_MOST), now, log, pause },
    {
      id,
      spec: made.spec,
      mayStill: async () => {
        const still = await testMobileOf(db, to);
        return ringsFrom(times, clock()) === "now" && typeof still !== "string" && still.mobileE164 === mobileE164;
      },
      call: {
        ...{ firstName: isNamed ? firstName : null, mobileE164, language, asks: shape.finds },
        // A kind belongs to no flow, so no flow's words are said, on either version.
        script: "",
        about: kindId === ANSWERS_OUR_LINE ? callerTold({ is: "known", ...known }) : withTheirName(told, known),
      },
    },
  );
  return { state };
}
