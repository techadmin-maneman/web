// Growth · Cohorts (ADR 0366): the PostHog cohorts Growth marked for the console, each with the clients in it now and
// those who joined today; a cohort opens beside the list to its members and how each is reached, with a WhatsApp
// message to those who take one and the list of those to call (ADR 0367). Cohorts are built in PostHog; the hourly sync
// brings them here.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { EmptyState } from "@maneman/ui/EmptyState";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { NoValue } from "@maneman/ui/NoValue";
import { Panel } from "@maneman/ui/Panel";
import { RowHead } from "@maneman/ui/RowHead";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { FIGURE, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { TextButton, textLinkLook } from "@maneman/ui/TextLink";
import { Toast } from "@maneman/ui/Toast";
import { useLoad } from "@maneman/ui/useLoad";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { apiNow } from "@maneman/web-kit/clock";
import { indiaClock, indiaDate, listDate, todayInIndia, yearInIndia } from "@maneman/web-kit/dates";
import { quantity } from "@maneman/web-kit/figures";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import form from "@maneman/ui/forms.module.css";
import { clients } from "../content/clients.ts";
import { cohorts as copy } from "../content/cohorts.ts";
import { useHeaderSub } from "../frame/PageHead.tsx";
import { OpsLink } from "../frame/Shell.tsx";
import { useAccess } from "../lib/access.ts";
import { clientPath } from "../route.ts";
import { CohortCalls } from "./CohortCalls.tsx";
import { CohortSend } from "./CohortSend.tsx";
import { cohortsApi, type Cohort, type CohortMember } from "./cohorts-api.ts";
import styles from "./cohorts.module.css";

const dayOf = (at: string) => listDate(indiaDate(at), yearInIndia(apiNow()));

/** When the sync last found its members as PostHog has them: today by the clock, before by the day. */
const updatedOf = (at: string) => (indiaDate(at) === todayInIndia(apiNow()) ? indiaClock(at) : dayOf(at));

const COLUMNS: readonly Column<Cohort>[] = [
  { label: copy.columns.name, sort: (cohort) => cohort.name },
  { label: copy.columns.members, sort: (cohort) => cohort.members, figure: true },
  { label: copy.columns.joined, sort: (cohort) => cohort.joined_today, figure: true },
  { label: copy.columns.posthog, sort: (cohort) => cohort.posthog_count, figure: true },
  { label: copy.columns.synced, sort: (cohort) => cohort.synced_at ?? "" },
];

const MEMBER_COLUMNS: readonly Column<CohortMember>[] = [
  { label: copy.members.columns.name, sort: (member) => member.name },
  { label: copy.members.columns.city, sort: (member) => member.city ?? "", choice: (member) => member.city ?? "" },
  { label: copy.members.columns.stage, choice: (member) => clients.stages[member.stage] },
  { label: copy.members.columns.joined, sort: (member) => member.joined_at },
  { label: copy.members.columns.reach, choice: (member) => copy.members.reach[member.reach] },
];

function CohortsTable(props: { cohorts: readonly Cohort[]; onOpen: (id: number) => void }) {
  const view = useTableView(props.cohorts, COLUMNS, { search: (cohort) => cohort.name });
  if (props.cohorts.length === 0) return <EmptyState look="next" line={copy.none} detail={copy.noneHow} />;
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
                <td>{cohort.synced_at === null ? <NoValue /> : updatedOf(cohort.synced_at)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableScroll>
      <TableEnd view={view} />
    </>
  );
}

/** A cohort's members, scrolled sideways where the drawer is narrower than its five columns. */
function MembersTable({ members, titleId }: { members: readonly CohortMember[]; titleId: string }) {
  const view = useTableView(members, MEMBER_COLUMNS, { search: (member) => member.name });
  if (members.length === 0) return <EmptyState look="panel" line={copy.members.none} />;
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
                </RowHead>
                <td>{member.city ?? <NoValue />}</td>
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

/** What the drawer shows: the cohort's members, the check before its message, or those to call. */
type View = "members" | "send" | "calls";

/** A cohort's members, beside the list, with its message and its call list where the caller may reach them. */
function OpenCohort(props: { cohort: Cohort; onClose: () => void }) {
  const read = useCallback(() => cohortsApi.members(props.cohort.id), [props.cohort.id]);
  const [loaded, retry] = useLoad(read);
  const titleId = useId();
  const access = useAccess();
  const [view, setView] = useState<View>("members");
  const [said, setSaid] = useState<string | null>(null);
  // The view the members came back from gives the keyboard again to the button that opened it, drawn anew with them.
  const openedBy = useRef<Exclude<View, "members"> | null>(null);
  const buttons = useRef<Partial<Record<Exclude<View, "members">, HTMLButtonElement | null>>>({});
  useEffect(() => {
    if (view !== "members" || openedBy.current === null) return;
    buttons.current[openedBy.current]?.focus();
    openedBy.current = null;
  }, [view]);
  const open = (next: Exclude<View, "members">) => () => {
    openedBy.current = next;
    setSaid(null);
    setView(next);
  };
  const back = () => {
    setView("members");
  };
  const mayMessage = access.mayCall("POST /api/cohorts/{id}/sends");
  const mayList = access.mayCall("GET /api/cohorts/{id}/calls");
  return (
    <FormDrawer title={props.cohort.name} titleId={titleId} onClose={props.onClose}>
      {view === "send" && (
        <CohortSend
          cohortId={props.cohort.id}
          onSent={(words) => {
            setSaid(words);
            back();
          }}
          onBack={back}
        />
      )}
      {view === "calls" && <CohortCalls cohortId={props.cohort.id} titleId={titleId} onBack={back} />}
      {view === "members" && (
        <>
          {loaded.state === "loading" && <PanelLoading />}
          {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
          {loaded.state === "loaded" && <MembersTable members={loaded.value.members} titleId={titleId} />}
          {loaded.state === "loaded" && (mayMessage || mayList) && (
            <div className={form.recordFoot}>
              {mayMessage && (
                <Button
                  ref={(button) => {
                    buttons.current.send = button;
                  }}
                  icon={ACTION_ICONS.send}
                  variant="outline"
                  size="small"
                  onClick={open("send")}
                >
                  {copy.send.open}
                </Button>
              )}
              {mayList && (
                <Button
                  ref={(button) => {
                    buttons.current.calls = button;
                  }}
                  icon={ACTION_ICONS.phone}
                  variant="outline"
                  size="small"
                  onClick={open("calls")}
                >
                  {copy.calls.open}
                </Button>
              )}
            </div>
          )}
          {said !== null && <Toast>{said}</Toast>}
        </>
      )}
    </FormDrawer>
  );
}

export function CohortsScreen() {
  const [loaded, retry] = useLoad(cohortsApi.list);
  const [open, setOpen] = useState<number | null>(null);
  const list = loaded.state === "loaded" ? loaded.value.cohorts : [];
  useHeaderSub(list.length === 0 ? undefined : copy.count(list.length));
  const opened = list.find((cohort) => cohort.id === open);
  return (
    <div className={form.screen}>
      <Panel titleId="cohorts" title={copy.title}>
        {loaded.state === "loading" && <PanelLoading />}
        {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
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
    </div>
  );
}
