// Clients narrowed to those who wear another brand's hair patch
// (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md): whose it is, how they came to be marked, the services
// of it we have done, and when the next falls due or is booked, the soonest first.

import { Badge } from "@maneman/ui/Badge";
import { Initials } from "@maneman/ui/Initials";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { NoValue } from "@maneman/ui/NoValue";
import { RowHead } from "@maneman/ui/RowHead";
import { CellDetail, givesWay, rowRule, Table, TableScroll } from "@maneman/ui/Table";
import { textLinkLook } from "@maneman/ui/TextLink";
import { apiNow } from "@maneman/web-kit/clock";
import { indiaDate, todayInIndia } from "@maneman/web-kit/dates";
import { areaWhole, dotted } from "@maneman/web-kit/kept-whole";
import { hasName } from "@rules/lib/person-name.ts";
import type { ClientList as Listed } from "../api.ts";
import { clients } from "../content.ts";
import { ownPatchList as words } from "../content/own-patch-list.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { calledOf } from "../lib/called.ts";
import { STAGE_TONES } from "../lib/client-states.ts";
import { dayNear } from "../lib/day-near.ts";
import { brandWords, dayGone, kindWords } from "../lib/own-patch-words.ts";
import { phoneWords } from "../lib/phone.ts";
import { staffName } from "../lib/who.ts";
import { personPath } from "../route.ts";
import styles from "./client-list.module.css";

type Client = Listed["clients"][number];
type OwnPatch = NonNullable<Client["own_patch"]>;

const copy = clients.list;

/**
 * As the table narrows, the city goes beneath the name; then when they were added and what we have done, beneath the
 * patch; then its last service, beneath when the next is due.
 */
const CITY = "early";
const HISTORY = "first";
const LAST = "third";

/** Who recorded the first one of theirs, or where it was recorded; null for one from before either was kept. */
function addedBy({ added_by: by, added_from: from }: OwnPatch, named = words.addedFrom): string | null {
  if (by !== null) return staffName(by);
  return from === null || from === "console" ? null : named[from];
}

/** When they are next seen or due, whether that is a visit booked, and whether its day has gone by. */
interface NextDue {
  readonly day: string | null;
  readonly booked: boolean;
  readonly late: boolean;
}

function nextDueOf(client: Client, patch: OwnPatch, today: string): NextDue {
  const visit = client.next_visit === null ? null : indiaDate(client.next_visit);
  const day = visit ?? patch.next_service_on;
  return { day, booked: visit !== null, late: !client.under_way && day !== null && day < today };
}

/** The day itself, over what it is where it is a visit: booked, under way, or past its day and not closed. */
function Due({ client, due, today }: { client: Client; due: NextDue; today: string }) {
  if (due.day === null) return <NoValue />;
  return (
    <>
      <span className={due.late ? styles.late : undefined}>{dayNear(due.day, today)}</span>
      {due.booked && <CellDetail>{client.under_way ? copy.underWay : words.booked}</CellDetail>}
    </>
  );
}

function PhoneRow({ client, patch, today }: { client: Client; patch: OwnPatch; today: string }) {
  const due = nextDueOf(client, patch, today);
  const day = due.day === null ? null : dayNear(due.day, today);
  const when = day === null || due.booked ? day : words.due(day);
  return (
    <ListRow
      mark={<Initials name={client.name} small />}
      title={calledOf(client.name, client.mobile)}
      meta={dotted(areaWhole(brandWords(patch)), client.city)}
      end={<span className={styles.listEnd}>{client.under_way ? copy.underWay : (when ?? <NoValue />)}</span>}
      endTone={due.late ? "error" : "muted"}
      rule={due.late ? "error" : undefined}
      to={personPath(client.id)}
    />
  );
}

function Row({ client, patch, today }: { client: Client; patch: OwnPatch; today: string }) {
  const due = nextDueOf(client, patch, today);
  const added = dayGone(indiaDate(patch.added_at), today);
  const by = addedBy(patch);
  const then = addedBy(patch, words.addedThen);
  const last = patch.last_service_on === null ? <NoValue /> : dayGone(patch.last_service_on, today);
  return (
    <tr className={rowRule(due.late ? "error" : undefined)}>
      <RowHead
        meta={
          <>
            {hasName(client.name) && phoneWords(client.mobile)}
            {client.city !== null && <CellDetail once={CITY}>{client.city}</CellDetail>}
          </>
        }
        mark={<Initials name={client.name} small />}
      >
        <OpsLink className={textLinkLook({ compact: true })} to={personPath(client.id)}>
          {calledOf(client.name, client.mobile)}
        </OpsLink>
      </RowHead>
      <td className={givesWay(CITY)}>{client.city ?? <NoValue />}</td>
      <td>
        {brandWords(patch)}
        <CellDetail>{kindWords(patch)}</CellDetail>
        <CellDetail once={HISTORY} name={words.added}>
          {then === null ? added : `${added}, ${then}`}
        </CellDetail>
        <CellDetail once={HISTORY} name={words.servicesDone}>
          {patch.services_done}
        </CellDetail>
      </td>
      <td className={givesWay(HISTORY)}>
        {added}
        {by !== null && <CellDetail>{by}</CellDetail>}
      </td>
      <td className={givesWay(HISTORY)}>{patch.services_done}</td>
      <td className={givesWay(LAST)}>{last}</td>
      <td>
        <Due client={client} due={due} today={today} />
        <CellDetail once={LAST} name={words.lastService}>
          {last}
        </CellDetail>
      </td>
      <td>
        <Badge tone={STAGE_TONES[client.stage]}>{clients.stages[client.stage]}</Badge>
      </td>
    </tr>
  );
}

export function OwnPatchList(props: { readonly clients: readonly Client[]; readonly phone: boolean }) {
  const today = todayInIndia(apiNow());
  const listed = props.clients.flatMap((client) =>
    client.own_patch === null ? [] : [{ client, patch: client.own_patch }],
  );
  if (props.phone)
    return (
      <ListRows label={clients.title} inPanel>
        {listed.map(({ client, patch }) => (
          <PhoneRow key={client.id} client={client} patch={patch} today={today} />
        ))}
      </ListRows>
    );
  return (
    <TableScroll labelledBy="all-clients">
      <Table>
        <thead>
          <tr>
            <th scope="col">{copy.name}</th>
            <th scope="col" className={givesWay(CITY)}>
              {copy.city}
            </th>
            <th scope="col">{words.patch}</th>
            <th scope="col" className={givesWay(HISTORY)}>
              {words.added}
            </th>
            <th scope="col" className={givesWay(HISTORY)}>
              {words.servicesDone}
            </th>
            <th scope="col" className={givesWay(LAST)}>
              {words.lastService}
            </th>
            <th scope="col">{words.nextDue}</th>
            <th scope="col">{copy.stage}</th>
          </tr>
        </thead>
        <tbody>
          {listed.map(({ client, patch }) => (
            <Row key={client.id} client={client} patch={patch} today={today} />
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}
