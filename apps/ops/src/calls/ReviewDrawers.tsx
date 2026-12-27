// The drawers that change a call's score (./ScorePanel.tsx): one line's answer, or the rules it broke. The score they
// would make is shown as they are chosen, worked out as the API does (@rules/policy/call-reviews.ts).

import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { ChoiceGroup, Field, Radio, TextArea } from "@maneman/ui/Field";
import { Drawer } from "@maneman/ui/Drawer";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Notice } from "@maneman/ui/Notice";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { classes } from "@maneman/ui/classes";
import form from "@maneman/ui/forms.module.css";
import { strong, typeLook } from "@maneman/ui/type";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import { LINE_ANSWERS, scoreOf } from "@rules/policy/call-scores.ts";
import { useId, useMemo, useState, type ReactNode } from "react";
import { calls } from "../content/calls.ts";
import { useInSight } from "../lib/in-sight.ts";
import { useTyped, useUnsaved } from "../lib/Unsaved.tsx";
import { staffFirstName } from "../lib/who.ts";
import { callsApi, nameOf, type Call, type Line, type LineAnswer, type Verdict } from "./calls-api.ts";
import { changedSince, sendReview, useMe, type Came } from "./reviewing.ts";
import styles from "./call-screen.module.css";

const copy = calls.page;
const wide = classes(form.field, form.wide);

export interface DrawerProps {
  readonly call: Call;
  readonly onCall: (call: Call) => void;
  readonly onClose: () => void;
}

const scoreWords = (score: number | null): string => (score === null ? calls.notScored : String(score));

/** Saves a verdict over the call as it stands, having said all that others changed of it since the drawer opened. */
function ReviewDrawer(
  props: DrawerProps & {
    readonly title: string;
    /** The line it changes; null for the rules. */
    readonly line: string | null;
    /** What is said, of the call as it stands when it is sent. */
    readonly verdict: (call: Call) => Verdict;
    /** What to do first, where it would leave the call as it stands; null where it changes it. */
    readonly unchanged: string | null;
    readonly children: ReactNode;
  },
) {
  const { call, onCall, onClose, line, verdict } = props;
  const formId = useId();
  const [busy, once] = useOneAtATime();
  const [came, setCame] = useState<Came | null>(null);
  const [opened] = useState(call);
  const [pressed, setPressed] = useState(false);
  const unchanged = pressed ? props.unchanged : null;
  const me = useMe();
  const first = useMemo(() => changedSince(opened, call, me), [opened, call, me]);
  const seen = useInSight(first);
  const { close, within, question } = useUnsaved(onClose);
  const save = () =>
    once(async () => {
      setPressed(props.unchanged !== null);
      if (props.unchanged !== null) return;
      setCame(null);
      const sent = await sendReview(call, verdict, me, onCall);
      if (sent.what === "refused" && sent.failure.code === "unchanged") {
        setPressed(true);
        return;
      }
      if (sent.what !== "kept") {
        setCame(sent);
        return;
      }
      const now = await callsApi.call(call.id);
      if (now.ok) onCall(now.body.call);
      onClose();
    });
  const foot = (
    <>
      <CancelButton disabled={busy} onClick={close} />
      <Button variant="primary" type="submit" form={formId} busy={busy}>
        {copy.line.save}
      </Button>
      {unchanged !== null && <InlineMessage tone="error">{unchanged}</InlineMessage>}
      {unchanged === null && came?.what === "refused" && (
        <InlineMessage tone="error">{errorText(copy.errors, came.failure)}</InlineMessage>
      )}
    </>
  );
  return (
    <Drawer title={props.title} sub={`${nameOf(call)}, ${call.kind}`} busy={busy} foot={foot} onClose={close}>
      {first !== null && (
        <Notice tone="warning" className={styles.came}>
          <span ref={seen} role="alert">
            {copy.first(first, {
              ...{ who: staffFirstName, today: todayInIndia(apiNow()) },
              own: line === null ? "rules" : { line },
            })}
          </span>
        </Notice>
      )}
      <form
        id={formId}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {within(props.children)}
      </form>
      {question}
    </Drawer>
  );
}

function LineBoxes(props: {
  readonly answer: LineAnswer;
  readonly isChanged: boolean;
  readonly why: string;
  readonly give: (answer: LineAnswer, why: string) => void;
}) {
  const { answer, isChanged, why, give } = props;
  useTyped("choices", isChanged ? answer : "");
  useTyped("why", why);
  return (
    <div className={form.fields}>
      <ChoiceGroup legend={copy.line.yours} inline className={wide}>
        {LINE_ANSWERS.map((each) => (
          <Radio
            key={each}
            name="answer"
            label={copy.answers[each]}
            checked={answer === each}
            onChange={() => {
              give(each, why);
            }}
          />
        ))}
      </ChoiceGroup>
      <Field label={copy.line.why} className={wide}>
        {(control) => (
          <TextArea
            {...control}
            rows={3}
            maxLength={1000}
            value={why}
            onChange={(event) => {
              give(answer, event.target.value);
            }}
          />
        )}
      </Field>
    </div>
  );
}

export function LineDrawer({ line, ...props }: DrawerProps & { readonly line: Line }) {
  const { call } = props;
  // Null until they choose otherwise than it stands: what somebody else put meanwhile is then shown, and kept.
  const [{ chosen, why }, setGiven] = useState<{ chosen: LineAnswer | null; why: string }>({ chosen: null, why: "" });
  const answer = chosen ?? line.answer;
  const score = scoreOf(
    call.lines.map((each) => (each.key === line.key ? answer : each.answer)),
    call.never.some(({ broken }) => broken),
  );
  const first = call.first_score;
  const isChanged = answer !== line.answer;
  return (
    <ReviewDrawer
      {...props}
      title={line.question}
      line={line.key}
      verdict={() => ({ what: "line", line: line.key, answer, said: why.trim() })}
      unchanged={isChanged ? null : copy.line.unchanged}
    >
      <div className={styles.first}>
        <p className={typeLook("secondary")}>{copy.line.first}</p>
        <p className={typeLook("body")}>
          <span className={classes(strong, (line.first === "no" || line.first === "partly") && styles.bad)}>
            {copy.answers[line.first]}.
          </span>
          {line.why !== null && ` ${line.why}`}
        </p>
      </div>
      <LineBoxes
        answer={answer}
        isChanged={isChanged}
        why={why}
        give={(next, said) => {
          setGiven({ chosen: next === line.answer ? null : next, why: said });
        }}
      />
      <p className={typeLook("body", styles.sum)} aria-live="polite">
        {copy.score} <strong>{scoreWords(score)}</strong>
        {first !== null && first !== score && <span className={styles.quiet}>, {copy.was(String(first))}</span>}
      </p>
    </ReviewDrawer>
  );
}

function RuleBoxes(props: {
  readonly rules: Call["never"];
  readonly broken: ReadonlySet<number>;
  readonly give: (nth: number, isBroken: boolean) => void;
}) {
  const { rules, broken, give } = props;
  const changed = rules.flatMap((rule, nth) => (rule.broken === broken.has(nth) ? [] : [nth]));
  useTyped("choices", changed.join());
  return (
    <div className={styles.rules}>
      {rules.map(({ rule }, nth) => (
        <div key={rule}>
          <ChoiceGroup legend={rule} inline className={wide}>
            {[true, false].map((is) => (
              <Radio
                key={String(is)}
                name={`rule ${String(nth)}`}
                label={is ? copy.broken : copy.notBroken}
                checked={broken.has(nth) === is}
                onChange={() => {
                  give(nth, is);
                }}
              />
            ))}
          </ChoiceGroup>
        </div>
      ))}
    </div>
  );
}

/** Which rules are broken, by their place, where somebody changed these over the call as it stands. */
const brokenIn = (never: Call["never"], changed: ReadonlyMap<number, boolean>): number[] =>
  never.flatMap((rule, nth) => ((changed.get(nth) ?? rule.broken) ? [nth] : []));

/** The rules this person changed, over the call as it now stands: what somebody else marked first is shown, and kept. */
export function RulesDrawer(props: DrawerProps) {
  const { never, lines, first_score: first } = props.call;
  const [changed, setChanged] = useState<ReadonlyMap<number, boolean>>(new Map());
  const broken = new Set(brokenIn(never, changed));
  const reasons = never.filter((rule) => rule.first && rule.why !== null);
  const isOneOfMore = never.filter((rule) => rule.first || rule.broken).length > 1;
  const without = scoreOf(
    lines.map(({ answer }) => answer),
    false,
  );
  const score = broken.size > 0 ? 0 : without;
  const isAsItWas = never.every((rule, nth) => rule.broken === broken.has(nth));
  const isMoved = broken.size === 0 && first !== null && first !== score;
  return (
    <ReviewDrawer
      {...props}
      title={copy.rulesTitle}
      line={null}
      verdict={(over) => ({ what: "rules", broken: brokenIn(over.never, changed) })}
      unchanged={isAsItWas ? copy.rulesUnchanged : null}
    >
      {reasons.length > 0 && (
        <div className={styles.first}>
          {reasons.map(({ rule, why }) => (
            <p key={rule} className={typeLook("body")}>
              {isOneOfMore && <span className={strong}>{rule}. </span>}
              {why}
            </p>
          ))}
        </div>
      )}
      <RuleBoxes
        rules={never}
        broken={broken}
        give={(nth, isBroken) => {
          const { [nth]: rule } = never;
          const mine = new Map(changed);
          if (rule?.broken === isBroken) mine.delete(nth);
          else mine.set(nth, isBroken);
          setChanged(mine);
        }}
      />
      <p className={typeLook("body", styles.sum)} aria-live="polite">
        {copy.score} <strong>{scoreWords(score)}</strong>
        {broken.size > 0 && <span className={styles.quiet}>. {copy.without(scoreWords(without))}</span>}
        {isMoved && <span className={styles.quiet}>, {copy.was(String(first))}</span>}
      </p>
    </ReviewDrawer>
  );
}
