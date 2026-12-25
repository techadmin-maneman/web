// Settings › Areas: where we go, and from when (docs/decisions/0061-ops-editable-inputs.md; the pincodes are kept in
// data/pincodes/README.md). Each change saves as it is made: a pincode from its drawer, the chosen ones once asked, a
// file once its changes are shown. One that would message people waiting opens the launch panel first
// (docs/decisions/0071-what-ops-see-before-a-setting-changes.md).

import { VERBS } from "@maneman/brand/action-icons";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { Toast } from "@maneman/ui/Toast";
import { PageActions } from "../frame/PageHead.tsx";
import { Panel } from "@maneman/ui/Panel";
import { Button } from "@maneman/ui/Button";
import { CHOOSE, ChooseAll, columnWidth, Table, TableScroll } from "@maneman/ui/Table";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { todayInIndia } from "@maneman/web-kit/dates";
import { useMemo, useRef, useState } from "react";
import { type AreaChange, type ServedPincode } from "../api.ts";
import { areas } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { goOnFrom } from "../lib/go-on-from.ts";
import { useHeadingAfter } from "../lib/heading-after.ts";
import { saveFile } from "../lib/save-file.ts";
import { useFileText } from "../lib/useFileText.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { AddPincode } from "./AddPincode.tsx";
import { addFromFile, OpenCity } from "./OpenCity.tsx";
import { CityTools } from "./Reach.tsx";
import { readServiceAreaCsv, serviceAreaCsv } from "./csv.ts";
import { AREA_NAME } from "./rules.ts";
import {
  changesIn,
  chosenServed,
  fileDraft,
  readUpload,
  badNeighbourhoods,
  fileNeighbourhoodsRefused,
  rowSince,
  servesLater,
  uploadRefusal,
  type Row,
  type Upload,
} from "./served-draft.ts";
import { ActiveClients, CityTabs, PincodeRow, SaveNotes, UploadFile } from "./ServedParts.tsx";
import { AskingCheck, ChosenPincodes, CHOSEN_LINE } from "./Chosen.tsx";
import { afterTold, CitiesWaiting } from "./cities-waiting.ts";
import { OffCities } from "./off-cities.tsx";
import { useAreaSaves, type ChangePincodes } from "./useAreaSaves.ts";
import { areasApi } from "./areas-api.ts";
import { apiNow } from "@maneman/web-kit/clock";

const copy = areas.served;

const servedWord = (row: ServedPincode) => (row.served ? copy.yes : copy.no);
const [PIN, NAME, SERVED, LAUNCH, CLIENTS, WAITING] = copy.columns;
const COLUMNS: readonly Column<ServedPincode>[] = [
  { label: PIN, sort: (row) => row.pincode, width: "short" },
  { label: NAME, sort: (row) => row.area },
  { label: SERVED, sort: servedWord, choice: servedWord, width: "state" },
  { label: LAUNCH, sort: (row) => row.launch_on ?? "", width: "short" },
  { label: CLIENTS, figure: true, width: "count" },
  { label: WAITING, sort: (row) => row.waiting, figure: true, width: "count" },
];

/** A city's pincodes, narrowed and sorted as ops ask; where ops may change them, each with a box to choose it. */
function PincodeTable(props: {
  view: ReturnType<typeof useTableView<ServedPincode>>;
  chosen: ReadonlySet<string> | null;
  onChosen: (next: ReadonlySet<string>) => void;
  onSave: (next: Row, opened: ServedPincode) => string | null;
  /** A pincode deleted from its drawer, to take off the list. */
  onGone: (pincode: string) => void;
}) {
  const { view, chosen, onChosen } = props;
  const [deleted, setDeleted] = useState<string | null>(null);
  const shown = view.shown.map((each) => each.pincode);
  const choose = (pincodes: readonly string[], on: boolean) => {
    const next = new Set(chosen);
    for (const each of pincodes) {
      if (on) next.add(each);
      else next.delete(each);
    }
    onChosen(next);
  };
  return (
    <>
      <Narrowing view={view} label={copy.narrow} />
      <TableScroll labelledBy="area">
        <Table controls>
          <thead>
            <tr>
              {chosen !== null && (
                <th scope="col" className={CHOOSE}>
                  <ChooseAll
                    label={copy.chosen.all}
                    checked={shown.length > 0 && shown.every((each) => chosen.has(each))}
                    some={shown.some((each) => chosen.has(each)) && !shown.every((each) => chosen.has(each))}
                    onChange={(event) => {
                      choose(shown, event.target.checked);
                    }}
                  />
                </th>
              )}
              <SortHeads view={view} />
              {chosen !== null && (
                <th scope="col" className={columnWidth("fit")}>
                  <VisuallyHidden>{copy.edit}</VisuallyHidden>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {view.shown.map((each) => (
              <PincodeRow
                key={each.pincode}
                pincode={each}
                chosen={chosen === null ? null : chosen.has(each.pincode)}
                onChoose={(on) => {
                  choose([each.pincode], on);
                }}
                onSave={props.onSave}
                onDeleted={() => {
                  props.onGone(each.pincode);
                  setDeleted(each.pincode);
                }}
              />
            ))}
          </tbody>
        </Table>
      </TableScroll>
      <TableEnd view={view} />
      {deleted !== null && <Toast>{copy.deleted(deleted)}</Toast>}
    </>
  );
}

/** A file of pincodes read and its changes shown, then its new pincodes added or its changes saved. */
function FromFile(props: {
  pincodes: readonly ServedPincode[];
  upload: Upload | null;
  setUpload: (upload: Upload | null) => void;
  onAdded: (rows: readonly ServedPincode[]) => void;
  saves: ReturnType<typeof useAreaSaves>;
}) {
  const { pincodes, upload, setUpload, saves } = props;
  const applied = useRef<readonly AreaChange[] | null>(null);
  /** The file gone, or another in its place: a question its changes waited on goes with it. */
  const setAside = () => {
    setUpload(null);
    if (saves.asking !== null && saves.asking.changes === applied.current) saves.cancel();
  };
  const file = useFileText((text) => {
    if (text === null) {
      setAside();
      return;
    }
    const read = readServiceAreaCsv(text);
    const refused = read.ok ? fileNeighbourhoodsRefused(read.rows) : uploadRefusal(read);
    if (read.ok && refused === null) setUpload(readUpload(pincodes, read.rows));
    else setUpload({ step: "failed", says: refused ?? "" });
  });
  return (
    <UploadFile
      upload={upload}
      file={file}
      saving={saves.saving.step === "saving"}
      onAdd={async (lines, adds) => {
        const done = await addFromFile(pincodes, lines, adds);
        props.onAdded(done.added);
        setUpload(done.upload);
      }}
      onApply={(rows) => {
        const changes = changesIn(pincodes, fileDraft(pincodes, rows));
        applied.current = changes;
        if (changes.length > 0) saves.commit(changes);
        // A colleague has made every one of them since: the file has none left, and says so.
        else if (upload?.step === "read") setUpload({ ...upload, rows: [] });
      }}
      onCancel={setAside}
    />
  );
}

/** A pincode the file does not hold, added from the page's head, as the redesign draws it; and what was added last. */
function AddInHead(props: { cities: readonly string[]; onAdded: (rows: readonly ServedPincode[]) => void }) {
  const [added, setAdded] = useState<ServedPincode | null>(null);
  return (
    <>
      <PageActions>
        <DrawerButton variant="primary" label={areas.add.title}>
          {(close) => (
            <AddPincode
              pincode={null}
              cities={props.cities}
              onAdded={(held) => {
                props.onAdded([held]);
                setAdded(held);
                close();
              }}
              onCancel={close}
            />
          )}
        </DrawerButton>
      </PageActions>
      {added !== null && <Toast>{areas.add.added(added.pincode, added.city)}</Toast>}
    </>
  );
}

/**
 * Pincodes chosen from the reach beneath: what was chosen, and what can be done with it, stand at the list's head, so
 * once the bar is drawn it comes to the middle of the screen, clear of the page's head, and its first action takes the
 * focus, its count read as it enters.
 */
const choosingIn = (setChosen: (pincodes: ReadonlySet<string>) => void) => (pincodes: ReadonlySet<string>) => {
  setChosen(pincodes);
  setTimeout(() => {
    document.getElementById(CHOSEN_LINE)?.scrollIntoView({ block: "center" });
    document.querySelector<HTMLElement>(`#${CHOSEN_LINE} button`)?.focus({ preventScroll: true });
  });
};

/** Why one row's settings from its drawer cannot go: its area's name, its neighbourhoods, or a launch to come. */
function rowRefusal(pincodes: readonly ServedPincode[], change: AreaChange, next: Row): string | null {
  const { pincode } = change;
  if (change.area !== undefined && !AREA_NAME.test(change.area)) return copy.badName(pincode);
  const named = badNeighbourhoods(pincode, change.neighbourhoods === undefined ? null : next.neighbourhoods);
  if (named !== null) return named;
  return servesLater(pincodes, change, todayInIndia(apiNow())) ? copy.later(pincode) : null;
}

/** The list as it stands, as the file ops edit and upload back. */
function DownloadCsv({ pincodes }: { pincodes: readonly ServedPincode[] }) {
  return (
    <Button
      icon={VERBS.download}
      variant="secondary"
      size="small"
      onClick={() => {
        saveFile(copy.downloadName, serviceAreaCsv(pincodes), "text/csv");
      }}
    >
      {copy.download}
    </Button>
  );
}

/** The pincodes chosen of those listed, and what a pause or a deletion makes of both. */
function useChosen(pincodes: readonly ServedPincode[], setPincodes: ChangePincodes) {
  const [picked, setChosen] = useState<ReadonlySet<string>>(new Set());
  // One a colleague deleted since is chosen no more.
  const chosen = new Set(pincodes.map((each) => each.pincode).filter((each) => picked.has(each)));
  const clear = () => {
    setChosen(new Set());
  };
  const pause = (paused: readonly string[], until: string | null) => {
    setPincodes((all) => all.map((each) => (paused.includes(each.pincode) ? { ...each, paused_until: until } : each)));
  };
  /** Those deleted, off the list and no longer chosen. */
  const takeOff = (gone: readonly string[]) => {
    setPincodes((all) => all.filter((each) => !gone.includes(each.pincode)));
    setChosen((now) => new Set([...now].filter((each) => !gone.includes(each))));
  };
  return { chosen, setChosen, clear, pause, takeOff };
}

/** A pincode deleted from its drawer, the row gone with both: the keyboard goes on from the list's heading. */
function useGone(takeOff: (gone: readonly string[]) => void) {
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useHeadingAfter(heading);
  const onGone = (pincode: string) => {
    takeOff([pincode]);
    focusHeading(pincode);
  };
  return { heading, onGone };
}

/** The file being put in. Each step's buttons go with it: the keyboard goes on from the box a file is chosen in. */
function useUpload() {
  const [upload, setUpload] = useState<Upload | null>(null);
  const step = (next: Upload | null) => {
    setUpload(next);
    if (upload !== null) goOnFrom(() => document.querySelector("[aria-labelledby=area-upload] input[type=file]"));
  };
  return [upload, step] as const;
}

/** The city shown, and how another is: once its last pincode is gone it has no tab, and the first that has is shown. */
function useCity(pincodes: readonly ServedPincode[]) {
  const first = pincodes[0]?.city ?? "";
  const [city, setCity] = useState(first);
  if (city === first || pincodes.some((each) => each.city === city)) return [city, setCity] as const;
  // For good, or the list would go back to it under whoever is reading once a pincode is added there.
  setCity(first);
  return [first, setCity] as const;
}

/** The pincodes with those just added: the list may have been read again with some, as a file's go in city by city. */
function withAdded(pincodes: readonly ServedPincode[], added: readonly ServedPincode[]): readonly ServedPincode[] {
  const held = new Set(pincodes.map((each) => each.pincode));
  return [...pincodes, ...added.filter((each) => !held.has(each.pincode))];
}

interface AreaProps {
  readonly pincodes: readonly ServedPincode[];
  readonly setPincodes: ChangePincodes;
  readonly cities: readonly string[];
}

function Area({ pincodes, setPincodes, cities }: AreaProps) {
  const { chosen, setChosen, clear, pause, takeOff } = useChosen(pincodes, setPincodes);
  const [city, setCity] = useCity(pincodes);
  const [upload, setUpload] = useUpload();
  const access = useAccess();
  const mayChange = access.mayCall("POST /api/service-area");
  const saves = useAreaSaves(pincodes, setPincodes, () => {
    clear();
    setUpload(null);
  });
  const { heading, onGone } = useGone(takeOff);
  const inCity = pincodes.filter((each) => each.city === city);
  const view = useTableView(inCity, COLUMNS, { search: (row) => `${row.pincode} ${row.area}` });

  /** A row's settings from its drawer: sent at once, or why they cannot go. */
  const saveRow = (next: Row, opened: ServedPincode): string | null => {
    const [change] = changesIn(pincodes, { [opened.pincode]: rowSince(next, opened, pincodes) });
    if (change === undefined) return null;
    const refused = rowRefusal(pincodes, change, next);
    if (refused === null) saves.commit([change]);
    return refused;
  };

  const serveChosen = (served: boolean, note = "") => {
    const question = served ? copy.chosen.serveCheck : copy.chosen.stopCheck;
    saves.commit(changesIn(pincodes, chosenServed(pincodes, chosen, served)), question(chosen.size, city) + note);
  };

  /** Pincodes just added, shown in their city's tab. */
  const addRows = (rows: readonly ServedPincode[]) => {
    setPincodes((all) => withAdded(all, rows));
    setCity(rows[0]?.city ?? city);
  };

  return (
    <>
      <Panel titleId="area" title={copy.title} actions={<DownloadCsv pincodes={pincodes} />} headingRef={heading}>
        <CityTabs
          pincodes={pincodes}
          city={city}
          onCity={(next) => {
            setCity(next);
            clear();
          }}
        />
        <ChosenPincodes
          asking={saves.asking !== null}
          city={city}
          chosen={inCity.filter((each) => chosen.has(each.pincode))}
          shown={view.shown}
          onServe={serveChosen}
          onPaused={pause}
          onDeleted={takeOff}
          onClear={clear}
        />
        {saves.asking !== null && (
          <AskingCheck
            asking={saves.asking}
            busy={saves.saving.step === "saving"}
            onSend={() => void saves.send(saves.asking?.changes ?? [])}
            onCancel={saves.cancel}
          />
        )}
        <SaveNotes saving={saves.saving} onLaunch={(changes, reason) => void saves.send(changes, reason)} />
        <PincodeTable
          view={view}
          chosen={mayChange ? chosen : null}
          onChosen={setChosen}
          onSave={saveRow}
          onGone={onGone}
        />
      </Panel>
      {mayChange && (
        <FromFile pincodes={pincodes} upload={upload} setUpload={setUpload} onAdded={addRows} saves={saves} />
      )}
      <Beneath city={city} cities={cities} onChoose={choosingIn(setChosen)} onAdded={addRows} />
    </>
  );
}

/** Beneath the pincodes, a panel each: the city's reach and launches, and a city opened; a pincode is added in the head. */
function Beneath(props: {
  city: string;
  cities: readonly string[];
  onChoose: (pincodes: ReadonlySet<string>) => void;
  onAdded: (rows: readonly ServedPincode[]) => void;
}) {
  const access = useAccess();
  return (
    <>
      <CityTools city={props.city} onChoose={props.onChoose} />
      {access.mayCall("POST /api/pincodes/from-directory") && (
        <OpenCity cities={props.cities} onAdded={props.onAdded} />
      )}
      {access.mayCall("POST /api/pincodes") && <AddInHead cities={props.cities} onAdded={props.onAdded} />}
    </>
  );
}

export function Served() {
  const [loaded, retry, setArea] = useLoad(areasApi.serviceArea);
  const area = valueOfLoad(loaded);
  const offCities = {
    off: useMemo(() => new Set(area?.off_cities), [area]),
    switchedOn: (cities: readonly string[]) => {
      setArea((now) => ({ ...now, off_cities: now.off_cities.filter((city) => !cities.includes(city)) }));
    },
  };
  const citiesWaiting = {
    waiting: area?.cities_waiting ?? [],
    told: (cities: readonly string[]) => {
      setArea((now) => ({ ...now, cities_waiting: afterTold(now.cities_waiting, cities) }));
    },
  };
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  if (area === null) return <PanelLoading />;
  return (
    <ActiveClients.Provider value={area.active_clients}>
      <OffCities.Provider value={offCities}>
        <CitiesWaiting.Provider value={citiesWaiting}>
          <Area
            pincodes={area.pincodes}
            setPincodes={(change) => {
              setArea((now) => ({ ...now, pincodes: [...change(now.pincodes)] }));
            }}
            cities={area.cities}
          />
        </CitiesWaiting.Provider>
      </OffCities.Provider>
    </ActiveClients.Provider>
  );
}
