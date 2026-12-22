// A run of the supply plan's lines that go to one place or are bought from one supplier (./Lines.tsx): its head names
// where, how many and what orders cost, and approves every line at the quantity proposed, once asked. A body of the
// table on a desk; on a phone, a head over its list.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { Button } from "@maneman/ui/Button";
import { CheckPanel } from "@maneman/ui/CheckPanel";
import { classes } from "@maneman/ui/classes";
import { ListRows } from "@maneman/ui/ListRow";
import { Refusal } from "@maneman/ui/Refusal";
import { useAskFocus } from "@maneman/ui/useAskFocus";
import { useHeldReads } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useState, type ReactNode } from "react";
import form from "@maneman/ui/forms.module.css";
import { supplyPlan as copy } from "../content/supply-plan.ts";
import { useAccess } from "../lib/access.ts";
import { costOfAll, type Line, type Plan } from "./plan-line.ts";
import styles from "./supply-plan.module.css";
import { supplyPlanApi } from "./supply-plan-api.ts";

interface Approved {
  /** The plan as the last line approved left it; null where the first was refused. */
  readonly plan: Plan | null;
  readonly failure: Failure | null;
}

/** Each line approved in turn, stopping at the first refused. */
async function approvedAll(lines: readonly Line[]): Promise<Approved> {
  let plan: Plan | null = null;
  for (const line of lines) {
    const answer = await supplyPlanApi.approveLine(line.id, line.proposed);
    if (!answer.ok) return { plan, failure: { code: answer.code, fields: answer.fields } };
    plan = answer.body;
  }
  return { plan, failure: null };
}

type OnPlan = (plan: Plan, said: string | null) => void;

/** A run approved once asked: whether it is asked, being sent, and what stopped it. */
function useApproveAll(lines: readonly Line[], onPlan: OnPlan) {
  const [asking, setAsking] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  // Held until the last line is answered, so the page is not read again with only some of them approved.
  const holding = useHeldReads();
  const send = () =>
    void once(() =>
      holding(async () => {
        const approved = await approvedAll(lines);
        setAsking(false);
        setFailure(approved.failure);
        if (approved.plan !== null) {
          onPlan(approved.plan, approved.failure === null ? copy.group.approved(lines.length) : null);
        }
      }),
    );
  const ask = (asked: boolean) => {
    if (asked) setFailure(null);
    setAsking(asked);
  };
  return { asking, failure, busy, send, ask };
}

export function LineGroup(props: {
  readonly where: string;
  readonly lines: readonly Line[];
  /** The table's columns, which its head runs across; null on a phone. */
  readonly columns: number | null;
  /** The plan with its lines approved, and what to say once all of them are. */
  readonly onPlan: OnPlan;
  readonly children: ReactNode;
}) {
  const { where, lines, columns } = props;
  const { asking, failure, busy, send, ask } = useApproveAll(lines, props.onPlan);
  const { opener } = useAskFocus(asking);
  const mayApprove = useAccess().mayCall("POST /api/supply-plan/lines/{id}/approve");
  const together = mayApprove && lines.length > 1;
  const head = (
    <div className={classes(styles.groupLine, columns === null && styles.phoneGroup)}>
      <span className={classes(styles.groupTitle, together && styles.besideButton)}>
        {copy.group.title(where, lines.length, costOfAll(lines))}
      </span>
      {together && !asking && (
        <Button
          ref={opener}
          icon={ACTION_ICONS.circleCheck}
          variant="outline"
          size="small"
          narrow
          onClick={() => {
            ask(true);
          }}
        >
          {copy.group.approveAll(lines.length)}
        </Button>
      )}
    </div>
  );
  const check = asking && (
    <CheckPanel
      question={copy.group.check(lines.length, where)}
      busy={busy}
      onSend={send}
      onBack={() => {
        ask(false);
      }}
    />
  );
  const refused = failure !== null && <Refusal className={form.error} said={errorText(copy.errors, failure)} />;
  if (columns === null) {
    return (
      <>
        {head}
        {check}
        {refused && <div className={styles.phoneRefusal}>{refused}</div>}
        <ListRows label={where} inPanel>
          {props.children}
        </ListRows>
      </>
    );
  }
  return (
    <tbody>
      <tr className={styles.groupHead}>
        <th scope="colgroup" colSpan={columns}>
          {head}
        </th>
      </tr>
      {(asking || failure !== null) && (
        <tr>
          <td colSpan={columns}>
            {check}
            {refused}
          </td>
        </tr>
      )}
      {props.children}
    </tbody>
  );
}
