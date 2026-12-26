// The one approval of a step's new words, in both languages at once, each over the words going out now; or of every step
// of a flow that has new ones, by WhatsApp and by phone alike.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Icon } from "@maneman/ui/Icon";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Notice } from "@maneman/ui/Notice";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { flowPage } from "../content/flows.ts";
import { said as copy } from "../content/said.ts";
import { isFirst, lacksOne, LANGUAGES, type Language, type StepSaid, type Version, type Which } from "./said.ts";
import { Spoken } from "./SaidTop.tsx";
import { Told } from "../lib/Told.tsx";
import styles from "./said.module.css";

interface ToApprove {
  readonly id: string;
  readonly name: string;
  readonly said: StepSaid;
}

interface Props {
  /** The step, or the flow where several are approved together. */
  readonly name: string;
  readonly steps: readonly ToApprove[];
  /** Said where the words changed since the drawer opened: they stand in it as they are now, to be read again. */
  readonly moved: string | null;
  readonly busy: boolean;
  readonly refusal: string | null;
  readonly onApprove: () => void;
  readonly onClose: () => void;
}

function InLanguage({ said, language }: { said: StepSaid; language: Language }) {
  const text = said.next?.[language] ?? null;
  const before = said.now[language];
  const isChanged = said.changed[language];
  if (text === null) return <p className={styles.none}>{copy.notWritten}</p>;
  // A row that changed reads under each version, as its words do; the rest once, beneath both.
  const isBeside = isChanged && before !== null;
  const rows = (version: Version, which?: Which) => {
    const read = said.rows?.(language, version, false, which) ?? null;
    return read !== null && <div className={form.record}>{read}</div>;
  };
  return (
    <>
      <div className={styles.version}>
        {!isFirst(said) && <span className={styles.tag}>{isChanged ? copy.versions.new : copy.approve.unchanged}</span>}
        <Spoken said={said} text={text} language={language} />
      </div>
      {isBeside && rows("new", "changed")}
      {isBeside && (
        <div className={styles.version}>
          <span className={styles.tag}>{copy.versions.now}</span>
          <Spoken said={said} text={before} language={language} old />
        </div>
      )}
      {isBeside && rows("now", "changed")}
      {rows("new", isBeside ? "same" : undefined)}
    </>
  );
}

/** Both languages, each under its heading: one level down where the step's own name heads them. */
const InBoth = ({ said, isNamed }: { said: StepSaid; isNamed: boolean }) =>
  LANGUAGES.map(([language, title]) => {
    const Heading = isNamed ? "h4" : "h3";
    return (
      <section key={language} className={form.group}>
        <Heading className={typeLook("card", form.ruleTitle)}>{title}</Heading>
        <InLanguage said={said} language={language} />
      </section>
    );
  });

function StepName({ name, said }: { name: string; said: StepSaid }) {
  const isRead = said.look === "read";
  const kind = isRead ? flowPage.kinds.message : flowPage.kinds.call;
  return (
    <h3 className={styles.stepName}>
      <Icon d={isRead ? ACTION_ICONS.send : ACTION_ICONS.phoneOutgoing} size="sm" />
      <span>{name}</span>
      {/* A step with no name of its own is called by its kind already. */}
      {name !== kind && <span className={styles.tag}>{kind}</span>}
    </h3>
  );
}

export function Approval({ name, steps, moved, busy, refusal, onApprove, onClose }: Props) {
  const isMissing = steps.some(({ said }) => lacksOne(said));
  const foot = (
    <>
      {!isMissing && (
        <Button variant="primary" size="small" busy={busy} onClick={onApprove}>
          {steps.length === 1 ? copy.approve.both : copy.approve.all}
        </Button>
      )}
      <CancelButton size="small" disabled={busy} onClick={onClose} />
      {refusal !== null && <InlineMessage tone="error">{refusal}</InlineMessage>}
    </>
  );
  return (
    <FormDrawer title={copy.approve.title} sub={name} busy={busy} foot={foot} onClose={onClose}>
      {moved !== null && <Told tone="bad" words={moved} />}
      {isMissing && (
        <div className={styles.note}>
          <Notice tone="warning">{copy.approve.missing}</Notice>
        </div>
      )}
      {steps.map(({ id, name: step, said }) => (
        <div key={id} className={styles.step}>
          {steps.length > 1 && <StepName name={step} said={said} />}
          <InBoth said={said} isNamed={steps.length > 1} />
          {said.shared?.(steps.length > 1)}
        </div>
      ))}
    </FormDrawer>
  );
}
