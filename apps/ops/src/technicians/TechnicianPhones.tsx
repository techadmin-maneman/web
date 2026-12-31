// A technician's Phones tab: each phone they have logged in on, when it was last used, and whether it is signed in,
// signed out or revoked. Revoking a phone ends its session and makes it drop its cached jobs, so it asks before it
// sends (src/domain/dispatch/technicians.ts). It also stops them signing in on any phone until ops let them again, as
// does their number using up its login codes for the day.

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
import { useSaid } from "../lib/said.ts";
import { STATE_TONES } from "../lib/state-tones.ts";
import { typeLook } from "@maneman/ui/type";
import shared from "./technicians.module.css";
import { RefusedPress } from "@maneman/ui/Refusal";
import { dayTime } from "@maneman/web-kit/plain-date";
import { techniciansApi } from "./technicians-api.ts";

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

function PhoneState({ phone }: { phone: Device }) {
  const tones = STATE_TONES.phone;
  if (phone.revoked_at !== null) return <Badge tone={tones.revoked}>{copy.revoked(longDate(phone.revoked_at))}</Badge>;
  return phone.signed_in ? (
    <Badge tone={tones.signed_in}>{copy.signedIn}</Badge>
  ) : (
    <Badge tone={tones.signed_out}>{copy.signedOut}</Badge>
  );
}

function Phone(props: { phone: Device; technician: Technician; onTechnician: OnTechnician }) {
  const { phone, technician } = props;
  const [asking, setAsking] = useState(false);
  const state = useRef<HTMLSpanElement>(null);
  const mayRevoke = useAccess().mayCall("POST /api/technicians/{id}/devices/{device}/revoke");
  const name = phoneName(phone);

  const revoke = async () => {
    const answer = await techniciansApi.revokeDevice(technician.id, phone.device_id);
    if (!answer.ok) return errorText(copy.errors, { code: answer.code });
    setAsking(false);
    props.onTechnician((was) => withRevoked(was, phone.device_id, answer.body.revoked_at));
    goOnFrom(() => state.current);
    return null;
  };

  const offered = mayRevoke && phone.revoked_at === null;

  return (
    <ListRow
      title={name}
      wrap
      meta={copy.seen(dateAndTime(phone.last_seen_at))}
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

export function Phones({ technician, onTechnician }: { technician: Technician; onTechnician: OnTechnician }) {
  const why = stoppedBy(technician);
  const [said, say] = useSaid();
  return (
    <>
      {why !== null && (
        <SignInStopped
          technician={technician}
          why={why}
          onAllowed={() => {
            onTechnician((was) => ({ ...was, sign_in_stopped_at: null, out_of_codes: false }));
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
            <Phone key={phone.device_id} phone={phone} technician={technician} onTechnician={onTechnician} />
          ))}
        </ListRows>
      )}
    </>
  );
}
