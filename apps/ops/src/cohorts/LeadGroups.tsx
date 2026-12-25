// Growth · Cohorts: the people who reached us in the days chosen, each in the one cohort that says how far they got,
// from our own records (docs/decisions/0391-cohorts-before-a-booking.md): how many have not booked, where everyone who
// came stands, and the share who booked beside that of the days before. A cohort opens beside the list to its people,
// or at once to the message to book or the list of those to call.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { RowButton } from "@maneman/ui/Button";
import type { DayRange } from "@maneman/ui/calendar-days";
import { NoValue } from "@maneman/ui/NoValue";
import { classes } from "@maneman/ui/classes";
import { Panel } from "@maneman/ui/Panel";
import { daysIn } from "@maneman/ui/period-words";
import { RowHead } from "@maneman/ui/RowHead";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { ACTIONS, CellDetail, FIGURE, RowActions, SUM, Table, TableScroll } from "@maneman/ui/Table";
import { SortHeads } from "@maneman/ui/TableTools";
import { TextButton } from "@maneman/ui/TextLink";
import { useLoad, type Loaded } from "@maneman/ui/useLoad";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { sumOf, quantity } from "@maneman/web-kit/figures";
import { plainDate, plainRange } from "@maneman/web-kit/plain-date";
import { shortWeekday } from "@maneman/web-kit/dates";
import { dotted } from "@maneman/web-kit/kept-whole";
import { useCallback, useMemo, useState } from "react";
import { LEAD_TEMPLATES, type LeadTemplate } from "@rules/config/message-templates.ts";
import { isOneOf } from "@rules/lib/one-of.ts";
import {
  COHORT_STATUSES,
  leadGroupNamed,
  MESSAGED_LEAD_GROUPS,
  NOT_CONTACTED,
  STEPS_KEPT_FROM,
  type LeadGroupId,
} from "@rules/policy/lead-groups.ts";
import { cohorts } from "../content/cohorts.ts";
import { useHeaderSub } from "../frame/PageHead.tsx";
import { useAccess } from "../lib/access.ts";
import { stepWords } from "../lib/lead-standing.ts";
import { loadedAs } from "./cells.ts";
import type { CohortCallList } from "./CohortCalls.tsx";
import { CohortDrawer, type OpenAt } from "./CohortDrawer.tsx";
import type { Person } from "./CohortPeople.tsx";
import type { CohortMessage } from "./CohortSend.tsx";
import { leadGroupsApi, type Lead, type LeadGroup, type LeadGroupList } from "./cohorts-api.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./cohorts.module.css";
import { countOf, Square, StandingBar, type Standing } from "./standing.tsx";

const copy = cohorts.leads;

/** The lists a message may go to: the cohorts', and the one across them. */
const MESSAGED = [...MESSAGED_LEAD_GROUPS, NOT_CONTACTED] as const;

const notBookedIn = (standing: Standing): number => countOf(standing, "open");
const cameTo = (standing: Standing): number => countOf(standing, "all");
/** The share who booked, those nobody came to before any that has one. */
const shareBooked = (group: LeadGroup): number => (cameTo(group) === 0 ? -1 : group.booked / cameTo(group));

const COLUMNS: readonly Column<LeadGroup>[] = [
  { label: copy.columns.name, sort: (group) => leadGroupNamed(group.id) },
  { label: copy.columns.notBooked, sort: notBookedIn, figure: true, width: "short" },
  { label: copy.columns.came, sort: cameTo, className: styles.came },
  { label: copy.columns.booked, sort: shareBooked },
];

/** What of a lead's step their status does not say: how far the talking has got, the visit booked, or why they were lost. */
function stepOf({ status, step, visit_type: type, lost }: Lead): string | null {
  if (status === "lost") return lost;
  if (status === "not_contacted" || status === "dont_contact" || step === "new") return null;
  return stepWords({ step, visit: type === null ? null : { type } });
}

const personOf = (lead: Lead): Person => ({
  ...lead,
  step: stepOf(lead),
  cohort: leadGroupNamed(lead.lead_group),
});

/** What was pressed on the page: a cohort, or everyone nobody has contacted, with how many it said. */
interface Opened {
  readonly id: LeadGroupId | typeof NOT_CONTACTED;
  readonly count: number;
  readonly at: OpenAt;
}

interface Joined {
  /** The days both tables count the people who joined in. */
  readonly range: DayRange;
  /** The same as the page's choice says them: "Joined last 30 days". */
  readonly joined: string;
}

function OpenLeadGroup({ opened, range, joined, onClose }: Joined & { opened: Opened; onClose: () => void }) {
  const { id, count, at } = opened;
  const read = useCallback(() => leadGroupsApi.leads(id, range), [id, range]);
  const [loaded, retry, , reread] = useLoad(read);
  const people = useMemo(() => loadedAs(loaded, ({ leads }) => leads.map(personOf)), [loaded]);
  const access = useAccess();
  const message = useMemo<CohortMessage<LeadTemplate> | null>(
    () =>
      isOneOf(MESSAGED, id)
        ? {
            templates: LEAD_TEMPLATES,
            question: id === NOT_CONTACTED ? cohorts.send.questionAcross : cohorts.send.question,
            send: (template, asked) => leadGroupsApi.send(id, range, template, asked),
          }
        : null,
    [id, range],
  );
  const calls = useMemo<CohortCallList>(
    () => ({ rule: copy.rule, columns: copy.calls, find: copy.find, read: () => leadGroupsApi.calls(id, range) }),
    [id, range],
  );
  const across = id === NOT_CONTACTED;
  return (
    <CohortDrawer
      kind={across ? "untouched" : "leads"}
      title={across ? copy.title : leadGroupNamed(id)}
      who={(came) => (across ? cohorts.standing(came, NOT_CONTACTED) : copy.came(came))}
      count={count}
      joined={joined}
      people={people}
      onRetry={retry}
      onSent={() => void reread()}
      at={at}
      message={access.mayCall("POST /api/lead-groups/{id}/sends") ? message : null}
      calls={access.mayCall("GET /api/lead-groups/{id}/calls") ? calls : null}
      onClose={onClose}
    />
  );
}

type OnOpen = (group: LeadGroup, at: OpenAt) => void;

/** Where everyone who came to a cohort stands: the bar, as long as its share of the fullest, over its key. */
function Came(props: { readonly group: LeadGroup; readonly most: number; readonly onOpen: OnOpen }) {
  const { group } = props;
  if (cameTo(group) === 0) return copy.nobody;
  return (
    <>
      <StandingBar standing={group} of={props.most} />
      <span className={typeLook("secondary", styles.key)}>
        {COHORT_STATUSES.filter((status) => group[status] > 0).map((status) => {
          const words = cohorts.standing(group[status], status);
          return (
            <span key={status} className={status === NOT_CONTACTED ? styles.drawsTheEye : undefined}>
              <Square status={status} />
              <TextButton
                inline
                quiet={status !== NOT_CONTACTED}
                aria-label={cohorts.openOn(words, leadGroupNamed(group.id))}
                onClick={() => {
                  props.onOpen(group, { shown: status, way: null });
                }}
              >
                {words}
              </TextButton>
            </span>
          );
        })}
      </span>
    </>
  );
}

/** The share of those who came who have booked, over the same of the days before, where there are any to compare. */
function Share(props: { booked: number; came: number; before: LeadGroup["before"] }) {
  const { booked, came, before } = props;
  if (came === 0) return <NoValue />;
  return (
    <>
      {cohorts.share(booked, came)}
      {before !== null && <CellDetail>{copy.before(before.booked, before.came)}</CellDetail>}
    </>
  );
}

function Ways({ group, onOpen }: { readonly group: LeadGroup; readonly onOpen: OnOpen }) {
  const access = useAccess();
  if (group.contacted + group.not_contacted === 0) return null;
  const name = leadGroupNamed(group.id);
  const open = (way: "send" | "calls") => () => {
    onOpen(group, { shown: "open", way });
  };
  return (
    <RowActions>
      {isOneOf(MESSAGED_LEAD_GROUPS, group.id) && access.mayCall("POST /api/lead-groups/{id}/sends") && (
        <RowButton icon={ACTION_ICONS.send} aria-label={cohorts.send.openFor(name)} onClick={open("send")}>
          {cohorts.send.open}
        </RowButton>
      )}
      {access.mayCall("GET /api/lead-groups/{id}/calls") && (
        <RowButton icon={ACTION_ICONS.phone} aria-label={cohorts.calls.openFor(name)} onClick={open("calls")}>
          {cohorts.calls.open}
        </RowButton>
      )}
    </RowActions>
  );
}

/** The whole page's, beneath its cohorts. */
function Total({ list, standing }: { readonly list: LeadGroupList; readonly standing: Standing }) {
  const came = cameTo(standing);
  const { before } = list;
  return (
    <tr>
      <RowHead>{copy.total}</RowHead>
      <td className={FIGURE}>{quantity(notBookedIn(standing))}</td>
      <td className={styles.came}>
        {came === 0 ? (
          copy.nobody
        ) : (
          <>
            {before === null ? copy.came(came) : copy.cameBefore(came, before.came)}
            <CellDetail>
              {dotted(
                ...COHORT_STATUSES.map((status) =>
                  standing[status] === 0 ? null : cohorts.standing(standing[status], status),
                ),
              )}
            </CellDetail>
          </>
        )}
      </td>
      <td className={SUM}>
        <Share booked={standing.booked} came={came} before={before} />
      </td>
      <td />
    </tr>
  );
}

/** Beneath the table: which days "before" is and how its people are counted, and who of those who came is not in it. */
function Notes({ list, lost }: { readonly list: LeadGroupList; readonly lost: number }) {
  const { before, groups } = list;
  const notes: string[] = [];
  if (before !== null) {
    const { from, to, stood_on: stoodOn } = before;
    notes.push(
      from === to
        ? copy.dayBefore(`${shortWeekday(from)}, ${plainDate(from)}`, stoodOn === to ? null : plainDate(stoodOn))
        : copy.daysBefore(daysIn(before), plainRange(from, to), plainDate(stoodOn)),
    );
    if (groups.every((group) => group.before === null)) notes.push(copy.keptSince(plainDate(STEPS_KEPT_FROM)));
  }
  if (lost > 0) notes.push(copy.lost(lost));
  if (notes.length === 0) return null;
  return (
    <div className={typeLook("secondary", styles.notes)}>
      {notes.map((note) => (
        <p key={note}>{note}</p>
      ))}
    </div>
  );
}

function GroupsTable(props: { list: LeadGroupList; standing: Standing; onOpen: OnOpen }) {
  const { list, standing, onOpen } = props;
  const view = useTableView(list.groups, COLUMNS);
  const most = Math.max(...list.groups.map(cameTo));
  return (
    <>
      <TableScroll labelledBy="not-booked">
        <Table className={styles.cohorts}>
          <thead>
            <tr>
              <SortHeads view={view} />
              <th scope="col" className={ACTIONS}>
                <VisuallyHidden>{cohorts.actions}</VisuallyHidden>
              </th>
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
                        onOpen(group, { shown: notBookedIn(group) > 0 ? "open" : "all", way: null });
                      }}
                    >
                      {name}
                    </TextButton>
                  </RowHead>
                  <td className={FIGURE}>{quantity(notBookedIn(group))}</td>
                  <td className={styles.came}>
                    <Came group={group} most={most} onOpen={onOpen} />
                  </td>
                  <td>
                    <Share booked={group.booked} came={cameTo(group)} before={group.before} />
                  </td>
                  <td className={classes(ACTIONS, styles.ways)}>
                    <Ways group={group} onOpen={onOpen} />
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <Total list={list} standing={standing} />
          </tfoot>
        </Table>
      </TableScroll>
      <Notes list={list} lost={standing.lost} />
    </>
  );
}

const NO_GROUPS: readonly LeadGroup[] = [];

/** The title's line with no leads to count, or none read yet: it holds its place, so the days beneath never move. */
const NO_LEADS = "\u00a0";

/** The cohorts, read by the page, which draws what is beneath them once their rows have come. */
export function LeadGroups({
  loaded,
  onRetry,
  ...joined
}: Joined & { readonly loaded: Loaded<LeadGroupList>; readonly onRetry: () => void }) {
  const [opened, setOpened] = useState<Opened | null>(null);
  const groups = loaded.state === "loaded" ? loaded.value.groups : NO_GROUPS;
  const standing = {
    booked: sumOf(groups, (group) => group.booked),
    contacted: sumOf(groups, (group) => group.contacted),
    not_contacted: sumOf(groups, (group) => group.not_contacted),
    dont_contact: sumOf(groups, (group) => group.dont_contact),
    lost: sumOf(groups, (group) => group.lost),
  };
  const [leads, untouched] = [notBookedIn(standing), standing.not_contacted];
  useHeaderSub(
    useMemo(() => {
      if (leads === 0) return NO_LEADS;
      if (untouched === 0) return copy.count(leads);
      return (
        <>
          {copy.count(leads)} ·{" "}
          <TextButton
            inline
            tight
            onClick={() => {
              setOpened({ id: NOT_CONTACTED, count: untouched, at: { shown: "all", way: null } });
            }}
          >
            {cohorts.standing(untouched, NOT_CONTACTED)}
          </TextButton>
        </>
      );
    }, [leads, untouched]),
  );
  return (
    <Panel titleId="not-booked" title={copy.title}>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={onRetry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && (
        <GroupsTable
          list={loaded.value}
          standing={standing}
          onOpen={(group, at) => {
            setOpened({ id: group.id, count: cameTo(group), at });
          }}
        />
      )}
      {opened !== null && (
        <OpenLeadGroup
          {...joined}
          opened={opened}
          onClose={() => {
            setOpened(null);
          }}
        />
      )}
    </Panel>
  );
}
