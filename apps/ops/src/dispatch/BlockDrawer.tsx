// The drawer a block on the board opens: the client, the time and technician, the payment badge, the visit's details,
// and the ways to the client. It is also the keyboard's way into a move: a visit begun has none, and one only checked
// in at moves after a warning. A visit ahead can be cancelled here, and one whose time has come closed by hand, each a
// step of the drawer.

import type { ReactNode } from "react";
import { VERBS } from "@maneman/brand/action-icons";
import { ActionBar } from "@maneman/ui/ActionBar";
import { Badge, type BadgeTone } from "@maneman/ui/Badge";
import { BRAND_MARKS } from "@maneman/brand/icons";
import { Button, ButtonLink } from "@maneman/ui/Button";
import { DescriptionList } from "@maneman/ui/DescriptionList";
import { Drawer } from "@maneman/ui/Drawer";
import { lengthShort } from "@maneman/web-kit/visit-length";
import { clockOf } from "@maneman/web-kit/dates";
import { whatsappChat } from "@maneman/web-kit/whatsapp";
import { OpsLink } from "../frame/Shell.tsx";
import { dispatch } from "../content.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./dispatch.module.css";
import { callRowsOf } from "../lib/on-a-call.tsx";
import { phoneWords } from "../lib/phone.ts";
import { clientPath } from "../route.ts";
import { isMovable, movesIfCheckInCleared, nameOf, type BlockJob, type VisitChange, windowWord } from "./job.ts";
import { firstNameOf } from "@rules/lib/names.ts";
import { VisitStory } from "./VisitStory.tsx";
import { Notice } from "@maneman/ui/Notice";
import { NoValue } from "@maneman/ui/NoValue";
import { plainDay } from "@maneman/web-kit/plain-date";
import { STATE_TONES } from "../lib/state-tones.ts";

/** Each action is null when the person's access does not let them take it. */
interface Props {
  readonly job: BlockJob;
  readonly onMove: (() => void) | null;
  /** Takes up a visit the technician has checked in at, to move once their check-in is cleared. */
  readonly onMoveAnyway: (() => void) | null;
  readonly onTold: ((moveId: string) => void) | null;
  readonly onWithdraw: ((proposalId: string) => void) | null;
  /** The change the visit takes now, if their access reaches it: cancelled ahead, or closed by hand after. */
  readonly change: VisitChange | null;
  readonly onChange: (change: VisitChange) => void;
  /** Lets the technician check in past the geofence, when the visit is today's and they have not. */
  readonly onLetIn: (() => void) | null;
  /** The change under way, as the step the drawer shows (./ChangePanel.tsx). */
  readonly step?: ReactNode;
  readonly onClose: () => void;
}

/** The State row: how far the technician has got, from their phone, until the visit is done. */
function stateOf(block: BlockJob["block"]): string {
  const copy = dispatch.drawer;
  if (block.begun !== null && block.status !== "completed") return copy.begun[block.begun];
  return copy.states[block.status];
}

/** The Status row's colour, as the board gives it: a no-show closed on the phone is not done, whoever closed it. */
function stateToneOf({ begun, status }: BlockJob["block"]): BadgeTone {
  const tones = STATE_TONES.visit;
  if (status === "terminated" || status === "completed" || status === "cancelled") return tones[status];
  if (begun !== null) return tones[begun === "closed" ? "done" : begun];
  return status === "in_progress" ? tones.in_progress : tones.booked;
}

/** Why a visit under way has no ordinary move: it stays where it is, or moves only once the check-in is cleared. */
function warningOf(job: BlockJob): string | null {
  const { block } = job;
  if (isMovable(block) || block.status === "completed") return null;
  if (movesIfCheckInCleared(block)) return dispatch.drawer.checkedIn(job.technician.name);
  return dispatch.drawer.stays;
}

/** When the visit starts: "10:30 am". */
const timeOf = ({ block }: BlockJob) => clockOf(block.starts_at);

type Person = NonNullable<Props["job"]["block"]["person"]>;

/**
 * The visit's facts, a line each: its kind and length, service, where, the drive, how it stands, the calls it was booked
 * and moved on, who referred, note.
 */
function rowsOf(block: BlockJob["block"]) {
  const copy = dispatch.drawer;
  const referredBy = block.person === null ? null : block.person.referred_by;
  return [
    block.type === null
      ? { key: copy.rows.length, value: lengthShort(block.minutes) }
      : { key: copy.rows.type, value: copy.type(dispatch.typeNames[block.type], block.minutes) },
    ...(block.service === null ? [] : [{ key: copy.rows.service, value: block.service }]),
    { key: copy.rows.area, value: block.sector === null ? <NoValue /> : copy.area(block.sector, block.pincode) },
    ...(block.drive_minutes === null ? [] : [{ key: copy.rows.drive, value: copy.drive(block.drive_minutes) }]),
    { key: copy.rows.state, value: <Badge tone={stateToneOf(block)}>{stateOf(block)}</Badge> },
    ...callRowsOf(block.on_a_call, block.person?.id ?? null),
    ...(referredBy === null ? [] : [{ key: copy.rows.referred, value: referredBy }]),
    ...(block.client_note === null ? [] : [{ key: copy.rows.note, value: block.client_note }]),
  ];
}

/** Why they have not heard of a move, with the number to call where it is theirs. */
function untoldOf(reason: "no_consent" | "not_sent", person: Person, when: string): string {
  const copy = dispatch.drawer.untold;
  const mobile = phoneWords(person.mobile);
  if (person.number_wrong === true) return copy.number_wrong(when);
  return copy[reason === "no_consent" && person.said_no === false ? "not_told" : reason](when, mobile);
}

/** The ways to the client, at the panel's top beneath its head, as the redesign draws them. */
function Contacts({ person }: { readonly person: Person }) {
  const copy = dispatch.drawer;
  return (
    <div className={styles.contacts}>
      <ButtonLink variant="secondary" size="small" href={`tel:${person.mobile}`} icon={VERBS.call}>
        {copy.call(firstNameOf(person.name))}
      </ButtonLink>
      <ButtonLink
        variant="secondary"
        size="small"
        href={whatsappChat(person.mobile)}
        target="_blank"
        rel="noopener noreferrer"
        icon={BRAND_MARKS.whatsapp}
      >
        {copy.whatsapp(firstNameOf(person.name))}
      </ButtonLink>
    </div>
  );
}

/** The drawer's foot: every other act an icon at its left, cancelling first, and moving the visit in words at its right. */
function Foot({ job, onMove, onMoveAnyway, change, onChange, onLetIn }: Props) {
  const copy = dispatch.drawer;
  const moves = isMovable(job.block) ? onMove : null;
  const movesAnyway = movesIfCheckInCleared(job.block) ? onMoveAnyway : null;
  if (change === null && onLetIn === null && moves === null && movesAnyway === null) return null;
  return (
    <ActionBar
      cancel={
        <span className={styles.footIcons}>
          {change === "cancel" && (
            <Button
              icon={VERBS.cancelVisit}
              variant="secondary"
              tone="danger"
              onClick={() => {
                onChange(change);
              }}
            >
              {copy.cancel}
            </Button>
          )}
          {change === "close" && (
            <Button
              icon={VERBS.done}
              variant="secondary"
              onClick={() => {
                onChange(change);
              }}
            >
              {copy.closeByHand}
            </Button>
          )}
          {onLetIn !== null && (
            <Button icon={VERBS.letIn} variant="secondary" onClick={onLetIn}>
              {copy.letIn}
            </Button>
          )}
          {movesAnyway !== null && (
            <Button icon={VERBS.moveVisit} variant="secondary" onClick={movesAnyway}>
              {copy.moveAnyway}
            </Button>
          )}
        </span>
      }
    >
      {moves !== null && (
        <Button variant="primary" onClick={moves}>
          {copy.move}
        </Button>
      )}
    </ActionBar>
  );
}

export function BlockDrawer(props: Props) {
  const { job, onTold, onWithdraw, onClose } = props;
  const copy = dispatch.drawer;
  const { block } = job;
  const person = block.person;

  // A move the client has not heard of still stands, so the block is where it put the visit.
  const movedTo = `${plainDay(job.date)}, ${clockOf(block.starts_at)}`;
  const rows = rowsOf(block);
  const warning = warningOf(job);
  const { untold, proposal } = block;

  return (
    <Drawer
      titleId="drawer-title"
      title={
        person === null ? (
          nameOf(job)
        ) : (
          // The client's name opens their page.
          <OpsLink to={clientPath(person.id, "visits")}>{person.name}</OpsLink>
        )
      }
      sub={copy.when(
        plainDay(job.date),
        timeOf(job),
        block.draft ? copy.draft(job.technician.name) : job.technician.name,
      )}
      aside={
        <Badge tone={STATE_TONES.pays[block.badge]} className={styles.badge}>
          {copy.badges[block.badge]}
        </Badge>
      }
      onClose={onClose}
      foot={<Foot {...props} />}
    >
      {person !== null && person.number_wrong !== true && <Contacts person={person} />}
      <DescriptionList items={rows.map(({ key, value, ...row }) => ({ ...row, term: key, details: value }))} />
      <VisitStory visitId={block.appointment_id} clientId={person?.id ?? null} />
      {untold !== null && person !== null && (
        <Notice
          className={styles.notice}
          tone="warning"
          {...(onTold !== null && {
            action: {
              label: dispatch.landing.told,
              onPress: () => {
                onTold(untold.move_id);
              },
            },
          })}
        >
          {untoldOf(untold.reason, person, movedTo)}
        </Notice>
      )}
      {proposal !== null && (
        <Notice
          className={styles.notice}
          tone="warning"
          icon="info"
          {...(onWithdraw !== null && {
            action: {
              label: copy.withdraw,
              onPress: () => {
                onWithdraw(proposal.id);
              },
            },
          })}
        >
          {copy.proposal(
            person === null ? nameOf(job) : firstNameOf(person.name),
            `${plainDay(proposal.date)}, ${windowWord(proposal.window)}`,
          )}
        </Notice>
      )}
      {warning !== null && <p className={typeLook("body", styles.untoldLine)}>{warning}</p>}
      {props.step}
    </Drawer>
  );
}
