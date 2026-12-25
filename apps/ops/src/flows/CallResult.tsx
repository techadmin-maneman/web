// What a test of a call came to, in its drawer once the call has ended: the rows a client's call has on their Timeline
// (../clients/CallDrawer.tsx), of a call that is kept nowhere.

import { Badge } from "@maneman/ui/Badge";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { ReadRow } from "@maneman/ui/RecordRows";
import { apiNow } from "@maneman/web-kit/clock";
import { indiaClock, indiaDate, shortDate } from "@maneman/web-kit/dates";
import { quantity } from "@maneman/web-kit/figures";
import { timeOfDay, UNBROKEN } from "@rules/lib/time-range.ts";
import type { Answer, ToldResult } from "@rules/policy/calls.ts";
import type { Ask } from "@rules/policy/flow-asks.ts";
import { timeline } from "../content/timeline.ts";
import styles from "./step-drawer.module.css";

const copy = timeline.call;

export interface TestResult {
  readonly result: ToldResult;
  readonly seconds: number;
  readonly note: string | null;
  readonly found: readonly (Pick<Ask, "name" | "type"> & { readonly answer: Answer | null })[];
  readonly transcript: readonly { readonly who: "assistant" | "person"; readonly said: string }[];
}

function answerWords({ type, answer }: TestResult["found"][number]): string {
  if (answer === null) return copy.answers.notKnown;
  if (typeof answer === "boolean") return answer ? copy.answers.yes : copy.answers.no;
  if (typeof answer === "number") return quantity(answer);
  if (type === "time") return timeOfDay(answer, UNBROKEN);
  return type === "day" ? shortDate(answer) : answer;
}

/** `who` is the first name of whoever was rung, and `at` when; a test is read the day it is made. */
export function CallResult({ test, who, at }: { test: TestResult; who: string; at: string }) {
  const { result, seconds, note, found, transcript } = test;
  const isToday = indiaDate(at) === indiaDate(new Date(apiNow()).toISOString());
  const day = isToday ? timeline.days.today : shortDate(indiaDate(at));
  return (
    <>
      <div className={form.record}>
        <ReadRow
          label={copy.rows.result}
          value={
            <span role="status">
              <Badge tone={result === "done" ? "done" : "neutral"}>{copy.cameTo(result, seconds)}</Badge>
            </span>
          }
        />
        <ReadRow label={copy.rows.when} value={`${day}, ${indiaClock(at)}`} />
        {seconds > 0 && <ReadRow label={copy.rows.length} value={copy.length(seconds)} />}
        {note !== null && <ReadRow label={copy.rows.note} value={note} />}
      </div>
      {found.some(({ answer }) => answer !== null) && (
        <section className={form.group}>
          <h3 className={typeLook("card", form.ruleTitle)}>{copy.found}</h3>
          <div className={form.record}>
            {found.map((each) => (
              <ReadRow key={each.name} label={each.name} value={answerWords(each)} />
            ))}
          </div>
        </section>
      )}
      {transcript.length > 0 && (
        <section className={form.group}>
          <h3 className={typeLook("card", form.ruleTitle)}>{copy.transcript}</h3>
          <dl className={styles.transcript}>
            {transcript.map((turn, nth) => (
              <div key={String(nth)}>
                <dt>{turn.who === "assistant" ? copy.assistant : who}</dt>
                <dd>{turn.said}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </>
  );
}
