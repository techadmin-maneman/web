// The Waitlist: who waits in each pincode, longest first, and in each city with no pincode given
// (docs/decisions/0424-a-city-with-no-pincode.md). Choosing a pincode shows what launching it would send, and only the
// panel's press serves it and messages its waitlist (docs/decisions/0048-referrals.md). A live one can be chosen too,
// for a waitlist a launch from Settings left untold (docs/decisions/0071-what-ops-see-before-a-setting-changes.md).

import { NextToOpen } from "./Demand.tsx";
import { EmptyState } from "@maneman/ui/EmptyState";
import { TextButton } from "@maneman/ui/TextLink";
import { Field, DateInput } from "@maneman/ui/Field";
import { useFocusOnMount } from "@maneman/ui/useFocusOnMount";
import { errorText } from "@maneman/web-kit/refusal";
import { classes } from "@maneman/ui/classes";
import { Table } from "@maneman/ui/Table";
import { Note } from "@maneman/ui/Note";
import { Panel } from "@maneman/ui/Panel";
import { Split } from "@maneman/ui/Layout";
import { failedRequestId, useLoad, whenLoaded } from "@maneman/ui/useLoad";
import { indiaDate, listDate, todayInIndia, yearInIndia } from "@maneman/web-kit/dates";
import { lazyScreen } from "@maneman/ui/lazyScreen";
import { useMissing } from "@maneman/ui/useMissing";
import { Suspense, useRef, useState } from "react";
import { type Area, type Launch, type ServedPincode } from "../api.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { shell } from "../content.ts";
import { areas, waitlist } from "../content/areas.ts";
import { useAccess } from "../lib/access.ts";
import { settingsPath } from "../route.ts";
import { useHeaderSub } from "../frame/PageHead.tsx";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { AddPincode } from "./AddPincode.tsx";
import { typeLook } from "@maneman/ui/type";
import shared from "./areas.module.css";
import { CheckWarning } from "@maneman/ui/CheckPanel";
import { LaunchPanel } from "./LaunchPanel.tsx";
import { Refusal } from "@maneman/ui/Refusal";
import { say } from "@maneman/ui/say";
import { areasApi } from "./areas-api.ts";
import { apiNow } from "@maneman/web-kit/clock";
import { NoValue } from "@maneman/ui/NoValue";

const copy = areas.launch;

const CityPeople = lazyScreen(() => import("./CityPeople.tsx").then((module) => module.CityPeople));

/** A row of those waiting in one pincode; any other is of those who gave a city alone. */
type InPincode = Area & { readonly pincode: string };
const hasPincode = (area: Area): area is InPincode => area.pincode !== null;

/** What tells a row from the others: its pincode, or its city where it has none. */
const keyOf = (area: Area) => area.pincode ?? area.city;

/** Which pincode is being launched, and what the API says it would send. */
interface Launching {
  readonly area: InPincode;
  readonly preview: Launch;
}

/** A held pincode's area, or its city where it names none; one not held has neither, and is never named. */
const areaName = (area: Area) => area.area ?? area.city ?? "";

/** Whether the service area holds the pincode: one it does not is in no city until it is added. */
const isHeld = (area: Area) => area.city !== null;

/** The pincode button's whole name: an add for one we do not hold, a launch, or a telling for one already live. */
function chooseLabel(area: InPincode): string {
  if (!isHeld(area)) return waitlist.add(area.pincode);
  if (area.served) return waitlist.tell(area.pincode, areaName(area));
  return waitlist.choose(area.pincode, areaName(area));
}

/** The launch date a panel opens on: the one the pincode holds, where that is past, else today. */
function openingLaunchDay(area: Area, today: string): string {
  if (area.launched_at === null) return today;
  const held = indiaDate(area.launched_at);
  return held < today ? held : today;
}

interface LaunchingProps {
  readonly launching: Launching;
  /** India's date, the latest a launch can be dated. */
  readonly today: string;
  readonly launchOn: string;
  /** Whether their access reaches Served, where the area is named. */
  readonly mayRename: boolean;
  readonly onLaunchOn: (date: string) => void;
  readonly onCancel: () => void;
  readonly onSend: () => Promise<string | null>;
}

/** The launch panel for one pincode: its figures, those who gave only its city among them, where its name comes from, and the day it starts. */
function LaunchOne({ launching, today, launchOn, mayRename, onLaunchOn, onCancel, onSend }: LaunchingProps) {
  const { area, preview } = launching;
  const nothingToSend = area.served && preview.alerts === 0;
  // Those waiting who never agreed to a message.
  const quiet = preview.waiting + preview.in_city - preview.alerts;
  const missing = useMissing({ date: launchOn === "" || launchOn > today ? "" : null });
  return (
    <LaunchPanel
      label={area.served ? copy.tellLabel(area.pincode) : copy.label(area.pincode)}
      alerts={preview.alerts}
      area={areaName(area)}
      sendLabel={nothingToSend ? null : copy.send(preview.alerts)}
      press={missing.press}
      note={area.served || quiet === 0 ? null : copy.note(quiet)}
      onSend={onSend}
      onCancel={onCancel}
    >
      <dl className={shared.figures}>
        <div className={typeLook("body", shared.figureRow)}>
          <dt>{copy.rows.waiting}</dt>
          <dd>{preview.waiting}</dd>
        </div>
        {preview.in_city > 0 && (
          <div className={typeLook("body", shared.figureRow)}>
            <dt>{copy.rows.inCity(area.city ?? "")}</dt>
            <dd>{preview.in_city}</dd>
          </div>
        )}
        <div className={typeLook("body", shared.figureRow)}>
          <dt>{copy.rows.alerts}</dt>
          <dd>{preview.alerts}</dd>
        </div>
        <div className={typeLook("body", shared.figureRow)}>
          <dt>{copy.rows.referred}</dt>
          <dd>{area.referred}</dd>
        </div>
      </dl>
      {preview.city_off && !area.served && area.city !== null && (
        <CheckWarning>{copy.switchesOn(area.city)}</CheckWarning>
      )}
      {mayRename && (
        <p className={typeLook("body", shared.named)}>
          <OpsLink to={settingsPath("areas")}>{waitlist.rename}</OpsLink>
        </p>
      )}
      {!area.served && (
        <Field label={waitlist.date} className={shared.field} error={missing.at("date")}>
          {(control) => (
            <DateInput
              {...control}
              className={shared.launchDate}
              max={today}
              value={launchOn}
              onChange={(event) => {
                onLaunchOn(event.target.value);
              }}
            />
          )}
        </Field>
      )}
    </LaunchPanel>
  );
}

/** The panel for a pincode the service area does not hold: it is added, then marked live as any other. */
function AddPanel({
  area,
  cities,
  onAdded,
  onCancel,
}: {
  area: InPincode;
  cities: readonly string[];
  onAdded: (added: ServedPincode) => void;
  onCancel: () => void;
}) {
  const panel = useFocusOnMount<HTMLElement>();
  return (
    <section className={shared.launch} aria-labelledby="add" ref={panel} tabIndex={-1}>
      <p className={typeLook("body", shared.launchLabel)} id="add">
        {areas.add.label(area.pincode)}
      </p>
      <AddPincode pincode={area.pincode} cities={cities} onAdded={onAdded} onCancel={onCancel} />
    </section>
  );
}

/** A row's pincode, the button that chooses it where one may; a dash where none was given. */
function PincodeWords({ area, onChoose }: { area: Area; onChoose: (() => void) | null }) {
  if (!hasPincode(area)) return <NoValue />;
  if (onChoose === null) return area.pincode;
  return (
    <TextButton tone="muted" compact aria-label={chooseLabel(area)} onClick={onChoose}>
      {area.pincode}
    </TextButton>
  );
}

/** A row's area: its name, that we do not hold it, or the button that opens who gave no pincode. */
function AreaWords({ area, onChoose }: { area: Area; onChoose: (() => void) | null }) {
  if (!hasPincode(area) && onChoose !== null) {
    return (
      <TextButton tone="muted" compact aria-label={waitlist.who(area.place ?? "")} onClick={onChoose}>
        {waitlist.noPincode}
      </TextButton>
    );
  }
  return isHeld(area) ? areaName(area) : <span className={shared.notHeld}>{waitlist.notHeld}</span>;
}

/**
 * One pincode. The board draws no button, so the pincode is
 * the control: choosing it asks what a launch would send, or adds a pincode we
 * do not hold. A pincode we already come to says so beside its area. For a
 * person whose access does not reach a launch, it is only the pincode. Of those who gave a city and no pincode, the
 * words that say so are the control, and open their names.
 */
function AreaRow({ area, thisYear, onChoose }: { area: Area; thisYear: number; onChoose: (() => void) | null }) {
  return (
    <tr>
      <th scope="row" className={shared.pincode}>
        <PincodeWords area={area} onChoose={onChoose} />
      </th>
      <td className={shared.area}>
        <AreaWords area={area} onChoose={onChoose} />
        {area.served && <span className={typeLook("body", shared.live)}>{waitlist.live}</span>}
      </td>
      <td className={shared.area}>{area.place ?? <NoValue />}</td>
      <td className={shared.count}>{area.waiting}</td>
      <td className={shared.oldest}>
        {area.oldest === null ? <NoValue /> : listDate(indiaDate(area.oldest), thisYear)}
      </td>
      <td className={shared.referred}>{area.referred}</td>
      <td className={shared.alerts}>{area.alerts}</td>
    </tr>
  );
}

/** The words a search looks through: what the row says of where they wait. */
const searchedBy = (row: Area) =>
  [row.pincode ?? waitlist.noPincode, row.area, row.place].filter((word) => word !== null).join(" ");

/** The waitlist's table: who waits where, the longest waits first; a line when nobody waits at all. */
function Pincodes({
  areas: listed,
  more,
  thisYear,
  chooserFor,
}: {
  areas: readonly Area[];
  more: boolean;
  thisYear: number;
  /** What choosing a row does, or null where their access reaches nothing to do with it. */
  chooserFor: (area: Area) => (() => void) | null;
}) {
  const [pin, name, city, waiting, oldest, referred, alerts] = waitlist.columns;
  const columns: readonly Column<Area>[] = [
    { label: pin, sort: (row) => row.pincode ?? "", className: shared.pincode },
    { label: name, sort: areaName, className: shared.area },
    { label: city, sort: (row) => row.place ?? "", className: shared.area },
    { label: waiting, sort: (row) => row.waiting, className: shared.count },
    { label: oldest, sort: (row) => row.oldest ?? "", className: shared.oldest },
    { label: referred, sort: (row) => row.referred, className: shared.referred },
    { label: alerts, sort: (row) => row.alerts, className: shared.alerts },
  ];
  const view = useTableView(listed, columns, { search: searchedBy });
  if (listed.length === 0) return <EmptyState look="panel" line={waitlist.empty} />;
  return (
    <>
      <Narrowing view={view} label={waitlist.narrow} />
      <Table className={classes(shared.table, shared.waitlist)}>
        <thead>
          <tr>
            <SortHeads view={view} />
          </tr>
        </thead>
        <tbody>
          {view.shown.map((area) => (
            <AreaRow key={keyOf(area)} area={area} thisYear={thisYear} onChoose={chooserFor(area)} />
          ))}
        </tbody>
      </Table>
      <TableEnd view={view} />
      {more && <Note>{waitlist.more}</Note>}
    </>
  );
}

/** The waitlist, read, with everyone waiting across the pincodes listed said beside the page's title. */
function useWaitlist() {
  const [loaded, retry] = useLoad(areasApi.waitlist);
  const list = loaded.state === "loaded" ? loaded.value : null;
  const total = list?.areas.reduce((sum, each) => sum + each.waiting, 0) ?? 0;
  useHeaderSub(list === null || total === 0 ? undefined : waitlist.waitingCount(total, list.more));
  return [loaded, retry] as const;
}

/** Who waits in a city with no pincode given, beside the list once their row is pressed. */
function useCityPeople() {
  const [open, setOpen] = useState<Area | null>(null);
  const drawer = open !== null && (
    <Suspense fallback={null}>
      <CityPeople
        city={open.city ?? ""}
        place={open.place ?? ""}
        onClose={() => {
          setOpen(null);
        }}
      />
    </Suspense>
  );
  return [drawer, setOpen] as const;
}

/** The launch under way: what it would send, asked as a pincode is chosen, and the press that sends it. */
export function useLaunch(today: string, onLaunched: () => void) {
  const [launching, setLaunching] = useState<Launching | null>(null);
  /** An error code from asking what a launch would send, before there is a panel to hold it. */
  const [refused, setRefused] = useState<string | null>(null);
  const [launchOn, setLaunchOn] = useState(today);
  /** The pincode last pressed: an answer about one pressed before it is no longer asked for. */
  const asked = useRef<InPincode | null>(null);

  const preview = async (area: InPincode) => {
    asked.current = area;
    setRefused(null);
    const answer = await areasApi.launch(area.pincode, false);
    if (asked.current !== area) return;
    setLaunchOn(openingLaunchDay(area, today));
    if (answer.ok) setLaunching({ area, preview: answer.body });
    else setRefused(answer.code);
  };
  const send = async () => {
    if (launching === null) return null;
    // Today is left to the API, whose day it is; only a day ops chose is sent.
    const answer = await areasApi.launch(launching.area.pincode, true, launchOn === today ? null : launchOn);
    if (!answer.ok) return errorText(copy.errors, { code: answer.code });
    setLaunching(null);
    say({ words: copy.done(answer.body.alerts) });
    onLaunched();
    return null;
  };
  return {
    ...{ launching, refused, launchOn, setLaunchOn, preview, send },
    close: () => {
      setLaunching(null);
    },
    forget: () => {
      asked.current = null;
      setLaunching(null);
      setRefused(null);
    },
  };
}

export function Waiting() {
  const [loaded, retry] = useWaitlist();
  const [adding, setAdding] = useState<InPincode | null>(null);
  const [people, openPeople] = useCityPeople();
  const thisYear = yearInIndia(apiNow());
  const today = todayInIndia(apiNow());
  // The pincode launched is served now, so the table is read again and shows it live.
  const launch = useLaunch(today, retry);
  const access = useAccess();
  const mayLaunch = access.mayCall("POST /api/pincodes/{pin}/launch");
  const mayAdd = mayLaunch && access.mayCall("POST /api/pincodes");
  // A launch is kept to the caller's cities, while the service area is set nationally.
  const mayRename = access.mayCall("POST /api/service-area");

  const chooserFor = (area: Area): (() => void) | null => {
    if (!hasPincode(area)) {
      return () => {
        openPeople(area);
      };
    }
    if (isHeld(area) && mayLaunch) {
      return () => {
        setAdding(null);
        launch.close();
        void launch.preview(area);
      };
    }
    if (!isHeld(area) && mayAdd) {
      return () => {
        launch.forget();
        setAdding(area);
      };
    }
    return null;
  };

  const added = (area: InPincode, held: ServedPincode) => {
    setAdding(null);
    // The table is read again, so the pincode shows the area and city it has now.
    retry();
    void launch.preview({ ...area, area: held.area, city: held.city, served: held.served });
  };

  return (
    <div className={shared.column}>
      {launch.refused !== null && (
        <Refusal className={shared.error} said={errorText(copy.errors, { code: launch.refused })} />
      )}
      <Panel titleId="waitlist" title={shell.sections.waitlist}>
        {whenLoaded(loaded, {
          loading: <PanelLoading />,
          failed: <PanelFailed onRetry={retry} requestId={failedRequestId(loaded)} />,
          loaded: (list) => (
            <Pincodes areas={list.areas} more={list.more} thisYear={thisYear} chooserFor={chooserFor} />
          ),
        })}
      </Panel>
      {people}
      {adding !== null && loaded.state === "loaded" && (
        <AddPanel
          key={adding.pincode}
          area={adding}
          cities={loaded.value.cities}
          onAdded={(held) => {
            added(adding, held);
          }}
          onCancel={() => {
            setAdding(null);
          }}
        />
      )}
      {launch.launching !== null && (
        <LaunchOne
          key={launch.launching.area.pincode}
          launching={launch.launching}
          today={today}
          launchOn={launch.launchOn}
          mayRename={mayRename}
          onLaunchOn={launch.setLaunchOn}
          onCancel={launch.close}
          onSend={launch.send}
        />
      )}
    </div>
  );
}

/**
 * The waitlist page: who waits where, with how many beside the title, and the pincodes to open next in a column beside
 * it on a wide desk, as the redesign draws them (ADR 0224).
 */
export function WaitlistPage() {
  return (
    <Split look="side">
      <Waiting />
      <NextToOpen />
    </Split>
  );
}
