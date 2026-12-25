// The versions of a kind of call approved so far, newest first: who approved each, and what it changed.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { typeLook } from "@maneman/ui/type";
import { RowButton } from "@maneman/ui/Button";
import { classes } from "@maneman/ui/classes";
import { Panel } from "@maneman/ui/Panel";
import { indiaDate } from "@maneman/web-kit/dates";
import { plainDate } from "@maneman/web-kit/plain-date";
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

interface Props {
  readonly history: readonly Past[];
  /** Asks to go back to a version; null where it may not be. Only the one before those calls go by now can be. */
  readonly onBack: ((version: number) => void) | null;
}

export function KindHistory({ history: past, onBack }: Props) {
  if (past.length === 0) return null;
  return (
    <Panel titleId="history" title={copy.history.title}>
      <div className={classes(styles.inset, styles.past)}>
        <ol className={history.versions}>
          {past.map((each, at) => {
            const by = copy.history.by(staffName(whoWords(each.approved.by)), plainDate(indiaDate(each.approved.at)));
            return (
              <li key={each.version} className={history.version}>
                <span className={typeLook("secondary", history.when)}>{by}</span>
                <span className={history.said}>{saysChanges(each)}</span>
                {at === 1 && onBack !== null && (
                  <RowButton
                    icon={ACTION_ICONS.check}
                    beside
                    aria-label={copy.history.useLabel(by)}
                    onClick={() => {
                      onBack(each.version);
                    }}
                  >
                    {copy.history.use}
                  </RowButton>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </Panel>
  );
}
