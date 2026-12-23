// What a message or a call says, in English or Hindi, and when it goes: the rows of its drawer (./StepDrawer.tsx).

import { Badge } from "@maneman/ui/Badge";
import { MessagePreview } from "@maneman/ui/MessagePreview";
import { ReadLines, ReadRow } from "@maneman/ui/RecordRows";
import { Segmented } from "@maneman/ui/Segmented";
import { classes } from "@maneman/ui/classes";
import form from "@maneman/ui/forms.module.css";
import type { FlowStep } from "@rules/policy/flows.ts";
import { useState, type ReactNode } from "react";
import { drawers as copy } from "../content/flow-drawers.ts";
import { flowPage } from "../content/flows.ts";
import { afterWhat, howLate } from "./drawer-words.ts";
import { messageOf, type Flow, type FlowView } from "./flow-view.ts";
import { goesWords, hourWords, whenWords } from "./step-words.ts";
import styles from "./step-drawer.module.css";

type Message = Extract<FlowStep, { kind: "message" }>;
type Call = Extract<FlowStep, { kind: "call" }>;
type Language = keyof typeof copy.languages;
type Said = Flow["messages"][number];

const LANGUAGES = [
  ["en", copy.languages.en],
  ["hi", copy.languages.hi],
] as const;

/** The words in the language chosen, under the switch between the two. */
function Spoken({ children }: { children: (language: Language) => ReactNode }) {
  const [language, setLanguage] = useState<Language>("en");
  return (
    <div className={styles.said}>
      <Segmented label={copy.language} options={LANGUAGES} value={language} onChange={setLanguage} />
      {children(language)}
    </div>
  );
}

function MessageWords({ said, language }: { said: Said; language: Language }) {
  const words = said[language];
  return (
    <div className={form.record} lang={language}>
      <ReadRow
        item
        label={copy.words}
        value={
          words === null ? (
            <span className={styles.missing}>{copy.noHindi}</span>
          ) : (
            <MessagePreview>{words.body}</MessagePreview>
          )
        }
      />
      {words?.buttons.map((button) => (
        <ReadRow key={button} label={copy.button} value={button} />
      ))}
      {typeof words?.stop === "string" && <ReadRow label={copy.stopButton} value={words.stop} />}
    </div>
  );
}

/** Where a message's words stand with WhatsApp, in one language. */
function Standing({ said, language }: { said: Said; language: Language }) {
  const isPassed = language === "en" ? said.approved : said.hi_approved;
  const isMissing = language === "hi" && said.hi === null;
  if (isMissing) return <Badge tone="neutral">{copy.notWritten}</Badge>;
  return isPassed ? <Badge tone="done">{copy.passed}</Badge> : <Badge tone="attention">{copy.waits}</Badge>;
}

const StatusRow = ({ step }: { step: Message | Call }) => (
  <ReadRow label={copy.status} value={step.off === true ? copy.off : copy.on} />
);

export function MessageRows({ flow, step }: { flow: FlowView; step: Message }) {
  const said = messageOf(flow, step);
  // A sign-in code's words are WhatsApp's own, so it has none in either language here.
  const written = said?.en ? said : null;
  return (
    <>
      {written === null ? (
        <div className={styles.said}>
          <div className={form.record}>
            <ReadRow item label={copy.words} value={<MessagePreview>{flowPage.code}</MessagePreview>} />
          </div>
        </div>
      ) : (
        <Spoken>{(language) => <MessageWords said={written} language={language} />}</Spoken>
      )}
      <div className={form.record}>
        <ReadRow label={copy.goes} value={goesWords(flow, step)} />
        <ReadRow label={copy.howLate} value={howLate(flow, step)} />
        {step.unless !== undefined && <ReadRow label={copy.notSentIf} value={whenWords(flow, step.unless)} />}
        <ReadRow label={copy.comesAfter} value={afterWhat(flow, step.id)} />
        {said !== undefined && (
          <>
            <ReadRow
              label={copy.consent}
              value={said.consent === null ? copy.noConsent : copy.consents[said.consent]}
            />
            <ReadRow label={copy.withWhatsApp.en} value={<Standing said={said} language="en" />} />
            {written !== null && (
              <ReadRow label={copy.withWhatsApp.hi} value={<Standing said={written} language="hi" />} />
            )}
          </>
        )}
        <StatusRow step={step} />
      </div>
    </>
  );
}

export function CallRows({ flow, step }: { flow: FlowView; step: Call }) {
  return (
    <>
      <Spoken>
        {(language) => (
          <div className={form.record} lang={language}>
            <ReadRow
              item
              label={copy.words}
              value={
                step.script[language] === "" ? (
                  <span className={styles.missing}>{copy.noHindiCall}</span>
                ) : (
                  <ReadLines>{step.script[language]}</ReadLines>
                )
              }
            />
          </div>
        )}
      </Spoken>
      {step.asks.length > 0 && (
        <section className={classes(form.group, styles.finds)}>
          <h3 className={form.ruleTitle}>{copy.toFindOut}</h3>
          <ol className={styles.items}>
            {step.asks.map((ask, at) => (
              <li key={ask.key}>
                <ReadRow
                  item
                  label={copy.answer(at + 1)}
                  value={
                    <>
                      {ask.name}
                      <span className={styles.sub}>
                        {ask.type === "one_of" ? ask.options.join(", ") : copy.types[ask.type]}
                      </span>
                    </>
                  }
                />
              </li>
            ))}
          </ol>
        </section>
      )}
      <div className={form.record}>
        <ReadRow label={copy.tries} value={copy.atMost(step.tries)} />
        <ReadRow label={copy.hours} value={copy.fromTo(hourWords(step.hours.from), hourWords(step.hours.to))} />
        <ReadRow label={copy.comesAfter} value={afterWhat(flow, step.id)} />
        <ReadRow label={copy.consent} value={copy.consents.contact} />
        <StatusRow step={step} />
      </div>
    </>
  );
}
