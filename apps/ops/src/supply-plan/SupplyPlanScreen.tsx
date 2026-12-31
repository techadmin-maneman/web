// Operations · Supply plan (docs/decisions/0180-supply-plan.md): the latest draft's lines that wait on a decision, then
// the forecast it was drafted from and the events the next one reads (docs/decisions/0182-the-events-calendar.md), a
// view at a time. The plan is drafted again from the latest forecast from the page's head.

import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { Button } from "@maneman/ui/Button";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Notice } from "@maneman/ui/Notice";
import { Panel } from "@maneman/ui/Panel";
import { RefusedPress } from "@maneman/ui/Refusal";
import { Segmented } from "@maneman/ui/Segmented";
import { PanelFailed } from "@maneman/ui/States";
import { PanelWaits, WaitingAction } from "../lib/PanelWaits.tsx";
import { Narrowing } from "@maneman/ui/TableTools";
import { Toast } from "@maneman/ui/Toast";
import { Toolbar } from "@maneman/ui/Toolbar";
import { failedRequestId, useLoad, valueOfLoad, type Loaded } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { useRef, useState, type ComponentProps } from "react";
import form from "@maneman/ui/forms.module.css";
import { supplyPlan as copy } from "../content/supply-plan.ts";
import { PageActions, SUB_WAITS, useHeaderSub } from "../frame/PageHead.tsx";
import { useAccess, useAccessSettled, useOnceSettled } from "../lib/access.ts";
import { goOnFrom } from "../lib/go-on-from.ts";
import { useSaid } from "../lib/said.ts";
import { useViewAsked } from "../lib/view-asked.ts";
import { ApproveAll, type Group } from "./ApproveAll.tsx";
import { Decided } from "./Decided.tsx";
import { EventsPanel, type Calendar } from "./DemandEvents.tsx";
import { ForecastPanel } from "./Forecast.tsx";
import { LineDrawer } from "./LineDrawer.tsx";
import { Lines } from "./Lines.tsx";
import { whereOf, type Line, type Plan } from "./plan-line.ts";
import styles from "./supply-plan.module.css";
import { supplyPlanApi } from "./supply-plan-api.ts";

type View = "plan" | "forecast" | "events";

interface PageRead<Value> {
  readonly loaded: Loaded<Value>;
  readonly retry: () => void;
}

const loadPlan = () => supplyPlanApi.plan();
const loadCalendar = () => supplyPlanApi.demandEvents();

const waiting = (line: Line) => line.state === "proposed";

const NARROWED_BY: readonly Column<Line>[] = [{ label: copy.city, choice: (line) => line.city ?? copy.everyCity }];

/** The plan's view while it is read, or where it could not be: its search and a panel where the lines will stand. */
function PlanWaits({ loaded, onRetry }: ComponentProps<typeof PanelWaits>) {
  const view = useTableView<Line>([], NARROWED_BY, { search: () => "" });
  return (
    <>
      <Narrowing view={view} label={copy.find} search={copy.find} className={styles.narrowing} waiting />
      <Panel titleId="plan-lines" title={copy.toApprove}>
        <PanelWaits loaded={loaded} onRetry={onRetry} />
      </Panel>
    </>
  );
}

/** The items whose lead time runs past the forecast. */
function PastHorizon({ plan }: { readonly plan: Plan }) {
  if (plan.past_horizon.length === 0) return null;
  const items = plan.past_horizon.map((item) => ({ name: item.name, days: item.days_needed }));
  return <Notice tone="warning">{copy.pastHorizon(items, plan.forecast_days)}</Notice>;
}

/** The lines that wait, by kind, over those decided. */
function PlanView({
  plan,
  onPlan,
}: {
  readonly plan: Plan;
  readonly onPlan: (plan: Plan, said: string | null) => void;
}) {
  const [open, setOpen] = useState<Line | null>(null);
  // Held here, as a group goes with its last line.
  const [asked, setAsked] = useState<(Group & { readonly kind: Line["kind"] }) | null>(null);
  const transfers = useRef<HTMLHeadingElement>(null);
  const orders = useRef<HTMLHeadingElement>(null);
  // A line decided leaves its list, and the list goes with its last: the keyboard goes on to the title still there.
  const goOn = (kind: Line["kind"]) => {
    goOnFrom(() => (kind === "transfer" ? transfers : orders).current ?? document.getElementById("content"));
  };
  const decided = (kind: Line["kind"], now: Plan, said: string) => {
    onPlan(now, said);
    goOn(kind);
  };
  const toDecide = plan.lines.filter(waiting);
  const view = useTableView(toDecide, NARROWED_BY, {
    search: (line) => [line.name, line.from, whereOf(line), line.city].join(" "),
  });
  const openLine = (id: string) => {
    setOpen(plan.lines.find((line) => line.id === id) ?? null);
  };
  // Every line that matches, not a page of them: a group cut short would approve fewer than it names.
  const linesOf = (kind: Line["kind"]) => ({
    kind,
    lines: view.matched.filter((line) => line.kind === kind),
    total: toDecide.filter((line) => line.kind === kind).length,
    onOpen: openLine,
    onApproveAll: (group: Group) => {
      setAsked({ ...group, kind });
    },
  });
  // As it was opened where the plan has been drafted again since: the drawer stays under what is typed in it.
  const opened = plan.lines.find((line) => line.id === open?.id) ?? open;
  return (
    <>
      <PastHorizon plan={plan} />
      {toDecide.length === 0 ? (
        <Panel titleId="plan-lines" title={copy.toApprove}>
          <EmptyState look="panel" done line={copy.none} />
        </Panel>
      ) : (
        <Narrowing view={view} label={copy.find} search={copy.find} className={styles.narrowing} />
      )}
      <Lines {...linesOf("transfer")} headingRef={transfers} />
      <Lines {...linesOf("order")} headingRef={orders} />
      <Decided lines={plan.lines.filter((line) => !waiting(line))} onOpen={setOpen} />
      {opened !== null && (
        <LineDrawer
          key={opened.id}
          line={opened}
          onDecided={(now, said) => {
            decided(opened.kind, now, said);
            setOpen(null);
          }}
          onClose={() => {
            setOpen(null);
          }}
        />
      )}
      {asked !== null && (
        <ApproveAll
          group={asked}
          onSome={(now) => {
            onPlan(now, null);
          }}
          onAll={(now, said) => {
            decided(asked.kind, now, said);
            setAsked(null);
          }}
          onNo={() => {
            setAsked(null);
            // Some approved, the button that asked may have gone.
            goOn(asked.kind);
          }}
        />
      )}
    </>
  );
}

/** Drafts the plan again from the latest forecast; what is refused is said at the window's foot. */
function useDraftAgain(onPlan: (plan: Plan, said: string) => void) {
  const [busy, once] = useOneAtATime();
  const [failure, setFailure] = useState<Failure | null>(null);
  const draft = () =>
    void once(async () => {
      setFailure(null);
      const answer = await supplyPlanApi.draftPlan();
      if (answer.ok) onPlan(answer.body, copy.drafted);
      else setFailure({ code: answer.code, fields: answer.fields });
    });
  return { busy, failure, draft };
}

function CalendarView(props: {
  readonly view: "forecast" | "events";
  readonly calendar: PageRead<Calendar>;
  readonly onCalendar: (calendar: Calendar) => void;
}) {
  const { loaded, retry } = props.calendar;
  if (loaded.state !== "loaded") {
    const [titleId, words] =
      props.view === "forecast" ? ["plan-forecast", copy.forecast] : ["plan-events", copy.events];
    return (
      <Panel titleId={titleId} title={words.title}>
        <PanelWaits loaded={loaded} onRetry={retry} />
      </Panel>
    );
  }
  if (props.view === "forecast") return <ForecastPanel cities={loaded.value.cities} />;
  return <EventsPanel calendar={loaded.value} onCalendar={props.onCalendar} />;
}

const VIEWS: readonly View[] = ["plan", "forecast", "events"];

/** A read not shown until the other has answered too. */
const READING = { state: "loading" } as const;

function SupplyPlanViews(props: {
  /** Until both have answered: the switch is drawn and not usable, as its counts would move it. */
  readonly waits: boolean;
  readonly plan: PageRead<Plan>;
  readonly calendar: PageRead<Calendar>;
  readonly setPlan: (plan: Plan) => void;
  readonly setCalendar: (calendar: Calendar) => void;
}) {
  const { loaded, retry } = props.plan;
  const [view, setView] = useViewAsked<View>(VIEWS, "plan");
  const [said, say] = useSaid();
  const plan = valueOfLoad(loaded);
  const events = valueOfLoad(props.calendar.loaded)?.events.length;
  const proposed = plan?.lines.filter(waiting).length;
  const line = proposed === undefined || proposed === 0 ? undefined : copy.linesToApprove(proposed);
  useHeaderSub(loaded.state === "loading" ? SUB_WAITS : line);
  const onPlan = (now: Plan, words: string | null) => {
    props.setPlan(now);
    say(words);
  };
  const { busy, failure, draft } = useDraftAgain(onPlan);
  const mayDraft = useAccess().mayCall("POST /api/supply-plan/draft");
  // Access is everything until whoami answers, and a button drawn on it might be taken away again.
  const settled = useAccessSettled();
  return (
    <div className={form.screen}>
      <WaitingAction loaded={loaded} label={copy.draft} busy={false} may={settled && mayDraft} />
      {mayDraft && plan !== null && (
        <PageActions>
          <Button variant="primary" busy={busy} onClick={draft}>
            {copy.draft}
          </Button>
        </PageActions>
      )}
      <Toolbar label={copy.view}>
        <Segmented<View>
          label={copy.view}
          options={[
            proposed === undefined ? ["plan", copy.toApprove] : ["plan", copy.toApprove, proposed],
            ["forecast", copy.forecast.title],
            events === undefined ? ["events", copy.eventsView] : ["events", copy.eventsView, events],
          ]}
          value={view}
          disabled={props.waits}
          onChange={setView}
        />
      </Toolbar>
      {failure !== null && <RefusedPress row={copy.title} said={errorText(copy.errors, failure)} again={draft} />}
      {view === "plan" && loaded.state !== "loaded" && <PlanWaits loaded={loaded} onRetry={retry} />}
      {view === "plan" && plan !== null && <PlanView plan={plan} onPlan={onPlan} />}
      {view !== "plan" && <CalendarView view={view} calendar={props.calendar} onCalendar={props.setCalendar} />}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
    </div>
  );
}

export function SupplyPlanScreen() {
  const [planRead, retryPlan, setPlan] = useLoad(loadPlan);
  const [calendarRead, retryCalendar, setCalendar] = useLoad(loadCalendar);
  const [plan, calendar] = [useOnceSettled(planRead), useOnceSettled(calendarRead)];
  const both = [plan, calendar];
  // Drawn once both have answered, so no count moves the switch; kept from then on.
  const [drawn, setDrawn] = useState(false);
  if (!drawn && both.every((each) => each.state !== "loading") && both.some((each) => each.state === "loaded")) {
    setDrawn(true);
  }
  const waits = !drawn && both.some((each) => each.state === "loading");
  if (!drawn && !waits) {
    return (
      <PanelFailed
        requestId={failedRequestId(plan)}
        onRetry={() => {
          retryPlan();
          retryCalendar();
        }}
      />
    );
  }
  return (
    <SupplyPlanViews
      waits={waits}
      plan={{ loaded: waits ? READING : plan, retry: retryPlan }}
      calendar={{ loaded: waits ? READING : calendar, retry: retryCalendar }}
      setPlan={setPlan}
      setCalendar={setCalendar}
    />
  );
}
