// Operations · Quality (docs/decisions/0187-recalls.md, 0188-failure-rates-and-value-at-risk.md): the value at risk, how
// often fits fail and the recalls still open, as figures; then each in full, a view at a time. A recall opens in a
// drawer to where its lot is and who wears it; a lot is recalled, with why, from the page's head.

import { keptWhole } from "@maneman/web-kit/kept-whole";
import { Toast } from "@maneman/ui/Toast";
import { indiaDate } from "@maneman/web-kit/dates";
import { plainDate } from "@maneman/web-kit/plain-date";
import { Badge } from "@maneman/ui/Badge";
import { Panel } from "@maneman/ui/Panel";
import { EmptyState } from "@maneman/ui/EmptyState";
import { RowHead, RowOpener, Table } from "@maneman/ui/Table";
import { ViewRows } from "@maneman/ui/ListRow";
import { NoValue } from "@maneman/ui/NoValue";
import { Segmented } from "@maneman/ui/Segmented";
import { StatTile, StatTiles } from "@maneman/ui/StatTile";
import { Toolbar } from "@maneman/ui/Toolbar";
import { states } from "@maneman/ui/words";
import { roundRupees } from "@maneman/web-kit/money";
import { useId, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { useIsPhone } from "../lib/media.ts";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { failedRequestId, unread, useLoad, valueOfLoad, type Loaded } from "@maneman/ui/useLoad";
import { useRowPanel, type RowOpener as Opener } from "@maneman/ui/useRowPanel";
import form from "@maneman/ui/forms.module.css";
import { quality as copy } from "../content/quality.ts";
import { useAccess, useAccessSettled } from "../lib/access.ts";
import { WaitingAction } from "../lib/PanelWaits.tsx";
import { useSaid } from "../lib/said.ts";
import { useViewAsked } from "../lib/view-asked.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { ExpiryRiskPanel, type Risk } from "./ExpiryRisk.tsx";
import { allFitted, FailuresPanel, type Rates } from "./Failures.tsx";
import { Button } from "@maneman/ui/Button";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { PageActions } from "../frame/PageHead.tsx";
import { OpenRecall, RaiseRecall, type Quality, type Recalled } from "./Recall.tsx";
import { dotted } from "@maneman/web-kit/kept-whole";
import { qualityApi } from "./quality-api.ts";
import { STATE_TONES } from "../lib/state-tones.ts";

type View = "risk" | "failures" | "recalls";

const [recallHead, itemHead, lotHead, raisedHead, statusHead] = copy.columns;
const standingOf = (recall: Recalled) => (recall.closed_at === null ? copy.open : copy.closed);

const COLUMNS: readonly Column<Recalled>[] = [
  { label: recallHead, sort: (recall) => recall.number, width: "short" },
  { label: itemHead, sort: (recall) => recall.name, choice: (recall) => recall.name },
  { label: lotHead, sort: (recall) => recall.lot_code, width: "short" },
  {
    label: raisedHead,
    sort: (recall) => recall.raised_at,
    day: (recall) => indiaDate(recall.raised_at),
    width: "short",
  },
  { label: statusHead, sort: standingOf, choice: standingOf, width: "state" },
];

function Recalls({ quality, opener, onOpen }: { quality: Quality; opener: Opener; onOpen: (id: string) => void }) {
  const view = useTableView(quality.recalls, COLUMNS, {
    search: (recall) => `${copy.number(recall.number)} ${recall.name} ${recall.lot_code}`,
  });
  const phone = useIsPhone();
  if (quality.recalls.length === 0) return <EmptyState look="panel" line={copy.none} />;
  if (phone) {
    return (
      <>
        <Narrowing view={view} label={copy.find} />
        <ViewRows
          rows={view.shown}
          label={copy.title}
          row={(recall) => ({
            key: recall.id,
            title: keptWhole(`${copy.number(recall.number)} · ${recall.name}`),
            meta: dotted(recall.lot_code, plainDate(indiaDate(recall.raised_at))),
            end: standingOf(recall),
            endTone: recall.closed_at === null ? STATE_TONES.recall.open : "muted",
            label: copy.view(copy.number(recall.number)),
            onClick: () => {
              onOpen(recall.id);
            },
          })}
        />
        <TableEnd view={view} />
      </>
    );
  }
  return (
    <>
      <Narrowing view={view} label={copy.find} />
      <Table>
        <thead>
          <tr>
            <SortHeads view={view} />
          </tr>
        </thead>
        <tbody>
          {view.shown.map((recall) => (
            <tr key={recall.id}>
              <RowHead>
                <RowOpener aria-label={copy.view(copy.number(recall.number))} {...opener(recall.id)}>
                  {copy.number(recall.number)}
                </RowOpener>
              </RowHead>
              <td>{keptWhole(recall.name)}</td>
              <td>{recall.lot_code}</td>
              <td>{plainDate(indiaDate(recall.raised_at))}</td>
              <td>
                {recall.closed_at === null ? (
                  <Badge tone={STATE_TONES.recall.open}>{copy.open}</Badge>
                ) : (
                  <Badge tone={STATE_TONES.recall.closed}>{copy.closed}</Badge>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
      <TableEnd view={view} />
    </>
  );
}

const isOpen = (recall: Recalled) => recall.closed_at === null;

/** One of the page's reads, as useLoad gives it, and whether the person may make it. */
interface PageRead<T> {
  readonly may: boolean;
  readonly loaded: Loaded<T>;
  readonly retry: () => void;
}

interface Reads {
  readonly risk: PageRead<Risk>;
  readonly rates: PageRead<Rates>;
  readonly recalls: PageRead<Quality>;
}

/** A figure of one read: its room kept while it is read, a dash and why where it could not be. */
function Figure<T>(props: {
  readonly label: string;
  readonly loaded: Loaded<T>;
  readonly figure: (value: T) => Pick<Parameters<typeof StatTile>[0], "value" | "tone" | "note">;
  /** Opens the list it counts. */
  readonly onOpen?: (() => void) | undefined;
}) {
  const { label, loaded } = props;
  const opens = props.onOpen === undefined ? {} : { onOpen: props.onOpen };
  if (loaded.state === "loading") return <StatTile label={label} value={null} note="" {...opens} />;
  if (loaded.state === "failed") {
    return <StatTile label={label} value={<NoValue />} note={states.failed} {...opens} />;
  }
  return <StatTile label={label} {...props.figure(loaded.value)} {...opens} />;
}

/** The page's three answers at a glance: what will expire unused, how often fits fail, and the recalls still open. */
function Figures({
  risk,
  rates,
  recalls,
  onRecalls,
}: Reads & {
  /** Opens the recalls; none until the page may be used. */
  readonly onRecalls: (() => void) | undefined;
}) {
  const words = copy.figures;
  return (
    <StatTiles>
      {risk.may && (
        <Figure
          label={copy.risk}
          loaded={risk.loaded}
          figure={({ total_value, lots }) => ({
            value: roundRupees(total_value),
            tone: total_value > 0 ? STATE_TONES.sum.watch : "plain",
            note: lots.length === 0 ? "" : words.lots(lots.length),
          })}
        />
      )}
      <Figure
        label={words.failures}
        loaded={rates.loaded}
        figure={(value) => {
          const { fitted, failed, rate } = allFitted(value);
          return {
            value: rate === null ? <NoValue /> : copy.rate(rate),
            note: rate === null ? "" : words.ofFitted(failed, fitted),
          };
        }}
      />
      <Figure
        label={words.recalls}
        loaded={recalls.loaded}
        onOpen={onRecalls}
        figure={({ recalls: all }) => {
          const open = all.filter(isOpen).length;
          return {
            value: open,
            tone: open > 0 ? STATE_TONES.recall.open : "plain",
            note: all.length === 0 ? "" : words.raised(all.length),
          };
        }}
      />
    </StatTiles>
  );
}

/** The switch between the three, those that list what waits with how many. */
function Views(props: {
  readonly reads: Reads;
  readonly view: View;
  readonly onView: (view: View) => void;
  /** Drawn, and not usable yet: its counts would move it. */
  readonly waits: boolean;
}) {
  const { risk, recalls } = props.reads;
  const phone = useIsPhone();
  const names = phone ? copy.short : { risk: copy.risk, failures: copy.failures };
  return (
    <Toolbar label={copy.show}>
      <Segmented<View>
        label={copy.show}
        options={[
          ...(risk.may ? [["risk", names.risk, valueOfLoad(risk.loaded)?.lots.length ?? 0] as const] : []),
          ["failures", names.failures],
          ["recalls", copy.recalls, valueOfLoad(recalls.loaded)?.recalls.filter(isOpen).length ?? 0],
        ]}
        value={props.view}
        disabled={props.waits}
        onChange={props.onView}
      />
    </Toolbar>
  );
}

/** Start a recall, at the page's head, and the recall it starts. */
function StartRecall(props: {
  readonly quality: Quality;
  readonly onRaised: (raised: Recalled, said: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const whyId = useId();
  const waits = props.quality.lots.length === 0;
  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => button.current?.focus());
  };
  return (
    <PageActions>
      <Button
        variant="primary"
        ref={button}
        aria-expanded={open}
        disabled={waits}
        aria-describedby={waits ? whyId : undefined}
        onClick={() => {
          setOpen(true);
        }}
      >
        {copy.raise}
      </Button>
      {waits && <VisuallyHidden id={whyId}>{copy.noLots}</VisuallyHidden>}
      {open && (
        <RaiseRecall
          quality={props.quality}
          onRaised={(raised, said) => {
            close();
            props.onRaised(raised, said);
          }}
          onClose={close}
        />
      )}
    </PageActions>
  );
}

function RecallsPanel(props: {
  readonly recalls: PageRead<Quality>;
  readonly heading: RefObject<HTMLHeadingElement | null>;
  readonly opener: Opener;
  readonly onOpen: (id: string) => void;
}) {
  const { loaded, retry } = props.recalls;
  return (
    <Panel titleId="quality-recalls" title={copy.recalls} headingRef={props.heading}>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && <Recalls quality={loaded.value} opener={props.opener} onOpen={props.onOpen} />}
    </Panel>
  );
}

type SetQuality = (change: (now: Quality) => Quality) => void;

const VIEWS_WITHOUT_RISK: readonly View[] = ["failures", "recalls"];
const VIEWS: readonly View[] = ["risk", ...VIEWS_WITHOUT_RISK];

/** A read not shown until the others have answered too. */
const READING = { state: "loading" } as const;

function QualityViews({
  waits,
  reads,
  onQuality,
}: {
  /** Until all three have answered. */
  readonly waits: boolean;
  readonly reads: Reads;
  readonly onQuality: SetQuality;
}) {
  const { risk, rates, recalls } = reads;
  const [view, setView] = useViewAsked<View>(risk.may ? VIEWS : VIEWS_WITHOUT_RISK, risk.may ? "risk" : "failures");
  const { open, setOpen, panelId, opener } = useRowPanel();
  const [said, say] = useSaid();
  const mayRaise = useAccess().mayCall("POST /api/recalls");
  const recallsTitle = useRef<HTMLHeadingElement>(null);
  const openRecalls = () => {
    // Drawn before its title takes the keyboard.
    flushSync(() => {
      setView("recalls");
    });
    recallsTitle.current?.focus();
  };
  const quality = valueOfLoad(recalls.loaded);
  const opened = quality?.recalls.find((recall) => recall.id === open);
  return (
    <div className={form.screen}>
      <WaitingAction loaded={recalls.loaded} label={copy.raise} may={mayRaise} />
      {quality !== null && mayRaise && (
        <StartRecall
          quality={quality}
          onRaised={(raised, words) => {
            onQuality((now) => ({ ...now, recalls: [raised, ...now.recalls] }));
            setView("recalls");
            setOpen(raised.id);
            say(words);
          }}
        />
      )}
      <Figures {...reads} onRecalls={waits ? undefined : openRecalls} />
      <Views reads={reads} view={view} onView={setView} waits={waits} />
      {view === "risk" && <ExpiryRiskPanel loaded={risk.loaded} onRetry={risk.retry} />}
      {view === "failures" && <FailuresPanel loaded={rates.loaded} onRetry={rates.retry} />}
      {view === "recalls" && <RecallsPanel recalls={recalls} heading={recallsTitle} opener={opener} onOpen={setOpen} />}
      {opened !== undefined && (
        <OpenRecall
          key={opened.id}
          id={panelId}
          recall={opened}
          onClosed={(closed, words) => {
            onQuality((now) => ({
              ...now,
              recalls: now.recalls.map((recall) => (recall.id === closed.id ? closed : recall)),
            }));
            say(words);
          }}
          onBooked={say}
          onClose={() => {
            setOpen(null);
          }}
        />
      )}
      {/* After the drawer, so it is said over the recall just opened, never behind it. */}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
    </div>
  );
}

export function QualityScreen() {
  const { mayCall } = useAccess();
  const settled = useAccessSettled();
  const mayRisk = mayCall("GET /api/stock/expiry-risk");
  const [risk, retryRisk] = useLoad<Risk>(mayRisk ? qualityApi.expiryRisk : unread);
  const [rates, retryRates] = useLoad(qualityApi.failures);
  const [recalls, retryRecalls, setQuality] = useLoad<Quality>(qualityApi.recalls);
  const all = [risk, rates, recalls];
  // Drawn once all three have answered, so no figure or count moves what stands beneath it; kept from then on.
  const [drawn, setDrawn] = useState(false);
  if (!drawn && all.every((each) => each.state !== "loading") && all.some((each) => each.state === "loaded")) {
    setDrawn(true);
  }
  // Access is everything until whoami answers: the risk, its figure and the view the page opens on would be taken away.
  if (!settled) return <PanelLoading shape="figures" />;
  const waits = !drawn && all.some((each) => each.state === "loading");
  if (!drawn && !waits) {
    return (
      <PanelFailed
        requestId={failedRequestId(rates)}
        onRetry={() => {
          retryRisk();
          retryRates();
          retryRecalls();
        }}
      />
    );
  }
  return (
    <QualityViews
      waits={waits}
      reads={{
        risk: { may: mayRisk, loaded: waits ? READING : risk, retry: retryRisk },
        rates: { may: true, loaded: waits ? READING : rates, retry: retryRates },
        recalls: { may: true, loaded: waits ? READING : recalls, retry: retryRecalls },
      }}
      onQuality={setQuality}
    />
  );
}
