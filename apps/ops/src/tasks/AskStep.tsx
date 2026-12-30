// Growth's answer to a call that waits for a yes, Call or Don't call, on its task's row and in its drawer
// (docs/decisions/0446-who-may-be-called.md). The buttons (./AskDecision.tsx) load with the first such task shown, so
// Today's first load leaves them out.

import { lazyScreen } from "@maneman/ui/lazyScreen";
import type { Success } from "@maneman/web-kit/api";
import { Suspense, useState, type ReactNode } from "react";
import type { Task } from "../api.ts";
import type { paths } from "../api-schema.ts";
import { useAccess } from "../lib/access.ts";
import { useCity } from "../lib/city.ts";
import shared from "./tasks.module.css";

const AskDecision = lazyScreen(() => import("./AskDecision.tsx").then((module) => module.AskDecision));
const LateLine = lazyScreen(() => import("./AskDecision.tsx").then((module) => module.LateLine));

/** How an ask stands once somebody has answered it. */
export type AskStands = Success<paths["/api/call-asks/{id}/decision"]["post"]>;

export interface Asked {
  /** Why there was nothing left to decide as they pressed; null while there is. */
  readonly stands: AskStands | null;
  readonly onStands: (stands: AskStands) => void;
}

interface Kept<Row> {
  readonly row: Row;
  readonly at: number;
  readonly stands: AskStands;
}

/**
 * The rows somebody pressed too late, each kept where it was with why until they leave the page: the board is read
 * again after any press, and no longer has them.
 */
export function useAsked<Row extends { readonly task: Task }>(read: readonly Row[]) {
  const { city } = useCity();
  const [late, setLate] = useState<{ city: string | null; rows: readonly Kept<Row>[] }>({ city, rows: [] });
  const kept = late.city === city ? late.rows : [];
  const isKept = (row: Row) => kept.some((each) => each.row.task.id === row.task.id);
  const rows = read.filter((row) => !isKept(row));
  for (const { row, at } of kept.toSorted((one, other) => one.at - other.at)) rows.splice(at, 0, row);
  const askedOf = (row: Row): Asked => ({
    stands: kept.find((each) => each.row.task.id === row.task.id)?.stands ?? null,
    onStands: (stands) => {
      const at = rows.findIndex((each) => each.task.id === row.task.id);
      setLate({ city, rows: [...kept.filter((each) => each.row.task.id !== row.task.id), { row, at, stands }] });
    },
  });
  return [rows, askedOf] as const;
}

export interface AskStepProps {
  readonly task: Task;
  readonly subject: string;
  /** Who is signed in, whose own earlier answer is said as theirs. */
  readonly me: string | null;
  readonly asked: Asked;
  /** Their answer stands: the task leaves. */
  readonly onDecided: () => void;
  readonly inDrawer?: boolean;
  /** On a row whose line beneath it says why it was too late (`useLateBeneath`): else that stands in the buttons' place. */
  readonly lateBeneath?: boolean;
}

/** Whether this is such a task, and theirs to decide. */
export function useMayDecide(task: Task): boolean {
  const access = useAccess();
  return task.facts.group === "call_this_number" && access.mayCall("POST /api/call-asks/{id}/decision");
}

/**
 * A row's line beneath it, drawn by `line` around why it was too late for an answer, null while there is time. It comes
 * with its words, never before they have loaded.
 */
export function useLateBeneath(
  { task, asked, me }: Pick<AskStepProps, "task" | "asked" | "me">,
  line: (said: ReactNode) => ReactNode,
): ReactNode {
  if (!useMayDecide(task) || asked.stands === null) return null;
  return <Suspense fallback={null}>{line(<LateLine stands={asked.stands} me={me} />)}</Suspense>;
}

/** The two answers, or why neither is left; nothing for any other task, or for one who only sees it. */
export function AskStep(props: AskStepProps) {
  if (!useMayDecide(props.task)) return null;
  return (
    <Suspense fallback={<span className={shared.asked} />}>
      <AskDecision {...props} />
    </Suspense>
  );
}
