// The tasks that left the board, on a tab of their own (docs/decisions/0434-task-exits.md): what each was, whom it was
// about, how it left, who cleared it and when, over some days, the newest first. At a desk a table; on a phone a list;
// a row opens the same, read only, in a drawer. Narrowed as Activity is, each pill applying as it is chosen.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import type { Choice } from "@maneman/ui/Field";
import { DescriptionList } from "@maneman/ui/DescriptionList";
import { Drawer } from "@maneman/ui/Drawer";
import { EmptyState } from "@maneman/ui/EmptyState";
import { SelectField } from "@maneman/ui/FieldRows";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { NoValue } from "@maneman/ui/NoValue";
import { Panel } from "@maneman/ui/Panel";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { CellDetail, givesWay, RowOpener, Table, TableScroll } from "@maneman/ui/Table";
import { PeriodRange } from "@maneman/ui/TableTools";
import { ClearButton, Toolbar } from "@maneman/ui/Toolbar";
import { useLoad } from "@maneman/ui/useLoad";
import { WholeWords } from "@maneman/ui/WholeWords";
import { apiNow } from "@maneman/web-kit/clock";
import { addDays, clockOf, indiaDate, todayInIndia } from "@maneman/web-kit/dates";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { plainDay } from "@maneman/web-kit/plain-date";
import { isWrittenTask } from "@rules/policy/tasks.ts";
import { useCallback, useId, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { components } from "../api-schema.ts";
import type { Task } from "../api.ts";
import { CLOSE, shell, tasks } from "../content.ts";
import { activity } from "../content/activity.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { whoami } from "../lib/access.ts";
import { calledOf } from "../lib/called.ts";
import { useCity } from "../lib/city.ts";
import { useIsPhone } from "../lib/media.ts";
import { nameIn } from "../lib/chat-called.ts";
import { orderCalled, patchCalled, taskClientPath, technicianOf, visitCalled } from "../lib/task-links.ts";
import { staffName } from "../lib/who.ts";
import { subOf } from "./task-subs.ts";
import { tasksApi, type DoneAsked } from "./tasks-api.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./tasks-screen.module.css";

type DoneTask = components["schemas"]["DoneTask"];
type Done = components["schemas"]["TasksDone"];

const copy = tasks.done;
const groups = tasks.groups as Readonly<Record<string, string>>;

interface Filters {
  readonly from: string;
  readonly to: string;
  readonly group: NonNullable<DoneAsked["group"]> | "";
  readonly how: NonNullable<DoneAsked["how"]> | "";
  readonly by: string;
}

/** The last seven days, today's included: where Done opens, and what Clear takes it back to. */
function lastWeek(): Filters {
  const today = todayInIndia(apiNow());
  return { from: addDays(today, -6), to: today, group: "", how: "", by: "" };
}

const narrows = (filters: Filters, opened: Filters) =>
  (Object.keys(filters) as (keyof Filters)[]).some((name) => filters[name] !== opened[name]);

/** "Today, 3:40 pm" or "Tue 15 Sep, 11:05 am", its day and time each whole. */
function whenWords(at: string): string {
  const day = indiaDate(at);
  return `${keptWhole(day === todayInIndia(apiNow()) ? tasks.snooze.today : plainDay(day))}, ${keptWhole(clockOf(at))}`;
}

function howWords(done: DoneTask): string | null {
  if (done.how === null) return null;
  if (done.how === "closed" && done.reason !== null) return copy.closed(done.reason);
  return copy.hows[done.how];
}

/** The client it was about, by name, or by number for one who has given none; erased for one erased since. */
function clientWords({ person, erased }: DoneTask): string | null {
  if (person !== null) return calledOf(person.name, person.mobile ?? null);
  return erased ? tasks.disputeErased : null;
}

/** What a task written by hand asks for: its second line, never its name. */
const writtenWords = ({ group, detail }: DoneTask): string | null => (isWrittenTask(group) ? detail : null);

/** What the board calls a task about nobody. */
function nobodysWords({ group, facts, detail, opened_at: since }: DoneTask): string | null {
  if (detail !== null) return tasks.write.noClient;
  if (group === "no_show_dispute") return tasks.disputeErased;
  if (facts === undefined) return null;
  if (facts.group === "unanswered_chat" || facts.group === "lead_chat") return nameIn({ person: null, ...facts });
  const called = technicianOf({ facts }) ?? orderCalled(facts) ?? patchCalled(facts);
  return called ?? (since === null ? null : visitCalled(facts, since));
}

/** Whom it was about, or what the board called a task about nobody; null where nothing of either was kept. */
const subjectWords = (done: DoneTask): string | null => clientWords(done) ?? nobodysWords(done);

function Subject({ done }: { readonly done: DoneTask }) {
  if (done.person === null) return said(subjectWords(done));
  return <OpsLink to={taskClientPath(done.group, done.person.id)}>{subjectWords(done)}</OpsLink>;
}

/** Who cleared it: "You", a member of staff whole, the client by name, a technician by theirs, or the system. */
function byWords(done: DoneTask, me: string | null): string | null {
  const { by } = done;
  if (by === null) return null;
  if (by.kind === "staff") return by.email === me ? tasks.snooze.you : staffName(by.email);
  if (by.kind === "client") return clientWords(done);
  if (by.kind === "technician") return by.name === "" ? null : by.name;
  return shell.serviceToken;
}

const said = (words: string | null): ReactNode => words ?? <NoValue />;

/** Its second line as the board gave it as it left; none where nothing recorded what it turned on. */
function subWords(done: DoneTask): string | undefined {
  const { facts, due, opened_at: since } = done;
  if (facts === undefined || due === null || since === null) return undefined;
  if (isWrittenTask(done.group) && done.detail === null) return undefined;
  const task: Task = { id: done.id, person: done.person, facts, detail: done.detail, since, due, owner: null };
  return subOf(task, new Date(done.closed_at));
}

/** Everyone, the system, then each member of staff who cleared one, by name; one picked stays listed. */
function byChoices(staff: readonly string[], picked: string): Choice[] {
  const listed = picked === "" || picked === "system" || staff.includes(picked) ? staff : [...staff, picked];
  return [
    ["", copy.everyone],
    ["system", shell.serviceToken],
    ...listed.map((email): Choice => [email, staffName(email), activity.filters.byName]),
  ];
}

function Narrow(props: {
  readonly filters: Filters;
  readonly opened: Filters;
  readonly present: readonly string[];
  readonly staff: readonly string[];
  readonly onApply: (filters: Filters) => void;
}) {
  const { filters, opened, onApply } = props;
  const present =
    filters.group === "" || props.present.includes(filters.group) ? props.present : [...props.present, filters.group];
  const what: Choice[] = [["", copy.allTasks], ...present.map((group): Choice => [group, groups[group] ?? group])];
  const how: Choice[] = [["", copy.anyHow], ...Object.entries(copy.hows).map(([key, words]): Choice => [key, words])];
  const chosen = (name: "group" | "how" | "by") => ({
    value: filters[name],
    onChange: (value: string) => {
      onApply({ ...filters, [name]: value });
    },
  });
  return (
    <Toolbar label={tasks.filters.label}>
      <PeriodRange
        period={{ from: filters.from, to: filters.to }}
        onPeriod={({ from, to }) => {
          onApply({ ...filters, from, to });
        }}
      />
      <SelectField pill label={tasks.columns.what} choices={what} {...chosen("group")} />
      <SelectField pill label={copy.how} choices={how} {...chosen("how")} />
      <SelectField pill label={copy.by} choices={byChoices(props.staff, filters.by)} {...chosen("by")} />
      {narrows(filters, opened) && (
        <ClearButton
          onClear={() => {
            onApply(opened);
          }}
        />
      )}
    </Toolbar>
  );
}

interface Shown {
  readonly shown: readonly DoneTask[];
  readonly me: string | null;
  readonly onOpen: (done: DoneTask) => void;
}

/** One row: By stands beneath How where the table has no room for its column. */
function DoneRow({ done, me, onOpen }: { readonly done: DoneTask } & Omit<Shown, "shown">) {
  const by = byWords(done, me);
  return (
    <tr>
      <th scope="row">
        <RowOpener
          meta={subWords(done)}
          onOpen={() => {
            onOpen(done);
          }}
        >
          {groups[done.group]}
        </RowOpener>
      </th>
      <td>
        <Subject done={done} />
      </td>
      <td>
        {said(howWords(done))}
        {by !== null && <CellDetail once="early">{by}</CellDetail>}
      </td>
      <td className={givesWay("early")}>{said(by)}</td>
      <td>{whenWords(done.closed_at)}</td>
    </tr>
  );
}

/** Snoozed's table, its What cell opening the row, with no action column. */
function DoneTable({ shown, ...row }: Shown) {
  return (
    <TableScroll labelledBy="tasks-done">
      <Table fixed className={styles.done}>
        <thead>
          <tr>
            <th scope="col">{tasks.columns.what}</th>
            <th scope="col">{tasks.columns.who}</th>
            <th scope="col">{copy.how}</th>
            <th scope="col" className={givesWay("early")}>
              {copy.by}
            </th>
            <th scope="col">{copy.when}</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((done) => (
            <DoneRow key={done.id} done={done} {...row} />
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}

/** Whom it was about, what one written by hand asked for, and how it left; the table's dash for who or how not kept. */
function listMeta(done: DoneTask): ReactNode {
  const [who, what, how] = [subjectWords(done), writtenWords(done), howWords(done)];
  if (who !== null && how !== null) return <WholeWords text={dotted(who, ...(what === null ? [] : [what]), how)} />;
  return (
    <>
      {who === null ? <NoValue /> : <WholeWords text={dotted(who)} />}
      {"\u00a0· "}
      {how === null ? <NoValue /> : <WholeWords text={how} />}
    </>
  );
}

/** On a phone: Snoozed's list. */
function DoneList({ shown, onOpen }: Shown) {
  return (
    <ListRows inPanel>
      {shown.map((done) => (
        <ListRow
          key={done.id}
          title={groups[done.group]}
          meta={listMeta(done)}
          end={whenWords(done.closed_at)}
          endTone="muted"
          onClick={() => {
            onOpen(done);
          }}
        />
      ))}
    </ListRows>
  );
}

/** Snoozed's drawer, read only: nothing to do in it. */
function DoneDrawer({ done, me, onDismiss }: { done: DoneTask; me: string | null; onDismiss: () => void }) {
  const titleId = useId();
  return createPortal(
    <Drawer
      titleId={titleId}
      title={subjectWords(done) ?? groups[done.group]}
      sub={subWords(done)}
      close={CLOSE}
      onDismiss={onDismiss}
    >
      <DescriptionList
        layout="list"
        items={[
          { term: tasks.columns.what, details: groups[done.group] },
          { term: tasks.columns.who, details: <Subject done={done} /> },
          { term: copy.opened, details: done.opened_at === null ? <NoValue /> : whenWords(done.opened_at) },
          { term: copy.left, details: whenWords(done.closed_at) },
          { term: copy.how, details: said(howWords(done)) },
          { term: copy.by, details: said(byWords(done, me)) },
        ]}
      />
    </Drawer>,
    document.body,
  );
}

/** Done as it was last read, kept while it is read again, so its filters stand still. */
function useLastDone(answer: Done | null): Done | null {
  const [kept, setKept] = useState(answer);
  if (answer !== null && answer !== kept) setKept(answer);
  return answer ?? kept;
}

/** What the filters ask the API: each left open is left out. */
function askedOf(filters: Filters, city: string | null): DoneAsked {
  const asked: DoneAsked = {};
  if (filters.from !== "") asked.from = filters.from;
  if (filters.to !== "") asked.to = filters.to;
  if (city !== null) asked.city = city;
  if (filters.group !== "") asked.group = filters.group;
  if (filters.how !== "") asked.how = filters.how;
  if (filters.by !== "") asked.by = filters.by;
  return asked;
}

/** Activity's own, where the kind, way out or person chosen finds none. */
const NOTHING_MATCHES = <EmptyState look="panel" icon={ACTION_ICONS.search} line={copy.noMatch} />;

export function DoneTasks() {
  const [signedIn] = useLoad(whoami);
  const me = signedIn.state === "loaded" ? signedIn.value.signed_in_as : null;
  const [opened] = useState(lastWeek);
  const [filters, setFilters] = useState(opened);
  const [open, setOpen] = useState<string | null>(null);
  const phone = useIsPhone();
  const { city } = useCity();
  const query = useMemo(() => askedOf(filters, city), [filters, city]);
  const [loaded, retry] = useLoad(
    useCallback(() => tasksApi.done(query), [query]),
    `tasks-done ${JSON.stringify(query)}`,
  );
  const answer = loaded.state === "loaded" ? loaded.value : null;
  const last = useLastDone(answer);
  const shown = answer?.tasks ?? [];
  const opening = shown.find((done) => done.id === open);
  const chosen = filters.group !== "" || filters.how !== "" || filters.by !== "";
  const onOpen = (done: DoneTask) => {
    setOpen(done.id);
  };
  return (
    <div className={styles.board}>
      <Narrow
        filters={filters}
        opened={opened}
        present={last?.groups ?? []}
        staff={last?.staff ?? []}
        onApply={setFilters}
      />
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {answer !== null && (
        <Panel titleId="tasks-done" title={copy.title}>
          {shown.length === 0 && (chosen ? NOTHING_MATCHES : <EmptyState look="panel" line={copy.none} />)}
          {shown.length > 0 && !phone && <DoneTable shown={shown} me={me} onOpen={onOpen} />}
          {shown.length > 0 && phone && <DoneList shown={shown} me={me} onOpen={onOpen} />}
        </Panel>
      )}
      {answer?.truncated === true && <p className={typeLook("body", styles.note)}>{copy.more(shown.length)}</p>}
      {opening !== undefined && (
        <DoneDrawer
          done={opening}
          me={me}
          onDismiss={() => {
            setOpen(null);
          }}
        />
      )}
    </div>
  );
}
