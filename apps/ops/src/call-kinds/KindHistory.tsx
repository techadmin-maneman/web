// The versions of a kind of call approved so far, newest first: who approved each, and what it changed.

import { Panel } from "@maneman/ui/Panel";
import { dayMonth, indiaDate } from "@maneman/web-kit/dates";
import { callKinds as copy } from "../content/call-kinds.ts";
import { staffName, whoWords } from "../lib/who.ts";
import history from "../lib/word-history.module.css";
import type { Kind } from "./kinds-api.ts";
import styles from "./kind-screen.module.css";

type Past = Kind["history"][number];

/** What a version changed, one to a line: "Brief", "To find out: What they asked". */
const saysChanges = ({ changes }: Past): string =>
  changes === null
    ? copy.history.first
    : changes
        .map(({ part, name }) => (name === undefined ? copy.parts[part] : `${copy.parts[part]}: ${name}`))
        .join("\n");

export function KindHistory({ history: past }: { history: readonly Past[] }) {
  if (past.length === 0) return null;
  return (
    <Panel titleId="history" title={copy.history.title}>
      <div className={styles.past}>
        <ol className={history.versions}>
          {past.map((each) => (
            <li key={each.version} className={history.version}>
              <span className={history.when}>
                {copy.history.by(staffName(whoWords(each.approved.by)), dayMonth(indiaDate(each.approved.at)))}
              </span>
              <span className={history.said}>{saysChanges(each)}</span>
            </li>
          ))}
        </ol>
      </div>
    </Panel>
  );
}
