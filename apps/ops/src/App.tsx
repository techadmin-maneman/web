// The ops console. Cloudflare Access decides who reaches it and mm-api records each call under that identity
// (docs/decisions/0031-access-and-audit.md), so there is no login: it opens on Today, or the first page the person
// may open. Most pages load the first time they open, which keeps the first load within its budget
// (scripts/lib/spa-build.ts), and are fetched once it has, so a page opened later draws at once.

import { useScreenTitle } from "@maneman/ui/useScreenTitle";
import { lazyScreen, preloadScreens } from "@maneman/ui/lazyScreen";
import { forgetKept } from "@maneman/ui/useLoad";
import { Fragment, Suspense, useCallback, useEffect, useState, type ComponentType } from "react";
import { ClosedScreen } from "./frame/ClosedScreen.tsx";
import { MoreScreen } from "./frame/More.tsx";
import { Shell } from "./frame/Shell.tsx";
import { useAccessSettled, useMayCall } from "./lib/access.ts";
import { putBack } from "./api.ts";
import { useIsPhone } from "./lib/media.ts";
import { MessageAlertsRead } from "./lib/message-alerts.tsx";
import { PageRefresh } from "@maneman/ui/refresh";
import { loadAfreshOnNextMove } from "@maneman/ui/router";
import { watchBuild } from "@maneman/web-kit/new-build";
import {
  keyOf,
  mayOpenRoute,
  redirect,
  redirectOf,
  shownRoute,
  titleOf,
  usePath,
  type PlainPage,
  type MayCall,
  type Route,
} from "./route.ts";
import { PageBoundary } from "./frame/ErrorBoundary.tsx";
import { QuestionPlace, type PlacedQuestion } from "@maneman/ui/question-place";
import { PanelLoading } from "@maneman/ui/States";

const DispatchScreen = lazyScreen(() =>
  import("./dispatch/DispatchScreen.tsx").then((module) => module.DispatchScreen),
);
const ClientScreen = lazyScreen(() => import("./clients/ClientScreen.tsx").then((module) => module.ClientScreen));
const FindClientScreen = lazyScreen(() =>
  import("./clients/FindClientScreen.tsx").then((module) => module.FindClientScreen),
);
const LeadsScreen = lazyScreen(() => import("./leads/LeadsScreen.tsx").then((module) => module.LeadsScreen));
const TodayScreen = lazyScreen(() => import("./today/TodayScreen.tsx").then((module) => module.TodayScreen));
const TasksScreen = lazyScreen(() => import("./tasks/TasksScreen.tsx").then((module) => module.TasksScreen));
const SettingsScreen = lazyScreen(() => import("./SettingsHub.tsx").then((module) => module.SettingsScreen));
const TechnicianPayScreen = lazyScreen(() =>
  import("./technician-pay/TechnicianPayScreen.tsx").then((module) => module.TechnicianPayScreen),
);
const PartnerCommissionScreen = lazyScreen(() =>
  import("./partner-commission/PartnerCommissionScreen.tsx").then((module) => module.PartnerCommissionScreen),
);
// The queues ops open now and then load when opened, keeping the console's first load within its budget.
const TechniciansScreen = lazyScreen(() =>
  import("./technicians/TechniciansScreen.tsx").then((module) => module.TechniciansScreen),
);
const NoShowsScreen = lazyScreen(() => import("./payments/NoShowsScreen.tsx").then((module) => module.NoShowsScreen));
const DeletionsScreen = lazyScreen(() =>
  import("./deletion-requests/DeletionsScreen.tsx").then((module) => module.DeletionsScreen),
);
const GrievancesScreen = lazyScreen(() =>
  import("./grievances/GrievancesScreen.tsx").then((module) => module.GrievancesScreen),
);
const NumberChangesScreen = lazyScreen(() =>
  import("./number-changes/NumberChangesScreen.tsx").then((module) => module.NumberChangesScreen),
);
const ReferralsScreen = lazyScreen(() =>
  import("./referrals/ReferralsScreen.tsx").then((module) => module.ReferralsScreen),
);
const ActivityScreen = lazyScreen(() =>
  import("./activity/ActivityScreen.tsx").then((module) => module.ActivityScreen),
);
const DrivingScreen = lazyScreen(() => import("./driving/DrivingScreen.tsx").then((module) => module.DrivingScreen));
const WaitlistScreen = lazyScreen(() => import("./areas/Waiting.tsx").then((module) => module.WaitlistPage));
const MessagesScreen = lazyScreen(() => import("./care/MessagesScreen.tsx").then((module) => module.MessagesScreen));
const CareTeamScreen = lazyScreen(() => import("./care/MessagesScreen.tsx").then((module) => module.CareTeamScreen));
const ItemsScreen = lazyScreen(() => import("./items/ItemsScreen.tsx").then((module) => module.ItemsScreen));
const ToolsScreen = lazyScreen(() => import("./tools/ToolsScreen.tsx").then((module) => module.ToolsScreen));
const KitTemplatesScreen = lazyScreen(() =>
  import("./kit-templates/KitTemplatesScreen.tsx").then((module) => module.KitTemplatesScreen),
);
const SuppliersScreen = lazyScreen(() =>
  import("./suppliers/SuppliersScreen.tsx").then((module) => module.SuppliersScreen),
);
const SupplierScreen = lazyScreen(() =>
  import("./suppliers/SupplierScreen.tsx").then((module) => module.SupplierScreen),
);
const StockScreen = lazyScreen(() => import("./stock/StockScreen.tsx").then((module) => module.StockScreen));
const PurchasingScreen = lazyScreen(() =>
  import("./purchasing/PurchasingScreen.tsx").then((module) => module.PurchasingScreen),
);
const CountsScreen = lazyScreen(() => import("./counts/CountsScreen.tsx").then((module) => module.CountsScreen));
const UsageScreen = lazyScreen(() => import("./usage/UsageScreen.tsx").then((module) => module.UsageScreen));
const QualityScreen = lazyScreen(() => import("./quality/QualityScreen.tsx").then((module) => module.QualityScreen));
const SupplyPlanScreen = lazyScreen(() =>
  import("./supply-plan/SupplyPlanScreen.tsx").then((module) => module.SupplyPlanScreen),
);
const SpendScreen = lazyScreen(() => import("./spend/SpendScreen.tsx").then((module) => module.SpendScreen));
const MarketingScreen = lazyScreen(() =>
  import("./marketing/MarketingScreen.tsx").then((module) => module.MarketingScreen),
);
const FunnelScreen = lazyScreen(() => import("./funnel/FunnelScreen.tsx").then((module) => module.FunnelScreen));
const CampaignLinksScreen = lazyScreen(() =>
  import("./campaign-links/CampaignLinksScreen.tsx").then((module) => module.CampaignLinksScreen),
);
const CohortsScreen = lazyScreen(() => import("./cohorts/CohortsScreen.tsx").then((module) => module.CohortsScreen));
const CallsScreen = lazyScreen(() => import("./calls/CallsScreen.tsx").then((module) => module.CallsScreen));
const CallScreen = lazyScreen(() => import("./calls/CallScreen.tsx").then((module) => module.CallScreen));
const WeeksScreen = lazyScreen(() => import("./calls/WeeksScreen.tsx").then((module) => module.WeeksScreen));
const KindWeeksScreen = lazyScreen(() =>
  import("./calls/KindWeeksScreen.tsx").then((module) => module.KindWeeksScreen),
);
const LedgerScreen = lazyScreen(() => import("./ledger/LedgerScreen.tsx").then((module) => module.LedgerScreen));
const CareNumbersScreen = lazyScreen(() =>
  import("./care/CareNumbersScreen.tsx").then((module) => module.CareNumbersScreen),
);
const TechnicianScreen = lazyScreen(() =>
  import("./technicians/TechnicianScreen.tsx").then((module) => module.TechnicianScreen),
);

const QuestionDrawer = lazyScreen(() => import("@maneman/ui/QuestionDrawer").then((module) => module.QuestionDrawer));
/** Beside the first page, which has nothing to say yet; what is said before it has loaded is kept for it. */
const Messages = lazyScreen(() => import("@maneman/ui/Messages").then((module) => module.Messages));

/** Where the console asks: in its right drawer, the page left as it is while that loads. */
const InDrawer = (asked: PlacedQuestion) => (
  <Suspense fallback={null}>
    <QuestionDrawer {...asked} />
  </Suspense>
);

/** The screen each page of one screen opens on. */
const SCREENS: Readonly<Record<PlainPage, ComponentType>> = {
  today: TodayScreen,
  tasks: TasksScreen,
  leads: LeadsScreen,
  dispatch: DispatchScreen,
  messages: MessagesScreen,
  "care-team": CareTeamScreen,
  tools: ToolsScreen,
  counts: CountsScreen,
  purchasing: PurchasingScreen,
  "supply-plan": SupplyPlanScreen,
  quality: QualityScreen,
  usage: UsageScreen,
  items: ItemsScreen,
  "kit-templates": KitTemplatesScreen,
  grievances: GrievancesScreen,
  "number-changes": NumberChangesScreen,
  "deletion-requests": DeletionsScreen,
  ledger: LedgerScreen,
  payments: NoShowsScreen,
  "technician-pay": TechnicianPayScreen,
  "partner-commission": PartnerCommissionScreen,
  referrals: ReferralsScreen,
  waitlist: WaitlistScreen,
  marketing: MarketingScreen,
  funnel: FunnelScreen,
  spend: SpendScreen,
  "campaign-links": CampaignLinksScreen,
  cohorts: CohortsScreen,
  "care-numbers": CareNumbersScreen,
  activity: ActivityScreen,
  driving: DrivingScreen,
};

/** How long after who is signed in is known the other pages' code is fetched, so the first page's own reads go first. */
const PRELOAD_AFTER_MS = 3000;

/** The dispatch board fills the frame beneath its head to its edges, where every other page, a closed one too, is padded. */
const flushOf = (route: Route, mayCall: MayCall): boolean => route.page === "dispatch" && mayOpenRoute(mayCall, route);

function Page({ route }: { route: Route }) {
  const mayCall = useMayCall();
  if (!mayOpenRoute(mayCall, route)) return <ClosedScreen />;
  if (route.page === "more") return <MoreScreen />;
  if (route.page === "settings") {
    const { tab, flowId, kindId, isTries = false } = route;
    return <SettingsScreen {...{ tab, flowId, kindId, isTries }} />;
  }
  if (route.page === "clients") {
    if (route.clientId === null) return <FindClientScreen />;
    return <ClientScreen clientId={route.clientId} tab={route.tab} />;
  }
  if (route.page === "technicians") {
    if (route.technicianId === null) return <TechniciansScreen />;
    return <TechnicianScreen technicianId={route.technicianId} tab={route.tab} />;
  }
  if (route.page === "stock") return <StockScreen view={route.view} />;
  if (route.page === "suppliers") {
    if (route.supplierId === null) return <SuppliersScreen />;
    return <SupplierScreen supplierId={route.supplierId} tab={route.tab} />;
  }
  if (route.page === "calls-to-review")
    return route.callId === null ? <CallsScreen /> : <CallScreen callId={route.callId} />;
  if (route.page === "call-weeks") {
    return route.kindId === null ? <WeeksScreen /> : <KindWeeksScreen kindId={route.kindId} />;
  }
  const Screen = SCREENS[route.page];
  return <Screen />;
}

export function App() {
  const path = usePath();
  const mayCall = useMayCall();
  const phone = useIsPhone();
  const route = shownRoute(path, mayCall, phone);
  useScreenTitle(titleOf(route));
  // A page read again in place is drawn anew under its key, and the frame says why until ops move on.
  const [read, setRead] = useState({ path, round: 0, note: null as string | null });
  const shown = read.path === path ? read : { path, round: 0, note: null };
  const refresh = useCallback(
    (note: string | null) => {
      // Read afresh, not from what was kept: a write was refused because what is kept has changed.
      forgetKept();
      setRead((was) => ({ path, round: (was.path === path ? was.round : 0) + 1, note }));
    },
    [path],
  );
  const settled = useAccessSettled();
  useEffect(() => {
    if (!settled) return undefined;
    const timer = window.setTimeout(() => void preloadScreens(), PRELOAD_AFTER_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [settled]);
  // A release out under the open console loads it afresh at the next page, on the release's own files.
  useEffect(() => watchBuild(loadAfreshOnNextMove), []);
  useEffect(() => {
    // The hash names a row to land on, as "/no-shows#case-…" from an older task, or a rule, as "/settings/moves#…".
    const to = redirectOf(path, mayCall, window.location.hash, phone);
    if (to !== null) redirect(to.includes("#") ? to : `${to}${window.location.hash}`);
  }, [path, mayCall, phone]);
  // The frame stays as ops move between pages; the page inside it is keyed, so each opens at its top with its own
  // data, and a page that failed to draw is left behind with it.
  return (
    <MessageAlertsRead>
      <QuestionPlace value={InDrawer}>
        <Shell route={route} flush={flushOf(route, mayCall)} note={shown.note} round={shown.round}>
          <PageRefresh value={refresh}>
            <Fragment key={`${keyOf(route)} ${String(shown.round)}`}>
              <PageBoundary>
                <Suspense fallback={<PanelLoading />}>
                  <Page route={route} />
                </Suspense>
              </PageBoundary>
            </Fragment>
          </PageRefresh>
        </Shell>
      </QuestionPlace>
      <Suspense fallback={null}>
        <Messages runsUndo={putBack} />
      </Suspense>
    </MessageAlertsRead>
  );
}
