// One technician's page: their head with Call and their details behind Edit details, their figures, then their week,
// hours, leave, phones and kit, a tab at a time, so covering a sick technician or a lost phone happens in one place. The roster is read once for the page; the Leave and Kit tabs read
// what they show as they open. A technician switched off has no phone signed in and no leave to record, so their page
// is their details and what they still have of ours.

import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { Toast } from "@maneman/ui/Toast";
import { Tabs, TAB } from "@maneman/ui/Tabs";
import { failedRequestId, useLoad } from "@maneman/ui/useLoad";
import { say } from "@maneman/ui/say";
import { useState } from "react";
import { type ReturnedVisit, type Roster, type Technician, type TechnicianSummary } from "../api.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { technicians } from "../content.ts";
import { inTime } from "../lib/may-be-in.ts";
import { go, TECHNICIAN_TAB_NAMES, TECHNICIAN_TABS, technicianPath, type TechnicianTab } from "../route.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { Details } from "./TechnicianForms.tsx";
import { TechnicianFigures, TechnicianHead, useBelowZero } from "./TechnicianHead.tsx";
import { Badge } from "@maneman/ui/Badge";
import { PageTitle } from "@maneman/ui/PageHeader";
import { Returned } from "./TechnicianSwitch.tsx";
import { Kit } from "./TechnicianKit.tsx";
import { Hours } from "./TechnicianHours.tsx";
import { Leave } from "./TechnicianLeave.tsx";
import { Phones, useStops, type OnTechnician, type Reread } from "./TechnicianPhones.tsx";
import { TechnicianWeek } from "./TechnicianWeek.tsx";
import { ToCollect } from "./ToCollect.tsx";
import styles from "./technicians.module.css";
import { refusal } from "./refusal.ts";
import { techniciansApi } from "./technicians-api.ts";
import { overEarlier, useTurns } from "./useTurns.ts";
import { STATE_TONES } from "../lib/state-tones.ts";

/** A technician as the roster carries them, with their phones while they are active. */
interface Entry {
  readonly summary: TechnicianSummary;
  readonly active: Technician | null;
}

function entryOf(roster: Roster, id: string): Entry | null {
  const active = roster.technicians.find((technician) => technician.id === id);
  if (active !== undefined) return { summary: active, active };
  const off = roster.switched_off.find((technician) => technician.id === id);
  if (off === undefined) return null;
  return { summary: off, active: null };
}

/** What the last switch on this page did, said until the page is left. */
type Switched = { readonly to: "off"; readonly visits: readonly ReturnedVisit[] } | { readonly to: "on" };

function TabPanel({
  tab,
  technician,
  everyone,
  stops,
  onChange,
}: {
  tab: TechnicianTab;
  technician: Technician;
  /** Everyone's reach from Settings, for the Hours tab. */
  everyone: number;
  stops: ReturnType<typeof useStops>;
  onChange: () => Promise<void>;
}) {
  if (tab === "hours") return <Hours technician={technician} everyone={everyone} onChange={onChange} />;
  if (tab === "leave") return <Leave technician={technician} />;
  if (tab === "phones") return <Phones technician={technician} stops={stops} />;
  if (tab === "kit") return <Kit technician={technician} />;
  return <TechnicianWeek technician={technician} />;
}

function TechnicianTabs({
  technician,
  tab,
  belowZero,
  ...body
}: {
  technician: Technician;
  tab: TechnicianTab;
  everyone: number;
  /** How many kit items are below zero, counted on the Kit tab's name. */
  belowZero: number | null;
  stops: ReturnType<typeof useStops>;
  onChange: () => Promise<void>;
}) {
  return (
    <>
      <Tabs className={styles.tabs} label={technicians.page.tabsLabel(technician.name)}>
        {TECHNICIAN_TABS.map((each) => (
          <OpsLink key={each} className={TAB} to={technicianPath(technician.id, each)} current={each === tab}>
            {TECHNICIAN_TAB_NAMES[each]}
            {each === "kit" && belowZero !== null && belowZero > 0 && (
              <Badge small tone={STATE_TONES.stock.below}>
                {belowZero}
              </Badge>
            )}
          </OpsLink>
        ))}
      </Tabs>
      {/* A tab's panel titled as the tab reads its title, and does not show it again. */}
      <PageTitle.Provider value={TECHNICIAN_TAB_NAMES[tab]}>
        {tab === "kit" || tab === "week" ? (
          <TabPanel tab={tab} technician={technician} {...body} />
        ) : (
          <Panel titleId="technician-tab" title={TECHNICIAN_TAB_NAMES[tab]}>
            <div className={tab === "leave" ? styles.tabBody : undefined}>
              <TabPanel tab={tab} technician={technician} {...body} />
            </div>
          </Panel>
        )}
      </PageTitle.Provider>
    </>
  );
}

function TechnicianPage({
  entry,
  cities,
  everyone,
  tab,
  onTechnician,
  onChange,
  readAgain,
}: {
  entry: Entry;
  cities: readonly string[];
  /** Everyone's reach from Settings, which the roster carries. */
  everyone: number;
  tab: TechnicianTab;
  onTechnician: OnTechnician;
  onChange: () => Promise<void>;
  /** The roster read again, not yet on the page; null where it had no answer. */
  readAgain: () => Promise<Reread | null>;
}) {
  const { summary, active } = entry;
  const [switched, setSwitched] = useState<Switched | null>(null);
  const belowZero = useBelowZero(summary.id);
  const begin = useTurns();
  const stops = useStops({ name: summary.name, readAgain, begin, onTechnician });
  const changed = overEarlier(begin, onChange);

  const switchedOff = async (visits: readonly ReturnedVisit[], close: () => void): Promise<boolean> => {
    const isLast = begin();
    const reading = readAgain();
    const read = await inTime(reading);
    read?.show();
    if (read?.active) return false;
    // The drawer shuts, so the page says what went back on the board.
    close();
    setSwitched({ to: "off", visits });
    if (read !== null) return true;
    void reading.then((late) => {
      if (!late?.active || !isLast()) return;
      setSwitched(null);
      late.show();
      say({ words: `${summary.name}: ${refusal("unconfirmed")}`, tone: "failed" });
    });
    return true;
  };

  return (
    <div className={styles.page}>
      <TechnicianHead
        summary={summary}
        active={active}
        details={(close) => (
          <Details
            technician={summary}
            cities={cities}
            active={active !== null}
            onChange={changed}
            onSwitchedOff={(visits) => switchedOff(visits, close)}
            onSwitchedOn={async () => {
              close();
              setSwitched({ to: "on" });
              await changed();
            }}
            onDeleted={() => {
              go("/technicians");
            }}
          />
        )}
      />
      {switched?.to === "off" && <Returned visits={switched.visits} />}
      {switched?.to === "on" && <Toast>{technicians.switchOn.done(summary.name)}</Toast>}
      {active === null && <ToCollect technician={summary} />}
      {active !== null && <TechnicianFigures summary={summary} />}
      {active !== null && (
        <TechnicianTabs
          technician={active}
          tab={tab}
          belowZero={belowZero}
          everyone={everyone}
          stops={stops}
          onChange={changed}
        />
      )}
    </div>
  );
}

function NotOnRoster() {
  return (
    <div className={styles.page}>
      <EmptyState look="panel" line={technicians.page.notFound} />
      <OpsLink to="/technicians">{technicians.page.back}</OpsLink>
    </div>
  );
}

export function TechnicianScreen({ technicianId, tab }: { technicianId: string; tab: TechnicianTab }) {
  const [loaded, retry, change, reread] = useLoad(techniciansApi.technicians);

  const page = () => {
    if (loaded.state === "loading") return <PanelLoading />;
    if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={failedRequestId(loaded)} />;
    const roster = loaded.value;
    const entry = entryOf(roster, technicianId);
    if (entry === null) return <NotOnRoster />;
    return (
      <TechnicianPage
        entry={entry}
        cities={roster.cities}
        everyone={roster.default_radius_km}
        tab={tab}
        onTechnician={(made) => {
          change((was) => ({
            ...was,
            technicians: was.technicians.map((each) => (each.id === technicianId ? made(each) : each)),
          }));
        }}
        onChange={reread}
        readAgain={async () => {
          const read = await techniciansApi.technicians();
          if (!read.ok) return null;
          return {
            active: read.body.technicians.find(({ id }) => id === technicianId) ?? null,
            isSwitchedOff: read.body.switched_off.some(({ id }) => id === technicianId),
            show: () => {
              change(read.body);
            },
          };
        }}
      />
    );
  };

  return <>{page()}</>;
}
