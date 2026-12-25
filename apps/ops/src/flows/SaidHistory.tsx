// The words a step has had, newest first, in the language its drawer shows, laid out as the Words page's history is
// (../words/WordHistory.tsx). Only the ones before those going out now can be gone back to, asked once.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { RowButton } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { classes } from "@maneman/ui/classes";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { indiaDate, shortDate } from "@maneman/web-kit/dates";
import { useState } from "react";
import { said as copy } from "../content/said.ts";
import { staffName, whoWords } from "../lib/who.ts";
import history from "../lib/word-history.module.css";
import styles from "./said.module.css";
import type { Language, Past } from "./said.ts";

interface Props {
  /** Those going out now, then each before them. */
  readonly past: readonly Past[];
  readonly language: Language;
  /** What going back asks, over its yes and no. */
  readonly asks: string;
  readonly busy: boolean;
  /** Goes back to the second of them; null where it may not be. */
  readonly onBack: (() => void) | null;
}

export function SaidHistory({ past, language, asks, busy, onBack }: Props) {
  const [isAsked, setAsked] = useState(false);
  // Words never changed have no history to read.
  if (past.length < 2) return null;
  return (
    <section className={form.group}>
      <h3 className={typeLook("card", form.ruleTitle)}>{copy.history.title}</h3>
      <ol className={history.versions}>
        {past.map(({ approved, text, shared = [] }, at) => {
          const by =
            approved === null
              ? copy.history.inCode
              : copy.history.by(staffName(whoWords(approved.by)), shortDate(indiaDate(approved.at)));
          return (
            <li key={approved?.at ?? "code"} className={history.version}>
              <span className={classes(typeLook("secondary", history.when), styles.pastBy)}>{by}</span>
              <span className={history.said}>
                {text === null ? (
                  <span className={styles.missing}>{copy.notWritten}</span>
                ) : (
                  <span lang={language}>{text}</span>
                )}
                {shared.length > 0 && `\n\n${shared.join("\n")}`}
              </span>
              {at === 1 && onBack !== null && (
                <RowButton
                  icon={ACTION_ICONS.check}
                  beside
                  busy={busy}
                  aria-label={copy.history.useLabel(by)}
                  onClick={() => {
                    setAsked(true);
                  }}
                >
                  {copy.history.use}
                </RowButton>
              )}
            </li>
          );
        })}
      </ol>
      {isAsked && onBack !== null && (
        <ConfirmSheet
          title={copy.history.asks}
          body={asks}
          yes={copy.history.yes}
          no={copy.history.no}
          onYes={() => {
            setAsked(false);
            onBack();
          }}
          onNo={() => {
            setAsked(false);
          }}
        />
      )}
    </section>
  );
}
