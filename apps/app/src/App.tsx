// The client app: the login until there is a session, then Home and its tabs.
// Whether there is a session is the API's to say: the cookie is HttpOnly, and
// the app keeps no token of its own. A 401 from any call means the session has
// ended, wherever the client is: the cached Home is forgotten and the login
// shown on the same page, saying why. Offline, Home is the last one the
// service worker kept, until the connection is back.
//
// While the API is asked, the page shows the loading state. A phone that
// signed out opens on the login, with a signal or without. Any other, offline
// with no Home kept, shows the error state, since a visit may still be booked.

import { Suspense, useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  api,
  codesAnswered,
  endedElsewhere,
  hadSomebody,
  leaveHome,
  onSessionEnded,
  putBack,
  sendOwedLogOut,
  sessionNow,
  type Me,
} from "./api.ts";
import { errors, titles, update } from "./content.ts";
import { focusIfLost } from "@maneman/ui/arrival";
import { Messages } from "@maneman/ui/Messages";
import { UpdateReady } from "@maneman/ui/UpdateReady";
import { areReadsHeld } from "@maneman/ui/useLoad";
import { lazyScreen, sayPartsIn } from "@maneman/ui/lazyScreen";
import { oneUndo } from "@maneman/ui/one-undo";
import { isPaying, whenFree } from "@maneman/web-kit/mid-act";
import { titled } from "./lib/arrival.ts";
import { loadAfresh } from "./lib/load-afresh.ts";
import { useScreenTitle } from "@maneman/ui/useScreenTitle";
import { phoneEntry, rememberOwed, rememberSignedOut, signedOutHere } from "./lib/signed-out.ts";
import { pause, TRIES_MS } from "./lib/tries.ts";
import { Login } from "./login/Login.tsx";
import type { LinkedLogin } from "./login/linked-mobile.ts";
import { go, movedTo, redirect, routeOf, usePath, type Route } from "./route.ts";
import { SessionContext } from "./session.ts";
import { useKeptPush } from "./alerts/kept-push.ts";
import { useRefusedLook } from "./photos/refused-look.ts";
import { useUsage, type UsageSession } from "./lib/usage.ts";
import { ErrorBoundary } from "./frame/ErrorBoundary.tsx";
import { LoadFailed } from "./frame/LoadFailed.tsx";
import { groundOf, PageLoading } from "./frame/PageLoading.tsx";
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
  /** Another window changed who is in: the page is loaded afresh, and is no state after this one. */
  | { readonly kind: "over" }
  | { readonly kind: "in"; readonly me: Me; readonly offline: boolean };

const CHECKING: Session = { kind: "checking" };
const OUT: Session = { kind: "out", ended: false };
const OVER: Session = { kind: "over" };
const NO_LINK: LinkedLogin = { mobile: "", signIn: null };

/** The session as PostHog is told of it: nothing while it is being checked, or could not be. */
function usageSessionOf(session: Session): UsageSession | null {
  if (session.kind === "in") return { kind: "in", key: session.me.person_key };
  return session.kind === "out" || session.kind === "over" ? { kind: "out" } : null;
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

/** Signed in, a 401 from any call ends the session: the screens go first, then the cached Home. */
function useSessionEnd(signedIn: boolean, setSession: Dispatch<SetStateAction<Session>>) {
  useEffect(() => {
    if (!signedIn) return;
    return onSessionEnded(() => {
      setSession({ kind: "out", ended: true });
      rememberSignedOut();
      void leaveHome();
    });
  }, [signedIn, setSession]);
}

/** Offline, the session says so; back online, Home is asked for again. */
function useConnection(
  signedIn: boolean,
  setSession: Dispatch<SetStateAction<Session>>,
  refreshSoon: () => Promise<void>,
) {
  useEffect(() => {
    if (!signedIn) return undefined;
    const lost = () => {
      setSession((now) => (now.kind === "in" ? { ...now, offline: true } : now));
    };
    const back = () => {
      // Home waits for an open sheet to close; what is typed in the sheet can be sent before that.
      if (areReadsHeld()) setSession((now) => (now.kind === "in" ? { ...now, offline: false } : now));
      void refreshSoon();
    };
    window.addEventListener("offline", lost);
    window.addEventListener("online", back);
    return () => {
      window.removeEventListener("offline", lost);
      window.removeEventListener("online", back);
    };
  }, [signedIn, setSession, refreshSoon]);
}

/**
 * What another window did to the session, met as it does it and as this one comes to the front. Where somebody has been in
 * on this page it is over, as what they began may still be going on in it. Else signed out there, the login; the next
 * person signed in there, their Home.
 */
function useOtherWindows(kind: Session["kind"], setSession: Dispatch<SetStateAction<Session>>) {
  useEffect(() => {
    const look = () => {
      const isChanged = {
        ...{ checking: false, over: false },
        ...{ in: endedElsewhere(), out: !signedOutHere(), failed: signedOutHere() },
      }[kind];
      if (!isChanged) return;
      void leaveHome();
      if (hadSomebody()) setSession(OVER);
      else setSession(signedOutHere() ? OUT : CHECKING);
    };
    // What came while the last state was being left was heard by nobody.
    look();
    window.addEventListener("storage", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      window.removeEventListener("storage", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, [kind, setSession]);
}

/** The session, which nothing changes once the page is over. */
function useSessionState(): readonly [Session, Dispatch<SetStateAction<Session>>] {
  const [session, setAny] = useState<Session>(CHECKING);
  const setSession = useCallback((next: SetStateAction<Session>) => {
    setAny((now) => {
      if (now.kind === "over") return now;
      return typeof next === "function" ? next(now) : next;
    });
  }, []);
  return [session, setSession];
}

/** Over, the page is loaded afresh, once: not under a payment, nor before a code sent from it has marked the phone. */
function useFreshLoad(isOver: boolean) {
  useEffect(() => {
    if (!isOver) return;
    void codesAnswered().then(() => {
      whenFree(loadAfresh, () => !isPaying());
    });
  }, [isOver]);
}

/**
 * What the site opened the app with, for a login that is the first thing the page draws and for no other: that login
 * takes it as it is drawn (login/Login.tsx), and Home or the error state drawn first lets it go. A later one would sign
 * them in again with no press of theirs. `openedOn`: the phone's mark as it opened.
 */
function useLink(linked: LinkedLogin) {
  const [link, setLink] = useState(linked);
  const [openedOn] = useState(phoneEntry);
  const letLinkGo = useCallback(() => {
    setLink(NO_LINK);
  }, []);
  return { link, letLinkGo, openedOn };
}

/**
 * A code was right: find out whose Home it is. Another person's may be up by now, as the code can wait for its turn while
 * they sign in in another window. Where the app is finding out already, this does nothing: it would take the place of
 * what has just been found, and nothing would look again.
 */
function useSignedIn(kind: Session["kind"], setSession: Dispatch<SetStateAction<Session>>) {
  const drawn = useRef(kind);
  useEffect(() => {
    drawn.current = kind;
  }, [kind]);
  return useCallback(() => {
    if (drawn.current === "checking") return;
    // Found in on this page, that other person has pages and acts of theirs here, too.
    setSession(endedElsewhere() ? OVER : CHECKING);
  }, [setSession]);
}

/** A log out still owed goes again as the signal returns. */
function useOwedLogOut() {
  useEffect(() => {
    const send = () => void sendOwedLogOut();
    window.addEventListener("online", send);
    return () => {
      window.removeEventListener("online", send);
    };
  }, []);
}

/** Whether the session a loop of tries began in is still the page's. */
const isStill = (mine: number | null) => mine !== null && sessionNow() === mine;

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

/** How often a read put off by an open sheet looks whether it has closed. */
const HELD_MS = 250;

/** Home as it is read: as the app opens, again without the blank wait, and until a log out ends it. */
function useHome(setSession: Dispatch<SetStateAction<Session>>, letLinkGo: () => void, openedOn: string | null) {
  /**
   * Home fetched again without the blank wait: after the profile changes it, or when the connection is
   * back. True if the answer came fresh from the API.
   */
  const refresh = useCallback(async () => {
    const answer = await api.me();
    // Another window may have ended the session: this one looks (useOtherWindows).
    if (endedElsewhere()) window.dispatchEvent(new Event("storage"));
    if (answer.ok && !answer.isOld) {
      setSession((now) => (now.kind === "in" ? { kind: "in", me: answer.body, offline: answer.cached } : now));
    } else if (!answer.ok && answer.code === "offline" && !answer.isOld) {
      setSession((now) => (now.kind === "in" ? { ...now, offline: true } : now));
    }
    return answer.ok && !answer.cached && !answer.isOld;
  }, [setSession]);

  const refreshSoon = useCallback(async () => {
    const mine = sessionNow();
    for (const wait of TRIES_MS) {
      await pause(wait);
      while (areReadsHeld()) await pause(HELD_MS);
      if (!isStill(mine) || (await refresh())) return;
    }
  }, [refresh]);

  const check = useCallback(async () => {
    const answer = await api.findHome();
    // Not the login first, or not the mark the page opened on.
    if ((answer !== null && answer.status !== 401) || phoneEntry() !== openedOn) letLinkGo();
    if (answer === null) {
      void leaveHome();
      setSession(OUT);
      void sendOwedLogOut();
    } else if (answer.ok) {
      setSession({ kind: "in", me: answer.body, offline: answer.cached });
      // The signal was too weak to answer in time, or Home was forgotten while it was on its way: try again.
      if (answer.isOld || (answer.cached && navigator.onLine)) void refreshSoon();
    } else if (answer.status === 401) {
      rememberSignedOut();
      void leaveHome();
      setSession(OUT);
    } else setSession({ kind: "failed", booked: answer.booked });
  }, [refreshSoon, setSession, letLinkGo, openedOn]);

  /** Signed out on this phone at once, whatever the API says; the log out is owed until it has heard. */
  const logOut = useCallback(() => {
    rememberOwed();
    void leaveHome();
    go("/");
    setSession(OUT);
    void sendOwedLogOut();
  }, [setSession]);

  return { check, refresh, refreshSoon, logOut };
}

export function App({ linked }: { linked: LinkedLogin }) {
  const [session, setSession] = useSessionState();
  const path = useAppPath();
  const { link, letLinkGo, openedOn } = useLink(linked);
  const { check, refresh, refreshSoon, logOut } = useHome(setSession, letLinkGo, openedOn);

  const { kind } = session;
  // As the app opens, as it is tried again, and as somebody signs in.
  useEffect(() => {
    if (kind === "checking") void check();
  }, [kind, check]);

  const signedIn = kind === "in";
  useSessionEnd(signedIn, setSession);
  useConnection(signedIn, setSession, refreshSoon);
  useOtherWindows(kind, setSession);
  useFreshLoad(kind === "over");
  const onSignedIn = useSignedIn(kind, setSession);
  useOwedLogOut();
  useKeptPush(kind);
  useUsage(usageSessionOf(session));
  // A Home kept offline asks nothing of the API.
  useRefusedLook(session.kind === "in" && !session.offline ? session.me.look_to_show : null);

  // Each page is named in the browser's title, and its heading takes the focus the tap that opened it left behind. The
  // login names its own steps.
  useScreenTitle(signedIn ? titled(titles[routeOf(path).page]) : null);
  useEffect(() => {
    if (signedIn) focusIfLost(document.querySelector("h1"));
  }, [path, signedIn]);

  switch (session.kind) {
    case "checking":
    case "over":
      return (
        <main className={styles.checking} data-ground={groundOf(routeOf(path))}>
          <Loading />
        </main>
      );
    case "failed":
      return (
        <LoadFailed
          booked={session.booked}
          onRetry={() => {
            setSession(CHECKING);
          }}
        />
      );
    case "out":
      return <Login ended={session.ended} linked={link} onLinkTaken={letLinkGo} onSignedIn={onSignedIn} />;
    case "in":
      return (
        <SessionContext
          value={{ me: session.me, offline: session.offline, refresh: () => void refresh(), reread: refresh, logOut }}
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
