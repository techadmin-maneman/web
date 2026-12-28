// How a draft's callers did, over what it changes, for whoever approves it: those that hold it up by name, else the averages.

import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import form from "@maneman/ui/forms.module.css";
import { comparedInWords, countsOf, triesInWords } from "@rules/policy/call-tries.ts";
import { callKinds } from "../content/call-kinds.ts";
import styles from "./kind-changes.module.css";
import type { Tries } from "./kinds-api.ts";
import { holdsItUp } from "./trying.ts";

const { approve: copy } = callKinds;
type Caller = Tries["callers"][number];
const fallOf = ({ now, next }: Caller): number => (next?.score ?? 0) - (now?.score ?? 100);

function Line({ callers, alone }: Pick<Tries, "callers" | "alone">) {
  const counts = countsOf(callers);
  if (alone !== null) return `${triesInWords({ counts, alone, callers })}.`;
  return (
    <>
      {comparedInWords(counts).map(({ is, words }, at) => (
        <span key={is}>
          {at === 0 ? "" : ", "}
          <span className={is === "worse" ? classes(strong, styles.worse) : undefined}>
            {at === 0 ? words.charAt(0).toUpperCase() + words.slice(1) : words}
          </span>
        </span>
      ))}
      .{counts.not_rung > 0 && ` ${copy.left(counts.not_rung)}`}
    </>
  );
}

export function ApproveTries({ tries: { callers, alone, averages } }: { readonly tries: Tries }) {
  const held = callers
    .filter(holdsItUp)
    // Where no caller is compared, a score by another scorecard is nothing it fell from.
    .map((each) => (alone === null ? each : { ...each, now: null }));
  const both = callers.filter(({ now, next }) => now !== null && next !== null).length;
  const under = [
    ...held
      .toSorted((one, other) => fallOf(one) - fallOf(other))
      .map(({ id, name, now, next, broken, why }) => ({
        id,
        words: copy.fell(name, { next, now, broken, why }),
      })),
    ...(held.length === 0 && averages !== null ? [{ id: "averages", words: copy.averages(averages, both) }] : []),
  ];
  return (
    <section className={form.group}>
      <h3 className={typeLook("card", form.ruleTitle)}>{copy.tries}</h3>
      <p>
        <Line callers={callers} alone={alone} />
      </p>
      {under.map(({ id, words }) => (
        <p key={id} className={typeLook("secondary", styles.under)}>
          {words}
        </p>
      ))}
    </section>
  );
}
