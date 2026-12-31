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
import { useRef, useState } from "react";
import { type Device, type Technician } from "../api.ts";
import { technicians } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { goOnFrom } from "../lib/go-on-from.ts";
import { inTime } from "../lib/may-be-in.ts";
import { useSaid } from "../lib/said.ts";
import { STATE_TONES } from "../lib/state-tones.ts";
import { say as sayInConsole } from "@maneman/ui/say";
import { typeLook } from "@maneman/ui/type";
import shared from "./technicians.module.css";
import { Refusal, RefusedPress } from "@maneman/ui/Refusal";
import { dayTime } from "@maneman/web-kit/plain-date";
import { techniciansApi } from "./technicians-api.ts";
import { useTurns, type Begin } from "./useTurns.ts";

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

/** The roster read again: the technician in it, null where they are not active, and what puts it on the page. */
export interface Reread {
  readonly active: Technician | null;
  /** In its list of those switched off: one in neither list is only out of this person's sight. */
  readonly isSwitchedOff: boolean;
  readonly show: () => void;
}

/** Whether this phone is revoked and no code signs them in on it again. One switched off signs in on none. */
function isStopped({ active, isSwitchedOff }: Reread, device: string): boolean {
  if (active === null) return isSwitchedOff;
  const phone = active.devices.find((each) => each.device_id === device);
  return active.sign_in_stopped_at !== null && phone !== undefined && phone.revoked_at !== null;
}

/** The phone whose stop was answered though the roster does not have it stopped, and what a stop here leads to. */
export function useStops({
  name,
  readAgain,
  begin,
  onTechnician,
}: {
  readonly name: string;
  /** Null where the roster had no answer. */
  readonly readAgain: () => Promise<Reread | null>;
  readonly begin: Begin;
  readonly onTechnician: OnTechnician;
}) {
  const [unsure, setUnsure] = useState<string | null>(null);
  /** The phones' own turns: an edit elsewhere on the page keeps a late roster off it, and never the doubt unsaid. */
  const beginStop = useTurns();

  const found = (read: Reread | null, device: string) => {
    const stopped = read !== null && isStopped(read, device);
    setUnsure(stopped ? null : device);
    // Their page goes with them, and the phone's row with it.
    if (!stopped && read?.active === null)
      sayInConsole({ words: `${name}: ${copy.errors.unconfirmed}`, tone: "failed" });
    return stopped;
  };

  /** A phone's stop, answered: true where it stands, or while the roster has not said. One that cannot be read says no. */
  const stopped = async (device: string, at: string): Promise<boolean> => {
    const isLast = begin();
    const isLastStop = beginStop();
    const reading = readAgain();
    // Null while it is still to come, which is not a roster that cannot be read.
    const come = await inTime(reading.then((read) => ({ read })));
    if (come !== null) {
      // Kept as it stands where there is no roster: the page's own read, unanswered too, would take the words with it.
      if (come.read === null) onTechnician((was) => was);
      else come.read.show();
      return found(come.read, device);
    }
    setUnsure(null);
    onTechnician((was) => withRevoked(was, device, at));
    void reading.then((late) => {
      if (isLast()) late?.show();
      if (isLastStop()) found(late, device);
    });
    return true;
  };

  const allowed = () => {
    begin();
    beginStop();
    setUnsure(null);
    onTechnician((was) => ({ ...was, sign_in_stopped_at: null, out_of_codes: false }));
  };

  return { unsure, stopped, allowed };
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

  const isUnsure = stops.unsure === phone.device_id;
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

export function Phones({ technician, stops }: { technician: Technician; stops: Stops }) {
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
