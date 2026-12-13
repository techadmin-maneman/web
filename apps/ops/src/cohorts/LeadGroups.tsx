// Growth · Cohorts: the people who reached us and have not booked yet, each in the one cohort that says how far they
// got, from our own records (docs/decisions/0391-cohorts-before-a-booking.md). A cohort opens beside the list to its
// people, the latest to stop first, with the message to book and the list of those to call.

import { EmptyState } from "@maneman/ui/EmptyState";
import { NoValue } from "@maneman/ui/NoValue";
import { Panel } from "@maneman/ui/Panel";
import { RowHead } from "@maneman/ui/RowHead";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { CellDetail, FIGURE, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { TextButton, textLinkLook } from "@maneman/ui/TextLink";
import { useLoad, type Loaded } from "@maneman/ui/useLoad";
import { useTableView, type Column, type TableView } from "@maneman/ui/useTableView";
import { quantity } from "@maneman/web-kit/figures";
import { useCallback, useMemo, useState } from "react";
import { LEAD_TEMPLATES, type LeadTemplate } from "@rules/config/message-templates.ts";
import { isOneOf } from "@rules/lib/one-of.ts";
import { channelNamed } from "@rules/policy/channels.ts";
import { leadGroupNamed, MESSAGED_LEAD_GROUPS } from "@rules/policy/lead-groups.ts";
import { cohorts } from "../content/cohorts.ts";
import { useHeaderSub } from "../frame/PageHead.tsx";
import { OpsLink } from "../frame/Shell.tsx";
import { useAccess } from "../lib/access.ts";
import { calledOf } from "../lib/called.ts";
import { clientPath } from "../route.ts";
import type { CohortCallList } from "./CohortCalls.tsx";
import { CohortDrawer } from "./CohortDrawer.tsx";
import type { CohortMessage } from "./CohortSend.tsx";
import { foundBy } from "../lib/found-by.ts";
import { whenOf } from "./cells.ts";
import { leadGroupsApi, type Lead, type LeadGroup, type LeadGroupList } from "./cohorts-api.ts";
import styles from "./cohorts.module.css";

const copy = cohorts.leads;

const COLUMNS: readonly Column<LeadGroup>[] = [
  { label: copy.columns.name, sort: (group) => leadGroupNamed(group.id) },
  { label: copy.columns.leads, sort: (group) => group.leads, figure: true },
  { label: copy.columns.joined, sort: (group) => group.joined_today, figure: true },
  { label: copy.columns.newest, sort: (group) => group.newest_at ?? "" },
];

const nameOf = (lead: Lead): string => calledOf(lead.name, lead.mobile);

const LEAD_COLUMNS: readonly Column<Lead>[] = [
  { label: copy.people.name, sort: nameOf },
  { label: copy.people.source, choice: (lead) => channelNamed(lead.channel) },
  { label: copy.people.when, sort: (lead) => lead.at },
  { label: copy.people.reach, choice: (lead) => cohorts.members.reach[lead.reach] },
];

/** A cohort's people, each by their name over where they are. */
function LeadsTable({ view, titleId }: { view: TableView<Lead>; titleId: string }) {
  if (view.total === 0) return <EmptyState look="panel" line={copy.none} />;
  return (
    <>
      <Narrowing view={view} label={copy.find} />
      <TableScroll labelledBy={titleId}>
        <Table className={styles.members}>
          <thead>
            <tr>
              <SortHeads view={view} />
            </tr>
          </thead>
          <tbody>
            {view.shown.map((lead) => (
              <tr key={lead.id}>
                <RowHead>
                  <OpsLink className={textLinkLook({ compact: true })} to={clientPath(lead.id, "visits")}>
                    {nameOf(lead)}
                  </OpsLink>
                  {lead.place !== null && <CellDetail>{lead.place}</CellDetail>}
                </RowHead>
                <td>{channelNamed(lead.channel)}</td>
                <td>{whenOf(lead.at)}</td>
                <td>{cohorts.members.reach[lead.reach]}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableScroll>
      <TableEnd view={view} />
    </>
  );
}

/** Before its people have come. */
const NO_LEADS: readonly Lead[] = [];

function OpenLeadGroup({ group, onClose }: { group: LeadGroup; onClose: () => void }) {
  const { id } = group;
  const read = useCallback(() => leadGroupsApi.leads(id), [id]);
  const [loaded, retry] = useLoad(read);
  const leads = loaded.state === "loaded" ? loaded.value.leads : NO_LEADS;
  // Kept here, so the people come back from the message or the call list as they were searched and narrowed.
  const view = useTableView(leads, LEAD_COLUMNS, { search: (lead) => foundBy(lead.name, lead.mobile) });
  const access = useAccess();
  const message = useMemo<CohortMessage<LeadTemplate> | null>(
    () =>
      isOneOf(MESSAGED_LEAD_GROUPS, id)
        ? { templates: LEAD_TEMPLATES, send: (template, confirm) => leadGroupsApi.send(id, template, confirm) }
        : null,
    [id],
  );
  const calls = useMemo<CohortCallList>(
    () => ({ rule: copy.rule, columns: copy.calls, find: copy.find, read: () => leadGroupsApi.calls(id) }),
    [id],
  );
  return (
    <CohortDrawer
      title={leadGroupNamed(id)}
      loaded={loaded}
      onRetry={retry}
      people={leads.length}
      message={access.mayCall("POST /api/lead-groups/{id}/sends") ? message : null}
      calls={access.mayCall("GET /api/lead-groups/{id}/calls") ? calls : null}
      onClose={onClose}
    >
      {(titleId) => <LeadsTable view={view} titleId={titleId} />}
    </CohortDrawer>
  );
}

function GroupsTable({ groups, onOpen }: { groups: readonly LeadGroup[]; onOpen: (id: LeadGroup["id"]) => void }) {
  const view = useTableView(groups, COLUMNS);
  return (
    <TableScroll labelledBy="not-booked">
      <Table className={styles.cohorts}>
        <thead>
          <tr>
            <SortHeads view={view} />
          </tr>
        </thead>
        <tbody>
          {view.shown.map((group) => {
            const name = leadGroupNamed(group.id);
            return (
              <tr key={group.id}>
                <RowHead>
                  <TextButton
                    compact
                    aria-label={cohorts.open(name)}
                    onClick={() => {
                      onOpen(group.id);
                    }}
                  >
                    {name}
                  </TextButton>
                </RowHead>
                <td className={FIGURE}>{quantity(group.leads)}</td>
                <td className={FIGURE}>{quantity(group.joined_today)}</td>
                <td>{group.newest_at === null ? <NoValue /> : whenOf(group.newest_at)}</td>
              </tr>
            );
          })}
        </tbody>
      </Table>
    </TableScroll>
  );
}

/** The cohorts, read by the page, which draws what is beneath them once their rows have come. */
export function LeadGroups({
  loaded,
  onRetry,
}: {
  readonly loaded: Loaded<LeadGroupList>;
  readonly onRetry: () => void;
}) {
  const [open, setOpen] = useState<LeadGroup["id"] | null>(null);
  const groups = loaded.state === "loaded" ? loaded.value.groups : [];
  const leads = groups.reduce((sum, group) => sum + group.leads, 0);
  useHeaderSub(leads === 0 ? undefined : copy.count(leads));
  const opened = groups.find((group) => group.id === open);
  return (
    <Panel titleId="not-booked" title={copy.title}>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={onRetry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && <GroupsTable groups={groups} onOpen={setOpen} />}
      {opened !== undefined && (
        <OpenLeadGroup
          group={opened}
          onClose={() => {
            setOpen(null);
          }}
        />
      )}
    </Panel>
  );
}
