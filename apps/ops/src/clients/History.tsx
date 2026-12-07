// The client's History tab, two cards side by side as the redesign draws them: a summary of what their visits add up
// to, from the record the page already holds, and, for whoever may read the audit log, the activity on the record and
// by them, the latest first, on a thread of dots. What they paid, how many visits and when their piece falls due are at
// the page's right (./ClientAside.tsx).

import { Split } from "@maneman/ui/Layout";
import { Panel } from "@maneman/ui/Panel";
import { PanelLoading } from "@maneman/ui/States";
import { Suspense } from "react";
import { lazyScreen } from "@maneman/ui/lazyScreen";
import { plainDate } from "@maneman/web-kit/plain-date";
import type { ClientRecord } from "../api.ts";
import { clients } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import styles from "./history.module.css";

const copy = clients.history;

const RecordActivity = lazyScreen(() => import("../activity/index.ts").then((module) => module.RecordActivity));

function HistoryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.historyRow}>
      <dt className={styles.historyKey}>{label}</dt>
      <dd className={styles.historyValue}>{value}</dd>
    </div>
  );
}

export function History({ clientId, history }: { clientId: string; history: ClientRecord["history"] }) {
  const mayReadLog = useAccess().mayCall("GET /api/activity");
  return (
    <section aria-label={copy.title}>
      <Split look="even">
        <Panel titleId="client-summary" title={copy.summary}>
          <dl className={styles.historyList} data-roomed="">
            <HistoryRow
              label={copy.rows.firstFit}
              value={history.first_fit_on === null ? copy.noFirstFit : plainDate(history.first_fit_on)}
            />
            <HistoryRow label={copy.rows.services} value={String(history.services)} />
            <HistoryRow label={copy.rows.replacements} value={String(history.replacements)} />
            <HistoryRow label={copy.rows.issues} value={issuesOf(history.issues)} />
          </dl>
        </Panel>
        {mayReadLog && (
          <Panel titleId="client-activity" title={copy.activity}>
            <Suspense fallback={<PanelLoading />}>
              <RecordActivity person={clientId} />
            </Suspense>
          </Panel>
        )}
      </Split>
    </section>
  );
}

/** What their issue log holds: how many raised, and how many of those are open. */
function issuesOf(issues: ClientRecord["history"]["issues"]): string {
  if (issues.raised === 0) return copy.noIssues;
  return issues.open === 0 ? String(issues.raised) : copy.issues(issues.raised, issues.open);
}

/** The hair system they wear, by its piece's base. A client fitted with none recorded says so, rather than none fitted. */
export const hairSystemOf = (history: ClientRecord["history"], fitted = false): string => {
  if (history.hair_system !== null) return history.hair_system;
  return fitted ? clients.pieceNotRecorded : clients.noPiece;
};
