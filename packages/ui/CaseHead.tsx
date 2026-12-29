// Who a request is about, over the request: their name, which opens their record where one is kept, what is left to
// decide it in at the end of its first line, and when they asked beneath.
//
//   <CaseHead title={<OpsLink className={caseNameLook} to={path}>{name}</OpsLink>} end={<Left due={due} now={now} />} sub={copy.asked(day)} />

import type { ReactNode } from "react";
import styles from "./case-head.module.css";
import { typeLook } from "./type.ts";

/** The name's look, for the link that opens their record: a link in its own look is a finger's height, and bolder. */
export const caseNameLook = styles.name;

export function CaseHead({
  title,
  titleId,
  lead,
  end,
  sub,
}: {
  /** Their name, or the words in its place where nobody is kept. */
  readonly title: ReactNode;
  /** With `lead`: the title's id, as it is the heading that names the case. */
  readonly titleId?: string;
  /** What kind of case it is, over a title that is then a heading of its own. */
  readonly lead?: ReactNode;
  /** What is left: "2 days left". */
  readonly end: ReactNode;
  /** A line beneath, or a paragraph for each of a few. */
  readonly sub?: ReactNode;
}) {
  return (
    <div>
      <div className={styles.line}>
        <span className={typeLook("body", lead === undefined ? styles.title : styles.lead)}>{lead ?? title}</span>
        <span className={styles.end}>{end}</span>
      </div>
      {lead !== undefined && (
        <h3 className={typeLook("section", styles.heading)} id={titleId}>
          {title}
        </h3>
      )}
      {sub !== undefined && <div className={typeLook("body", styles.sub)}>{sub}</div>}
    </div>
  );
}
