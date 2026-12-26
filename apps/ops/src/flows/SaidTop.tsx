// A step's words at the top of its drawer (./StepDrawer.tsx), by WhatsApp or by phone: the new ones and those going out
// now, in English or Hindi, changed where they read.

import { Badge } from "@maneman/ui/Badge";
import { Button } from "@maneman/ui/Button";
import { EditableRow } from "@maneman/ui/EditableRow";
import { TextArea, type FieldControl } from "@maneman/ui/Field";
import { MessagePreview } from "@maneman/ui/MessagePreview";
import { Notice } from "@maneman/ui/Notice";
import { ReadLines, ReadRow } from "@maneman/ui/RecordRows";
import { Segmented } from "@maneman/ui/Segmented";
import { classes } from "@maneman/ui/classes";
import form from "@maneman/ui/forms.module.css";
import { charactersLeft } from "@maneman/ui/words";
import { Held } from "@maneman/ui/hold-open";
import { useContext, useRef, useState } from "react";
import { EDITING } from "../content/common.ts";
import { said as copy } from "../content/said.ts";
import { staffName, whoWords } from "../lib/who.ts";
import {
  detailsRefusal,
  isFirst,
  keptFrom,
  lacking,
  LANGUAGES,
  readAs,
  typedFrom,
  writtenOver,
  type Language,
  type StepSaid,
  type Version,
} from "./said.ts";
import { TypedIn, useTyped, useTypedIn } from "../lib/Unsaved.tsx";
import styles from "./said.module.css";

const VERSIONS = [
  ["new", copy.versions.new],
  ["now", copy.versions.now],
] as const;

/** The words as their reader gets them: the bubble of a chat, or the lines of a call. */
export function Spoken(props: {
  readonly said: Pick<StepSaid, "look" | "details">;
  readonly text: string;
  readonly language: Language;
  /** The words before, beside the new ones. */
  readonly old?: boolean;
}) {
  const { said, text, language, old = false } = props;
  const words = readAs(text, said.details, language);
  const look = said.look === "read" && styles.read;
  return (
    <div lang={language} className={classes(styles.spoken, look, old && styles.old)}>
      {said.look === "read" ? <MessagePreview>{words}</MessagePreview> : <ReadLines>{words}</ReadLines>}
    </div>
  );
}

/** The box the words are changed in: what is taken out by mistake is put back by its button, where the cursor stood. */
export function WordsBox(props: {
  readonly control: FieldControl;
  readonly said: Pick<StepSaid, "look" | "details" | "longest">;
  /** The words these answer to, whose details its buttons put back; null for new ones, which may say any of them. */
  readonly over: string | null;
  readonly language: Language;
  readonly typed: string;
  readonly type: (typed: string) => void;
}) {
  const { control, said, over, language, typed, type } = props;
  const box = useRef<HTMLTextAreaElement>(null);
  useTyped(language, typed, control.id);
  const kept = keptFrom(typed, said.details);
  const left = said.longest - kept.length;
  const missing = over === null ? said.details : lacking(kept, over, said.details);
  const put = (name: string) => () => {
    const at = box.current?.selectionStart ?? typed.length;
    const words = `{${name}}`;
    type(`${typed.slice(0, at)}${words}${typed.slice(at)}`);
    // Once the box holds it, the cursor stands after it.
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(at + words.length, at + words.length);
    });
  };
  return (
    <span className={styles.box}>
      <TextArea
        {...control}
        ref={box}
        lang={language}
        rows={said.look === "read" ? 6 : 11}
        value={typed}
        onChange={(event) => {
          type(event.target.value);
        }}
      />
      <span className={styles.under}>
        {missing.length > 0 && (
          <span className={styles.adds}>
            {missing.map(({ mark, name }) => (
              <Button key={mark} variant="secondary" size="small" onClick={put(name)}>
                {copy.add(name)}
              </Button>
            ))}
          </span>
        )}
        <span className={classes(styles.left, left < 0 && styles.over)}>{charactersLeft(left)}</span>
      </span>
    </span>
  );
}

/** The words in one language, those going out while there are new ones, or those that may be changed. */
function InLanguage({ said, language, isOld }: { said: StepSaid; language: Language; isOld: boolean }) {
  const { keep, next, now } = said;
  const text = (isOld ? now : (next ?? now))[language];
  // The words going out are changed only where there are no new ones, which the first change begins.
  const mayChange = keep !== null && !isOld;
  return (
    <>
      <EditableRow<string>
        item
        label={copy.words}
        words={EDITING}
        mayChange={mayChange}
        value={
          text === null ? (
            <span className={styles.missing}>{language === "hi" ? said.noHindi : copy.notWritten}</span>
          ) : (
            <Spoken said={said} text={text} language={language} />
          )
        }
        start={() => typedFrom(text ?? "", said.details)}
        save={async (typed) => {
          if (keep === null) return copy.errors.not_changeable;
          const kept = keptFrom(typed, said.details);
          // An empty box is the server's to answer: it takes out a Hindi nobody has had yet.
          const why = kept.trim() === "" ? null : detailsRefusal(kept, writtenOver(said, language), said.details);
          return why ?? (await keep(language, kept));
        }}
      >
        {(control, typed, type) => (
          <WordsBox
            control={control}
            said={said}
            over={writtenOver(said, language)}
            language={language}
            typed={typed}
            type={type}
          />
        )}
      </EditableRow>
      {text !== null && said.rows?.(language, isOld || next === null ? "now" : "new", mayChange)}
    </>
  );
}

interface Props {
  readonly said: StepSaid;
  readonly onLanguage?: (language: Language) => void;
  /** Told as the other version is chosen, for the rows beneath that change with it. */
  readonly onVersion?: (version: Version) => void;
}

export function SaidTop({ said, onLanguage, onVersion }: Props) {
  const [asked, setAsked] = useState<Version>("new");
  const [language, setLanguage] = useState<Language>(said.opensOn ?? "en");
  const [typedIn, tell] = useTypedIn();
  // A save on its way is answered in the row it was made in.
  const isHeld = useContext(Held);
  const { next, note } = said;
  const isOld = asked === "now" && next !== null;
  return (
    <div className={styles.said}>
      {note !== null && <Notice tone={note.tone}>{note.words}</Notice>}
      {next !== null && !isFirst(said) && (
        <Segmented
          label={copy.version}
          options={VERSIONS}
          value={asked}
          disabled={isHeld}
          onChange={(chosen) => {
            setAsked(chosen);
            onVersion?.(chosen);
          }}
        />
      )}
      <Segmented
        label={copy.language}
        options={LANGUAGES}
        value={language}
        disabled={isHeld}
        onChange={(chosen) => {
          setLanguage(chosen);
          onLanguage?.(chosen);
        }}
      />
      {isOld && (
        <div key={`old ${language}`} className={form.record}>
          <InLanguage said={said} language={language} isOld />
        </div>
      )}
      <TypedIn value={tell}>
        {LANGUAGES.map(([each]) => {
          // One with something typed in it stays as it is, out of sight, while the other or the old words are read.
          const isShown = !isOld && each === language;
          return (
            (isShown || typedIn.has(each)) && (
              <div key={each} className={form.record} hidden={!isShown}>
                <InLanguage said={said} language={each} isOld={false} />
              </div>
            )
          );
        })}
      </TypedIn>
    </div>
  );
}

/** Who approved the words, by their e-mail, and when. */
export function ApprovedRow({ approved }: { approved: { readonly by: string; readonly at: string } | null }) {
  const by = approved === null ? null : copy.by(staffName(whoWords(approved.by)), approved.at);
  return <ReadRow label={copy.approvedBy} value={by ?? <Badge tone="attention">{copy.notApproved}</Badge>} />;
}
