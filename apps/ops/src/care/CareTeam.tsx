// The Care team on the Messages page (docs/decisions/0134-care-cover.md, 0136-care-names.md): each member's name as
// clients know it, clients, weekly days off and leave, and who covers them today. A member's row opens their record
// beside the table, where a Customer Care manager changes the name and the days off where they read, adds or cancels
// leave, and moves every client to another member (docs/decisions/0212-editing-in-place.md).

import { plainRange } from "@maneman/web-kit/plain-date";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Button, RowButton } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Checkbox, DateInput, Field, Select } from "@maneman/ui/Field";
import { EditableRow } from "@maneman/ui/EditableRow";
import { Note } from "@maneman/ui/Note";
import { Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { TextButton } from "@maneman/ui/TextLink";
import { useLiveLoad } from "@maneman/ui/useLoad";
import { useWrite } from "../lib/write.ts";
import { indiaClock } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import { useCallback, useState } from "react";
import { AddForm } from "@maneman/ui/AddForm";
import { ReadRow, TextRow } from "@maneman/ui/RecordRows";
import { EDITING } from "../content/common.ts";
import { care } from "../content/care.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { settingsPath } from "../route.ts";
import { useAccess } from "../lib/access.ts";
import { LeaveKindField, type LeaveKind } from "../lib/LeaveKind.tsx";
import { Refused } from "@maneman/ui/Refusal";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { careApi, type CareMember } from "./care-api.ts";
import form from "@maneman/ui/forms.module.css";
import styles from "./care.module.css";
import { FormActions } from "@maneman/ui/FormActions";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { AlertsOf, PhoneAlerts } from "./PhoneAlerts.tsx";

const copy = care.team;

type Leave = CareMember["leave"][number];

const periodOf = (leave: Leave): string => copy.period(...plainRange(leave.from, leave.to));

/** Sends a change, saying why it was refused; `onDone` once it went. */
const useSend = (onDone: () => void) => useWrite<unknown>(onDone);

/** The weekdays a member is off, changed where they read. */
function DaysOff({
  member,
  mayChange,
  onSaved,
}: {
  member: CareMember;
  mayChange: boolean;
  onSaved: () => Promise<void>;
}) {
  const days = member.weekly_off.map((day) => copy.weekdays[day] ?? "").join(", ");
  return (
    <EditableRow<readonly number[]>
      label={copy.columns.daysOff}
      words={EDITING}
      mayChange={mayChange}
      value={days === "" ? copy.noDaysOff : days}
      start={() => member.weekly_off}
      save={async (picked) => {
        const answer = await careApi.setDaysOff(member.email, picked);
        if (!answer.ok) return errorText(copy.errors, answer);
        await onSaved();
        return null;
      }}
    >
      {(control, picked, pick) => (
        <span className={styles.days} id={control.id}>
          {copy.weekdays.map((name, day) => (
            <Checkbox
              key={name}
              label={name}
              checked={picked.includes(day)}
              onChange={() => {
                pick(picked.includes(day) ? picked.filter((each) => each !== day) : [...picked, day].sort());
              }}
            />
          ))}
        </span>
      )}
    </EditableRow>
  );
}

/** Leave for a member: its first day and its last. */
function AddLeave({ member, onDone }: { member: CareMember; onDone: (added: boolean) => Promise<void> }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [kind, setKind] = useState<LeaveKind>("casual");
  return (
    <AddForm
      title={copy.addLeaveLabel(member.email)}
      words={copy}
      errors={copy.errors}
      boxes={["from", "to"]}
      send={() => careApi.addLeave(member.email, from, to, kind)}
      onAdded={() => onDone(true)}
      onCancel={() => void onDone(false)}
    >
      <div className={form.fields}>
        <Field label={copy.from} className={form.field} box="from">
          {(control) => (
            <DateInput
              {...control}
              value={from}
              onChange={(event) => {
                setFrom(event.target.value);
                if (to === "") setTo(event.target.value);
              }}
            />
          )}
        </Field>
        <Field label={copy.to} className={form.field} box="to">
          {(control) => (
            <DateInput
              {...control}
              value={to}
              onChange={(event) => {
                setTo(event.target.value);
              }}
            />
          )}
        </Field>
        <LeaveKindField value={kind} onChange={setKind} className={form.field} />
      </div>
    </AddForm>
  );
}

function LeaveList(props: { leave: readonly Leave[]; mayManage: boolean; onChanged: () => void }) {
  const { busy, failure, send } = useSend(props.onChanged);
  if (props.leave.length === 0) return <>{copy.noLeave}</>;
  return (
    <>
      <ul className={styles.leave}>
        {props.leave.map((leave) => (
          <li key={leave.id}>
            {periodOf(leave)}
            {props.mayManage && (
              <RowButton
                icon={ACTION_ICONS.undo2}
                beside
                disabled={busy}
                aria-label={copy.takeBackLabel(periodOf(leave))}
                onClick={() => void send(() => careApi.deleteLeave(leave.id))}
              >
                {copy.takeBack}
              </RowButton>
            )}
          </li>
        ))}
      </ul>
      <Refused failed={failure} errors={copy.errors} />
    </>
  );
}

/** On shift, off it, or a day off; and who covers them while they are off. */
function stateOf(member: CareMember): string {
  if (!member.on_team) return copy.leftTeam;
  if (member.day_off) return copy.dayOff;
  return member.on_shift_since === null ? copy.offShift : copy.onShift(indiaClock(member.on_shift_since));
}

function todayOf(member: CareMember): string {
  return member.covered_by === null ? stateOf(member) : stateOf(member) + copy.coveredBy(member.covered_by);
}

/** The signed-in member going on shift, or off it. */
function ShiftSwitch(props: { me: CareMember; onDone: () => void }) {
  const { busy, failure, send } = useSend(props.onDone);
  const since = props.me.on_shift_since;
  return (
    <div className={styles.tools}>
      <Note>{since === null ? copy.you.off : copy.you.on(indiaClock(since))}</Note>
      <Button
        variant={since === null ? "primary" : "outline"}
        size="small"
        icon={since === null ? ACTION_ICONS.power : ACTION_ICONS.powerOff}
        disabled={busy}
        onClick={() => void send(() => careApi.setOnShift(since === null))}
      >
        {since === null ? copy.goOn : copy.goOff}
      </Button>
      <PhoneAlerts />
      <Refused failed={failure} errors={copy.errors} />
    </div>
  );
}

/** Every client of one member, moved to another on the team. */
function MoveAll(props: { member: CareMember; team: readonly CareMember[]; onDone: () => Promise<void> }) {
  const others = props.team.filter((each) => each.on_team && each.email !== props.member.email);
  const [asking, setAsking] = useState(false);
  const [to, setTo] = useState(others[0]?.email ?? "");
  const { busy, failure, send } = useSend(() => {
    setAsking(false);
    void props.onDone();
  });
  if (!asking) {
    return (
      <Button
        icon={ACTION_ICONS.arrowRightLeft}
        variant="outline"
        size="small"
        narrow
        aria-label={copy.moveAllLabel(props.member.email)}
        onClick={() => {
          setAsking(true);
        }}
      >
        {copy.moveAll}
      </Button>
    );
  }
  return (
    <div className={styles.teamForm}>
      <div className={form.fields}>
        <Field label={copy.moveAllTo} className={form.wide}>
          {(control) => (
            <Select
              {...control}
              width="choice"
              value={to}
              onChange={(event) => {
                setTo(event.target.value);
              }}
            >
              {others.map((each) => (
                <option key={each.email} value={each.email}>
                  {each.email}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <FormActions>
        <Button
          icon={ACTION_ICONS.arrowRightLeft}
          variant="primary"
          size="small"
          disabled={busy || to === ""}
          onClick={() => void send(() => careApi.moveAllClients(props.member.email, to))}
        >
          {copy.move}
        </Button>
        <CancelButton
          onClick={() => {
            setAsking(false);
          }}
        />
      </FormActions>
      <Refused failed={failure} errors={copy.errors} />
    </div>
  );
}

function MemberRow({ member, onOpen }: { member: CareMember; onOpen: () => void }) {
  const days = member.weekly_off.map((day) => copy.weekdays[day] ?? "").join(", ");
  return (
    <tr>
      <th scope="row" className={styles.who}>
        <TextButton compact aria-label={copy.open(member.email)} onClick={onOpen}>
          {member.email}
        </TextButton>
      </th>
      <td>{member.name ?? copy.noName}</td>
      <td className={styles.figure}>{member.clients}</td>
      <td>{days === "" ? copy.noDaysOff : days}</td>
      <td>{member.leave.length === 0 ? copy.noLeave : member.leave.map(periodOf).join(", ")}</td>
      <td>{todayOf(member)}</td>
      <td>
        <AlertsOf member={member} />
      </td>
    </tr>
  );
}

const COLUMNS: readonly Column<CareMember>[] = [
  { label: copy.columns.member, sort: (member) => member.email },
  { label: copy.columns.name, sort: (member) => member.name ?? "", width: "short" },
  { label: copy.columns.clients, sort: (member) => member.clients, figure: true, width: "count" },
  { label: copy.columns.daysOff, sort: (member) => member.weekly_off.length, width: "short" },
  { label: copy.columns.leave, sort: (member) => member.leave[0]?.from ?? "", width: "amount" },
  { label: copy.columns.today, sort: (member) => todayOf(member), choice: (member) => todayOf(member) },
  { label: copy.columns.alerts, sort: (member) => member.alert_devices, width: "amount" },
];

/** The team a member a row, each column sorting, narrowed by where each is today. */
function TeamTable({ team, onOpen }: { team: readonly CareMember[]; onOpen: (email: string) => void }) {
  const view = useTableView(team, COLUMNS, { search: (member) => `${member.email} ${member.name ?? ""}` });
  return (
    <>
      <Narrowing view={view} label={copy.find} />
      <Table className={styles.table}>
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
      </Table>
      <TableEnd view={view} />
    </>
  );
}

/** A member's record: what they are known as, their days off and leave, and who has their clients. */
function MemberRecord(props: {
  member: CareMember;
  team: readonly CareMember[];
  mayManage: boolean;
  reread: () => Promise<void>;
}) {
  const { member, mayManage, reread } = props;
  const [adding, setAdding] = useState(false);
  const mayChange = mayManage && member.on_team;
  return (
    <>
      <div className={form.record}>
        <TextRow
          label={copy.columns.name}
          value={member.name ?? ""}
          shown={member.name ?? copy.noName}
          maxLength={40}
          mayChange={mayChange}
          save={async (typed) => {
            const answer = await careApi.setCareName(member.email, typed.trim());
            if (!answer.ok) return errorText(copy.errors, answer);
            await reread();
            return null;
          }}
        />
        <ReadRow label={copy.columns.clients} value={member.clients} />
        <DaysOff member={member} mayChange={mayChange} onSaved={reread} />
        <ReadRow
          label={copy.columns.leave}
          value={<LeaveList leave={member.leave} mayManage={mayManage} onChanged={() => void reread()} />}
        />
        <ReadRow label={copy.columns.today} value={todayOf(member)} />
        <ReadRow label={copy.columns.alerts} value={<AlertsOf member={member} />} />
      </div>
      {mayChange && adding && (
        <AddLeave
          member={member}
          onDone={async (added) => {
            setAdding(false);
            if (added) await reread();
          }}
        />
      )}
      <div className={form.recordFoot}>
        {mayChange && !adding && (
          <Button
            icon={ACTION_ICONS.calendarOff}
            variant="outline"
            size="small"
            narrow
            aria-label={copy.addLeaveLabel(member.email)}
            onClick={() => {
              setAdding(true);
            }}
          >
            {copy.addLeave}
          </Button>
        )}
        {mayManage && member.clients > 0 && <MoveAll member={member} team={props.team} onDone={reread} />}
      </div>
    </>
  );
}

/** Read again every five minutes while open, as who is on shift moves, and after every change. */
const EVERY_MS = 5 * 60_000;

export function CareTeam() {
  const load = useCallback(() => careApi.careTeam(), []);
  const { loaded, reread, retry } = useLiveLoad(load, EVERY_MS);
  const [open, setOpen] = useState<string | null>(null);
  const mayManage = useAccess().mayCall("POST /api/care-team/days-off");
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const { team } = loaded.value;
  if (team.length === 0) {
    return (
      <EmptyState
        look="next"
        line={care.carePerson.noTeam}
        detail={care.carePerson.noTeamWhy}
        action={<OpsLink to={settingsPath("staff")}>{care.carePerson.toStaff}</OpsLink>}
      />
    );
  }
  const me = team.find((member) => member.email === loaded.value.me);
  const opened = team.find((member) => member.email === open);
  return (
    <TableScroll labelledBy="care-team">
      {me !== undefined && <ShiftSwitch me={me} onDone={() => void reread()} />}
      <TeamTable team={team} onOpen={setOpen} />
      {opened !== undefined && (
        <FormDrawer
          title={opened.name ?? opened.email}
          onClose={() => {
            setOpen(null);
          }}
        >
          <MemberRecord member={opened} team={team} mayManage={mayManage} reread={reread} />
        </FormDrawer>
      )}
    </TableScroll>
  );
}
