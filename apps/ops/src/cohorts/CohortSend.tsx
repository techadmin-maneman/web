// A cohort's WhatsApp message (docs/decisions/0367-messaging-a-cohort.md): the check before it is sent, with the cohort
// templates to choose between, what the chosen one says, how many of the cohort it reaches and how many are left to
// call. Only its Confirm sends it. The words are the template's own (src/config/message-templates.ts), the first name a
// placeholder and a link WhatsApp draws as a button written out, as the launch panel's is.

import { CancelButton } from "@maneman/ui/CancelButton";
import { CheckPanel } from "@maneman/ui/CheckPanel";
import { ChoiceGroup, Radio } from "@maneman/ui/Field";
import { MessagePreview } from "@maneman/ui/MessagePreview";
import { Refusal } from "@maneman/ui/Refusal";
import { PanelLoading } from "@maneman/ui/States";
import { useFocusOnMount } from "@maneman/ui/useFocusOnMount";
import { errorText } from "@maneman/web-kit/refusal";
import { useEffect, useId, useState } from "react";
import {
  COHORT_TEMPLATE_NAMES,
  COHORT_TEMPLATES,
  renderMessage,
  type CohortTemplate,
} from "@rules/config/message-templates.ts";
import form from "@maneman/ui/forms.module.css";
import { BOOKING_URL } from "../content/common.ts";
import { cohorts as words } from "../content/cohorts.ts";
import { cohortsApi, type CohortSendResult } from "./cohorts-api.ts";
import styles from "./cohorts.module.css";

const copy = words.send;
const bookingUrl = BOOKING_URL[import.meta.env.MM_ENV];
const TEMPLATES = COHORT_TEMPLATES;

/** What a template would do, or why the API would not send it. */
type Asked = CohortSendResult | { readonly code: string };

const messageOf = (template: CohortTemplate) => renderMessage(template, ["{first name}", bookingUrl]) ?? "";

/** What each template would do, asked at once, so choosing between them changes the figures at once. */
async function askEach(cohortId: number): Promise<ReadonlyMap<CohortTemplate, Asked>> {
  const answers = await Promise.all(TEMPLATES.map((template) => cohortsApi.send(cohortId, template, false)));
  return new Map(
    TEMPLATES.map((template, at) => {
      const answer = answers[at];
      return [template, answer?.ok === true ? answer.body : { code: answer?.code ?? "unknown" }];
    }),
  );
}

const linesOf = (asked: Asked) =>
  "code" in asked
    ? []
    : [
        copy.reach(asked.sending, asked.members, asked.to_call),
        ...(asked.had_it > 0 ? [copy.hadIt(asked.had_it)] : []),
      ];

/** While what each template would do is asked: it takes the keyboard, and can be left. */
function Asking({ onBack }: { onBack: () => void }) {
  const panel = useFocusOnMount<HTMLDivElement>();
  return (
    <div ref={panel} tabIndex={-1} role="group" aria-label={copy.open}>
      <PanelLoading />
      <div className={form.recordFoot}>
        <CancelButton onClick={onBack} />
      </div>
    </div>
  );
}

export function CohortSend(props: {
  readonly cohortId: number;
  /** Whether it is being sent, and what sends it, once at a time (useOneAtATime): its drawer stays open meanwhile. */
  readonly sending: readonly [boolean, (work: () => Promise<void>) => Promise<void>];
  readonly onSent: (said: string) => void;
  readonly onBack: () => void;
}) {
  const { cohortId, onSent, onBack } = props;
  const [busy, once] = props.sending;
  const [asked, setAsked] = useState<ReadonlyMap<CohortTemplate, Asked> | null>(null);
  const [template, setTemplate] = useState<CohortTemplate>("cohort_consultation_v1");
  const [refused, setRefused] = useState<string | null>(null);
  const name = useId();

  useEffect(() => {
    let current = true;
    void askEach(cohortId).then((each) => {
      if (current) setAsked(each);
    });
    return () => {
      current = false;
    };
  }, [cohortId]);

  const chosen = asked?.get(template);
  if (chosen === undefined) return <Asking onBack={onBack} />;

  const send = () =>
    once(async () => {
      setRefused(null);
      const answer = await cohortsApi.send(cohortId, template, true);
      if (answer.ok) {
        onSent(copy.done(answer.body.sending));
        return;
      }
      setRefused(answer.code);
      // Sent by someone else meanwhile, or their reach changed: the figures it was confirmed on are counted again.
      if (answer.code === "nobody_to_send") setAsked(await askEach(cohortId));
    });

  return (
    <>
      <CheckPanel
        question={copy.question}
        lines={linesOf(chosen)}
        busy={busy}
        ready={!("code" in chosen) && chosen.sending > 0}
        onSend={() => void send()}
        onBack={onBack}
      >
        <ChoiceGroup className={styles.templates} legend={copy.legend} disabled={busy} ruled>
          {TEMPLATES.map((each) => (
            <Radio
              key={each}
              name={name}
              label={COHORT_TEMPLATE_NAMES[each]}
              checked={each === template}
              onChange={() => {
                setRefused(null);
                setTemplate(each);
              }}
            />
          ))}
        </ChoiceGroup>
        <MessagePreview>{messageOf(template)}</MessagePreview>
        {"code" in chosen && <Refusal className={form.error} said={errorText(copy.errors, chosen)} />}
      </CheckPanel>
      {refused !== null && <Refusal className={form.error} said={errorText(copy.errors, { code: refused })} />}
    </>
  );
}
