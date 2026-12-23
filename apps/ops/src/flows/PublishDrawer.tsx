// What a flow's draft changes and what is checked of it, read before it goes live, from its page's head
// (./FlowActions.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Icon } from "@maneman/ui/Icon";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Notice } from "@maneman/ui/Notice";
import { ReadRow } from "@maneman/ui/RecordRows";
import form from "@maneman/ui/forms.module.css";
import { drawers, editing } from "../content/flow-drawers.ts";
import { staffName, whoWords } from "../lib/who.ts";
import type { Flow, FlowView } from "./flow-view.ts";
import { changesSaid, checksOf } from "./publish-words.ts";
import styles from "./publish-drawer.module.css";

const { publish: copy } = editing;

interface Props {
  readonly state: NonNullable<Flow["draft_state"]>;
  readonly live: FlowView;
  readonly draft: FlowView;
  /** Whether someone changed the flow since the drawer opened: what stands in it is then as it is now. */
  readonly isMoved: boolean;
  readonly busy: boolean;
  readonly refusal: string | null;
  readonly onPublish: () => void;
  readonly onClose: () => void;
}

/** Who changed the flow first and when, where the activity log tells. */
const movedWords = ({ edited_by: who, edited_at: at }: Props["state"]): string =>
  who === null || at === null ? copy.moved : copy.movedBy(staffName(whoWords(who)), at);

export function PublishDrawer({ state, live, draft, isMoved, busy, refusal, onPublish, onClose }: Props) {
  const checks = checksOf(draft, state.faults);
  const isReady = checks.every(({ isMet }) => isMet);
  const inIt = draft.in_it ?? 0;
  const changes = changesSaid(live, draft, state.changes);
  const foot = (
    <>
      {isReady && (
        <Button variant="primary" size="small" busy={busy} onClick={onPublish}>
          {copy.yes}
        </Button>
      )}
      <CancelButton disabled={busy} onClick={onClose} />
      {refusal !== null && <InlineMessage tone="error">{refusal}</InlineMessage>}
    </>
  );
  return (
    <FormDrawer title={copy.button} sub={draft.name} busy={busy} foot={foot} onClose={onClose}>
      {isMoved && (
        <Notice tone="warning">
          <span role="alert">{movedWords(state)}</span>
        </Notice>
      )}
      <section className={form.group}>
        <h3 className={form.ruleTitle}>{copy.changes}</h3>
        <ul className={styles.changes}>
          {changes.map((words, at) => (
            <li key={`${String(at)} ${words}`}>{words}</li>
          ))}
        </ul>
      </section>
      <section className={form.group}>
        <h3 className={form.ruleTitle}>{copy.checks}</h3>
        <ul className={styles.checks}>
          {checks.map(({ isMet, words }) => (
            <li key={words} className={styles.check}>
              <span className={isMet ? styles.met : styles.unmet}>
                <Icon d={isMet ? ACTION_ICONS.circleCheck : ACTION_ICONS.circleX} size="sm" />
              </span>
              <span>{words}</span>
            </li>
          ))}
        </ul>
      </section>
      {isReady && inIt > 0 && (
        <section className={form.group}>
          <ReadRow label={drawers.inItNow} value={copy.finish(inIt)} />
        </section>
      )}
    </FormDrawer>
  );
}
