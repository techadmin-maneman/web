// The Care team on the Messages page (docs/decisions/0134-care-cover.md, 0136-care-names.md): each member's name as
// clients know it, clients, weekly days off and leave, and who covers them today. A member's row opens their record
// beside the table (./TeamTable.tsx), where a Customer Care manager changes the name and the days off where they read,
// adds or cancels leave, and moves every client to another member (docs/decisions/0212-editing-in-place.md).

import { VERBS } from "@maneman/brand/action-icons";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Button, RowButton } from "@maneman/ui/Button";
import { DateRangeField } from "@maneman/ui/DateRange";
import { Checkbox, Field, Select } from "@maneman/ui/Field";
import { EditableRow } from "@maneman/ui/EditableRow";
import { Note } from "@maneman/ui/Note";
import { TableScroll } from "@maneman/ui/Table";
import { usePressed } from "@maneman/ui/usePressed";
import { sayKept } from "@maneman/ui/one-undo";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { useLiveLoad } from "@maneman/ui/useLoad";
import { useWrite } from "../lib/write.ts";
import { clockOf } from "@maneman/web-kit/dates";
import { quantity } from "@maneman/web-kit/figures";
import { errorText } from "@maneman/web-kit/refusal";
import { useCallback, useContext, useState } from "react";
import { AddForm } from "@maneman/ui/AddForm";
import { Fact } from "@maneman/ui/DescriptionList";
import { ValueRow } from "@maneman/ui/ValueRow";
import { EDITING } from "../content/common.ts";
import { care } from "../content/care.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { settingsPath } from "../route.ts";
import { useAccess } from "../lib/access.ts";
import { undoOf } from "../lib/put-back.ts";
import { LeaveKindField, type LeaveKind } from "../lib/LeaveKind.tsx";
import { RefusedPress } from "@maneman/ui/Refusal";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { careApi, type CareMember } from "./care-api.ts";
import form from "@maneman/ui/forms.module.css";
import styles from "./care.module.css";
import { Drawer } from "@maneman/ui/Drawer";
import { DrawerStep } from "@maneman/ui/DrawerStep";
import { Held } from "@maneman/ui/hold-open";
import { AlertsOf, PhoneAlerts } from "./PhoneAlerts.tsx";
import { periodOf, TeamTable, todayOf } from "./TeamTable.tsx";

const copy = care.team;

type Leave = CareMember["leave"][number];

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
      // With no day off before, payroll keeps the new one, and putting it back raises a task.
      undo={member.weekly_off.length === 0 ? false : undefined}
      save={async (picked) => {
        const answer = await careApi.setDaysOff(member.email, picked);
        if (!answer.ok) return errorText(copy.errors, answer);
        await onSaved();
        return null;
      }}
      rereads
    >
      {(control, picked, pick) => (
        <span {...control} className={styles.days} role="group" aria-label={copy.columns.daysOff}>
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
      boxes={["days", "from", "to"]}
      missing={from === "" || to === "" ? "days" : null}
      send={() => careApi.addLeave(member.email, from, to, kind)}
      onAdded={() => onDone(true)}
      onCancel={() => void onDone(false)}
    >
      <div className={form.fields}>
        <DateRangeField
          className={form.field}
          boxes={["days", "from", "to"]}
          range={{ from, to }}
          onRange={(days) => {
            setFrom(days.from);
            setTo(days.to === "" && to === "" ? days.from : days.to);
          }}
        />
        <LeaveKindField value={kind} onChange={setKind} className={form.field} />
      </div>
    </AddForm>
  );
}

function LeaveList(props: { leave: readonly Leave[]; mayManage: boolean; onChanged: () => void }) {
  const { busy, failure, send } = useSend(props.onChanged);
  const pressed = usePressed(busy);
  /** The one last pressed, which a refusal is of. */
  const [last, setLast] = useState<Leave | null>(null);
  const takeBack = (leave: Leave) => {
    setLast(leave);
    return send(async () => {
      const gone = sayKept(periodOf(leave), SAID.removed);
      const answer = await careApi.deleteLeave(leave.id);
      const was = answer.ok ? answer.body.leave : undefined;
      const isIn = ({ team }: { readonly team: readonly CareMember[] }) =>
        team.some((each) => each.leave.some(({ id }) => id === leave.id));
      if (answer.ok) gone(was ? undoOf(() => careApi.restoreLeave(leave.id, was), careApi.careTeam, isIn) : null);
      return answer;
    });
  };
  if (props.leave.length === 0) return <>{copy.noLeave}</>;
  return (
    <>
      <ul className={styles.leave}>
        {props.leave.map((leave) => (
          <li key={leave.id}>
            {periodOf(leave)}
            {props.mayManage && (
              <RowButton
                words
                beside
                aria-label={copy.takeBackLabel(periodOf(leave))}
                {...pressed(leave.id, () => takeBack(leave))}
              >
                {copy.takeBack}
              </RowButton>
            )}
          </li>
        ))}
      </ul>
      {last !== null && (
        <RefusedPress
          row={periodOf(last)}
          said={failure === null ? null : errorText(copy.errors, failure)}
          again={() => void takeBack(last)}
        />
      )}
    </>
  );
}

/** The signed-in member going on shift, or off it. */
function ShiftSwitch(props: { me: CareMember; onDone: () => void }) {
  const { busy, failure, send } = useSend(props.onDone);
  const since = props.me.on_shift_since;
  /** On or off, as last pressed: Try again sends that, whatever the list has come to say since. */
  const [asked, setAsked] = useState(false);
  const press = (isOn: boolean) => {
    setAsked(isOn);
    void send(() => careApi.setOnShift(isOn));
  };
  return (
    <div className={styles.tools}>
      <Note>{since === null ? copy.you.off : copy.you.on(clockOf(since))}</Note>
      <Button
        variant={since === null ? "primary" : "secondary"}
        size="small"
        icon={since === null ? VERBS.switchOn : VERBS.switchOff}
        busy={busy}
        onClick={() => {
          press(since === null);
        }}
      >
        {since === null ? copy.goOn : copy.goOff}
      </Button>
      <PhoneAlerts />
      <RefusedPress
        row={props.me.name ?? props.me.email}
        said={failure === null ? null : errorText(copy.errors, failure)}
        again={() => {
          press(asked);
        }}
      />
    </div>
  );
}

/** Every client of one member, moved to another on the team: a step of their record. */
function MoveAll(props: {
  member: CareMember;
  team: readonly CareMember[];
  onBack: () => void;
  reread: () => Promise<void>;
}) {
  const { member, onBack } = props;
  const others = props.team.filter((each) => each.on_team && each.email !== member.email);
  const [picked, setPicked] = useState("");
  // The first where none is picked, or the one picked has left the team since: always the one the box shows.
  const to = (others.find((each) => each.email === picked) ?? others[0])?.email ?? "";
  return (
    <DrawerStep title={copy.moveAll} onBack={onBack}>
      <AddForm
        title={copy.moveAllLabel(member.email)}
        words={{ add: copy.move }}
        icon={null}
        // Its box is a person, where leave's of the same name is a day; with nobody to move them to it is marked alone.
        errors={{ ...copy.errors, to: to === "" ? "" : copy.moveAllLeft }}
        boxes={["to"]}
        missing={to === "" ? "to" : null}
        asks="changing"
        send={() => careApi.moveAllClients(member.email, to)}
        onAdded={async () => {
          onBack();
          say({ words: SAID.saved });
          await props.reread();
        }}
        onCancel={onBack}
      >
        <div className={form.fields}>
          <Field label={copy.moveAllTo} className={form.wide} box="to">
            {(control) => (
              <Select
                {...control}
                width="choice"
                value={to}
                onChange={(event) => {
                  setPicked(event.target.value);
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
      </AddForm>
    </DrawerStep>
  );
}

/** What is done from a member's record, each a step of its drawer: leave added, and their clients moved to another. */
function RecordSteps(props: {
  member: CareMember;
  team: readonly CareMember[];
  mayManage: boolean;
  mayChange: boolean;
  reread: () => Promise<void>;
}) {
  const { member, mayManage, mayChange, reread } = props;
  const [adding, setAdding] = useState(false);
  const [moving, setMoving] = useState(false);
  const held = useContext(Held);
  // Of somebody who has left the team too: their clients are why they are still listed.
  const mayMove = mayManage && member.clients > 0;
  return (
    <>
      {mayChange && adding && (
        <DrawerStep
          title={copy.addLeave}
          onBack={() => {
            setAdding(false);
          }}
        >
          <AddLeave
            member={member}
            onDone={async (added) => {
              setAdding(false);
              if (!added) return;
              say({ words: SAID.added });
              await reread();
            }}
          />
        </DrawerStep>
      )}
      {mayMove && moving && (
        <MoveAll
          member={member}
          team={props.team}
          onBack={() => {
            setMoving(false);
          }}
          reread={reread}
        />
      )}
      <div className={form.recordFoot}>
        {mayChange && (
          <Button
            disabled={held}
            icon={VERBS.leave}
            variant="secondary"
            size="small"
            aria-label={copy.addLeaveLabel(member.email)}
            onClick={() => {
              setAdding(true);
            }}
          >
            {copy.addLeave}
          </Button>
        )}
        {mayMove && (
          <Button
            disabled={held}
            icon={VERBS.transfer}
            variant="secondary"
            size="small"
            aria-label={copy.moveAllLabel(member.email)}
            onClick={() => {
              setMoving(true);
            }}
          >
            {copy.moveAll}
          </Button>
        )}
      </div>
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
  const mayChange = mayManage && member.on_team;
  return (
    <>
      <div className={form.record}>
        <ValueRow
          kind="words"
          label={copy.columns.name}
          value={member.name ?? ""}
          shown={member.name ?? copy.noName}
          undo={member.name === null ? false : undefined}
          maxLength={40}
          mayChange={mayChange}
          save={async (typed) => {
            const answer = await careApi.setCareName(member.email, typed.trim());
            if (!answer.ok) return errorText(copy.errors, answer);
            await reread();
            return null;
          }}
          rereads
        />
        <Fact term={copy.columns.clients} details={quantity(member.clients)} />
        <DaysOff member={member} mayChange={mayChange} onSaved={reread} />
        <Fact
          term={copy.columns.leave}
          details={<LeaveList leave={member.leave} mayManage={mayManage} onChanged={() => void reread()} />}
        />
        <Fact term={copy.columns.today} details={todayOf(member)} />
        <Fact term={copy.columns.alerts} details={<AlertsOf member={member} />} />
      </div>
      <RecordSteps {...props} mayChange={mayChange} />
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
  if (loaded.state === "loading") return <PanelLoading people />;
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
        <Drawer
          title={opened.name ?? opened.email}
          onClose={() => {
            setOpen(null);
          }}
        >
          <MemberRecord member={opened} team={team} mayManage={mayManage} reread={reread} />
        </Drawer>
      )}
    </TableScroll>
  );
}
