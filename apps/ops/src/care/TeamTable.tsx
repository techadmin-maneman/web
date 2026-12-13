// The Care team's table (./CareTeam.tsx): a member a row, each opening their record, with how many clients the team has
// between them.

import { indiaClock } from "@maneman/web-kit/dates";
import { quantity, sumOf } from "@maneman/web-kit/figures";
import { plainRange } from "@maneman/web-kit/plain-date";
import { CellDetail, givesWay, Table } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd, TableTotal } from "@maneman/ui/TableTools";
import { TextButton } from "@maneman/ui/TextLink";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { care } from "../content/care.ts";
import type { CareMember } from "./care-api.ts";
import styles from "./care.module.css";
import { AlertsOf } from "./PhoneAlerts.tsx";

const copy = care.team;

/** A member's leave, as its days read. */
export const periodOf = (leave: CareMember["leave"][number]): string =>
  copy.period(...plainRange(leave.from, leave.to));

/** On shift, off it, or a day off; and who covers them while they are off. */
function stateOf(member: CareMember): string {
  if (!member.on_team) return copy.leftTeam;
  if (member.day_off) return copy.dayOff;
  return member.on_shift_since === null ? copy.offShift : copy.onShift(indiaClock(member.on_shift_since));
}

export function todayOf(member: CareMember): string {
  return member.covered_by === null ? stateOf(member) : stateOf(member) + copy.coveredBy(member.covered_by);
}

/** As the table narrows, a member's name goes beneath their e-mail address, then their alerts beneath their day. */
const NAME = "first";
const ALERTS = "third";

function MemberRow({ member, onOpen }: { member: CareMember; onOpen: () => void }) {
  const days = member.weekly_off.map((day) => copy.weekdays[day] ?? "").join(", ");
  return (
    <tr>
      <th scope="row" className={styles.who}>
        <TextButton compact aria-label={copy.open(member.email)} onClick={onOpen}>
          {member.email}
        </TextButton>
        <CellDetail once={NAME}>{member.name ?? copy.noName}</CellDetail>
      </th>
      <td className={givesWay(NAME)}>{member.name ?? copy.noName}</td>
      <td className={styles.figure}>{member.clients}</td>
      <td>{days === "" ? copy.noDaysOff : days}</td>
      <td>{member.leave.length === 0 ? copy.noLeave : member.leave.map(periodOf).join(", ")}</td>
      <td>
        {todayOf(member)}
        <CellDetail once={ALERTS} name={copy.columns.alerts}>
          <AlertsOf member={member} />
        </CellDetail>
      </td>
      <td className={givesWay(ALERTS)}>
        <AlertsOf member={member} />
      </td>
    </tr>
  );
}

const COLUMNS: readonly Column<CareMember>[] = [
  { label: copy.columns.member, sort: (member) => member.email },
  { label: copy.columns.name, sort: (member) => member.name ?? "", width: "short", givesWay: NAME },
  {
    label: copy.columns.clients,
    sort: (member) => member.clients,
    total: (team) => quantity(sumOf(team, (member) => member.clients)),
    figure: true,
    width: "count",
  },
  { label: copy.columns.daysOff, sort: (member) => member.weekly_off.length, width: "short" },
  { label: copy.columns.leave, sort: (member) => member.leave[0]?.from ?? "", width: "amount" },
  { label: copy.columns.today, sort: (member) => todayOf(member), choice: (member) => todayOf(member) },
  { label: copy.columns.alerts, sort: (member) => member.alert_devices, width: "amount", givesWay: ALERTS },
];

/** The team a member a row, each column sorting, narrowed by where each is today. */
export function TeamTable({ team, onOpen }: { team: readonly CareMember[]; onOpen: (email: string) => void }) {
  const view = useTableView(team, COLUMNS, { search: (member) => `${member.email} ${member.name ?? ""}` });
  return (
    <>
      <Narrowing view={view} label={copy.find} />
      <Table>
        <thead>
          <tr>
            <SortHeads view={view} />
          </tr>
        </thead>
        <tbody>
          {view.shown.map((member) => (
            <MemberRow
              key={member.email}
              member={member}
              onOpen={() => {
                onOpen(member.email);
              }}
            />
          ))}
        </tbody>
        <TableTotal view={view} />
      </Table>
      <TableEnd view={view} />
    </>
  );
}
