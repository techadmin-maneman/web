// A technician's Phones tab: each phone they have logged in on, when it was last used, and whether it is signed in,
// signed out or revoked. Revoking a phone ends its session and makes it drop its cached jobs, so it asks before it
// sends (src/domain/dispatch/technicians.ts). It also stops them signing in on any phone until ops let them again, as
// does their number using up its login codes for the day.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Toast } from "@maneman/ui/Toast";
import { CancelButton } from "@maneman/ui/CancelButton";
import { errorText } from "@maneman/web-kit/refusal";
import { Button } from "@maneman/ui/Button";
import { useAskFocus } from "@maneman/ui/useAskFocus";
import { useFocusOnMount } from "@maneman/ui/useFocusOnMount";
import { indiaClock, longDate } from "@maneman/web-kit/dates";
import { useRef, useState } from "react";
import { type Device, type Technician } from "../api.ts";
import { technicians } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import shared from "./technicians.module.css";
import styles from "./technician-phones.module.css";
import { Refusal } from "@maneman/ui/Refusal";
import { techniciansApi } from "./technicians-api.ts";

const copy = technicians.phones;

/** "Chrome on Android · 3f9a": what the browser said, and the end of the phone's own ID. */
const phoneName = (phone: Device) => copy.label(phone.label ?? copy.unlabelled, phone.device_id.slice(-4));

/** "22 Sep 2027, 10:30 am". */
const dateAndTime = (instant: string) => `${longDate(instant)}, ${indiaClock(instant)}`;

/** Where a revoke is: not asked for, asked about, sending, or refused by the API. */
type Revoking =
  | { readonly step: "listed" }
  | { readonly step: "asking" }
  | { readonly step: "sending" }
  | { readonly step: "failed"; readonly code: string };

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

/** The button pressed goes with what it changed: the keyboard goes on from `next`, unless it is elsewhere by then. */
const goOnFrom = (next: () => HTMLElement | null) => {
  requestAnimationFrame(() => {
    if (document.activeElement === document.body) next()?.focus({ preventScroll: true });
  });
};

function PhoneState({ phone }: { phone: Device }) {
  if (phone.revoked_at !== null) return <p className={shared.revoked}>{copy.revoked(longDate(phone.revoked_at))}</p>;
  if (phone.signed_in) return <p className={shared.signedIn}>{copy.signedIn}</p>;
  return <p className={shared.revoked}>{copy.signedOut}</p>;
}

/** What a revoke does, asked before it is sent: the question takes the keyboard, so its words are read first. */
function RevokeAsked(props: { sending: boolean; onRevoke: () => void; onCancel: () => void }) {
  const question = useFocusOnMount<HTMLDivElement>();
  return (
    <div className={shared.asking} ref={question} tabIndex={-1} role="group" aria-label={copy.confirm}>
      <p className={shared.warning}>{copy.warning}</p>
      <div className={shared.actions}>
        <Button
          icon={ACTION_ICONS.phoneOff}
          variant="danger"
          size="small"
          className={shared.revoke}
          disabled={props.sending}
          onClick={props.onRevoke}
        >
          {props.sending ? copy.revoking : copy.confirm}
        </Button>
        <CancelButton disabled={props.sending} onClick={props.onCancel} />
      </div>
    </div>
  );
}

function Phone(props: { phone: Device; technician: Technician; onTechnician: OnTechnician }) {
  const { phone, technician } = props;
  const [revoking, setRevoking] = useState<Revoking>({ step: "listed" });
  const line = useRef<HTMLLIElement>(null);
  const mayRevoke = useAccess().mayCall("POST /api/technicians/{id}/devices/{device}/revoke");
  const name = phoneName(phone);

  const revoke = async () => {
    setRevoking({ step: "sending" });
    const answer = await techniciansApi.revokeDevice(technician.id, phone.device_id);
    if (!answer.ok) {
      setRevoking({ step: "failed", code: answer.code });
      return;
    }
    props.onTechnician((was) => withRevoked(was, phone.device_id, answer.body.revoked_at));
    setRevoking({ step: "listed" });
    goOnFrom(() => line.current);
  };

  const sending = revoking.step === "sending";
  const gone = phone.revoked_at !== null;
  const asking = !gone && (revoking.step === "asking" || sending);
  const offered = mayRevoke && !gone && !asking;
  const { opener } = useAskFocus(asking);

  return (
    <li className={styles.phone} ref={line} tabIndex={-1}>
      <div className={shared.phoneLine}>
        <span className={shared.phoneName}>{name}</span>
        <span className={shared.seen}>{copy.seen(dateAndTime(phone.last_seen_at))}</span>
      </div>
      <PhoneState phone={phone} />
      {asking && (
        <RevokeAsked
          sending={sending}
          onRevoke={() => void revoke()}
          onCancel={() => {
            setRevoking({ step: "listed" });
          }}
        />
      )}
      {offered && (
        <div className={shared.actions}>
          <Button
            icon={ACTION_ICONS.phoneOff}
            variant="outline"
            size="small"
            className={shared.quiet}
            ref={opener}
            aria-label={copy.revokeLabel(name, technician.name)}
            onClick={() => {
              setRevoking({ step: "asking" });
            }}
          >
            {copy.revoke}
          </Button>
        </div>
      )}
      {revoking.step === "failed" && (
        <Refusal className={shared.error} said={errorText(copy.errors, { code: revoking.code })} />
      )}
    </li>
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
    if (answer.ok) onAllowed();
    else setAllowing({ step: "failed", code: answer.code });
  };

  return (
    <div className={styles.phone}>
      <p className={shared.warning}>{why}</p>
      {mayAllow && (
        <div className={shared.actions}>
          <Button
            icon={ACTION_ICONS.logIn}
            variant="outline"
            size="small"
            className={shared.quiet}
            disabled={allowing.step === "sending"}
            onClick={() => void allow()}
          >
            {allowing.step === "sending" ? copy.allowing : copy.allow}
          </Button>
        </div>
      )}
      {allowing.step === "failed" && (
        <Refusal className={shared.error} said={errorText(copy.errors, { code: allowing.code })} />
      )}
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
        <EmptyState look="panel" line={copy.none} />
      ) : (
        <ul className={shared.phoneList}>
          {technician.devices.map((phone) => (
            <Phone key={phone.device_id} phone={phone} technician={technician} onTechnician={onTechnician} />
          ))}
        </ul>
      )}
    </>
  );
}
