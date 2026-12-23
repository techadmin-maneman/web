// The one approval of a step's new words, in both languages at once, each over the words going out now; or of every step
// of a flow that has new ones, by WhatsApp and by phone alike.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Icon } from "@maneman/ui/Icon";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Notice } from "@maneman/ui/Notice";
import form from "@maneman/ui/forms.module.css";
import { flowPage } from "../content/flows.ts";
import { said as copy } from "../content/said.ts";
import { isFirst, lacksOne, LANGUAGES, type Language, type StepSaid } from "./said.ts";
import { Spoken } from "./SaidTop.tsx";
import styles from "./said.module.css";

export interface ToApprove {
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
  return (
    <>
      <div className={styles.version}>
        {!isFirst(said) && <span className={styles.tag}>{isChanged ? copy.versions.new : copy.approve.unchanged}</span>}
        <Spoken said={said} text={text} language={language} />
      </div>
      {isChanged && before !== null && (
        <div className={styles.version}>
          <span className={styles.tag}>{copy.versions.now}</span>
          <Spoken said={said} text={before} language={language} old />
        </div>
      )}
      {said.rows !== undefined && <div className={form.record}>{said.rows(language, "new", false)}</div>}
    </>
  );
}

const InBoth = ({ said }: { said: StepSaid }) =>
  LANGUAGES.map(([language, title]) => (
    <section key={language} className={form.group}>
      <h3 className={form.ruleTitle}>{title}</h3>
      <InLanguage said={said} language={language} />
    </section>
  ));

function StepName({ name, said }: { name: string; said: StepSaid }) {
  const isRead = said.look === "read";
  return (
    <p className={styles.stepName}>
      <Icon d={isRead ? ACTION_ICONS.send : ACTION_ICONS.phoneOutgoing} size="sm" />
      <span>{name}</span>
      <span className={styles.tag}>{isRead ? flowPage.kinds.message : flowPage.kinds.call}</span>
    </p>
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
      <CancelButton disabled={busy} onClick={onClose} />
      {refusal !== null && <InlineMessage tone="error">{refusal}</InlineMessage>}
    </>
  );
  return (
    <FormDrawer title={copy.approve.title} sub={name} busy={busy} foot={foot} onClose={onClose}>
      {moved !== null && (
        <div className={styles.note}>
          <Notice tone="bad">
            <span role="alert">{moved}</span>
          </Notice>
        </div>
      )}
      {isMissing && (
        <div className={styles.note}>
          <Notice tone="warning">{copy.approve.missing}</Notice>
        </div>
      )}
      {steps.map(({ id, name: step, said }) => (
        <div key={id} className={styles.step}>
          {steps.length > 1 && <StepName name={step} said={said} />}
          <InBoth said={said} />
          {said.shared}
        </div>
      ))}
    </FormDrawer>
  );
}
