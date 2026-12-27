// What a test call came to: its score, what lost it points first, what it found out and what was said. On a kind's page
// as its latest, and in the drawer that rang it.

import { DescriptionList } from "@maneman/ui/DescriptionList";
import { classes } from "@maneman/ui/classes";
import form from "@maneman/ui/forms.module.css";
import { strong, typeLook } from "@maneman/ui/type";
import type { ReactNode } from "react";
import { callKinds } from "../content/call-kinds.ts";
import { calls } from "../content/calls.ts";
import { CallTurns } from "../lib/CallTurns.tsx";
import { foundWords } from "../lib/found-answer.ts";
import scored from "../lib/scored.module.css";
import { staffFirstName } from "../lib/who.ts";
import red from "./kind-changes.module.css";
import type { Tries } from "./kinds-api.ts";
import type { TryRead } from "./trying.ts";
import styles from "./tries.module.css";

const { page } = calls;
const small = typeLook("secondary", styles.quiet);

/** What was said on one: ours by the voice it was rung with, and whose phone it was. */
export function TryTurns({ tried: { turns, voice, staff } }: { readonly tried: TryRead }) {
  if (turns.length === 0) return <p className={small}>{page.noWords}</p>;
  const agent = voice === null ? page.assistant : callKinds.voices[voice];
  return <CallTurns turns={turns} agent={agent} person={staffFirstName(staff)} />;
}

/** The score its caller has on the words calls go by, to hold a new one against; null where the two are not compared. */
const scoreNow = ({ callers, alone }: Tries, { caller, words }: TryRead): number | null =>
  alone === null && words === "newest" ? (callers.find(({ id }) => id === caller)?.now?.score ?? null) : null;

const isBad = (answer: string): boolean => answer === "no" || answer === "partly";

export function TryResult(props: {
  readonly tries: Tries;
  readonly tried: TryRead;
  /** Whose phone it was, and when. */
  readonly under: string;
  /** The way to how every caller did. */
  readonly link?: ReactNode;
}) {
  const { tries, tried, under, link } = props;
  const { score, broken, found } = tried;
  const lines = tried.lines.toSorted((one, other) => Number(isBad(other.answer)) - Number(isBad(one.answer)));
  return (
    <>
      <p className={styles.total}>
        <span className={typeLook("figure")}>{score}</span>
        <span className={small}>{callKinds.test.of(scoreNow(tries, tried))}</span>
      </p>
      <p className={small}>{under}</p>
      {link}
      <ul className={classes(form.rules, styles.lines)}>
        {broken.map(({ rule, why }) => (
          <li key={rule} className={scored.row}>
            <span className={typeLook("body", classes(strong, red.worse))}>{page.rule(rule)}</span>
            {why !== null && <span className={typeLook("secondary", styles.why)}>{why}</span>}
          </li>
        ))}
        {lines.map(({ question, answer, why }) => (
          <li key={question} className={scored.row}>
            <span className={typeLook("body")}>{question}</span>
            <span className={typeLook("body", isBad(answer) ? classes(strong, red.worse) : undefined)}>
              {page.answers[answer]}
            </span>
            {isBad(answer) && why !== null && <span className={typeLook("secondary", styles.why)}>{why}</span>}
          </li>
        ))}
      </ul>
      {found.length > 0 && (
        <>
          <h3 className={typeLook("body", classes(strong, styles.part))}>{page.found}</h3>
          <DescriptionList
            layout="beside"
            items={found.map((each) => ({ term: each.name, details: foundWords(each) }))}
          />
        </>
      )}
      <h3 className={typeLook("body", classes(strong, styles.part))}>{page.said}</h3>
      <TryTurns tried={tried} />
    </>
  );
}
