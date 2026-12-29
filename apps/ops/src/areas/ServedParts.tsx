// Settings › Areas' parts (./Served.tsx): the city tabs, one pincode's row (its drawer ./PincodeDrawer.tsx), who a save would message,
// how the last save went, and a file read with its changes shown before they are saved.

import { VERBS } from "@maneman/brand/action-icons";
import { AreaSection } from "./AreaSection.tsx";
import { Toast } from "@maneman/ui/Toast";
import { CancelButton } from "@maneman/ui/CancelButton";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Badge } from "@maneman/ui/Badge";
import { Field, Checkbox } from "@maneman/ui/Field";
import { FilePick } from "@maneman/ui/FilePick";
import { errorText } from "@maneman/web-kit/refusal";
import { Button, RowButton } from "@maneman/ui/Button";
import { createContext, Fragment, useContext, useState } from "react";
import { quantity } from "@maneman/web-kit/figures";
import { CHOOSE, columnWidth, type ColumnWidth, FIGURE, RowHead, Table } from "@maneman/ui/Table";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { TabButton, Tabs } from "@maneman/ui/Tabs";
import type { AreaChange, CityWaiting, ServedPincode } from "../api.ts";
import { areas } from "../content/areas.ts";
import { FILE_UNREAD } from "../content/common.ts";
import type { useFileText } from "../lib/useFileText.ts";
import form from "@maneman/ui/forms.module.css";
import styles from "./served-parts.module.css";
import { CheckWarning } from "@maneman/ui/CheckPanel";
import { LaunchPanel } from "./LaunchPanel.tsx";
import { NotReady } from "./NotReady.tsx";
import { rowOf, rowSince, type FileChange, type Row, type Upload } from "./served-draft.ts";
import type { CsvRow } from "./csv.ts";
import { AREA_NAME } from "./rules.ts";
import type { Went } from "./useAreaSaves.ts";
import { Refusal } from "@maneman/ui/Refusal";
import { FormActions } from "@maneman/ui/FormActions";
import { PincodeDrawer } from "./PincodeDrawer.tsx";
import { WholeWords } from "@maneman/ui/WholeWords";
import { plainDay } from "@maneman/web-kit/plain-date";
import { STATE_TONES } from "../lib/state-tones.ts";

const copy = areas.served;

/** The file's changes: the pincode, then its area, what it is now and what the file says, sharing the rest alike. */
const UPLOAD_WIDTHS: readonly (ColumnWidth | undefined)[] = ["short"];
/** The pincodes the file adds: the pincode, its area and its city. */
const ADD_WIDTHS: readonly (ColumnWidth | undefined)[] = ["short", undefined, "short"];
const launch = areas.launch;

interface PincodeRowProps {
  readonly pincode: ServedPincode;
  /** Whether it is chosen for the bar's pair; null where the person's access lets them change nothing. */
  readonly chosen: boolean | null;
  readonly onChoose: (chosen: boolean) => void;
  /** Sends the row's settings, or answers why they cannot go. */
  readonly onSave: (next: Row, opened: ServedPincode) => string | null;
  readonly onDeleted: () => void;
}

/** Each pincode's active clients, as the service area's read counts them: where the page loads it, for every row. */
export const ActiveClients = createContext<Readonly<Record<string, number>>>({});

export function PincodeRow({ pincode, chosen, onChoose, onSave, onDeleted }: PincodeRowProps) {
  const id = pincode.pincode;
  const activeClients = useContext(ActiveClients);
  const [editing, setEditing] = useState(false);
  return (
    <tr>
      {chosen !== null && (
        <td className={CHOOSE}>
          <Checkbox
            aria-label={copy.chosen.one(id)}
            checked={chosen}
            onChange={(event) => {
              onChoose(event.target.checked);
            }}
          />
        </td>
      )}
      <RowHead>{id}</RowHead>
      <td>{pincode.area}</td>
      <td>
        {pincode.served && pincode.paused_until !== null && (
          <Badge tone={STATE_TONES.offer.paused}>{areas.pause.chip(plainDay(pincode.paused_until))}</Badge>
        )}
        {pincode.served && pincode.paused_until === null && <Badge tone={STATE_TONES.offer.on}>{copy.yes}</Badge>}
        {!pincode.served && <Badge tone={STATE_TONES.offer.off}>{copy.no}</Badge>}
      </td>
      <td>{pincode.launch_on === null ? "" : plainDay(pincode.launch_on)}</td>
      <td className={FIGURE}>{quantity(activeClients[id] ?? 0)}</td>
      <td className={FIGURE}>{pincode.waiting}</td>
      {chosen !== null && (
        <td className={styles.actions}>
          <RowButton
            icon={VERBS.change}
            aria-label={copy.editLabel(id)}
            onClick={() => {
              setEditing(true);
            }}
          >
            {copy.edit}
          </RowButton>
          {editing && (
            <PincodeDrawer
              pincode={pincode}
              onDeleted={onDeleted}
              onSave={(next, opened) => {
                const refused = onSave(next, opened);
                if (refused === null) setEditing(false);
                return refused;
              }}
              onClose={() => {
                setEditing(false);
              }}
            />
          )}
        </td>
      )}
    </tr>
  );
}

const isTold = (each: { readonly to_alert: number }) => each.to_alert > 0;

/**
 * Who a save would message, before it is sent: serving a pincode launches it, in the panel Waiting uses. The message
 * names each area as it will be named once saved, so the preview leaves the name as a placeholder.
 */
export function LaunchCheck({
  launching,
  inCities,
  switching,
  busy,
  refused,
  onSend,
  onCancel,
}: {
  launching: readonly ServedPincode[];
  /** Those waiting in their cities with no pincode given, once a city. */
  inCities: readonly CityWaiting[];
  /** The cities switched off that this switches on. */
  switching: readonly string[];
  busy: boolean;
  refused: string | null;
  onSend: () => void;
  onCancel: () => void;
}) {
  const waiting = [...launching, ...inCities];
  const people = waiting.reduce((sum, each) => sum + each.to_alert, 0);
  const quiet = waiting.reduce((sum, each) => sum + each.waiting - each.to_alert, 0);
  const only = launching.length === 1 ? launching[0] : undefined;
  return (
    <LaunchPanel
      label={only === undefined ? launch.manyLabel(launching.length) : launch.label(only.pincode)}
      alerts={people}
      area={null}
      lines={[
        ...launching.filter(isTold).map((each) => launch.line(each.pincode, each.area, each.to_alert)),
        ...inCities.filter(isTold).map((each) => launch.cityLine(each.city, each.to_alert)),
      ]}
      sendLabel={launch.saveAndSend(people)}
      busy={busy}
      refused={refused}
      note={quiet === 0 ? null : launch.note(quiet)}
      onSend={onSend}
      onCancel={onCancel}
    >
      {switching.map((city) => (
        <CheckWarning key={city}>{launch.switchesOn(city)}</CheckWarning>
      ))}
    </LaunchPanel>
  );
}

/** A file's change beside its pincode as it is held now, which may have been saved since the file was read. */
function asNow(row: FileChange, pincodes: readonly ServedPincode[]): FileChange {
  const pincode = pincodes.find((each) => each.pincode === row.pincode.pincode) ?? row.pincode;
  return { pincode, now: rowOf(pincode), file: rowSince(row.file, row.pincode, pincodes) };
}

/** A file's changes, pincode by pincode, before they go into the table. */
function FilePreview({
  rows,
  busy,
  held,
  onApply,
  onCancel,
}: {
  rows: readonly FileChange[];
  busy: boolean;
  /** Another save is on its way: this waits, and is not said to be saving. */
  held: boolean;
  onApply: () => void;
  onCancel: () => void;
}) {
  const describe = (row: Row) => copy.upload.state(row.served, row.launch_on, row.neighbourhoods);
  if (rows.length === 0) {
    return (
      <InlineMessage tone="saved" className={form.saved}>
        {copy.upload.none}
      </InlineMessage>
    );
  }
  return (
    <div className={styles.uploaded}>
      <InlineMessage tone="saved" className={form.saved}>
        {copy.upload.read(rows.length)}
      </InlineMessage>
      <Table controls fixed>
        <thead>
          <tr>
            {copy.upload.columns.map((column, at) => (
              <th key={column} scope="col" className={columnWidth(UPLOAD_WIDTHS[at])}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.pincode.pincode}>
              <RowHead>{row.pincode.pincode}</RowHead>
              <td>{row.pincode.area}</td>
              <td>
                <WholeWords text={describe(row.now)} />
              </td>
              <td>
                <WholeWords text={describe(row.file)} />
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
      <FormActions>
        <CancelButton disabled={held} onClick={onCancel} />
        <Button variant="primary" busy={busy} busyLabel={copy.saving} settling={held && !busy} onClick={onApply}>
          {copy.upload.apply}
        </Button>
      </FormActions>
    </div>
  );
}

/** The pincodes a file would add, not served yet, each in the city the file names: added before its changes are read. */
function FileAdds({
  adds,
  busy,
  onAdd,
  onCancel,
}: {
  adds: readonly CsvRow[];
  busy: boolean;
  onAdd: () => void;
  onCancel: () => void;
}) {
  return (
    <div className={styles.uploaded}>
      <InlineMessage tone="saved" className={form.saved}>
        {copy.upload.adds(adds.length)}
      </InlineMessage>
      <Table controls>
        <thead>
          <tr>
            {copy.upload.addColumns.map((column, at) => (
              <th key={column} scope="col" className={columnWidth(ADD_WIDTHS[at])}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {adds.map((each) => (
            <tr key={each.pincode}>
              <RowHead>{each.pincode}</RowHead>
              <td>{AREA_NAME.test(each.area) ? each.area : copy.upload.suggested}</td>
              <td>{each.city}</td>
            </tr>
          ))}
        </tbody>
      </Table>
      <FormActions>
        <CancelButton disabled={busy} onClick={onCancel} />
        <Button variant="primary" busy={busy} busyLabel={copy.upload.adding} onClick={onAdd}>
          {copy.upload.add(adds.length)}
        </Button>
      </FormActions>
    </div>
  );
}

/**
 * The whole file handed over: chosen, read, its new pincodes added, its changes shown, and put into the table or set
 * aside. Its box names the file those are of, so it takes no other while they are on their way.
 */
export function UploadFile({
  upload,
  picks,
  file,
  pincodes,
  saving,
  held,
  onAdd,
  onApply,
  onCancel,
}: {
  upload: Upload | null;
  /** Names the box: another, and it is a fresh one that holds no file. */
  picks: number;
  file: ReturnType<typeof useFileText>;
  pincodes: readonly ServedPincode[];
  /** The file's own save is on its way. */
  saving: boolean;
  /** Any save is. */
  held: boolean;
  onAdd: (lines: readonly CsvRow[], adds: readonly CsvRow[]) => Promise<void>;
  onApply: (rows: readonly FileChange[]) => void;
  onCancel: () => void;
}) {
  const [adding, once] = useOneAtATime();
  const refused = upload?.step === "failed" ? upload.says : null;
  return (
    <AreaSection id="area-upload" title={copy.upload.title}>
      <Field
        label={copy.upload.label}
        hint={copy.upload.hint}
        error={file.unread ? FILE_UNREAD : refused}
        className={form.field}
        look={{ hint: styles.uploadHint }}
      >
        {(control) => (
          <FilePick
            key={picks}
            {...control}
            words={copy.upload.choose}
            accept=".csv,text/csv"
            reading={file.reading}
            disabled={adding || held}
            onFile={file.onFile}
          />
        )}
      </Field>
      {upload?.step === "read" && upload.said !== null && <Toast>{upload.said}</Toast>}
      {upload?.step === "read" && upload.adds.length > 0 && (
        <FileAdds
          adds={upload.adds}
          busy={adding}
          onAdd={() => void once(() => onAdd(upload.lines, upload.adds))}
          onCancel={onCancel}
        />
      )}
      {upload?.step === "read" && upload.adds.length === 0 && (
        <FilePreview
          rows={upload.rows.map((row) => asNow(row, pincodes))}
          busy={saving}
          held={held}
          onApply={() => {
            onApply(upload.rows);
          }}
          onCancel={onCancel}
        />
      )}
    </AreaSection>
  );
}

/** A city at a time: its tab says how many of its pincodes are served. */
export function CityTabs({
  pincodes,
  city,
  onCity,
}: {
  pincodes: readonly ServedPincode[];
  city: string;
  onCity: (city: string) => void;
}) {
  const cityTabs = [...new Set(pincodes.map((each) => each.city))];
  return (
    <Tabs className={styles.cities} label={copy.title}>
      {cityTabs.map((each) => {
        const all = pincodes.filter((one) => one.city === each);
        const served = all.filter((one) => one.served).length;
        return (
          <TabButton
            key={each}
            current={each === city}
            onClick={() => {
              onCity(each);
            }}
          >
            {copy.city(each, served, all.length)}
          </TabButton>
        );
      })}
    </Tabs>
  );
}

const says = (of: string | null, words: string): string => (of === null ? words : `${of}: ${words}`);

/** How the changes sent from the page went. */
export function SaveNotes({
  went: { saved, failed },
  onLaunch,
}: {
  went: Went;
  onLaunch: (changes: readonly AreaChange[], reason: string) => void;
}) {
  return (
    <>
      {saved !== null && <Toast key={saved.nth}>{says(saved.of, copy.saved(saved.changed, saved.alerted))}</Toast>}
      {failed.map((each) => (
        <Fragment key={each.changes.map((change) => change.pincode).join()}>
          <Refusal className={form.error} said={says(each.of, errorText(copy.errors, { code: each.code }))} />
          <NotReady failed={each} onLaunch={onLaunch} />
        </Fragment>
      ))}
    </>
  );
}
