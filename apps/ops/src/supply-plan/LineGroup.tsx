// A run of the supply plan's lines that go to one place or are bought from one supplier (./Lines.tsx): its head names
// where, how many and what orders cost, with the way to approve them all (./ApproveAll.tsx). A body of the
// table on a desk; on a phone, a head over its list.

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { classes } from "@maneman/ui/classes";
import { ListRows } from "@maneman/ui/ListRow";
import type { ReactNode } from "react";
import { supplyPlan as copy } from "../content/supply-plan.ts";
import { useAccess } from "../lib/access.ts";
import type { Group } from "./ApproveAll.tsx";
import { costOfAll, type Line } from "./plan-line.ts";
import styles from "./supply-plan.module.css";

export function LineGroup(props: {
  readonly where: string;
  readonly lines: readonly Line[];
  /** The table's columns, which its head runs across; null on a phone. */
  readonly columns: number | null;
  /** Asks whether to approve them all. */
  readonly onApproveAll: (group: Group) => void;
  readonly children: ReactNode;
}) {
  const { where, lines, columns } = props;
  const mayApprove = useAccess().mayCall("POST /api/supply-plan/lines/{id}/approve");
  const together = mayApprove && lines.length > 1;
  const head = (
    <div className={classes(styles.groupLine, columns === null && styles.phoneGroup)}>
      <span className={styles.groupTitle}>{copy.group.title(where, lines.length, costOfAll(lines))}</span>
      {together && (
        <Button
          icon={VERBS.approve}
          variant="secondary"
          size="small"
          onClick={() => {
            props.onApproveAll({ where, lines });
          }}
        >
          {copy.group.approveAll(lines.length)}
        </Button>
      )}
    </div>
  );
  if (columns === null) {
    return (
      <>
        {head}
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
      {props.children}
    </tbody>
  );
}
