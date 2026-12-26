// What a flow's draft changes and what is checked of it, read before it goes live, from its page's head
// (./FlowActions.tsx): of one never published, what it is; and of each other flow that starts then too, whether it
// stays on.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { KindsWay } from "./CallKind.tsx";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Icon } from "@maneman/ui/Icon";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Notice } from "@maneman/ui/Notice";
import { ReadRow } from "@maneman/ui/RecordRows";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { useRef, useState } from "react";
import { drawers, editing } from "../content/flow-drawers.ts";
import { firstPublish } from "../content/flow-making.ts";
import { said } from "../content/said.ts";
import { useAccess } from "../lib/access.ts";
import { staffName, whoWords } from "../lib/who.ts";
import { ApproveAll } from "./ApproveAll.tsx";
import type { Flow, FlowView } from "./flow-view.ts";
import { changesSaid, checksOf, stepsToApprove, type Check } from "./publish-words.ts";
import styles from "./publish-drawer.module.css";
import { useSharing, type Others } from "./SharedStarts.tsx";
import { onlyWords } from "./starts.ts";
import { flowReaches, startsWords } from "./step-words.ts";

const { publish: copy } = editing;

interface Props {
  readonly state: NonNullable<Flow["draft_state"]>;
  /** Null for a flow never published. */
  readonly live: FlowView | null;
  readonly draft: FlowView;
  /** Whether someone changed the flow since the drawer opened: what stands in it is then as it is now. */
  readonly isMoved: boolean;
  readonly busy: boolean;
  readonly refusal: string | null;
  readonly reread: () => Promise<void>;
  /** Answers whether it was published. */
  readonly onPublish: (others: Others, goingOff: readonly string[]) => Promise<boolean>;
  readonly onClose: () => void;
}

/** Who changed the flow first and when, where the activity log tells; of one never published, only that someone did. */
function Moved({ state: { edited_by: who, edited_at: at }, live }: Pick<Props, "state" | "live">) {
  const words = who === null || at === null ? copy.moved : copy.movedBy(staffName(whoWords(who)), at);
  return (
    <Notice tone="warning">
      <span role="alert">{live === null ? copy.gone : words}</span>
    </Notice>
  );
}

function Changes({ state, live, draft }: Pick<Props, "state" | "draft"> & { readonly live: FlowView }) {
  return (
    <section className={form.group}>
      <h3 className={typeLook("card", form.ruleTitle)}>{copy.changes}</h3>
      <ul className={styles.changes}>
        {changesSaid(live, draft, state.changes).map((words, at) => (
          <li key={`${String(at)} ${words}`}>{words}</li>
        ))}
      </ul>
    </section>
  );
}

/** A flow never published, in place of its changes. */
function TheFlow({ draft }: Pick<Props, "draft">) {
  const { id, campaign_links: links } = draft;
  const { starts, only_for: only, steps } = draft.definition;
  return (
    <section className={form.group}>
      <h3 className={typeLook("card", form.ruleTitle)}>{firstPublish.flow}</h3>
      <div className={styles.rows}>
        <ReadRow label={drawers.titles.start} value={startsWords({ id, starts: starts.map(({ event }) => event) })} />
        <ReadRow label={drawers.onlyFor} value={onlyWords(only, links)} />
        <ReadRow label={firstPublish.reaches} value={flowReaches(steps)} />
        <ReadRow label={firstPublish.startsFor} value={firstPublish.fromNow} />
      </div>
    </section>
  );
}

function Checks({ checks }: { checks: readonly Check[] }) {
  return (
    <section className={form.group}>
      <h3 className={typeLook("card", form.ruleTitle)}>{copy.checks}</h3>
      <ul className={styles.checks}>
        {checks.map(({ isMet, words, leads }) => (
          <li key={words} className={styles.check}>
            <span className={isMet ? styles.met : styles.unmet}>
              <Icon d={isMet ? ACTION_ICONS.circleCheck : ACTION_ICONS.circleX} size="sm" />
            </span>
            <span>
              {words} {leads === true && <KindsWay />}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PublishDrawer(props: Props) {
  const { state, live, draft, isMoved, busy, refusal, reread, onPublish, onClose } = props;
  const mayApprove = useAccess().mayCall("POST /api/message-words/{message}/approve");
  const [isApproving, setApproving] = useState(false);
  const approver = useRef<HTMLButtonElement>(null);
  const sharing = useSharing({
    flow: draft,
    was: live?.definition ?? null,
    now: draft.definition,
    goesOn: live === null || draft.on,
    busy,
  });
  const toApprove = mayApprove ? stepsToApprove(draft, state.faults) : [];
  if (isApproving) {
    return (
      <ApproveAll
        flow={draft}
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
  const publish = async () => {
    const others = sharing.choose();
    if (others !== null && !(await onPublish(others, sharing.goingOff))) await sharing.reread();
  };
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
        <Button
          variant="primary"
          size="small"
          busy={busy}
          disabled={!sharing.isRead}
          icon={ACTION_ICONS.rocket}
          onClick={() => void publish()}
        >
          {copy.yes}
        </Button>
      )}
      <CancelButton size="small" disabled={busy} onClick={onClose} />
      {refusal !== null && <InlineMessage tone="error">{refusal}</InlineMessage>}
    </>
  );
  return (
    <FormDrawer title={copy.button} sub={draft.name} busy={busy} foot={foot} onClose={onClose}>
      {isMoved && <Moved state={state} live={live} />}
      {live === null ? <TheFlow draft={draft} /> : <Changes state={state} live={live} draft={draft} />}
      {sharing.section}
      <Checks checks={checks} />
      {live !== null && isReady && inIt > 0 && (
        <section className={form.group}>
          <ReadRow label={drawers.inItNow} value={copy.finish(inIt)} />
        </section>
      )}
    </FormDrawer>
  );
}
