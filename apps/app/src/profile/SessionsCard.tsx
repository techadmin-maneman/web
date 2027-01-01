// Where the client is signed in (docs/decisions/0029-sessions.md): each browser, this one marked, and a way to sign
// any other out. A lost or handed-on phone otherwise stays signed in for 90 days from its last use.

import { Button } from "@maneman/ui/Button";
import { Card } from "@maneman/ui/Card";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { say } from "@maneman/ui/say";
import { typeLook } from "@maneman/ui/type";
import { useLiveLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { usePressed } from "@maneman/ui/usePressed";
import { SAID } from "@maneman/ui/words";
import { longDate } from "@maneman/web-kit/dates";
import { useState } from "react";
import { api, pressedBy, type SignedIn } from "../api.ts";
import { booking, errors, profile } from "../content.ts";
import { became, type Became } from "../lib/became.ts";
import styles from "./profile.module.css";

const copy = profile.sessions;

/** How often the list is read again while the profile is open, and as soon as it comes back into view. */
const SESSIONS_FRESH_MS = 5 * 60_000;

type Sent = Awaited<ReturnType<typeof api.signOutSession>>;
/** One the API no longer knows is signed out already. */
const goneToo = (answer: Sent) => (answer.status === 404 ? ({ ok: true } as const) : answer);
const whyNot = (came: Became) => (came === "unknown" ? booking.notChecked : copy.failed);

/** The devices, and what signs them out: each gone from the list at once, and only once the API or its list says so. */
function useDevices() {
  const { loaded, retry, answered } = useLiveLoad(api.sessions, SESSIONS_FRESH_MS);
  /** Signs out those that are not to `stay`, by `send`; where its answer is lost, by the list read again. */
  const signOut = async (send: () => Promise<Sent>, stays: (each: SignedIn) => boolean): Promise<Became> => {
    const isTheirs = pressedBy();
    const areGone = async () => {
      const now = await api.sessions();
      if (!now.ok || !isTheirs()) return null;
      answered(now.body);
      return now.body.sessions.every(stays);
    };
    const came = await became(async () => goneToo(await send()), areGone);
    if (came === "done") {
      answered((was) => ({ ...was, sessions: was.sessions.filter(stays) }));
      say({ words: SAID.removed });
    }
    return came;
  };
  return { loaded, retry, signOut };
}

export function SessionsCard() {
  const { loaded, retry, signOut } = useDevices();
  /** The session whose sign-out did not go through, and why. */
  const [failed, setFailed] = useState<{ readonly id: string; readonly why: string } | null>(null);
  // Each sign-out ends a session for good, so one tap is one request.
  const [busy, once] = useOneAtATime();
  const pressed = usePressed(busy);

  const signOutOne = (id: string) =>
    once(async () => {
      setFailed(null);
      const came = await signOut(
        () => api.signOutSession(id),
        (each) => each.id !== id,
      );
      if (came === "refused" || came === "unknown") setFailed({ id, why: whyNot(came) });
    });

  return (
    <Card as="section" labelledBy="sessions">
      <div className={styles.stack} aria-busy={busy || loaded.state === "loading"}>
        <h2 className={typeLook("card", styles.name)} id="sessions">
          {copy.label}
        </h2>
        {loaded.state === "loading" && <WaitingRow />}
        {loaded.state === "failed" && (
          <>
            <InlineMessage tone="error">{copy.notLoaded}</InlineMessage>
            <Button variant="secondary" size="control" onClick={retry}>
              {errors.retry}
            </Button>
          </>
        )}
        {loaded.state === "loaded" && (
          <>
            <Sessions sessions={loaded.value.sessions} failed={failed} pressed={pressed} signOut={signOutOne} />
            {loaded.value.sessions.filter((each) => !each.this_device).length > 1 && (
              <Others busy={busy} signOut={() => signOut(api.signOutOthers, (each) => each.this_device)} />
            )}
          </>
        )}
      </div>
    </Card>
  );
}

/** This device's row, its words not yet to be read: as tall as the one that takes its place. */
function WaitingRow() {
  return (
    <ul className={styles.consents} aria-hidden="true">
      <li className={styles.consent}>
        <div className={styles.consentRow}>
          <div className={styles.waiting}>
            <p className={typeLook("body")}>{copy.unknown}</p>
            <p className={typeLook("secondary", styles.consentWhen)}>{copy.thisDevice}</p>
          </div>
        </div>
      </li>
    </ul>
  );
}

function Sessions(props: {
  sessions: readonly SignedIn[];
  failed: { readonly id: string; readonly why: string } | null;
  pressed: ReturnType<typeof usePressed>;
  signOut: (id: string) => Promise<void>;
}) {
  return (
    <ul className={styles.consents}>
      {props.sessions.map((session) => {
        const device = session.device ?? copy.unknown;
        return (
          <li className={styles.consent} key={session.id}>
            <div className={styles.consentRow}>
              <div>
                <p className={typeLook("body")}>{device}</p>
                <p className={typeLook("secondary", styles.consentWhen)}>
                  {session.this_device ? copy.thisDevice : copy.used(longDate(session.last_used_at))}
                </p>
              </div>
              {!session.this_device && (
                <Button
                  variant="secondary"
                  size="control"
                  aria-label={copy.signOutOf(device)}
                  {...props.pressed(session.id, () => props.signOut(session.id))}
                >
                  {copy.signOut}
                </Button>
              )}
            </div>
            {props.failed?.id === session.id && <InlineMessage tone="error">{props.failed.why}</InlineMessage>}
          </li>
        );
      })}
    </ul>
  );
}

/** Every other device signed out at once, asked first, since none of them can be signed back in from here. */
function Others(props: { readonly busy: boolean; readonly signOut: () => Promise<Became> }) {
  const [isAsking, setIsAsking] = useState(false);
  const signOut = async () => {
    const came = await props.signOut();
    if (came === "refused" || came === "unknown") return whyNot(came);
    setIsAsking(false);
    return null;
  };
  return (
    <>
      <Button
        variant="secondary"
        size="control"
        disabled={props.busy}
        onClick={() => {
          setIsAsking(true);
        }}
      >
        {copy.signOutOthers}
      </Button>
      {isAsking && (
        <ConfirmSheet
          act="sessions.sign-out-others"
          title={copy.confirmOthers}
          yes={copy.yes}
          no={copy.no}
          tone="danger"
          onYes={signOut}
          onNo={() => {
            setIsAsking(false);
          }}
        />
      )}
    </>
  );
}
