// A cohort's WhatsApp message (docs/decisions/0367-messaging-a-cohort.md): the check before it is sent, with what it
// says, how many of the cohort it reaches and how many are left to call, and the templates to choose between where there
// is more than one. Only its Confirm sends it. The words are the template's own (src/config/message-templates.ts), the
// first name a placeholder and a link WhatsApp draws as a button written out, as the launch panel's is.

import { CancelButton } from "@maneman/ui/CancelButton";
import { CheckLine, CheckPanel } from "@maneman/ui/CheckPanel";
import { ChoiceGroup, Radio } from "@maneman/ui/Field";
import { MessagePreview } from "@maneman/ui/MessagePreview";
import { Refusal } from "@maneman/ui/Refusal";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useFocusOnMount } from "@maneman/ui/useFocusOnMount";
import { errorText } from "@maneman/web-kit/refusal";
import { useEffect, useId, useState } from "react";
import { COHORT_TEMPLATE_NAMES, renderMessage, type CohortTemplate } from "@rules/config/message-templates.ts";
import { inForce } from "@rules/config/template-versions.ts";
import form from "@maneman/ui/forms.module.css";
import { BOOKING_URL } from "../content/common.ts";
import { cohorts as words } from "../content/cohorts.ts";
import type { CohortSendAnswer, CohortSendResult } from "./cohorts-api.ts";
import styles from "./cohorts.module.css";

const copy = words.send;
const bookingUrl = BOOKING_URL[import.meta.env.MM_ENV];

/** What a cohort may be sent, the first of them chosen as the check opens. */
export interface CohortMessage<Template extends CohortTemplate> {
  readonly templates: readonly [Template, ...Template[]];
  /** Without confirm, who the template would reach; with it, the send. Kept the same while its cohort is open. */
  readonly send: (template: Template, confirm: boolean) => Promise<CohortSendAnswer>;
}

/** Why the API would not send a template. Any other answer is a failure: what it would do is asked again. */
const REFUSALS: readonly string[] = ["not_permitted", "not_found", "template_awaiting"];

/** What a template would do, or why the API would not send it. */
type Asked = CohortSendResult | { readonly code: string };

type Preview =
  | { readonly state: "asking" }
  | { readonly state: "failed"; readonly requestId: string | null }
  | { readonly state: "asked"; readonly each: ReadonlyMap<CohortTemplate, Asked> };

/** The words the send will use, in the version WhatsApp has approved. */
const messageOf = (template: CohortTemplate) => renderMessage(inForce(template), ["{first name}", bookingUrl]) ?? "";

/** What each template would do, asked at once, so choosing between them changes the figures at once. */
async function askEach<Template extends CohortTemplate>({
  templates,
  send,
}: CohortMessage<Template>): Promise<Preview> {
  const answers = await Promise.all(
    templates.map(async (template) => ({ template, answer: await send(template, false) })),
  );
  const each = new Map<CohortTemplate, Asked>();
  for (const { template, answer } of answers) {
    if (!answer.ok && !REFUSALS.includes(answer.code)) return { state: "failed", requestId: answer.requestId };
    each.set(template, answer.ok ? answer.body : { code: answer.code });
  }
  return { state: "asked", each };
}

const linesOf = (asked: Asked) =>
  "code" in asked
    ? []
    : [
        copy.reach(asked.sending, asked.members, asked.to_call),
        ...(asked.had_it > 0 ? [copy.hadIt(asked.had_it)] : []),
      ];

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

export function CohortSend<Template extends CohortTemplate>(props: {
  /** The same one while its cohort is open: another is asked about anew. */
  readonly message: CohortMessage<Template>;
  /** Whether it is being sent, and what sends it, once at a time (useOneAtATime): its drawer stays open meanwhile. */
  readonly sending: readonly [boolean, (work: () => Promise<void>) => Promise<void>];
  readonly onSent: (said: string) => void;
  readonly onBack: () => void;
}) {
  const { message, onSent, onBack } = props;
  const [busy, once] = props.sending;
  const [preview, setPreview] = useState<Preview>({ state: "asking" });
  const [attempt, setAttempt] = useState(0);
  const [template, setTemplate] = useState<Template>(message.templates[0]);
  const [refused, setRefused] = useState<string | null>(null);
  const name = useId();

  useEffect(() => {
    let current = true;
    void askEach(message).then((answer) => {
      if (current) setPreview(answer);
    });
    return () => {
      current = false;
    };
  }, [message, attempt]);

  const retry = () => {
    setRefused(null);
    setPreview({ state: "asking" });
    setAttempt((count) => count + 1);
  };
  const chosen = preview.state === "asked" ? preview.each.get(template) : undefined;
  if (chosen === undefined) return <Asking preview={preview} onRetry={retry} onBack={onBack} />;

  const send = () =>
    once(async () => {
      setRefused(null);
      const answer = await message.send(template, true);
      if (answer.ok) {
        onSent(copy.done(answer.body.sending));
        return;
      }
      setRefused(answer.code);
      // Sent by someone else meanwhile, or their reach changed: the figures it was confirmed on are counted again.
      if (answer.code === "nobody_to_send") setPreview(await askEach(message));
    });

  return (
    <>
      <CheckPanel
        question={copy.question}
        busy={busy}
        ready={!("code" in chosen) && chosen.sending > 0}
        onSend={() => void send()}
        onBack={onBack}
      >
        {message.templates.length > 1 && (
          <ChoiceGroup className={styles.templates} legend={copy.legend} disabled={busy} ruled>
            {message.templates.map((each) => (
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
        )}
        <MessagePreview>{messageOf(template)}</MessagePreview>
        {/* Under the choices, so picking one never moves them, and said as it changes. */}
        <div role="status">
          {linesOf(chosen).map((line) => (
            <CheckLine key={line}>{line}</CheckLine>
          ))}
        </div>
        {"code" in chosen && <Refusal className={form.error} said={errorText(copy.errors, chosen)} />}
      </CheckPanel>
      {refused !== null && !("code" in chosen) && (
        <Refusal className={form.error} said={errorText(copy.errors, { code: refused })} />
      )}
    </>
  );
}
