// The client app: the login until there is a session, then Home and its tabs.
// Whether there is a session is the API's to say: the cookie is HttpOnly, and
// the app keeps no token of its own. A 401 from any call means the session has
// ended, wherever the client is: the cached Home is forgotten and the login
// shown on the same page, saying why. Offline, Home is the last one the
// service worker kept, until the connection is back.
//
// While the API is asked, the page shows the loading state. Offline with no
// Home kept, a phone that signed out opens on the login; any other client
// sees the error state, since their visit may still be booked.

import { Suspense, useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { api, forgetHome, keptHome, onSessionEnded, putBack, type Me } from "./api.ts";
import { errors, titles, update } from "./content.ts";
import { focusIfLost } from "@maneman/ui/arrival";
import { Messages } from "@maneman/ui/Messages";
import { UpdateReady } from "@maneman/ui/UpdateReady";
import { lazyScreen, sayPartsIn } from "@maneman/ui/lazyScreen";
import { oneUndo } from "@maneman/ui/one-undo";
import { titled } from "./lib/arrival.ts";
import { homeReads } from "./lib/home-reads.ts";
import { useScreenTitle } from "@maneman/ui/useScreenTitle";
import { forgetSignedOut, rememberSignedOut, signedOutHere } from "./lib/signed-out.ts";
import { Login } from "./login/Login.tsx";
import type { LinkedLogin } from "./login/linked-mobile.ts";
import { go, movedTo, redirect, routeOf, usePath, type Route } from "./route.ts";
import { SessionContext } from "./session.ts";
import { useKeptPush } from "./alerts/kept-push.ts";
import { useRefusedLook } from "./photos/refused-look.ts";
import { useUsage, type UsageSession } from "./lib/usage.ts";
import { ErrorBoundary } from "./frame/ErrorBoundary.tsx";
import { LoadFailed } from "./frame/LoadFailed.tsx";
import { PageLoading } from "./frame/PageLoading.tsx";
import { Loading } from "@maneman/ui/States";
import styles from "./app.module.css";

// Every page the client opens once signed in loads when first opened, so the sign-in screen, the first thing a new
// phone draws, carries none of them; the service worker keeps them all, so they open offline too.
sayPartsIn(() => errors.load);
const undoes = oneUndo(putBack);

const HomeScreen = lazyScreen(() => import("./home/HomeScreen.tsx").then((module) => module.HomeScreen));
const HairSystemScreen = lazyScreen(() =>
  import("./home/HairSystemScreen.tsx").then((module) => module.HairSystemScreen),
);
const TrackerScreen = lazyScreen(() => import("./refer/TrackerScreen.tsx").then((module) => module.TrackerScreen));
const EntryScreen = lazyScreen(() => import("./payments/EntryScreen.tsx").then((module) => module.EntryScreen));
const PaymentsScreen = lazyScreen(() =>
  import("./payments/PaymentsScreen.tsx").then((module) => module.PaymentsScreen),
);
const PhotosScreen = lazyScreen(() => import("./photos/PhotosScreen.tsx").then((module) => module.PhotosScreen));
const VisitScreen = lazyScreen(() => import("./visits/VisitScreen.tsx").then((module) => module.VisitScreen));
const VisitsScreen = lazyScreen(() => import("./visits/VisitsScreen.tsx").then((module) => module.VisitsScreen));
const ReferScreen = lazyScreen(() => import("./refer/ReferScreen.tsx").then((module) => module.ReferScreen));
const ProfileScreen = lazyScreen(() => import("./profile/ProfileScreen.tsx").then((module) => module.ProfileScreen));
const AddressScreen = lazyScreen(() => import("./profile/ProfilePages.tsx").then((module) => module.AddressScreen));
const PrivacyScreen = lazyScreen(() => import("./profile/ProfilePages.tsx").then((module) => module.PrivacyScreen));
const RaiseScreen = lazyScreen(() => import("./issues/RaiseScreen.tsx").then((module) => module.RaiseScreen));
const IssueScreen = lazyScreen(() => import("./issues/IssueScreen.tsx").then((module) => module.IssueScreen));
const AlertsScreen = lazyScreen(() => import("./alerts/AlertsScreen.tsx").then((module) => module.AlertsScreen));
const HairSystemsScreen = lazyScreen(() =>
  import("./home/HairSystemsScreen.tsx").then((module) => module.HairSystemsScreen),
);
const QuestionsScreen = lazyScreen(() =>
  import("./questions/QuestionsScreen.tsx").then((module) => module.QuestionsScreen),
);
const AccountScreen = lazyScreen(() => import("./profile/ProfilePages.tsx").then((module) => module.AccountScreen));

type Session =
  | { readonly kind: "checking" }
  /** `ended`: the session ended while the app was open, rather than never having begun here. */
  | { readonly kind: "out"; readonly ended: boolean }
  | { readonly kind: "failed"; readonly booked: boolean }
  | { readonly kind: "in"; readonly me: Me; readonly offline: boolean };

/** The session as PostHog is told of it: nothing while it is being checked, or could not be. */
function usageSessionOf(session: Session): UsageSession | null {
  if (session.kind === "in") return { kind: "in", key: session.me.person_key };
  return session.kind === "out" ? { kind: "out" } : null;
}

function pageFor(route: Route) {
  switch (route.page) {
    case "home":
      return <HomeScreen />;
    case "visits":
      return <VisitsScreen {...(route.show === undefined ? {} : { show: route.show })} />;
    case "visit":
      return <VisitScreen id={route.id} />;
    case "photos":
      return <PhotosScreen />;
    case "payments":
      return <PaymentsScreen />;
    case "entry":
      return <EntryScreen id={route.id} />;
    case "rewards":
      return <ReferScreen />;
    case "invited":
      return <TrackerScreen />;
    case "profile":
      return <ProfileScreen />;
    case "hairSystem":
      return <HairSystemScreen />;
    case "address":
      return <AddressScreen />;
    case "privacy":
      return <PrivacyScreen />;
    case "account":
      return <AccountScreen />;
    case "issue":
      return <IssueScreen id={route.id} />;
    case "raise":
      return <RaiseScreen />;
    case "alerts":
      return <AlertsScreen />;
    case "hairSystems":
      return <HairSystemsScreen />;
    case "questions":
      return <QuestionsScreen />;
  }
}

/** Whether a Home the phone kept shows a visit, so the error state can say it is still booked. */
async function stillBooked(): Promise<boolean> {
  const kept = await keptHome().catch(() => null);
  return kept !== null && (kept.next_visit !== null || kept.consultation !== null);
}

/** Waits `ms` milliseconds. */
const pause = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** Signed in, a 401 from any call ends the session: the screens go first, then the cached Home. */
function useSessionEnd(signedIn: boolean, setSession: Dispatch<SetStateAction<Session>>) {
  useEffect(() => {
    if (!signedIn) return;
    return onSessionEnded(() => {
      setSession({ kind: "out", ended: true });
      rememberSignedOut();
      void forgetHome();
    });
  }, [signedIn, setSession]);
}

/** Offline, the session says so; back online, Home is asked for again. */
function useConnection(setSession: Dispatch<SetStateAction<Session>>, refreshSoon: () => Promise<void>) {
  useEffect(() => {
    const lost = () => {
      setSession((now) => (now.kind === "in" ? { ...now, offline: true } : now));
    };
    const back = () => void refreshSoon();
    window.addEventListener("offline", lost);
    window.addEventListener("online", back);
    return () => {
      window.removeEventListener("offline", lost);
      window.removeEventListener("online", back);
    };
  }, [setSession, refreshSoon]);
}

/**
 * The path shown, where a path the app had before, from a message already sent, gives way to the page's new one: drawn
 * at once, never the old path's page first.
 */
function useAppPath(): string {
  const path = usePath();
  const moved = movedTo(path);
  useEffect(() => {
    if (moved !== null) redirect(moved);
  }, [moved]);
  return moved ?? path;
}

/** Home read again while the client is signed in, each answer drawn only where it is the newest (./lib/home-reads.ts). */
function useHomeReads(setSession: Dispatch<SetStateAction<Session>>) {
  // A new one for each session, so what the last one asked for is never drawn in the next.
  const reads = useRef(homeReads());
  const runs = useRef(0);

  /**
   * Home fetched again without the blank wait, and drawn where it is the newest: whether it came fresh from the API,
   * and whether it was a copy too old to draw. `pressed` where it follows something the client did.
   */
  const read = useCallback(
    async (pressed: boolean) => {
      const from = reads.current;
      const asked = from.ask();
      if (pressed) from.pressed(asked);
      const answer = await api.me();
      if (!answer.ok || from !== reads.current) return { isFresh: answer.ok && !answer.cached, isTooOld: false };
      // A copy says there is no connection, unless a read asked for later has come fresh since.
      const isCutOff = answer.cached && from.isSince(asked);
      const isDrawn = from.draws(answer.cached ? (answer.askedAt ?? 0) : asked);
      const isBack = isDrawn && !answer.cached;
      setSession((now) =>
        now.kind === "in"
          ? { kind: "in", me: isDrawn ? answer.body : now.me, offline: isCutOff || (now.offline && !isBack) }
          : now,
      );
      return { isFresh: !answer.cached, isTooOld: answer.cached && !isDrawn };
    },
    [setSession],
  );

  /** A connection is often not usable the moment it returns, so Home is tried a few times. */
  const refreshSoon = useCallback(async () => {
    runs.current += 1;
    const run = runs.current;
    for (const wait of [0, 1_000, 3_000, 10_000]) {
      await pause(wait);
      if (run !== runs.current || (await read(false)).isFresh) return;
    }
  }, [read]);

  /** Home read after a press. A copy from before the press is not drawn, so Home is asked for until it holds the press. */
  const refresh = useCallback(async () => {
    const { isFresh, isTooOld } = await read(true);
    if (isTooOld) void refreshSoon();
    return isFresh;
  }, [read, refreshSoon]);

  const choosing = useCallback(() => {
    const letGo = reads.current.hold();
    return () => {
      letGo();
      void refresh();
    };
  }, [refresh]);

  return { reads, read, refresh, refreshSoon, choosing };
}

export function App({ linked }: { linked: LinkedLogin }) {
  const [session, setSession] = useState<Session>({ kind: "checking" });
  const path = useAppPath();

  const { reads, read, refresh, refreshSoon, choosing } = useHomeReads(setSession);

  const check = useCallback(async () => {
    setSession({ kind: "checking" });
    const from = homeReads();
    reads.current = from;
    const asked = from.ask();
    const answer = await api.me();
    if (answer.ok) {
      from.first(answer.cached ? (answer.askedAt ?? 0) : asked);
      if (!answer.cached) forgetSignedOut();
      setSession({ kind: "in", me: answer.body, offline: answer.cached });
      // The kept Home on a phone that says it is online: a signal too weak to answer in time, so try again.
      if (answer.cached && navigator.onLine) void refreshSoon();
    } else if (answer.status === 401) {
      await forgetHome();
      rememberSignedOut();
      setSession({ kind: "out", ended: false });
    } else if (answer.code === "offline" && signedOutHere()) {
      setSession({ kind: "out", ended: false });
    } else setSession({ kind: "failed", booked: await stillBooked() });
  }, [reads, refreshSoon]);

  useEffect(() => {
    void check();
  }, [check]);

  const signedIn = session.kind === "in";
  useSessionEnd(signedIn, setSession);
  useConnection(setSession, refreshSoon);
  useKeptPush(signedIn);
  useUsage(usageSessionOf(session));
  // A Home kept offline asks nothing of the API.
  useRefusedLook(session.kind === "in" && !session.offline ? session.me.look_to_show : null);

  // Each page is named in the browser's title, and its heading takes the focus the tap that opened it left behind. The
  // login names its own steps.
  useScreenTitle(signedIn ? titled(titles[routeOf(path).page]) : null);
  useEffect(() => {
    if (signedIn) focusIfLost(document.querySelector("h1"));
  }, [path, signedIn]);

  /** Only the API can end the session: with no answer from it, the client is still logged in, and is told so. */
  const logOut = useCallback(async () => {
    const answer = await api.logout();
    if (!answer.ok && answer.status !== 401) return false;
    await forgetHome();
    rememberSignedOut();
    go("/");
    setSession({ kind: "out", ended: false });
    return true;
  }, []);

  switch (session.kind) {
    case "checking":
      return (
        <main className={styles.checking} data-ground="card">
          <Loading />
        </main>
      );
    case "failed":
      return <LoadFailed booked={session.booked} onRetry={() => void check()} />;
    case "out":
      return <Login ended={session.ended} linked={linked} onSignedIn={() => void check()} />;
    case "in":
      return (
        <SessionContext
          value={{
            ...{ me: session.me, offline: session.offline, choosing, logOut },
            ...{ refresh: () => void refresh(), reread: refresh, follow: () => void read(false) },
          }}
        >
          <UpdateReady copy={update} resting={routeOf(path).page === "home"} />
          {/* Keyed by the path, so each page opens at its top with its own data, and one that failed stays behind. */}
          <ErrorBoundary key={path}>
            <Suspense fallback={<PageLoading route={routeOf(path)} />}>{pageFor(routeOf(path))}</Suspense>
          </ErrorBoundary>
          <Messages undoes={undoes} />
        </SessionContext>
      );
  }
}
