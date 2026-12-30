// The technician app: the sign-in until there is a session, then the day's jobs, the session bound to this phone
// (docs/decisions/0052-technician-sessions.md). A 401 from any call wipes the phone and shows the sign-in. The
// session's lifecycle is ./lib/useSessionLifecycle.ts, and when the phone sends what it holds ./lib/useReplayTriggers.ts.
// What only a signed-in phone draws is a part of its own (./SignedIn.tsx); the SOS and its sheet are here, in the first
// script, so no part that does not load ever stands in front of them.

import { SkipLink } from "@maneman/ui/SkipLink";
import { typeLook } from "@maneman/ui/type";
import { useEffect } from "react";
import { UnsentSos } from "./frame/Safety.tsx";
import { NoSignalStrip } from "./frame/Strip.tsx";
import { Unsaved } from "./frame/Unsaved.tsx";
import { noSignal, session as sessionCopy } from "./content/first.ts";
import { useLanguage } from "./lang/index.ts";
import { OutboxContext, useOutboxSubscription } from "./lib/useOutbox.ts";
import { useReplayTriggers } from "./lib/useReplayTriggers.ts";
import { useSessionLifecycle } from "./lib/useSessionLifecycle.ts";
import { useFetchedAhead, useSignedIn } from "./lib/useSignedIn.ts";
import { signInPart, SignedOut } from "./login/SignedOut.tsx";
import { usePath } from "./route.ts";
import { enrolledAt } from "./store/device.ts";
import { SessionContext, useNoNetwork, useOnline, type Session } from "./session.ts";
import { ErrorBoundary } from "./frame/ErrorBoundary.tsx";
import { Loading } from "./frame/States.tsx";
import frame from "./frame/frame.module.css";
import styles from "./app.module.css";

/** The app's screens, once their part of it is here. */
function Screens({ path }: { readonly path: string }) {
  const SignedIn = useSignedIn();
  return SignedIn === null ? <Loading /> : <SignedIn path={path} />;
}

/** What there is once there is a session: the SOS, and the screens as soon as they are here. */
function Inside({ session, path }: { readonly session: Session; readonly path: string }) {
  const waiting = useOutboxSubscription();
  return (
    <SessionContext value={session}>
      <OutboxContext value={waiting}>
        <SkipLink>{sessionCopy.skip}</SkipLink>
        {/* An SOS that did not reach ops, or is slow to, said over anything (ADR 0248). */}
        <UnsentSos technician={session.me.id} />
        <ErrorBoundary>
          <Screens path={path} />
        </ErrorBoundary>
      </OutboxContext>
    </SessionContext>
  );
}

export function App() {
  // Every screen draws again in a language chosen, keeping its place (./lang/words.ts).
  useLanguage();
  const noNetwork = useNoNetwork();
  const online = useOnline(noNetwork);
  const { state, keeping, check, signOut } = useSessionLifecycle(noNetwork);
  const path = usePath();
  useReplayTriggers({ online, noNetwork, check });
  useFetchedAhead(state.kind === "out");
  // A phone nobody is signed in on opens at the sign-in, which is fetched while the API is asked who they are.
  useEffect(() => {
    enrolledAt().then(
      (at) => {
        if (at === null) signInPart.ahead();
      },
      () => undefined,
    );
  }, []);

  switch (state.kind) {
    case "checking":
      return <Loading />;
    case "leaving":
      return (
        <>
          <UnsentSos technician={null} />
          <main className={frame.head}>
            <div role="status" className={typeLook("body")}>
              {sessionCopy.signingOut}
            </div>
          </main>
        </>
      );
    case "out":
      // The sign-in's one main landmark, so its heading and the code's status are inside one.
      return (
        <>
          {noNetwork && <NoSignalStrip>{noSignal.line}</NoSignalStrip>}
          <Unsaved />
          <UnsentSos technician={null} />
          <main className={styles.out}>
            <SignedOut why={state.why} noNetwork={noNetwork} onSignedIn={check} />
          </main>
        </>
      );
    case "in": {
      const session: Session = {
        me: state.me,
        offline: state.offline || !online,
        noNetwork,
        // The phone answered, and the answer was not a promise to keep the outbox.
        atRisk: keeping === "refused" || keeping === "unknown",
        signOut,
      };
      return <Inside session={session} path={path} />;
    }
  }
}
