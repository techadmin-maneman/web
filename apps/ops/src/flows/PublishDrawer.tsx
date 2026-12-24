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
import { useRef, useState } from "react";
import { drawers, editing } from "../content/flow-drawers.ts";
import { said } from "../content/said.ts";
import { useAccess } from "../lib/access.ts";
import { staffName, whoWords } from "../lib/who.ts";
import { ApproveAll } from "./ApproveAll.tsx";
import type { Flow, FlowView } from "./flow-view.ts";
import { changesSaid, checksOf, stepsToApprove } from "./publish-words.ts";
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
  readonly reread: () => Promise<void>;
  readonly onPublish: () => void;
  readonly onClose: () => void;
}

/** Who changed the flow first and when, where the activity log tells. */
function Moved({ state: { edited_by: who, edited_at: at } }: Pick<Props, "state">) {
  return (
    <Notice tone="warning">
      <span role="alert">{who === null || at === null ? copy.moved : copy.movedBy(staffName(whoWords(who)), at)}</span>
    </Notice>
  );
}

export function PublishDrawer(props: Props) {
  const { state, live, draft, isMoved, busy, refusal, reread, onPublish, onClose } = props;
  const mayApprove = useAccess().mayCall("POST /api/message-words/{message}/approve");
  const [isApproving, setApproving] = useState(false);
  const approver = useRef<HTMLButtonElement>(null);
  const toApprove = mayApprove ? stepsToApprove(draft, state.faults) : [];
  if (isApproving) {
    return (
      <ApproveAll
        name={draft.name}
        steps={toApprove}
        reread={reread}
        onClose={() => {
          setApproving(false);
          requestAnimationFrame(() => approver.current?.focus({ preventScroll: true }));
        }}
      />
    );
  }
  const checks = checksOf(draft, state.faults);
  const isReady = checks.every(({ isMet }) => isMet);
  const inIt = draft.in_it ?? 0;
  const changes = changesSaid(live, draft, state.changes);
  const foot = (
    <>
      {toApprove.length > 0 && (
        <Button
          ref={approver}
          variant="primary"
          size="small"
          disabled={busy}
          onClick={() => {
            setApproving(true);
          }}
        >
          {said.approve.title}
        </Button>
      )}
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
      {isMoved && <Moved state={state} />}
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
