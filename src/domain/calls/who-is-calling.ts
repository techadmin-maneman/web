// What the agent is told of a call to us before it speaks (docs/decisions/0472-the-main-line-answered.md). The provider waits a few
// seconds and no more, so it is told whatever is ready by then.

import { MINUTE_MS } from "../../lib/durations.ts";
import { firstNameOf } from "../../lib/names.ts";
import { personOfNumberSql, standingRecordSql } from "../../lib/second-numbers.ts";
import type { Logger } from "../../log.ts";
import { ANSWERS_OUR_LINE } from "../../policy/call-kinds.ts";
import { callerTold } from "../../policy/call-told.ts";
import type { CallerAsked, CallerTold } from "../../providers/calling/index.ts";
import { versionInUse } from "./call-agents.ts";
import { heardOf } from "./calls-heard.ts";
import { whatItIsTold } from "./what-is-known.ts";
import { referenceToUs } from "./whose-call.ts";

/** How soon what came of a call is first read: most are not over sooner. */
const ASK_AFTER_MS = 2 * MINUTE_MS;
/** The question comes after the ring, and whatever was let go of between them counts as since the call began. */
const RANG_BEFORE_MS = MINUTE_MS;

export interface Asking {
  readonly db: D1Database;
  readonly now: Date;
  readonly log: Logger;
  /** As CALLING_PROVIDER names it. */
  readonly provider: string;
  /** Whether two of its IDs are of one agent. */
  readonly isSame: (one: string, other: string) => boolean;
  readonly isOurs: () => Promise<(mobileE164: string) => boolean>;
  /** Whether a caller can be passed to Care now. */
  readonly isCareThere: () => Promise<boolean>;
}

/** Told of a caller where nothing could be found out, or not in time. */
export const NOT_KNOWN: CallerTold = {
  ...{ firstName: null, about: callerTold({ is: "late" }) },
  ...{ isCareThere: false, reference: null },
};

/** Whether the agent asked of is the one that answers our line. */
async function answersUs({ db, provider, isSame }: Asking, agent: string): Promise<boolean> {
  const ours = await db
    .prepare("SELECT agent_id FROM call_agents WHERE provider = ?1 AND kind_id = ?2")
    .bind(provider, ANSWERS_OUR_LINE)
    .first<string | null>("agent_id");
  return ours !== null && isSame(ours, agent);
}

type Found = Pick<CallerTold, "firstName" | "about">;

/** Hands on each part as soon as it is ready. */
async function find(
  asking: Asking,
  { id }: CallerAsked,
  number: string | null,
  found: (so: Found) => void,
): Promise<void> {
  const { db, now, log, provider } = asking;
  if (number === null) {
    found({ firstName: null, about: callerTold({ is: "hidden" }) });
    return;
  }
  const [version, person] = await Promise.all([
    versionInUse(db, provider, ANSWERS_OUR_LINE),
    db
      .prepare(
        `SELECT p.id, p.name FROM people p
         WHERE p.id = ${standingRecordSql(personOfNumberSql("?1"))} AND p.erased_at IS NULL`,
      )
      .bind(number)
      .first<{ readonly id: string; readonly name: string }>(),
  ]);
  if (person === null) {
    found({ firstName: null, about: callerTold({ is: "isNew" }) });
    return;
  }
  const { id: personId, name } = person;
  const picks = version?.told ?? [];
  const held = firstNameOf(name).trim();
  const firstName = held !== "" && picks.includes("first_name") ? held : null;
  const known = { is: "known", isHeld: held !== "", isGiven: firstName !== null } as const;
  found({ firstName, about: callerTold({ ...known, told: "" }) });
  const told = await whatItIsTold({ db, now, log, personId, name, callId: id }, picks);
  found({ firstName, about: callerTold({ ...known, told }) });
}

export interface Answered {
  /** What is known once it is `late`, or sooner where all is. */
  readonly told: Promise<CallerTold>;
  /** Everything begun, the call written down among it; it never throws. */
  readonly done: Promise<void>;
}

/** Answers who is calling, and writes the call down. One asked of another agent is nobody's, and is not kept. */
export function whoIsCalling(asking: Asking, asked: CallerAsked, late: Promise<void>): Answered {
  const { db, now, log, provider, isOurs, isCareThere } = asking;
  let so = NOT_KNOWN;
  const work = async (): Promise<void> => {
    const [isIts, ours] = await Promise.all([answersUs(asking, asked.agent), isOurs()]);
    if (!isIts) {
      log.warn("caller_asked_of_no_agent");
      return;
    }
    const { id } = asked;
    const number = asked.mobileE164 !== null && ours(asked.mobileE164) ? null : asked.mobileE164;
    const [at, askAt] = [-RANG_BEFORE_MS, ASK_AFTER_MS].map((ms) => new Date(now.getTime() + ms)) as [Date, Date];
    const all = await Promise.allSettled([
      heardOf(db, { provider, id, mobileE164: number, at, heardAt: now, askAt })
        .first<string>("id")
        .then((ours) => {
          so = { ...so, reference: ours === null ? null : referenceToUs(ours) };
        }),
      find(asking, asked, number, (found) => {
        so = { ...so, ...found };
      }),
      isCareThere().then((isThere) => {
        so = { ...so, isCareThere: isThere };
      }),
    ]);
    for (const each of all) if (each.status === "rejected") log.error("caller_not_looked_up", { error: each.reason });
  };
  const done = work().catch((error: unknown) => {
    log.error("caller_not_looked_up", { error });
  });
  return { told: Promise.race([done, late]).then(() => so), done };
}
