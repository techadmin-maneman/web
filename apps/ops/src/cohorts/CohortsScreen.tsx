// Growth · Cohorts (ADR 0366): the PostHog cohorts Growth marked for the console, each with the clients in it now and
// those who joined today; a cohort opens beside the list to its members and how each is reached, with a WhatsApp
// message to those who take one and the list of those to call (ADR 0367). Cohorts are built in PostHog; the hourly sync
// brings them here.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { BackButton } from "@maneman/ui/CancelButton";
import { EmptyState } from "@maneman/ui/EmptyState";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { NoValue } from "@maneman/ui/NoValue";
import { Panel } from "@maneman/ui/Panel";
import { RowHead } from "@maneman/ui/RowHead";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { CellDetail, FIGURE, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { TextButton, textLinkLook } from "@maneman/ui/TextLink";
import { Toast } from "@maneman/ui/Toast";
import { useFocusOnMount } from "@maneman/ui/useFocusOnMount";
import { useLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useTableView, type Column, type TableView } from "@maneman/ui/useTableView";
import { apiNow } from "@maneman/web-kit/clock";
import { indiaClock, indiaDate, listDate, todayInIndia, yearInIndia } from "@maneman/web-kit/dates";
import { quantity } from "@maneman/web-kit/figures";
import { useCallback, useId, useState, type ReactNode } from "react";
import form from "@maneman/ui/forms.module.css";
import { clients } from "../content/clients.ts";
import { cohorts as copy } from "../content/cohorts.ts";
import { useHeaderSub } from "../frame/PageHead.tsx";
import { OpsLink } from "../frame/Shell.tsx";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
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

/** What the drawer opens in place of the members: the check before the cohort's message, or those to call. */
type Opened = "send" | "calls";

const WAYS = [
  { opens: "send", route: "POST /api/cohorts/{id}/sends", icon: ACTION_ICONS.send, label: copy.send.open },
  { opens: "calls", route: "GET /api/cohorts/{id}/calls", icon: ACTION_ICONS.phone, label: copy.calls.open },
] as const;

/**
 * At the drawer's foot under the members, what opens in their place. Drawn anew with the members, it gives the keyboard
 * to the one they came back from.
 */
function MembersFoot(props: {
  readonly ways: readonly (typeof WAYS)[number][];
  readonly from: Opened | null;
  readonly onOpen: (opened: Opened) => void;
}) {
  const cameFrom = useFocusOnMount<HTMLButtonElement>();
  return props.ways.map(({ opens, icon, label }) => (
    <Button
      key={opens}
      ref={opens === props.from ? cameFrom : null}
      icon={icon}
      variant="outline"
      size="small"
      onClick={() => {
        props.onOpen(opens);
      }}
    >
      {label}
    </Button>
  ));
}

/** Before its members have come. */
const NO_MEMBERS: readonly CohortMember[] = [];

/** A cohort's members, beside the list, with its message and its call list where the caller may reach them. */
function OpenCohort(props: { cohort: Cohort; onClose: () => void }) {
  const read = useCallback(() => cohortsApi.members(props.cohort.id), [props.cohort.id]);
  const [loaded, retry] = useLoad(read);
  const titleId = useId();
  const [opened, setOpened] = useState<Opened | null>(null);
  const [from, setFrom] = useState<Opened | null>(null);
  const [said, say] = useSaid();
  const sending = useOneAtATime();
  // Kept here, so the members come back from the message or the call list as they were searched and narrowed.
  const members = loaded.state === "loaded" ? loaded.value.members : NO_MEMBERS;
  const table = useTableView(members, MEMBER_COLUMNS, { search: (member) => member.name });
  const access = useAccess();
  const ways = WAYS.filter(({ route }) => access.mayCall(route));
  const back = () => {
    setOpened(null);
  };
  const open = (next: Opened) => {
    setFrom(next);
    say(null);
    setOpened(next);
  };
  let foot: ReactNode;
  if (opened === "calls") foot = <BackButton onClick={back} />;
  else if (opened === null && members.length > 0 && ways.length > 0) {
    foot = <MembersFoot ways={ways} from={from} onOpen={open} />;
  }
  return (
    <FormDrawer title={props.cohort.name} titleId={titleId} busy={sending[0]} foot={foot} onClose={props.onClose}>
      {opened === "send" && (
        <CohortSend
          cohortId={props.cohort.id}
          sending={sending}
          onSent={(words) => {
            say(words);
            back();
          }}
          onBack={back}
        />
      )}
      {opened === "calls" && <CohortCalls cohortId={props.cohort.id} />}
      {opened === null && (
        <>
          {loaded.state === "loading" && <PanelLoading />}
          {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
          {loaded.state === "loaded" && <MembersTable view={table} titleId={titleId} />}
          {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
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
