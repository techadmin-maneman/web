// A cohort's WhatsApp message (docs/decisions/0367-messaging-a-cohort.md): the check before it is sent, with whom it is
// for, what it says, how many of them it reaches and how many are left to call, and the templates to choose between
// where there is more than one. Only its Confirm sends it. The words are the template's own (src/config/message-templates.ts), the
// first name a placeholder and a link WhatsApp draws as a button written out, as the launch panel's is.

import { CancelButton } from "@maneman/ui/CancelButton";
import { CheckLine, CheckPanel } from "@maneman/ui/CheckPanel";
import { ChoiceGroup, Radio } from "@maneman/ui/Field";
import { MessagePreview } from "@maneman/ui/MessagePreview";
import { Refusal } from "@maneman/ui/Refusal";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useFocusOnMount } from "@maneman/ui/useFocusOnMount";
import { errorText } from "@maneman/web-kit/refusal";
import { useEffect, useId, useRef, useState } from "react";
import { COHORT_TEMPLATE_NAMES, renderMessage, type CohortTemplate } from "@rules/config/message-templates.ts";
import { inForce } from "@rules/config/template-versions.ts";
import form from "@maneman/ui/forms.module.css";
import { BOOKING_URL } from "../content/common.ts";
import { cohorts as words } from "../content/cohorts.ts";
import { useInSight } from "../lib/in-sight.ts";
import { inTime } from "../lib/may-be-in.ts";
import { REACHED_STATUSES } from "@rules/policy/lead-groups.ts";
import type { Asked } from "./CohortDrawer.tsx";
import type { CohortSendAnswer, CohortSendAsked, CohortSendOf, CohortSendResult } from "./cohorts-api.ts";
import styles from "./cohorts.module.css";
import { isFor, Whom, whomOf, type WhomChosen } from "./Whom.tsx";

const copy = words.send;
const bookingUrl = BOOKING_URL[import.meta.env.MM_ENV];

/** What a cohort may be sent, the first of them chosen as the check opens. */
export interface CohortMessage<Template extends CohortTemplate> {
  readonly templates: readonly [Template, ...Template[]];
  /** What the check asks. */
  readonly question: string;
  /** Without confirm, who the template would reach; with it, the send. Kept the same while its cohort is open. */
  readonly send: (template: Template, asked: CohortSendAsked) => Promise<CohortSendAnswer>;
  /** The next send like it is a new one, not the last played back. */
  readonly letGo: (sent: CohortSendOf) => void;
}

/** Why the API would not send a template. Any other answer is a failure: what it would do is asked again. */
const REFUSALS: readonly string[] = ["not_permitted", "not_found", "template_awaiting"];

/** What a template would do for each part of the cohort, or why the API would not send it. */
type Answer = CohortSendResult | { readonly code: string };

type Preview =
  | { readonly state: "asking" }
  | { readonly state: "failed"; readonly requestId: string | null }
  | { readonly state: "asked"; readonly each: ReadonlyMap<CohortTemplate, Answer> };

/** The words the send will use, in the version WhatsApp has approved. */
const messageOf = (template: CohortTemplate) => renderMessage(inForce(template), ["{first name}", bookingUrl]) ?? "";

/** The people it may go to, where the list was narrowed; nothing to say where it was not. */
const amongOf = (among: Asked["among"]) => (among === undefined ? {} : { among: [...among] });

/** What each template would do for either part, asked at once, so choosing between them changes the figures at once. */
async function askEach<Template extends CohortTemplate>(
  { templates, send }: CohortMessage<Template>,
  among: Asked["among"],
): Promise<Preview> {
  const answers = await Promise.all(
    templates.map(async (template) => ({
      template,
      answer: await send(template, { confirm: false, whom: "both", ...amongOf(among) }),
    })),
  );
  const each = new Map<CohortTemplate, Answer>();
  for (const { template, answer } of answers) {
    if (!answer.ok && !REFUSALS.includes(answer.code)) return { state: "failed", requestId: answer.requestId };
    each.set(template, answer.ok ? answer.body : { code: answer.code });
  }
  return { state: "asked", each };
}

/** What it would do for those chosen, the two parts added up where it is for both. */
function figuresFor(answer: CohortSendResult, whom: WhomChosen) {
  const sum = { members: 0, sending: 0, to_call: 0, had_it: 0 };
  for (const part of REACHED_STATUSES) {
    if (!isFor(whom, part)) continue;
    sum.members += answer[part].members;
    sum.sending += answer[part].sending;
    sum.to_call += answer[part].to_call;
    sum.had_it += answer[part].had_it;
  }
  return sum;
}

const linesOf = ({ sending, members, to_call: toCall, had_it: hadIt }: ReturnType<typeof figuresFor>) => [
  copy.reach(sending, members, toCall),
  ...(hadIt > 0 ? [copy.hadIt(hadIt)] : []),
];

/** Whether a template would still go to any of those chosen, by a count that came. */
function reachesAny(each: ReadonlyMap<CohortTemplate, Answer> | null, template: CohortTemplate, whom: WhomChosen) {
  const answer = each?.get(template);
  return answer !== undefined && !("code" in answer) && figuresFor(answer, whom).sending > 0;
}

/** How many there are of each part, alike whichever template was asked about; null where the API would send none. */
function countsOf(each: ReadonlyMap<CohortTemplate, Answer>) {
  for (const answer of each.values()) {
    if (!("code" in answer)) {
      return { not_contacted: answer.not_contacted.members, contacted: answer.contacted.members };
    }
  }
  return null;
}

/** While what each template would do is asked, or where it could not be: it takes the keyboard, and can be left. */
function Asking(props: { readonly preview: Preview; readonly onRetry: () => void; readonly onBack: () => void }) {
  const panel = useFocusOnMount<HTMLDivElement>();
  const retry = () => {
    panel.current?.focus();
    props.onRetry();
  };
  return (
    <div ref={panel} tabIndex={-1} role="group" aria-label={copy.open}>
      {props.preview.state === "failed" ? (
        <PanelFailed onRetry={retry} requestId={props.preview.requestId} />
      ) : (
        <PanelLoading />
      )}
      <div className={form.recordFoot}>
        <CancelButton onClick={props.onBack} />
      </div>
    </div>
  );
}

/** What each template would do, asked as the check opens, and counted again in place. */
function usePreview<Template extends CohortTemplate>(message: CohortMessage<Template>, among: Asked["among"]) {
  const [preview, setPreview] = useState<Preview>({ state: "asking" });
  const [attempt, setAttempt] = useState(0);
  const lastCount = useRef(0);
  useEffect(() => {
    let current = true;
    void askEach(message, among).then((answer) => {
      if (current) setPreview(answer);
    });
    return () => {
      current = false;
    };
  }, [message, among, attempt]);
  return {
    preview,
    askAgain: () => {
      setPreview({ state: "asking" });
      setAttempt((count) => count + 1);
    },
    /**
     * The counts stay as they are, and null is given, where they cannot be had again. One slow to come gives way to any
     * asked for since.
     */
    countAgain: async () => {
      const nth = (lastCount.current += 1);
      const counted = await askEach(message, among);
      if (counted.state !== "asked" || nth !== lastCount.current) return null;
      setPreview(counted);
      return counted.each;
    },
  };
}

/**
 * Sends it to the so many it was counted for. After an answer that was lost, those counted since may be others: where
 * their number changed it is a new send, not the last one's answer given again.
 */
function useSendTo<Template extends CohortTemplate>(message: CohortMessage<Template>, among: Asked["among"]) {
  const unheard = useRef(new Map<string, number>());
  return async (to: { readonly template: Template; readonly whom: WhomChosen }, count: number) => {
    const which = `${to.template} ${to.whom}`;
    if ((unheard.current.get(which) ?? count) !== count) message.letGo(to);
    const answer = await message.send(to.template, { confirm: true, whom: to.whom, ...amongOf(among) });
    if (!answer.ok && answer.code === "unconfirmed") unheard.current.set(which, count);
    else unheard.current.delete(which);
    return answer;
  };
}

/** The templates to choose between. */
function Templates<Template extends CohortTemplate>(props: {
  readonly templates: readonly Template[];
  readonly template: Template;
  readonly busy: boolean;
  readonly onTemplate: (template: Template) => void;
}) {
  const name = useId();
  return (
    <ChoiceGroup className={styles.templates} legend={copy.legend} disabled={props.busy} ruled>
      {props.templates.map((each) => (
        <Radio
          key={each}
          name={name}
          label={COHORT_TEMPLATE_NAMES[each]}
          checked={each === props.template}
          onChange={() => {
            props.onTemplate(each);
          }}
        />
      ))}
    </ChoiceGroup>
  );
}

/** What the last press sent, where the check stayed after it, and how many the next would reach: said as it changes. */
function Reach(props: {
  readonly went: { readonly said: string } | null;
  readonly figures: ReturnType<typeof figuresFor> | null;
}) {
  const line = useInSight(props.went);
  return (
    <div role="status">
      {props.went !== null && (
        <CheckLine>
          <span ref={line}>{props.went.said}</span>
        </CheckLine>
      )}
      {props.figures !== null && linesOf(props.figures).map((line) => <CheckLine key={line}>{line}</CheckLine>)}
    </div>
  );
}

export function CohortSend<Template extends CohortTemplate>(props: {
  /** The same one while its cohort is open: another is asked about anew. */
  readonly message: CohortMessage<Template>;
  /** Whom of the cohort's people it was opened for. */
  readonly asked: Asked;
  /** Whether it is being sent, and what sends it, once at a time (useOneAtATime): its drawer stays open meanwhile. */
  readonly sending: readonly [boolean, (work: () => Promise<void>) => Promise<void>];
  /** What went, in words, and whether it still reaches someone: the check then stays, and asks of them. */
  readonly onSent: (said: string, isAnyLeft: boolean) => void;
  readonly onBack: () => void;
}) {
  const { message, onSent, onBack } = props;
  const [busy, once] = props.sending;
  const { preview, askAgain, countAgain } = usePreview(message, props.asked.among);
  const [template, setTemplate] = useState<Template>(message.templates[0]);
  const [picked, setPicked] = useState<WhomChosen | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [went, setWent] = useState<{ readonly said: string } | null>(null);
  const sendTo = useSendTo(message, props.asked.among);
  const chosen = preview.state === "asked" ? preview.each.get(template) : undefined;
  if (preview.state !== "asked" || chosen === undefined) {
    return <Asking preview={preview} onRetry={askAgain} onBack={onBack} />;
  }
  const counts = countsOf(preview.each);
  const whom = picked ?? (counts === null ? props.asked.whom : whomOf(props.asked.whom, counts));
  const figures = "code" in chosen ? null : figuresFor(chosen, whom);

  const send = () =>
    once(async () => {
      setRefused(null);
      setWent(null);
      // Held from here: counted again with no one left of them, it never turns to people nobody chose.
      setPicked(whom);
      const answer = await sendTo({ template, whom }, figures?.sending ?? 0);
      if (answer.ok) {
        const done = copy.done(figuresFor(answer.body, whom).sending);
        // It may be an earlier send's answer, given again: whoever has joined since is still to be sent it.
        const isAnyLeft = reachesAny(await inTime(countAgain()), template, whom);
        if (isAnyLeft) setWent({ said: done });
        onSent(done, isAnyLeft);
        return;
      }
      setRefused(answer.code);
      // Some may have gone before it failed, or been sent it by someone else: whom it still reaches is counted again.
      await inTime(countAgain());
    });

  return (
    <>
      <CheckPanel
        act="cohort.send"
        question={message.question}
        busy={busy}
        refused={refused === null || "code" in chosen ? null : errorText(copy.errors, { code: refused })}
        ready={figures !== null && figures.sending > 0}
        onSend={() => void send()}
        onBack={onBack}
      >
        {counts !== null && (
          <Whom
            legend={words.whom.send}
            counts={counts}
            whom={whom}
            busy={busy}
            onWhom={(next) => {
              setRefused(null);
              setPicked(next);
            }}
          />
        )}
        {message.templates.length > 1 && (
          <Templates
            templates={message.templates}
            template={template}
            busy={busy}
            onTemplate={(next) => {
              setRefused(null);
              setTemplate(next);
            }}
          />
        )}
        <MessagePreview>{messageOf(template)}</MessagePreview>
        {/* Under the choices, so picking one never moves them. */}
        <Reach went={went} figures={figures} />
        {"code" in chosen && <Refusal className={form.error} said={errorText(copy.errors, chosen)} />}
      </CheckPanel>
    </>
  );
}
