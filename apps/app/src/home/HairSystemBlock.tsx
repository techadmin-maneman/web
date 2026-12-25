// Home's hair system (design/client-redesign, Home): the one worn now, which of its months it is in, and when its
// replacement may be booked (docs/decisions/0253-replacement-when-due-and-change-of-hair-system.md); or another brand's,
// for someone we have not fitted, and when it is due to be replaced (ADR 0425). Its history is a page of its own.

import { ProgressLine } from "@maneman/ui/Progress";
import { textLinkLook } from "@maneman/ui/TextLink";
import { apiNow } from "@maneman/web-kit/clock";
import { fullDate, listMonth, todayInIndia, yearInIndia } from "@maneman/web-kit/dates";
import { plainDate } from "@maneman/web-kit/plain-date";
import type { Me } from "../api.ts";
import { home } from "../content.ts";
import { AppLink } from "../frame/Shell.tsx";
import { theirsOf, wornOf } from "../lib/counts.ts";
import { monthsWorn, monthWorn } from "./month-worn.ts";
import { theirName } from "./their-patch.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./hair-system-block.module.css";

/** Booked, open to book now, or the day it opens on. */
function lineOf(me: Me, worn: NonNullable<Me["hair_system"]>): string {
  const copy = home.hairSystem;
  if (me.next_visit?.type === "replacement") return copy.booked(plainDate(me.next_visit.date));
  if (me.booking.types.includes("replacement")) return copy.bookNow(plainDate(worn.due_on));
  return copy.bookFrom(fullDate(worn.fitted_on), plainDate(worn.replacement_opens_on));
}

/** Which month of its life it is in, of how many. */
interface Age {
  readonly month: number;
  readonly of: number;
}

const ageOf = (fittedOn: string, of: number): Age => ({
  month: Math.min(of, monthWorn(fittedOn, todayInIndia(apiNow()))),
  of,
});

function Block({ name, age, line }: { name: string; age: Age | null; line: string | null }) {
  const copy = home.hairSystem;
  return (
    <section aria-labelledby="hair-system">
      <div className={styles.head}>
        <h2 className={typeLook("card", styles.title)} id="hair-system">
          {copy.title}
        </h2>
        <AppLink className={textLinkLook({ className: styles.history })} to="/hair-patch">
          {copy.history}
        </AppLink>
      </div>
      <div className={styles.body}>
        <p className={typeLook("secondary", styles.worn)}>
          <strong>{name}</strong>
          {age !== null && <span className={styles.month}>{copy.month(age.month, age.of)}</span>}
        </p>
        {age !== null && <ProgressLine className={styles.age} value={age.month / age.of} tone="accent" />}
        {line !== null && <p className={typeLook("secondary", styles.line)}>{line}</p>}
      </div>
    </section>
  );
}

/** Another brand's: its months, and the one it is due to be replaced in, where they are known. */
function Theirs({ patch }: { patch: NonNullable<Me["own_hair_patch"]> }) {
  const { fitted_month: fitted, ends_month: ends } = patch;
  if (ends === null) return <Block name={theirName(patch)} age={null} line={null} />;
  const copy = home.hairSystem;
  const month = listMonth(ends, yearInIndia(apiNow()));
  const line = ends < todayInIndia(apiNow()).slice(0, 7) ? copy.wasDueIn(month) : copy.dueIn(month);
  const life = fitted === null ? 0 : monthsWorn(`${fitted}-01`, `${ends}-01`);
  return <Block name={theirName(patch)} age={life === 0 ? null : ageOf(`${fitted ?? ends}-01`, life)} line={line} />;
}

export function HairSystemBlock({ me }: { me: Me }) {
  const theirs = theirsOf(me);
  if (theirs !== null) return <Theirs patch={theirs} />;
  const worn = me.state === "fitted" ? wornOf(me) : null;
  if (worn === null) return null;
  return <Block name={worn.name} age={ageOf(worn.fitted_on, worn.replace_after_months)} line={lineOf(me, worn)} />;
}
