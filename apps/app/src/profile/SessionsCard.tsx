// Where the client is signed in (docs/decisions/0029-sessions.md): each browser, this one marked, and a way to sign
// any other out. A lost or handed-on phone otherwise stays signed in for 90 days from its last use.

import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { usePressed } from "@maneman/ui/usePressed";
import { longDate } from "@maneman/web-kit/dates";
import { useLiveLoad } from "@maneman/ui/useLoad";
import { useState } from "react";
import { api, type SignedIn } from "../api.ts";
import { errors, profile } from "../content.ts";
import { say } from "@maneman/ui/say";
import { typeLook } from "@maneman/ui/type";
import { SAID } from "@maneman/ui/words";
import styles from "./profile.module.css";

/** How often the list is read again while the profile is open, and as soon as it comes back into view. */
const SESSIONS_FRESH_MS = 5 * 60_000;

export function SessionsCard() {
  const copy = profile.sessions;
  const { loaded, refresh, retry } = useLiveLoad(api.sessions, SESSIONS_FRESH_MS);
  const [failed, setFailed] = useState(false);
  // Each sign-out ends a session for good, so one tap is one request.
  const [busy, once] = useOneAtATime();
  const pressed = usePressed(busy);

  const signOut = (request: () => Promise<{ readonly ok: boolean }>) =>
    once(async () => {
      const answer = await request();
      setFailed(!answer.ok);
      if (!answer.ok) return;
      refresh();
      say({ words: SAID.removed });
    });

  // The list is a convenience beside the profile: while it loads, the card is not drawn.
  if (loaded.state === "loading") return null;
  return (
    <section className={styles.card} aria-labelledby="sessions" aria-busy={busy}>
      <h2 className={typeLook("card", styles.cardLabel)} id="sessions">
        {copy.label}
      </h2>
      {loaded.state === "failed" ? (
        <>
          <InlineMessage tone="error" className={styles.error}>
            {copy.notLoaded}
          </InlineMessage>
          <Button variant="secondary" size="small" inRow className={styles.withdraw} onClick={retry}>
            {errors.retry}
          </Button>
        </>
      ) : (
        <Sessions sessions={loaded.value.sessions} pressed={pressed} signOut={signOut} />
      )}
      {failed && (
        <InlineMessage tone="error" className={styles.error}>
          {copy.failed}
        </InlineMessage>
      )}
      {loaded.state === "loaded" && loaded.value.sessions.filter((each) => !each.this_device).length > 1 && (
        <Others busy={busy} onDone={refresh} />
      )}
    </section>
  );
}

function Sessions(props: {
  sessions: readonly SignedIn[];
  pressed: ReturnType<typeof usePressed>;
  signOut: (request: () => Promise<{ readonly ok: boolean }>) => Promise<void>;
}) {
  const copy = profile.sessions;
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
                  size="small"
                  inRow
                  className={styles.withdraw}
                  aria-label={copy.signOutOf(device)}
                  {...props.pressed(session.id, () => props.signOut(() => api.signOutSession(session.id)))}
                >
                  {copy.signOut}
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Every other device signed out at once, asked first, since none of them can be signed back in from here. */
function Others(props: { readonly busy: boolean; readonly onDone: () => void }) {
  const copy = profile.sessions;
  const [isAsking, setIsAsking] = useState(false);
  const signOut = async () => {
    const answer = await api.signOutOthers();
    if (!answer.ok) return copy.failed;
    setIsAsking(false);
    props.onDone();
    say({ words: SAID.removed });
    return null;
  };
  return (
    <>
      <Button
        variant="secondary"
        size="control"
        className={styles.secondary}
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
