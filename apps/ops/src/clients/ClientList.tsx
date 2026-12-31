// Everyone fitted in the caller's cities, or the city chosen in the header (ADR 0225), beneath the search: the soonest
// next visit first, then those with none, newest first (GET /api/clients), each with what waits for them on Tasks.
// Its view (docs/decisions/0307-the-people-rulings.md), its filters (./ClientFilters.tsx) and the page are kept in the
// address, so a list narrowed one way can be kept as a bookmark and sent to a colleague: "/clients?view=booked".

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { ToggleGroup } from "@maneman/ui/ToggleGroup";
import { Badge } from "@maneman/ui/Badge";
import { Initials } from "@maneman/ui/Initials";
import { NoValue } from "@maneman/ui/NoValue";
import { textLinkLook } from "@maneman/ui/TextLink";
import { Panel } from "@maneman/ui/Panel";
import { EmptyState } from "@maneman/ui/EmptyState";
import {
  CellDetail,
  columnWidth,
  FIGURE,
  RowHead,
  rowRule,
  type RuleTone,
  Table,
  TableScroll,
} from "@maneman/ui/Table";
import { ListRow, ListRows, type EndTone } from "@maneman/ui/ListRow";
import { useIsPhone } from "../lib/media.ts";
import { useLoad } from "@maneman/ui/useLoad";
import { clockOf, indiaDate, todayInIndia } from "@maneman/web-kit/dates";
import { hasName } from "@rules/lib/person-name.ts";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { type ClientList as Listed, type ClientListQuery, type TaskGroup, type Tasks } from "../api.ts";
import { useHeaderSub } from "../frame/PageHead.tsx";
import { useAccess } from "../lib/access.ts";
import { dueRule } from "../lib/due.ts";
import { useTaskBoard } from "../lib/waiting.ts";
import { rupees } from "@maneman/web-kit/money";
import { OpsLink } from "../frame/Shell.tsx";
import { clients, tasks } from "../content.ts";
import { useCity } from "../lib/city.ts";
import { calledOf } from "../lib/called.ts";
import { phoneWords } from "../lib/phone.ts";
import { RowEnd } from "../lib/RowEnd.tsx";
import { personPath } from "../route.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { classes } from "@maneman/ui/classes";
import styles from "./client-list.module.css";
import { ClientFilters } from "./ClientFilters.tsx";
import { OwnPatchList } from "./OwnPatchList.tsx";
import { clientsApi } from "./clients-api.ts";
import { clientQueryOf, keepClientQuery } from "./clients-asked.ts";
import { filtersOn, ListNarrowing } from "../lib/ListNarrowing.tsx";
import { ListPages, useListPages } from "../lib/list-pages.tsx";
import { apiNow } from "@maneman/web-kit/clock";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { plainDay } from "@maneman/web-kit/plain-date";
import { Late } from "../lib/Left.tsx";
import { STATE_TONES } from "../lib/state-tones.ts";

const copy = clients.list;

/** How many the API lists a page (src/domain/clients/client-list.ts). */
const CLIENTS_PER_PAGE = 50;
/** What the list is narrowed to; those not fitted yet have a page of their own (../leads/LeadsScreen.tsx). */
const VIEWS = ["booked", "nothing_booked", "needs"] as const;

type Counts = NonNullable<Listed["counts"]>;

function Narrow({
  query,
  counts,
  onQuery,
}: {
  query: ClientListQuery;
  counts: Counts | null;
  onQuery: (query: ClientListQuery) => void;
}) {
  // A narrowing changed starts the list again from its first page.
  const choose = (view: ClientListQuery["view"]) => {
    const { view: _, cursor: __, ...rest } = query;
    onQuery(view === undefined ? rest : { ...rest, view });
  };
  return (
    <ToggleGroup className={styles.listStates} label={copy.view}>
      {(["", ...VIEWS] as const).map((view) => (
        <ToggleButton
          key={view}
          pressed={(query.view ?? "") === view}
          count={view === "" ? undefined : (counts?.[view] ?? undefined)}
          onClick={() => {
            choose(view === "" ? undefined : view);
          }}
        >
          {view === "" ? tasks.filters.views.all : copy.views[view]}
        </ToggleButton>
      ))}
    </ToggleGroup>
  );
}

/**
 * Their next visit, "Thu 24 Sep, 10:30 am"; under way, once one has begun; overdue, past its day; or none booked.
 * `parts` where its time may go beneath its day, as at a phone row's end.
 */
function nextVisitOf(client: Listed["clients"][number], today: string, parts = false): ReactNode {
  if (client.under_way) return copy.underWay;
  if (client.next_visit === null) return <NoValue />;
  const day = indiaDate(client.next_visit);
  if (day < today) return copy.overdue(plainDay(day));
  // A day in another year says it, and is the longer for it: its time goes beneath where the column is short.
  const [on, at] = [keptWhole(`${plainDay(day)},`), keptWhole(clockOf(client.next_visit))];
  return !parts && day.slice(0, 4) === today.slice(0, 4) ? `${on}\u00a0${at}` : `${on} ${at}`;
}

/** The task waiting longest on a client, by when it falls due, from the board the navigation reads. */
interface Need {
  readonly group: TaskGroup["group"];
  readonly due: string;
}

type Needs = ReadonlyMap<string, Need>;

function needsOf(board: Tasks | null): Needs {
  const needs = new Map<string, { group: TaskGroup["group"]; due: string }>();
  for (const group of board?.groups ?? [])
    for (const task of group.tasks) {
      const person = task.person?.id;
      const was = person === undefined ? undefined : needs.get(person);
      if (person !== undefined && (was === undefined || task.due < was.due))
        needs.set(person, { group: group.group, due: task.due });
    }
  return needs;
}

/** Their stage, and the package they are on beside it: "Active · Natural hair patch". */
const stageOf = (client: Listed["clients"][number]): string => dotted(clients.stages[client.stage], client.package);

/** Their stage as a pill, and the package they are on beneath it. */
function Stage({ client }: { client: Listed["clients"][number] }) {
  return (
    <>
      <Badge tone={STATE_TONES.stage[client.stage]}>{clients.stages[client.stage]}</Badge>
      {client.package !== null && <CellDetail>{client.package}</CellDetail>}
    </>
  );
}

/** A next visit past its day and not yet begun. */
const isOverdue = (client: Listed["clients"][number], today: string): boolean =>
  !client.under_way && client.next_visit !== null && indiaDate(client.next_visit) < today;

/** A row's rule: an overdue visit in the error's tone, else how late their oldest task is, or amber for one open. */
function ruleOf(client: Listed["clients"][number], need: Need | undefined, now: Date): RuleTone | undefined {
  if (isOverdue(client, todayInIndia(now.getTime()))) return "error";
  return need === undefined ? undefined : (dueRule(need.due, now) ?? "attention");
}

/** A row's end on a phone: late in the error's red, a task in amber, a next visit muted. */
function endToneOf(rule: RuleTone | undefined, need: Need | undefined): EndTone {
  if (rule === "error") return STATE_TONES.due.overdue;
  return need === undefined ? "muted" : STATE_TONES.due.open;
}

/** On a phone, a row each: their name over where they stand and their city, and what waits for them or when next. */
function PhoneRows({ listed, needs }: { listed: Listed; needs: Needs }) {
  const now = new Date(apiNow());
  return (
    <ListRows label={clients.title} inPanel>
      {listed.clients.map((client) => {
        const need = needs.get(client.id);
        const rule = ruleOf(client, need, now);
        return (
          <ListRow
            key={client.id}
            mark={<Initials name={client.name} small />}
            title={calledOf(client.name, client.mobile)}
            meta={dotted(stageOf(client), client.city)}
            end={
              <RowEnd>
                {need === undefined ? nextVisitOf(client, todayInIndia(now.getTime()), true) : tasks.groups[need.group]}
              </RowEnd>
            }
            endTone={endToneOf(rule, need)}
            rule={rule}
            to={personPath(client.id)}
          />
        );
      })}
    </ListRows>
  );
}

function Rows({ listed, needs, query }: { listed: Listed; needs: Needs; query: ClientListQuery }) {
  const today = todayInIndia(apiNow());
  const now = new Date(apiNow());
  const phone = useIsPhone();
  // None at all is said plainly; none in a view that narrowed the list, with the magnifier a search that found none draws.
  if (listed.clients.length === 0 && listed.counts?.all === 0 && filtersOn(query, "view") === 0)
    return <EmptyState look="panel" line={copy.noneYet} />;
  if (listed.clients.length === 0) return <EmptyState look="panel" icon={ACTION_ICONS.search} line={copy.none} />;
  if (query.hair_patch === "own") return <OwnPatchList clients={listed.clients} phone={phone} />;
  if (phone) return <PhoneRows listed={listed} needs={needs} />;
  return (
    <TableScroll labelledBy="all-clients">
      <Table>
        <thead>
          <tr>
            <th scope="col">{copy.name}</th>
            <th scope="col" className={columnWidth("short")}>
              {copy.city}
            </th>
            <th scope="col" className={columnWidth("state")}>
              {copy.stage}
            </th>
            <th scope="col" className={columnWidth("amount")}>
              {copy.nextVisit}
            </th>
            <th scope="col" className={columnWidth("state")}>
              {copy.needs}
            </th>
            <th scope="col" className={classes(FIGURE, columnWidth("amount"))}>
              {clients.glance.paid}
            </th>
          </tr>
        </thead>
        <tbody>
          {listed.clients.map((client) => {
            const need = needs.get(client.id);
            const rule = ruleOf(client, need, now);
            return (
              <tr key={client.id} className={rowRule(rule)}>
                <RowHead
                  meta={hasName(client.name) ? phoneWords(client.mobile) : undefined}
                  mark={<Initials name={client.name} small />}
                >
                  <OpsLink className={textLinkLook({ compact: true })} to={personPath(client.id)}>
                    {calledOf(client.name, client.mobile)}
                  </OpsLink>
                </RowHead>
                <td>{client.city ?? <NoValue />}</td>
                <td>
                  <Stage client={client} />
                </td>
                <td className={styles.nextVisit}>
                  {isOverdue(client, today) ? <Late>{nextVisitOf(client, today)}</Late> : nextVisitOf(client, today)}
                </td>
                <td>
                  {need !== undefined && (
                    <Badge tone={rule === "error" ? STATE_TONES.due.overdue : STATE_TONES.due.open}>
                      {tasks.groups[need.group]}
                    </Badge>
                  )}
                </td>
                <td className={FIGURE}>{client.paid === 0 ? <NoValue /> : keptWhole(rupees(client.paid))}</td>
              </tr>
            );
          })}
        </tbody>
      </Table>
    </TableScroll>
  );
}

/** The counts the first page gave, kept while later pages, which give none, are read. */
function useCounts(given: Counts | null): Counts | null {
  const [kept, setKept] = useState<Counts | null>(given);
  useEffect(() => {
    if (given !== null) setKept(given);
  }, [given]);
  return given ?? kept;
}

/** What the list may be narrowed to of what is ours to change, kept while it is read again. */
function useOffered(given: Listed | null): Listed | null {
  const [kept, setKept] = useState(given);
  if (given !== null && given !== kept) setKept(given);
  return given ?? kept;
}

/** The list asked for in a city: its view, the city, then its page, as the address once had them. */
function inCity(query: ClientListQuery, city: string | null): ClientListQuery {
  if (city === null) return query;
  const { cursor, ...narrowed } = query;
  return { ...narrowed, city, ...(cursor === undefined ? {} : { cursor }) };
}

interface ListProps {
  readonly search: ReactNode;
  readonly instead: ReactNode | null;
}

/**
 * The list for the city chosen in the header, drawn afresh when another is chosen: from the page the address names
 * the first time, and from the first page after that.
 */
export function ClientList(props: ListProps) {
  const { city } = useCity();
  const first = useRef(city);
  return <CityList key={city ?? ""} city={city} paged={city === first.current} {...props} />;
}

function CityList({ search, instead, city, paged }: ListProps & { city: string | null; paged: boolean }) {
  const pages = useListPages(() => {
    const opening = clientQueryOf(location.search, paged);
    // Another city's list starts at its first page, and the address says so.
    if (!paged) keepClientQuery(opening);
    return opening;
  }, keepClientQuery);
  const { query } = pages;
  const asked = inCity(query, city);
  const [loaded, retry] = useLoad(
    useCallback(() => clientsApi.clientList(inCity(query, city)), [query, city]),
    `clients ${JSON.stringify(asked)}`,
  );
  const counts = useCounts(loaded.state === "loaded" ? loaded.value.counts : null);
  const offered = useOffered(loaded.state === "loaded" ? loaded.value : null);
  const board = useTaskBoard(useAccess().mayCall("GET /api/tasks"));
  const needs = useMemo(() => needsOf(board), [board]);
  useHeaderSub(counts === null ? undefined : copy.sub(counts.all, counts.needs));
  return (
    <>
      <ListNarrowing
        label={copy.narrow}
        findLabel={copy.find}
        search={search}
        views={instead === null && <Narrow query={query} counts={counts} onQuery={pages.change} />}
        filters={instead === null ? <ClientFilters query={query} offered={offered} onQuery={pages.change} /> : null}
        on={filtersOn(query, "view")}
      />
      <Panel titleId="all-clients" title={clients.title}>
        {instead}
        {instead === null && loaded.state === "loading" && <PanelLoading />}
        {instead === null && loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
        {instead === null && loaded.state === "loaded" && (
          <>
            <Rows listed={loaded.value} needs={needs} query={query} />
            <ListPages
              pages={pages}
              nextCursor={loaded.value.next_cursor}
              shown={{
                rows: loaded.value.clients.length,
                perPage: CLIENTS_PER_PAGE,
                total: counts?.[query.view ?? "all"] ?? undefined,
              }}
            />
          </>
        )}
      </Panel>
    </>
  );
}
