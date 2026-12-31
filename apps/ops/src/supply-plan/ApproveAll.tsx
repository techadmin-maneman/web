// Every line for one place, or from one supplier, approved at the quantity proposed, once asked (./LineGroup.tsx): sent
// one by one, and stopped at the first refused, the question then asking of those left.

import { errorText } from "@maneman/web-kit/refusal";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { useHeldReads } from "@maneman/ui/useLoad";
import { useState } from "react";
import { supplyPlan as copy } from "../content/supply-plan.ts";
import { heardOfAct } from "../lib/may-be-in.ts";
import { costOfAll, type Line, type Plan } from "./plan-line.ts";
import { supplyPlanApi } from "./supply-plan-api.ts";

/** The lines asked of, as they were when asked. */
export interface Group {
  readonly where: string;
  readonly lines: readonly Line[];
}

interface Approved {
  /** The plan as the last line approved left it; null where the first was refused. */
  readonly plan: Plan | null;
  /** What stopped it, and the lines still to approve. */
  readonly refused: { readonly why: string; readonly left: readonly Line[] } | null;
}

async function approvedEach(lines: readonly Line[]): Promise<Approved> {
  let plan: Plan | null = null;
  for (const [at, line] of lines.entries()) {
    const answer = heardOfAct(await supplyPlanApi.approveLine(line.id, line.proposed));
    if (!answer.ok) return { plan, refused: { why: errorText(copy.errors, answer), left: lines.slice(at) } };
    plan = answer.body;
  }
  return { plan, refused: null };
}

/** Holds the page's reads until the last line is answered, so it is not read with only some of them approved. */
function useApproveEach() {
  const holding = useHeldReads();
  return async (lines: readonly Line[]): Promise<Approved> => {
    let approved: Approved = { plan: null, refused: null };
    await holding(async () => {
      approved = await approvedEach(lines);
    });
    return approved;
  };
}

export function ApproveAll(props: {
  readonly group: Group;
  /** The plan with some of them approved, where one was refused. */
  readonly onSome: (plan: Plan) => void;
  readonly onAll: (plan: Plan, said: string) => void;
  readonly onNo: () => void;
}) {
  const { where, lines } = props.group;
  const [left, setLeft] = useState(lines);
  const approveEach = useApproveEach();
  const send = async () => {
    const { plan, refused } = await approveEach(left);
    if (refused === null) {
      if (plan !== null) props.onAll(plan, copy.group.approved(lines.length));
      return null;
    }
    setLeft(refused.left);
    if (plan !== null) props.onSome(plan);
    return refused.why;
  };
  return (
    <ConfirmSheet
      act="supply-plan.approve"
      title={copy.group.check(left.length, where)}
      yes={left.length === 1 ? copy.approve : copy.group.approveAll(left.length)}
      body={costOfAll(left)}
      onYes={send}
      onNo={props.onNo}
    />
  );
}
