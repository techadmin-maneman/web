// What a message or a call says, in English or Hindi, and when it goes: the rows of its drawer (./StepDrawer.tsx).

import { Badge } from "@maneman/ui/Badge";
import { MessagePreview } from "@maneman/ui/MessagePreview";
import { ReadLines, ReadRow } from "@maneman/ui/RecordRows";
import { Segmented } from "@maneman/ui/Segmented";
import { classes } from "@maneman/ui/classes";
import form from "@maneman/ui/forms.module.css";
import type { FlowStep } from "@rules/policy/flows.ts";
import { useState, type ReactNode } from "react";
import { drawers as copy, editing as words } from "../content/flow-drawers.ts";
import { howLate } from "./drawer-words.ts";
import { AfterRow, PickRow, StatusRow, type Pick } from "./EditRows.tsx";
import { latesOf, messageGoes, messageLate } from "./flow-edit.ts";
import { messageOf, wordsOf, type Flow, type FlowPage } from "./flow-view.ts";
import { goesWords, hourWords } from "./step-words.ts";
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
    <div className={form.record}>
      <ReadRow
        item
        label={copy.words}
        value={
          words === null ? (
            <span className={styles.missing}>{copy.noHindi}</span>
          ) : (
            <div lang={language}>
              <MessagePreview>{words.body}</MessagePreview>
            </div>
          )
        }
      />
      {words?.buttons.map((button) => (
        <ReadRow key={button} label={copy.button} value={<span lang={language}>{button}</span>} />
      ))}
      {typeof words?.stop === "string" && (
        <ReadRow label={copy.stopButton} value={<span lang={language}>{words.stop}</span>} />
      )}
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

/** When a message goes, and how late it still may. */
function TimeRows({ page, step }: { page: FlowPage; step: Message }) {
  const { flow } = page;
  const { definition } = flow;
  const goes = (["any_time", "from_reminder_hour"] as const).map((each): Pick => [
    each,
    goesWords(flow, { ...step, goes: each }),
    messageGoes(definition, step.id, each),
  ]);
  const saysLate = {
    any: copy.whenever,
    same_day: howLate(flow, { ...step, late: "same_day" }),
    until_next_wait: words.untilNextWait,
    until_moment: words.untilMoment,
  };
  const lates = latesOf(definition, step.id).map((late): Pick => [
    late,
    saysLate[late],
    messageLate(definition, step.id, late),
  ]);
  return (
    <>
      <PickRow page={page} label={copy.goes} value={step.goes} shown={goesWords(flow, step)} picks={goes} />
      <PickRow
        page={page}
        label={copy.howLate}
        value={typeof step.late === "string" ? step.late : "length"}
        shown={howLate(flow, step)}
        picks={lates}
      />
    </>
  );
}

export function MessageRows({ page, step }: { page: FlowPage; step: Message }) {
  const { flow } = page;
  const said = messageOf(flow, step);
  const written = said?.en ? said : null;
  return (
    <>
      {written === null && said !== undefined && (
        <div className={styles.said}>
          <div className={form.record}>
            <ReadRow item label={copy.words} value={<MessagePreview>{wordsOf(said)}</MessagePreview>} />
          </div>
        </div>
      )}
      {written !== null && <Spoken>{(language) => <MessageWords said={written} language={language} />}</Spoken>}
      <div className={form.record}>
        <TimeRows page={page} step={step} />
        <AfterRow page={page} id={step.id} />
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
        <StatusRow page={page} id={step.id} isOff={step.off === true} />
      </div>
    </>
  );
}

export function CallRows({ page, step }: { page: FlowPage; step: Call }) {
  return (
    <>
      <Spoken>
        {(language) => (
          <div className={form.record}>
            <ReadRow
              item
              label={copy.words}
              value={
                step.script[language] === "" ? (
                  <span className={styles.missing}>{copy.noHindiCall}</span>
                ) : (
                  <div lang={language}>
                    <ReadLines>{step.script[language]}</ReadLines>
                  </div>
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
        <AfterRow page={page} id={step.id} />
        <ReadRow label={copy.consent} value={copy.consents.contact} />
        <StatusRow page={page} id={step.id} isOff={step.off === true} />
      </div>
    </>
  );
}
