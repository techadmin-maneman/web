// Every wording a line has had, newest first (docs/decisions/0126-the-words-page.md), and the code's own: each can be
// used again, which opens the line's box with it, to read before it is kept.

import { VERBS } from "@maneman/brand/action-icons";
import { whoWords } from "../lib/who.ts";
import { RowButton } from "@maneman/ui/Button";
import { EmptyState } from "@maneman/ui/EmptyState";
import { useLoad } from "@maneman/ui/useLoad";
import { indiaDate } from "@maneman/web-kit/dates";
import { useCallback, useContext } from "react";
import { type Word } from "../api.ts";
import { words as copy } from "../content/words.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { plainDay } from "@maneman/web-kit/plain-date";
import { placeOf } from "./WordForm.tsx";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { DrawerChanged } from "@maneman/ui/hold-open";
import styles from "../lib/word-history.module.css";
import { wordsApi } from "./words-api.ts";

const versions = copy.versions;

function UseButton({ label, onUse }: { label: string; onUse: () => void }) {
  const changed = useContext(DrawerChanged);
  return (
    <RowButton
      icon={VERBS.restore}
      beside
      aria-label={label}
      onClick={() => {
        changed();
        onUse();
      }}
    >
      {versions.use}
    </RowButton>
  );
}

export function WordHistory(props: {
  readonly word: Word;
  readonly mayChange: boolean;
  readonly onUse: (text: string) => void;
}) {
  const { word } = props;
  const load = useCallback(() => wordsApi.wordHistory(word.key), [word.key]);
  const [loaded, retry] = useLoad(load);
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const kept = loaded.value.versions;
  return (
    <section className={form.group} aria-label={versions.title(placeOf(word))}>
      <h3 className={typeLook("card", form.ruleTitle)}>{versions.title(placeOf(word))}</h3>
      {kept.length === 0 && <EmptyState look="panel" line={versions.none} />}
      <ol className={styles.versions}>
        {kept.map((version) => {
          const day = plainDay(indiaDate(version.set_at));
          const text = version.text ?? word.text;
          return (
            <li key={version.id} className={styles.version}>
              <span className={typeLook("secondary", styles.when)}>{versions.by(whoWords(version.set_by), day)}</span>
              <span className={styles.said}>{version.text ?? versions.inCode}</span>
              {props.mayChange && text !== word.now && (
                <UseButton
                  label={versions.useLabel(day)}
                  onUse={() => {
                    props.onUse(text);
                  }}
                />
              )}
            </li>
          );
        })}
        {word.changed !== null && kept.every((version) => version.text !== null) && (
          <li className={styles.version}>
            <span className={typeLook("secondary", styles.when)}>{versions.inCode}</span>
            <span className={styles.said}>{word.text}</span>
            {props.mayChange && (
              <UseButton
                label={copy.form.toCode}
                onUse={() => {
                  props.onUse(word.text);
                }}
              />
            )}
          </li>
        )}
      </ol>
    </section>
  );
}
