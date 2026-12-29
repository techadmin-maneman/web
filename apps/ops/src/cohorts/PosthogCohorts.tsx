// Growth · Cohorts, beneath the people who have not booked yet (./LeadGroups.tsx): the PostHog cohorts Growth built
// (ADR 0366), each with our clients in it who joined in the days chosen, how many of them nobody has contacted, and how
// many of everyone who has been in it booked or paid since. One whose size PostHog counts otherwise says so. A cohort
// opens beside the list to its members, or at once to its message or call list (ADR 0367). The hourly sync brings them.

import { VERBS } from "@maneman/brand/action-icons";
import { Badge } from "@maneman/ui/Badge";
import { RowButton } from "@maneman/ui/Button";
import type { DayRange } from "@maneman/ui/calendar-days";
import { NoValue } from "@maneman/ui/NoValue";
import { classes } from "@maneman/ui/classes";
import { Panel } from "@maneman/ui/Panel";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { ACTIONS, FIGURE, RowActions, RowHead, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { TextButton } from "@maneman/ui/TextLink";
import { useLoad } from "@maneman/ui/useLoad";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { quantity } from "@maneman/web-kit/figures";
import { useCallback, useMemo, useState } from "react";
import { COHORT_TEMPLATES, type CohortTemplate } from "@rules/config/message-templates.ts";
import { clients } from "../content/clients.ts";
import { cohorts as copy } from "../content/cohorts.ts";
import { useAccess } from "../lib/access.ts";
import { loadedAs, whenOf } from "./cells.ts";
import type { CohortCallList } from "./CohortCalls.tsx";
import { CohortDrawer, type OpenAt } from "./CohortDrawer.tsx";
import type { CohortMessage } from "./CohortSend.tsx";
import { cohortsApi, type Cohort } from "./cohorts-api.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./cohorts.module.css";
import { STATE_TONES } from "../lib/state-tones.ts";

const COLUMNS: readonly Column<Cohort>[] = [
  { label: copy.columns.name, sort: (cohort) => cohort.name },
  { label: copy.columns.members, sort: (cohort) => cohort.members, figure: true, width: "short" },
  { label: copy.columns.notContacted, sort: (cohort) => cohort.not_contacted, figure: true, width: "short" },
  {
    label: copy.columns.since,
    sort: (cohort) => (cohort.been === 0 ? -1 : cohort.booked_or_paid / cohort.been),
    className: styles.since,
  },
];

/** A size to hold against PostHog's only once the sync has read its members. */
const differs = (cohort: Cohort): boolean => cohort.synced_at !== null && cohort.our_count !== cohort.posthog_count;

/** When the one read longest ago was last read, so no row is older than the page says; null while one never was. */
function updatedAt(cohorts: readonly Cohort[]): string | null {
  const read = cohorts.flatMap(({ synced_at: at }) => (at === null ? [] : [at])).sort();
  return read.length < cohorts.length ? null : (read[0] ?? null);
}

type OnOpen = (cohort: Cohort, at: OpenAt) => void;

function Ways({ cohort, onOpen }: { readonly cohort: Cohort; readonly onOpen: OnOpen }) {
  const access = useAccess();
  if (cohort.members === 0) return null;
  const open = (way: "send" | "calls") => () => {
    onOpen(cohort, { shown: "all", way });
  };
  return (
    <RowActions>
      {access.mayCall("POST /api/cohorts/{id}/sends") && (
        <RowButton icon={VERBS.send} aria-label={copy.send.openFor(cohort.name)} onClick={open("send")}>
          {copy.send.open}
        </RowButton>
      )}
      {access.mayCall("GET /api/cohorts/{id}/calls") && (
        <RowButton icon={VERBS.call} aria-label={copy.calls.openFor(cohort.name)} onClick={open("calls")}>
          {copy.calls.open}
        </RowButton>
      )}
    </RowActions>
  );
}

function CohortRow({ cohort, onOpen }: { readonly cohort: Cohort; readonly onOpen: OnOpen }) {
  const { name, members, not_contacted: untouched, been, booked_or_paid: done } = cohort;
  return (
    <tr>
      <RowHead>
        <span className={styles.flagged}>
          <TextButton
            compact
            aria-label={copy.open(name)}
            onClick={() => {
              onOpen(cohort, { shown: "all", way: null });
            }}
          >
            {name}
          </TextButton>
          {differs(cohort) && (
            <Badge tone={STATE_TONES.figures.differ}>{copy.differs(cohort.posthog_count, cohort.our_count)}</Badge>
          )}
        </span>
      </RowHead>
      <td className={FIGURE}>{quantity(members)}</td>
      <td className={FIGURE}>
        {untouched === 0 ? (
          quantity(0)
        ) : (
          <Badge tone={STATE_TONES.lead.not_contacted}>
            <TextButton
              tight="figure"
              aria-label={copy.openOn(copy.standing(untouched, "not_contacted"), name)}
              onClick={() => {
                onOpen(cohort, { shown: "not_contacted", way: null });
              }}
            >
              {quantity(untouched)}
            </TextButton>
          </Badge>
        )}
      </td>
      <td className={styles.since}>{been === 0 ? <NoValue /> : copy.since(done, been)}</td>
      <td className={classes(ACTIONS, styles.ways)}>
        <Ways cohort={cohort} onOpen={onOpen} />
      </td>
    </tr>
  );
}

function CohortsTable({ cohorts, onOpen }: { readonly cohorts: readonly Cohort[]; readonly onOpen: OnOpen }) {
  const view = useTableView(cohorts, COLUMNS, { search: (cohort) => cohort.name });
  const updated = updatedAt(cohorts);
  return (
    <>
      <Narrowing view={view} label={copy.find} />
      <TableScroll labelledBy="cohorts">
        <Table className={styles.cohorts}>
          <thead>
            <tr>
              <SortHeads view={view} />
              <th scope="col" className={ACTIONS}>
                <VisuallyHidden>{copy.actions}</VisuallyHidden>
              </th>
            </tr>
          </thead>
          <tbody>
            {view.shown.map((cohort) => (
              <CohortRow key={cohort.id} cohort={cohort} onOpen={onOpen} />
            ))}
          </tbody>
        </Table>
      </TableScroll>
      <TableEnd view={view} />
      {updated !== null && (
        <div className={typeLook("secondary", styles.notes)}>
          <p>{copy.foot(whenOf(updated))}</p>
        </div>
      )}
    </>
  );
}

interface Joined {
  /** The days both tables count the people who joined in. */
  readonly range: DayRange;
  /** The same as the page's choice says them: "Joined last 30 days". */
  readonly joined: string;
}

function OpenCohort(props: Joined & { cohort: Cohort; at: OpenAt; onClose: () => void }) {
  const { cohort, range } = props;
  const { id } = cohort;
  const read = useCallback(() => cohortsApi.members(id, range), [id, range]);
  const [loaded, retry, , reread] = useLoad(read);
  const people = useMemo(
    () =>
      loadedAs(loaded, ({ members }) =>
        members.map(({ city, stage, ...member }) => ({ ...member, place: city, step: clients.stages[stage] })),
      ),
    [loaded],
  );
  const access = useAccess();
  const message = useMemo<CohortMessage<CohortTemplate>>(
    () => ({
      templates: COHORT_TEMPLATES,
      question: copy.send.question,
      send: (template, asked) => cohortsApi.send(id, range, template, asked),
    }),
    [id, range],
  );
  const calls = useMemo<CohortCallList>(
    () => ({
      rule: copy.calls.rule,
      columns: copy.calls.columns,
      find: copy.members.find,
      read: () => cohortsApi.calls(id, range),
    }),
    [id, range],
  );
  return (
    <CohortDrawer
      kind="members"
      title={cohort.name}
      who={copy.members.count}
      count={cohort.members}
      joined={props.joined}
      people={people}
      onRetry={retry}
      onSent={() => void reread()}
      at={props.at}
      message={access.mayCall("POST /api/cohorts/{id}/sends") ? message : null}
      calls={access.mayCall("GET /api/cohorts/{id}/calls") ? calls : null}
      onClose={props.onClose}
    />
  );
}

/**
 * The PostHog cohorts marked for the console; nothing while none is, or while they are read. `held` while the list above
 * is read: its rows would move them from under a finger.
 */
export function PosthogCohorts({ held, range, joined }: Joined & { readonly held: boolean }) {
  const read = useCallback(() => cohortsApi.list(range), [range]);
  const [loaded, retry] = useLoad(read, `cohorts ${range.from} ${range.to}`);
  const [opened, setOpened] = useState<{ readonly id: number; readonly at: OpenAt } | null>(null);
  // Read again after a failure, the panel stays where it was while the answer comes.
  const [again, setAgain] = useState(false);
  const list = loaded.state === "loaded" ? loaded.value.cohorts : [];
  const open = list.find((cohort) => cohort.id === opened?.id);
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
      {loaded.state === "loaded" && (
        <CohortsTable
          cohorts={list}
          onOpen={(cohort, at) => {
            setOpened({ id: cohort.id, at });
          }}
        />
      )}
      {open !== undefined && opened !== null && (
        <OpenCohort
          range={range}
          joined={joined}
          cohort={open}
          at={opened.at}
          onClose={() => {
            setOpened(null);
          }}
        />
      )}
    </Panel>
  );
}
