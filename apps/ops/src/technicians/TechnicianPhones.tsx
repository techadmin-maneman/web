// A technician's Phones tab: each phone they have logged in on, when it was last used, and how it stands. Revoking one
// ends its session, drops its cached jobs and stops them signing in until ops let them again, so it asks first
// (src/domain/dispatch/technicians.ts). A phone is said to be stopped only where the roster, read again after, has it
// so: sign-in may have been allowed again elsewhere, and a code would still reach a lost phone.

import { VERBS } from "@maneman/brand/action-icons";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Toast } from "@maneman/ui/Toast";
import { Badge } from "@maneman/ui/Badge";
import { classes } from "@maneman/ui/classes";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { errorText } from "@maneman/web-kit/refusal";
import { Button } from "@maneman/ui/Button";
import { longDate } from "@maneman/web-kit/dates";
import { useEffect, useRef, useState } from "react";
import { type Device, type Technician } from "../api.ts";
import { technicians } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { goOnFrom } from "../lib/go-on-from.ts";
import { inTime } from "../lib/may-be-in.ts";
import { useSaid } from "../lib/said.ts";
import { STATE_TONES } from "../lib/state-tones.ts";
import { typeLook } from "@maneman/ui/type";
import shared from "./technicians.module.css";
import { Refusal, RefusedPress } from "@maneman/ui/Refusal";
import { dayTime } from "@maneman/web-kit/plain-date";
import { techniciansApi } from "./technicians-api.ts";
import type { Begin } from "./useTurns.ts";

const copy = technicians.phones;

/** "Chrome on Android · 3f9a": what the browser said, and the end of the phone's own ID. */
const phoneName = (phone: Device) => copy.label(phone.label ?? copy.unlabelled, phone.device_id.slice(-4));

/** "22 Sep 2027, 10:30 am". */
const dateAndTime = (instant: string) => dayTime(instant);

/** What a change here makes of the technician, as the page shows them by then. */
export type OnTechnician = (change: (was: Technician) => Technician) => void;

/** The technician with one phone revoked, which stops them signing in on any other too. */
const withRevoked = (was: Technician, device: string, at: string): Technician => ({
  ...was,
  devices: was.devices.map((each) =>
    each.device_id === device ? { ...each, signed_in: false, revoked_at: at } : each,
  ),
  sign_in_stopped_at: was.sign_in_stopped_at ?? at,
});

/** The roster read again: the technician in it, null once switched off, and what puts it on the page. */
export interface Reread {
  readonly active: Technician | null;
  readonly show: () => void;
}

/** Whether this phone is revoked and no code signs them in on it again. One switched off signs in on none. */
function isStopped(active: Technician | null, device: string): boolean {
  if (active === null) return true;
  const phone = active.devices.find((each) => each.device_id === device);
  return active.sign_in_stopped_at !== null && phone !== undefined && phone.revoked_at !== null;
}

/** A phone's stop, answered, that no roster has shown to stand: its roster is still to come, or it is in doubt. */
interface Stop {
  readonly at: string;
  readonly isWaiting: boolean;
}
type StopsAsked = ReadonlyMap<string, Stop>;

const inDoubt = (asked: StopsAsked, device: string): StopsAsked => {
  const stop = asked.get(device);
  return stop === undefined ? asked : new Map([...asked, [device, { ...stop, isWaiting: false }]]);
};

/** The stops a roster read since leaves in doubt: those it does not have standing. */
const settledBy = (asked: StopsAsked, active: Technician | null): StopsAsked =>
  new Map(
    [...asked].flatMap(([device, stop]) =>
      isStopped(active, device) ? [] : [[device, { ...stop, isWaiting: false }]],
    ),
  );

/**
 * The phones stopped here that no roster has shown to be stopped yet. `active` is as the roster last read has them, and
 * only a roster puts a stop on it: whichever read brings the next one, it settles every stop.
 */
export function useStops({
  active,
  readAgain,
  begin,
  onTechnician,
}: {
  readonly active: Technician | null;
  /** Null where the roster had no answer. */
  readonly readAgain: () => Promise<Reread | null>;
  readonly begin: Begin;
  readonly onTechnician: OnTechnician;
}) {
  const [asked, setAsked] = useState<StopsAsked>(new Map());
  const [seen, setSeen] = useState(active);
  if (active !== seen) {
    setSeen(active);
    setAsked(settledBy(asked, active));
  }
  const latest = useRef(active);
  useEffect(() => {
    latest.current = active;
  }, [active]);

  /** A phone's stop, answered: true where it stands, or while the roster has not said. One that cannot be read says no. */
  const stopped = async (device: string, at: string): Promise<boolean> => {
    const isLast = begin();
    const reading = readAgain();
    // Null while it is still to come, which is not a roster that cannot be read.
    const come = await inTime(reading.then((read) => ({ read })));
    const stop = { at, isWaiting: come === null };
    setAsked((was) => new Map([...was, [device, stop]]));
    if (come?.read) {
      come.read.show();
      return isStopped(come.read.active, device);
    }
    // Kept as it stands where there is no roster: the page's own read, unanswered too, would take the words with it.
    onTechnician((was) => was);
    if (come !== null) return false;
    const before = latest.current;
    void reading.then((late) => {
      // One older than what the page has by now, or than what was done since, is not drawn over it.
      if (late !== null && isLast() && latest.current === before) late.show();
      else setAsked((was) => (was.get(device) === stop ? inDoubt(was, device) : was));
    });
    return true;
  };

  const allowed = () => {
    begin();
    setAsked(new Map());
    onTechnician((was) => ({ ...was, sign_in_stopped_at: null, out_of_codes: false }));
  };

  return {
    isUnsure: (device: string) => asked.get(device)?.isWaiting === false,
    /** The technician with each stop whose roster is still to come taken as done. */
    withStops: (technician: Technician) =>
      [...asked].reduce(
        (was, [device, { at, isWaiting }]) => (isWaiting ? withRevoked(was, device, at) : was),
        technician,
      ),
    stopped,
    allowed,
  };
}

type Stops = ReturnType<typeof useStops>;

function PhoneState({ phone }: { phone: Device }) {
  const tones = STATE_TONES.phone;
  if (phone.revoked_at !== null) return <Badge tone={tones.revoked}>{copy.revoked(longDate(phone.revoked_at))}</Badge>;
  return phone.signed_in ? (
    <Badge tone={tones.signed_in}>{copy.signedIn}</Badge>
  ) : (
    <Badge tone={tones.signed_out}>{copy.signedOut}</Badge>
  );
}

function Phone({ phone, technician, stops }: { phone: Device; technician: Technician; stops: Stops }) {
  const [asking, setAsking] = useState(false);
  const state = useRef<HTMLSpanElement>(null);
  const mayRevoke = useAccess().mayCall("POST /api/technicians/{id}/devices/{device}/revoke");
  const name = phoneName(phone);

  const revoke = async () => {
    const answer = await techniciansApi.revokeDevice(technician.id, phone.device_id);
    if (!answer.ok) return errorText(copy.errors, { code: answer.code });
    const isDone = await stops.stopped(phone.device_id, answer.body.revoked_at);
    setAsking(false);
    // Its button goes with it.
    if (isDone) goOnFrom(() => state.current);
    return null;
  };

  const isUnsure = stops.isUnsure(phone.device_id);
  const offered = mayRevoke && (phone.revoked_at === null || isUnsure);

  return (
    <ListRow
      title={name}
      wrap
      meta={
        <>
          {copy.seen(dateAndTime(phone.last_seen_at))}
          {isUnsure && (
            <span className={shared.unsure}>
              <Refusal inline said={copy.errors.unconfirmed} />
            </span>
          )}
        </>
      }
      metaWraps={isUnsure}
      end={
        <span ref={state} tabIndex={-1}>
          <PhoneState phone={phone} />
        </span>
      }
      action={
        offered ? (
          <>
            <Button
              icon={VERBS.blockPhone}
              variant="secondary"
              size="small"
              className={shared.quiet}
              aria-label={copy.revokeLabel(name, technician.name)}
              onClick={() => {
                setAsking(true);
              }}
            >
              {copy.revoke}
            </Button>
            {asking && (
              <ConfirmSheet
                act="technician.revoke-phone"
                yes={copy.confirm}
                body={copy.warning}
                sending={copy.revoking}
                onYes={revoke}
                onNo={() => {
                  setAsking(false);
                }}
              />
            )}
          </>
        ) : undefined
      }
    />
  );
}

/** Where letting them sign in again is: not asked, sending, or refused by the API. */
type Allowing =
  { readonly step: "stopped" } | { readonly step: "sending" } | { readonly step: "failed"; readonly code: string };

/**
 * What stops them signing in until ops let them: a revoke, since their code reaches a lost phone's WhatsApp too, or
 * their number's login codes used up for today.
 */
function SignInStopped(props: {
  readonly technician: Technician;
  readonly why: string;
  readonly onAllowed: () => void;
}) {
  const { technician, why, onAllowed } = props;
  const [allowing, setAllowing] = useState<Allowing>({ step: "stopped" });
  const mayAllow = useAccess().mayCall("POST /api/technicians/{id}/allow-sign-in");

  const allow = async () => {
    setAllowing({ step: "sending" });
    const answer = await techniciansApi.allowSignIn(technician.id);
    if (!answer.ok) {
      setAllowing({ step: "failed", code: answer.code });
      return;
    }
    techniciansApi.letPhonesGo(technician.id);
    onAllowed();
  };

  return (
    <div className={classes(shared.tabBody, shared.stopped)}>
      <p className={typeLook("secondary", shared.warning)}>{why}</p>
      {mayAllow && (
        <div className={shared.actions}>
          <Button
            icon={VERBS.letIn}
            variant="secondary"
            size="small"
            className={shared.quiet}
            busy={allowing.step === "sending"}
            busyLabel={copy.allowing}
            onClick={() => void allow()}
          >
            {copy.allow}
          </Button>
        </div>
      )}
      {allowing.step === "failed" && <RefusedPress said={errorText(copy.errors, { code: allowing.code })} />}
    </div>
  );
}

/** Why they cannot sign in now, if they cannot: a revoke, or their codes for today used up. */
function stoppedBy(technician: Technician): string | null {
  const stopped = technician.sign_in_stopped_at;
  if (stopped !== null) return copy.stopped(longDate(stopped));
  return technician.out_of_codes ? copy.outOfCodes : null;
}

export function Phones({ technician: read, stops }: { technician: Technician; stops: Stops }) {
  const technician = stops.withStops(read);
  const why = stoppedBy(technician);
  const [said, say] = useSaid();
  return (
    <>
      {why !== null && (
        <SignInStopped
          technician={technician}
          why={why}
          onAllowed={() => {
            stops.allowed();
            say(copy.allowed);
            goOnFrom(() => document.getElementById("content"));
          }}
        />
      )}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
      {technician.devices.length === 0 ? (
        <div className={shared.tabBody}>
          <EmptyState look="panel" line={copy.none} />
        </div>
      ) : (
        <ListRows inPanel>
          {technician.devices.map((phone) => (
            <Phone key={phone.device_id} phone={phone} technician={technician} stops={stops} />
          ))}
        </ListRows>
      )}
    </>
  );
}
