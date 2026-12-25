// The people behind a figure of the links' table, beside it (docs/decisions/0421-one-campaign-link-a-person.md): a
// link's, those a client or a partner referred, and those neither brought, each going to their page. A table at a desk,
// and on a phone a row each, searched and narrowed alike.

import { EmptyState } from "@maneman/ui/EmptyState";
import { Drawer } from "@maneman/ui/Drawer";
import { Initials } from "@maneman/ui/Initials";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { CellDetail } from "@maneman/ui/Table";
import { Narrowing, TableEnd } from "@maneman/ui/TableTools";
import { useLoad } from "@maneman/ui/useLoad";
import { useTableView, type Column, type TableView } from "@maneman/ui/useTableView";
import type { Answer } from "@maneman/web-kit/api";
import { useCallback, useId, type ReactNode } from "react";
import { channelNamed } from "@rules/policy/channels.ts";
import { dayOf, PeopleTable } from "../cohorts/index.ts";
import { campaignLinks } from "../content/campaign-links.ts";
import { clients } from "../content.ts";
import { calledOf, markOf } from "../lib/called.ts";
import { foundBy } from "../lib/found-by.ts";
import { useIsPhone } from "../lib/media.ts";
import { personPath } from "../route.ts";
import { campaignLinksApi, type LinkPerson, type OtherPerson, type ReferredPerson } from "./campaign-links-api.ts";

const copy = campaignLinks.people;

interface Person {
  readonly id: string;
  readonly name: string;
  readonly mobile: string | null;
  readonly city: string | null;
  readonly reached_at: string;
}

/** A list of people: its columns, and what it says of each beside their name. */
interface List<Row extends Person> {
  readonly columns: readonly Column<Row>[];
  readonly cell: (person: Row) => ReactNode;
  /** The same in a phone's row, after their city. */
  readonly words: (person: Row) => string;
}

const nameOf = (person: Person) => calledOf(person.name, person.mobile);
const NAME: Column<Person> = { label: copy.name, sort: nameOf };
const FIRST_TOUCH: Column<Person> = { label: copy.firstTouch, sort: (person) => person.reached_at };

const stageOf = (person: LinkPerson) => clients.stages[person.stage];
const ON_A_LINK: List<LinkPerson> = {
  columns: [NAME, { label: copy.stage, choice: stageOf }, FIRST_TOUCH],
  cell: stageOf,
  words: stageOf,
};

const named = (person: ReferredPerson) =>
  person.referrer_name === null ? null : calledOf(person.referrer_name, person.referrer_mobile);
const referrerOf = (person: ReferredPerson) => named(person) ?? copy.erased;
const REFERRED: List<ReferredPerson> = {
  columns: [
    NAME,
    { label: copy.referredBy, sort: referrerOf },
    { label: copy.from, choice: (person) => copy.referrers[person.referrer], beneath: true },
    FIRST_TOUCH,
  ],
  cell: (person) => (
    <>
      {referrerOf(person)}
      {named(person) !== null && <CellDetail>{copy.referrer[person.referrer]}</CellDetail>}
    </>
  ),
  words: (person) => copy.by(named(person), person.referrer),
};

const channelOf = (person: OtherPerson) => channelNamed(person.channel);
const NEITHER: List<OtherPerson> = {
  columns: [NAME, { label: copy.channel, choice: channelOf }, FIRST_TOUCH],
  cell: channelOf,
  words: channelOf,
};

/** A phone's rows keep the order they come in, the latest to reach us first: its tools are the search and the choice. */
const unsorted = <Row extends Person>(columns: readonly Column<Row>[]): readonly Column<Row>[] =>
  columns.map(({ sort: _sort, ...column }) => column);

function PhoneList<Row extends Person>({ view, list }: { view: TableView<Row>; list: List<Row> }) {
  if (view.total === 0) return <EmptyState look="panel" line={copy.none} />;
  return (
    <>
      <Narrowing view={view} label={copy.find} />
      {view.matching > 0 && (
        <ListRows label={copy.list}>
          {view.shown.map((person) => (
            <ListRow
              key={person.id}
              mark={<Initials name={markOf(nameOf(person))} small />}
              title={nameOf(person)}
              meta={[person.city, list.words(person)].filter((word) => word !== null).join(" · ")}
              end={dayOf(person.reached_at)}
              to={personPath(person.id)}
              chevron
            />
          ))}
        </ListRows>
      )}
      <TableEnd view={view} />
    </>
  );
}

function People<Row extends Person>(props: { list: List<Row>; people: readonly Row[]; titleId: string }) {
  const { list } = props;
  const phone = useIsPhone();
  const view = useTableView(props.people, phone ? unsorted(list.columns) : list.columns, {
    search: (person) => foundBy(person.name, person.mobile),
  });
  if (phone) return <PhoneList view={view} list={list} />;
  return (
    <PeopleTable
      view={view}
      titleId={props.titleId}
      words={copy}
      named={(person) => ({ id: person.id, name: nameOf(person), beneath: person.city })}
      cells={(person) => (
        <>
          <td>{list.cell(person)}</td>
          <td>{dayOf(person.reached_at)}</td>
        </>
      )}
    />
  );
}

/** The drawer, its title counting the people it lists, or before they come what the figure said. */
function ListDrawer<Row extends Person>(props: {
  list: List<Row>;
  read: () => Promise<Answer<{ readonly people: readonly Row[] }>>;
  figure: number;
  title: (count: number) => string;
  onClose: () => void;
}) {
  const titleId = useId();
  const [loaded, retry] = useLoad(props.read);
  const count = loaded.state === "loaded" ? loaded.value.people.length : props.figure;
  return (
    <Drawer titleId={titleId} title={props.title(count)} onClose={props.onClose}>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && <People list={props.list} people={loaded.value.people} titleId={titleId} />}
    </Drawer>
  );
}

interface Opened {
  /** What the figure pressed said. */
  readonly figure: number;
  readonly onClose: () => void;
}

export function LinkPeople({ id, name, ...opened }: Opened & { readonly id: string; readonly name: string }) {
  const read = useCallback(() => campaignLinksApi.people(id), [id]);
  return (
    <ListDrawer list={ON_A_LINK} read={read} title={(count) => campaignLinks.peopleFrom(count, name)} {...opened} />
  );
}

export const ReferredPeople = (opened: Opened) => (
  <ListDrawer list={REFERRED} read={campaignLinksApi.referred} title={copy.ofReferrals} {...opened} />
);

export const OtherPeople = (opened: Opened) => (
  <ListDrawer list={NEITHER} read={campaignLinksApi.neither} title={copy.ofNeither} {...opened} />
);
