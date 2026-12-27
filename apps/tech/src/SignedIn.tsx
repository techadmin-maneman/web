// The app once somebody is signed in: the day's jobs, every screen behind them, and what is said over any of them. The
// sign-in draws none of it, so it is a part of its own, fetched behind the sign-in (./lib/useSignedIn.ts,
// docs/decisions/0462-one-sheet-one-drawer-one-menu.md).

import { lazyScreen, sayPartsIn } from "@maneman/ui/lazyScreen";
import { Suspense, useEffect } from "react";
import { UpdateReady } from "@maneman/ui/UpdateReady";
import { useAct } from "@maneman/ui/useAct";
import { NoSignal, Stopped, StorageFull } from "./frame/Banners.tsx";
import { Interrupted } from "./frame/Interrupted.tsx";
import { Said } from "./frame/Said.tsx";
import { SharePosition } from "./frame/SharePosition.tsx";
import { Unsaved } from "./frame/Unsaved.tsx";
import { me, update } from "./content.ts";
import { alertsBack, guideBack, notePage } from "./lib/opened-from.ts";
import { routeOf, type Route } from "./route.ts";
import { useSession } from "./session.ts";
import { ErrorBoundary } from "./frame/ErrorBoundary.tsx";
import { drawnLight, hasTabs, Tabs } from "./frame/Tabs.tsx";
import { ScreenLoading } from "./frame/States.tsx";
import { TodayScreen } from "./today/TodayScreen.tsx";
import styles from "./app.module.css";

/**
 * Every screen behind Today, loaded the first time it opens (docs/decisions/0284-the-first-screen-and-the-precache.md):
 * the first screen draws without the steps, the camera or the guides, and the service worker keeps every part.
 */
const jobScreens = () => import("./job-screens.ts");
const tabScreens = () => import("./tab-screens.ts");

/**
 * Both parts fetched as soon as the first screen has drawn, so every screen opens with no signal from then on, before the
 * service worker keeps them on a phone's first visit. One that cannot be fetched now is fetched when its screen opens.
 */
function useEveryScreen(): void {
  useEffect(() => {
    for (const part of [jobScreens, tabScreens]) {
      part().catch(() => undefined);
    }
  }, []);
}
const CaptureScreen = lazyScreen(() => jobScreens().then((module) => module.CaptureScreen));
const JobScreen = lazyScreen(() => jobScreens().then((module) => module.JobScreen));
const OptionsScreen = lazyScreen(() => jobScreens().then((module) => module.OptionsScreen));
const ClientHistoryScreen = lazyScreen(() => jobScreens().then((module) => module.ClientHistoryScreen));
const DoorScreen = lazyScreen(() => jobScreens().then((module) => module.DoorScreen));
const PlanScreen = lazyScreen(() => jobScreens().then((module) => module.PlanScreen));
const KitScreen = lazyScreen(() => tabScreens().then((module) => module.KitScreen));
const RequestScreen = lazyScreen(() => tabScreens().then((module) => module.RequestScreen));
const LeaveScreen = lazyScreen(() => tabScreens().then((module) => module.LeaveScreen));
const PayslipsScreen = lazyScreen(() => tabScreens().then((module) => module.PayslipsScreen));
const MeScreen = lazyScreen(() => tabScreens().then((module) => module.MeScreen));
const AlertsScreen = lazyScreen(() => tabScreens().then((module) => module.AlertsScreen));
const PreviewScreen = lazyScreen(() => tabScreens().then((module) => module.PreviewScreen));
const WaitingScreen = lazyScreen(() => tabScreens().then((module) => module.WaitingScreen));
const ScheduleScreen = lazyScreen(() => tabScreens().then((module) => module.ScheduleScreen));
const Checklist = lazyScreen(() => jobScreens().then((module) => module.Checklist));
const CloseOut = lazyScreen(() => jobScreens().then((module) => module.CloseOut));
const Consumables = lazyScreen(() => jobScreens().then((module) => module.Consumables));
const Outcome = lazyScreen(() => jobScreens().then((module) => module.Outcome));
const Piece = lazyScreen(() => jobScreens().then((module) => module.Piece));
const SignOff = lazyScreen(() => jobScreens().then((module) => module.SignOff));
const Profile = lazyScreen(() => jobScreens().then((module) => module.Profile));
const GuidesScreen = lazyScreen(() => tabScreens().then((module) => module.GuidesScreen));
const GuideScreen = lazyScreen(() => tabScreens().then((module) => module.GuideScreen));
const GuideTaskScreen = lazyScreen(() => tabScreens().then((module) => module.GuideTaskScreen));

/** Whether the camera is the whole screen: the tiles and the shutter are pressed there one photograph after another. */
const onCamera = (route: Route): boolean =>
  route.page === "step" && (route.step === "before_photos" || route.step === "after_photos");

function pageFor(route: Route) {
  switch (route.page) {
    case "today":
      return <TodayScreen />;
    case "waiting":
      return <WaitingScreen />;
    case "kit":
      return <KitScreen />;
    case "kitRequest":
      return <RequestScreen />;
    case "week":
      return <ScheduleScreen date={route.date} />;
    case "preview":
      return <PreviewScreen date={route.date} id={route.id} />;
    case "guides":
      return <GuidesScreen />;
    case "guide":
      return <GuideScreen type={route.type} back={guideBack()} />;
    case "guideTask":
      return <GuideTaskScreen type={route.type} task={route.task} />;
    case "leave":
      return <LeaveScreen />;
    case "payslips":
      return <PayslipsScreen />;
    case "me":
      return <MeScreen />;
    case "alerts":
      return <AlertsScreen back={alertsBack()} />;
    case "job":
      return <JobScreen id={route.id} />;
    case "options":
      return <OptionsScreen id={route.id} />;
    case "history":
      return <ClientHistoryScreen id={route.id} />;
    case "door":
      return <DoorScreen id={route.id} />;
    case "plan":
      return <PlanScreen id={route.id} />;
    case "done":
      return <CloseOut id={route.id} />;
    case "step":
      switch (route.step) {
        case "before_photos":
          return <CaptureScreen id={route.id} phase="before" />;
        case "after_photos":
          return <CaptureScreen id={route.id} phase="after" />;
        case "checklist":
          return <Checklist id={route.id} />;
        case "consumables":
          return <Consumables id={route.id} />;
        case "piece":
          return <Piece id={route.id} />;
        case "profile":
          return <Profile id={route.id} />;
        case "sign_off":
          return <SignOff id={route.id} />;
        case "outcome":
          return <Outcome id={route.id} />;
      }
  }
}

sayPartsIn(() => me.incentives.failed);

/** The screens, each reading the session and the one account of the outbox its caller keeps (./App.tsx). */
export function SignedIn({ path }: { readonly path: string }) {
  useEveryScreen();
  const session = useSession();
  const route = routeOf(path);
  notePage(path);
  useAct("camera", onCamera(route));
  const tabbed = hasTabs(route.page);
  return (
    <>
      {/* No signal, said once at the very top of every screen, as the prototype draws it. */}
      {session.offline && <NoSignal />}
      <StorageFull />
      <Unsaved />
      <UpdateReady copy={update} resting={route.page === "today"} />
      {/* A job's work stopped reaching us, said above every screen; the waiting screen says it job by job. */}
      {route.page !== "waiting" && <Stopped />}
      {/* A job cancelled or given away under the phone, said once over any screen but the one that says it job by
          job (ADR 0246). */}
      {route.page !== "waiting" && <Interrupted />}
      {/* Where the technician is, from a visit's check-in to its close (ADR 0248). */}
      <SharePosition />
      {/* Keyed by the path, so each screen opens at its top with its own data, and one that failed stays behind. */}
      {tabbed ? (
        <>
          <div className={styles.tabbed} data-look={drawnLight(route.page) ? "light" : undefined} data-page-end="">
            <ErrorBoundary key={path}>
              <Suspense fallback={<ScreenLoading />}>{pageFor(route)}</Suspense>
            </ErrorBoundary>
          </div>
          <Tabs page={route.page} />
        </>
      ) : (
        <ErrorBoundary key={path}>
          <Suspense fallback={<ScreenLoading />}>{pageFor(route)}</Suspense>
        </ErrorBoundary>
      )}
      <Said />
    </>
  );
}
