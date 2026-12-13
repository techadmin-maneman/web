// Growth · Cohorts: the people who have not booked yet (./LeadGroups.tsx), and beneath them, while any are marked for the
// console, the PostHog cohorts Growth built (ADR 0366), each with the clients in it now and those who joined today; one
// opens beside the list to its members and how each is reached, with a WhatsApp message to those who take one and the
// list of those to call (ADR 0367). The hourly sync brings them here.

import { EmptyState } from "@maneman/ui/EmptyState";
import { NoValue } from "@maneman/ui/NoValue";
import { Panel } from "@maneman/ui/Panel";
import { RowHead } from "@maneman/ui/RowHead";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { CellDetail, FIGURE, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { TextButton, textLinkLook } from "@maneman/ui/TextLink";
import { useLoad } from "@maneman/ui/useLoad";
import { useTableView, type Column, type TableView } from "@maneman/ui/useTableView";
import { quantity } from "@maneman/web-kit/figures";
import { useCallback, useMemo, useState } from "react";
import form from "@maneman/ui/forms.module.css";
import { COHORT_TEMPLATES, type CohortTemplate } from "@rules/config/message-templates.ts";
import { clients } from "../content/clients.ts";
import { cohorts as copy } from "../content/cohorts.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { useAccess } from "../lib/access.ts";
import { clientPath } from "../route.ts";
import type { CohortCallList } from "./CohortCalls.tsx";
import { CohortDrawer } from "./CohortDrawer.tsx";
import type { CohortMessage } from "./CohortSend.tsx";
import { LeadGroups } from "./LeadGroups.tsx";
import { dayOf, whenOf } from "./cells.ts";
import { cohortsApi, leadGroupsApi, type Cohort, type CohortMember } from "./cohorts-api.ts";
import styles from "./cohorts.module.css";

const COLUMNS: readonly Column<Cohort>[] = [
  { label: copy.columns.name, sort: (cohort) => cohort.name },
  { label: copy.columns.members, sort: (cohort) => cohort.members, figure: true, width: "count" },
  { label: copy.columns.joined, sort: (cohort) => cohort.joined_today, figure: true, width: "count" },
  { label: copy.columns.posthog, sort: (cohort) => cohort.posthog_count, figure: true, width: "count" },
  { label: copy.columns.synced, sort: (cohort) => cohort.synced_at ?? "", width: "short" },
];

const MEMBER_COLUMNS: readonly Column<CohortMember>[] = [
  { label: copy.members.columns.name, sort: (member) => member.name },
  {
    label: copy.members.columns.city,
    sort: (member) => member.city ?? "",
    choice: (member) => member.city ?? "",
    beneath: true,
  },
  { label: copy.members.columns.stage, choice: (member) => clients.stages[member.stage] },
  { label: copy.members.columns.joined, sort: (member) => member.joined_at },
  { label: copy.members.columns.reach, choice: (member) => copy.members.reach[member.reach] },
];

function CohortsTable(props: { cohorts: readonly Cohort[]; onOpen: (id: number) => void }) {
  const view = useTableView(props.cohorts, COLUMNS, { search: (cohort) => cohort.name });
  return (
    <>
      <Narrowing view={view} label={copy.find} />
      <TableScroll labelledBy="cohorts">
        <Table className={styles.cohorts}>
          <thead>
            <tr>
              <SortHeads view={view} />
            </tr>
          </thead>
          <tbody>
            {view.shown.map((cohort) => (
              <tr key={cohort.id}>
                <RowHead>
                  <TextButton
                    compact
                    aria-label={copy.open(cohort.name)}
                    onClick={() => {
                      props.onOpen(cohort.id);
                    }}
                  >
                    {cohort.name}
                  </TextButton>
                </RowHead>
                <td className={FIGURE}>{quantity(cohort.members)}</td>
                <td className={FIGURE}>{quantity(cohort.joined_today)}</td>
                <td className={FIGURE}>{quantity(cohort.posthog_count)}</td>
                <td>{cohort.synced_at === null ? <NoValue /> : whenOf(cohort.synced_at)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableScroll>
      <TableEnd view={view} />
    </>
  );
}

/** A cohort's members, each by their name over their city. */
function MembersTable({ view, titleId }: { view: TableView<CohortMember>; titleId: string }) {
  if (view.total === 0) return <EmptyState look="panel" line={copy.members.none} />;
  return (
    <>
      <Narrowing view={view} label={copy.members.find} />
      <TableScroll labelledBy={titleId}>
        <Table className={styles.members}>
          <thead>
            <tr>
              <SortHeads view={view} />
            </tr>
          </thead>
          <tbody>
            {view.shown.map((member) => (
              <tr key={member.id}>
                <RowHead>
                  <OpsLink className={textLinkLook({ compact: true })} to={clientPath(member.id, "visits")}>
                    {member.name}
                  </OpsLink>
                  {member.city !== null && <CellDetail>{member.city}</CellDetail>}
                </RowHead>
                <td>{clients.stages[member.stage]}</td>
                <td>{dayOf(member.joined_at)}</td>
                <td>{copy.members.reach[member.reach]}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableScroll>
      <TableEnd view={view} />
    </>
  );
}

/** Before its members have come. */
const NO_MEMBERS: readonly CohortMember[] = [];

function OpenCohort({ cohort, onClose }: { cohort: Cohort; onClose: () => void }) {
  const { id } = cohort;
  const read = useCallback(() => cohortsApi.members(id), [id]);
  const [loaded, retry] = useLoad(read);
  const members = loaded.state === "loaded" ? loaded.value.members : NO_MEMBERS;
  // Kept here, so the members come back from the message or the call list as they were searched and narrowed.
  const view = useTableView(members, MEMBER_COLUMNS, { search: (member) => member.name });
  const access = useAccess();
  const message = useMemo<CohortMessage<CohortTemplate>>(
    () => ({ templates: COHORT_TEMPLATES, send: (template, confirm) => cohortsApi.send(id, template, confirm) }),
    [id],
  );
  const calls = useMemo<CohortCallList>(
    () => ({
      rule: copy.calls.rule,
      columns: copy.calls.columns,
      find: copy.members.find,
      read: () => cohortsApi.calls(id),
    }),
    [id],
  );
  return (
    <CohortDrawer
      title={cohort.name}
      loaded={loaded}
      onRetry={retry}
      people={members.length}
      message={access.mayCall("POST /api/cohorts/{id}/sends") ? message : null}
      calls={access.mayCall("GET /api/cohorts/{id}/calls") ? calls : null}
      onClose={onClose}
    >
      {(titleId) => <MembersTable view={view} titleId={titleId} />}
    </CohortDrawer>
  );
}

/**
 * The PostHog cohorts marked for the console; nothing while none is, or while they are read. `held` while the list above
 * is read: its rows would move them from under a finger.
 */
function PosthogCohorts({ held }: { readonly held: boolean }) {
  const [loaded, retry] = useLoad(cohortsApi.list);
  const [open, setOpen] = useState<number | null>(null);
  // Read again after a failure, the panel stays where it was while the answer comes.
  const [again, setAgain] = useState(false);
  const list = loaded.state === "loaded" ? loaded.value.cohorts : [];
  const opened = list.find((cohort) => cohort.id === open);
  if (held) return null;
  if (loaded.state === "loading" ? !again : loaded.state === "loaded" && list.length === 0) return null;
  return (
    <Panel titleId="cohorts" title={copy.title}>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && (
        <PanelFailed
          onRetry={() => {
            setAgain(true);
            retry();
          }}
          requestId={loaded.requestId}
        />
      )}
      {loaded.state === "loaded" && <CohortsTable cohorts={list} onOpen={setOpen} />}
      {opened !== undefined && (
        <OpenCohort
          cohort={opened}
          onClose={() => {
            setOpen(null);
          }}
        />
      )}
    </Panel>
  );
}

export function CohortsScreen() {
  const [leads, retry] = useLoad(leadGroupsApi.list);
  return (
    <div className={form.screen}>
      <LeadGroups loaded={leads} onRetry={retry} />
      <PosthogCohorts held={leads.state === "loading"} />
    </div>
  );
}
