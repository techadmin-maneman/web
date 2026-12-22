// Stock · Labels (docs/decisions/0161-pieces-as-units.md): the labels of the pieces a place holds of a hair system or a
// tool, by each batch labelled together, the latest ticked to print; the pieces a place held before labels, labelled
// here; and a consumable lot's label, for its boxes, in as many copies as there are boxes. Any label scanned here finds
// its piece (docs/decisions/0162-scanning-labels.md).

import { classes } from "@maneman/ui/classes";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Panel } from "@maneman/ui/Panel";
import { plainDate } from "@maneman/web-kit/plain-date";
import { Button, RowButton } from "@maneman/ui/Button";
import {
  Checkbox,
  type Choice,
  ChoiceGroup,
  ChoiceOptions,
  Field,
  Fieldset,
  NumberInput,
  Select,
} from "@maneman/ui/Field";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Note } from "@maneman/ui/Note";
import { NoValue } from "@maneman/ui/NoValue";
import { RowHead } from "@maneman/ui/RowHead";
import { ACTIONS, columnWidth, RowActions, Table, TableScroll } from "@maneman/ui/Table";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { useLoad } from "@maneman/ui/useLoad";
import { indiaClock, indiaDate, shortDate } from "@maneman/web-kit/dates";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { CancelButton } from "@maneman/ui/CancelButton";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useCallback, useEffect, useRef, useState } from "react";
import { type Stock, type StockUnits } from "../api.ts";
import { stockLabels as copy } from "../content/stock-labels.ts";
import { useAccess } from "../lib/access.ts";
import form from "@maneman/ui/forms.module.css";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { LabelFound } from "./LabelFound.tsx";
import { LabelSheet, type PrintedLabel } from "./LabelSheet.tsx";
import { placeChoices } from "./StockForm.tsx";
import styles from "./labels.module.css";
import { holdingOf } from "./holdings.ts";
import { Refusal } from "@maneman/ui/Refusal";
import { FormActions } from "@maneman/ui/FormActions";
import { stockApi } from "./stock-api.ts";

/** The item and place whose labels the panel shows. */
export interface LabelsFor {
  readonly code: string;
  readonly place: string;
}

/** A lot by its code and expiry: written out on screen, shortened on the printed label. */
const lotLine = (lotCode: string | null, expiresOn: string | null, printed = false): string | null => {
  if (lotCode === null) return null;
  if (expiresOn === null) return lotCode;
  return `${lotCode} · ${(printed ? copy.printedExpires : copy.expires)(plainDate(expiresOn))}`;
};

type Unit = StockUnits["units"][number];

/** The units labelled together, by when, the latest first, as the API lists them. */
function batchesOf(units: readonly Unit[]): { readonly at: string; readonly units: readonly Unit[] }[] {
  const batches: { at: string; units: Unit[] }[] = [];
  for (const unit of units) {
    const last = batches.at(-1);
    if (last?.at === unit.labelled_at) last.units.push(unit);
    else batches.push({ at: unit.labelled_at, units: [unit] });
  }
  return batches;
}

/** The batches labelled together, the latest ticked, and the labels of those ticked printed. */
function Batches({ units, name }: { units: readonly Unit[]; name: string }) {
  const batches = batchesOf(units);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set(batches.slice(0, 1).map((each) => each.at)));
  const [printing, setPrinting] = useState<readonly PrintedLabel[] | null>(null);
  if (batches.length === 0) return <Note>{copy.noUnits}</Note>;
  const toPrint = batches.filter((batch) => ticked.has(batch.at)).flatMap((batch) => batch.units);
  const toggle = (batch: string) => {
    const next = new Set(ticked);
    if (!next.delete(batch)) next.add(batch);
    setTicked(next);
  };
  return (
    <div className={styles.batches}>
      <ChoiceGroup className={styles.batchList} legend={copy.batchesLegend} legendLook="hidden">
        {batches.map((batch) => (
          <Checkbox
            key={batch.at}
            label={copy.batch(`${shortDate(indiaDate(batch.at))}, ${indiaClock(batch.at)}`, batch.units.length)}
            checked={ticked.has(batch.at)}
            onChange={() => {
              toggle(batch.at);
            }}
          />
        ))}
      </ChoiceGroup>
      {toPrint.length > 0 && (
        <FormActions>
          <Button
            icon={ACTION_ICONS.printer}
            variant="primary"
            size="small"
            disabled={printing !== null}
            onClick={() => {
              setPrinting(
                toPrint.map((unit) => ({ code: unit.code, name, lot: lotLine(unit.lot_code, unit.expires_on, true) })),
              );
            }}
          >
            {printing === null ? copy.print(toPrint.length) : copy.printing}
          </Button>
        </FormActions>
      )}
      {printing !== null && (
        <LabelSheet
          labels={printing}
          onPrinted={() => {
            setPrinting(null);
          }}
        />
      )}
    </div>
  );
}

/**
 * The pieces the place holds, a label a row as the redesign draws them: its lot, when it was labelled, and a way to
 * print that one label again.
 */
function UnitTable({ units, name }: { units: readonly Unit[]; name: string }) {
  const [printing, setPrinting] = useState<readonly PrintedLabel[] | null>(null);
  if (units.length === 0) return null;
  const [label, lot, received] = copy.columns;
  return (
    <>
      <TableScroll labelledBy="stock-labels">
        <Table>
          <thead>
            <tr>
              <th scope="col">{label}</th>
              <th scope="col" className={columnWidth("short")}>
                {lot}
              </th>
              <th scope="col" className={columnWidth("short")}>
                {received}
              </th>
              <th scope="col" className={columnWidth("fit")}>
                <VisuallyHidden>{copy.printOne}</VisuallyHidden>
              </th>
            </tr>
          </thead>
          <tbody>
            {units.map((unit) => (
              <tr key={unit.code}>
                <RowHead>{unit.code}</RowHead>
                <td>{unit.lot_code ?? <NoValue />}</td>
                <td>{shortDate(indiaDate(unit.labelled_at))}</td>
                <td className={ACTIONS}>
                  <RowActions>
                    <RowButton
                      icon={ACTION_ICONS.printer}
                      aria-label={copy.printOneLabel(unit.code)}
                      disabled={printing !== null}
                      onClick={() => {
                        setPrinting([{ code: unit.code, name, lot: lotLine(unit.lot_code, unit.expires_on, true) }]);
                      }}
                    >
                      {copy.printOne}
                    </RowButton>
                  </RowActions>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableScroll>
      {printing !== null && (
        <LabelSheet
          labels={printing}
          onPrinted={() => {
            setPrinting(null);
          }}
        />
      )}
    </>
  );
}

function PieceLabels({ name, at }: { name: string; at: LabelsFor }) {
  const load = useCallback(() => stockApi.units({ consumable_code: at.code, place_id: at.place }), [at.code, at.place]);
  const [loaded, retry, setUnits] = useLoad(load);
  /** How many labellings: each ticks its own batch afresh. */
  const [times, setTimes] = useState(0);
  const [labelling, setLabelling] = useState<"idle" | "busy" | "failed">("idle");
  const access = useAccess();
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const units = loaded.value;
  const toLabel = Math.min(units.unlabelled, units.max_labelled);

  const label = async () => {
    setLabelling("busy");
    const body = { consumable_code: at.code, place_id: at.place, quantity: toLabel };
    const answer = await stockApi.addUnits(body);
    if (!answer.ok) {
      setLabelling("failed");
      return;
    }
    setUnits(answer.body);
    setTimes((before) => before + 1);
    setLabelling("idle");
  };

  return (
    <>
      {units.unlabelled > 0 && <Note>{copy.unlabelled(units.unlabelled)}</Note>}
      {units.unlabelled > 0 && access.mayCall("POST /api/stock/units") && (
        <FormActions>
          <Button
            icon={ACTION_ICONS.printer}
            variant="outline"
            size="small"
            disabled={labelling === "busy"}
            onClick={() => void label()}
          >
            {labelling === "busy" ? copy.labelling : copy.labelThem(toLabel)}
          </Button>
        </FormActions>
      )}
      {labelling === "failed" && <Refusal className={form.error} said={copy.notLabelled} />}
      <Batches key={times} units={units.units} name={name} />
      <UnitTable units={units.units} name={name} />
    </>
  );
}

const MAX_COPIES = 200;

/** The lots a place holds of one consumable. */
const lotsAt = (stock: Stock, at: LabelsFor) => holdingOf(stock, at.code, at.place)?.lots ?? [];

type Lots = ReturnType<typeof lotsAt>;

/** Which lot, and how many of its label: made, then handed on to print. */
function LotForm(props: {
  lots: Lots;
  name: string;
  onMade: (labels: readonly PrintedLabel[]) => void;
  onCancel: () => void;
}) {
  const { lots, name } = props;
  const [lotId, setLotId] = useState(lots[0]?.id ?? "");
  const [copies, setCopies] = useState("1");
  const [failed, setFailed] = useState(false);
  const [busy, once] = useOneAtATime();
  const lot = lots.find((each) => each.id === lotId);
  const count = /^\d{1,3}$/.test(copies) ? Number(copies) : 0;
  const print = () =>
    once(async () => {
      if (lot === undefined) return;
      setFailed(false);
      const answer = await stockApi.labelLot(lot.id);
      if (!answer.ok) {
        setFailed(true);
        return;
      }
      const printed = { code: answer.body.label, name, lot: lotLine(lot.lot_code, lot.expires_on, true) };
      props.onMade(Array.from({ length: count }, () => printed));
    });

  return (
    <>
      <Fieldset className={form.fields} legend={copy.printLots} legendLook="hidden" disabled={busy}>
        <Field label={copy.lot} className={classes(form.field, form.wide)}>
          {(control) => (
            <Select
              {...control}
              value={lotId}
              onChange={(event) => {
                setLotId(event.target.value);
              }}
            >
              {lots.map((each) => (
                <option key={each.id} value={each.id}>
                  {lotLine(each.lot_code, each.expires_on)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={copy.copies} className={form.field}>
          {(control) => (
            <NumberInput
              {...control}
              min={1}
              max={MAX_COPIES}
              value={copies}
              onChange={(event) => {
                setCopies(event.target.value);
              }}
            />
          )}
        </Field>
      </Fieldset>
      <FormActions>
        <Button
          icon={ACTION_ICONS.printer}
          variant="primary"
          size="small"
          busy={busy}
          disabled={count < 1 || count > MAX_COPIES}
          onClick={() => void print()}
        >
          {busy ? copy.printing : copy.print(count)}
        </Button>
        <CancelButton onClick={props.onCancel} />
      </FormActions>
      {failed && <Refusal className={form.error} said={copy.noLabel} />}
    </>
  );
}

function LotLabels({ stock, name, at }: { stock: Stock; name: string; at: LabelsFor }) {
  const lots = lotsAt(stock, at);
  const [open, setOpen] = useState(false);
  const [printing, setPrinting] = useState<readonly PrintedLabel[] | null>(null);
  if (lots.length === 0) return <EmptyState look="panel" line={copy.noLots} />;
  const close = () => {
    setOpen(false);
  };
  return (
    <>
      <FormActions>
        <Button
          icon={ACTION_ICONS.printer}
          variant="primary"
          size="small"
          onClick={() => {
            setOpen(true);
          }}
        >
          {copy.printLots}
        </Button>
      </FormActions>
      {open && (
        <FormDrawer title={copy.printLots} sub={name} onClose={close}>
          <LotForm
            lots={lots}
            name={name}
            onMade={(labels) => {
              close();
              setPrinting(labels);
            }}
            onCancel={close}
          />
        </FormDrawer>
      )}
      {printing !== null && (
        <LabelSheet
          labels={printing}
          onPrinted={() => {
            setPrinting(null);
          }}
        />
      )}
    </>
  );
}

/** One of the items or the places, by name. */
function LabelChoice(props: {
  label: string;
  value: string;
  options: readonly Choice[];
  onChange: (value: string) => void;
}) {
  return (
    <Field label={props.label} labelHidden className={styles.choice}>
      {(control) => (
        <Select
          {...control}
          width="choice"
          value={props.value}
          onChange={(event) => {
            props.onChange(event.target.value);
          }}
        >
          <ChoiceOptions choices={props.options} />
        </Select>
      )}
    </Field>
  );
}

/** The panel, opened on `focus` where given: a hair system's delivery opens its labels at the warehouse. */
export function Labels({ stock, focus }: { stock: Stock; focus: LabelsFor | null }) {
  const [code, setCode] = useState(focus?.code ?? stock.consumables.find((each) => !each.retired)?.code ?? "");
  const [place, setPlace] = useState(focus?.place ?? stock.places[0]?.id ?? "");
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (focus !== null) panel.current?.scrollIntoView({ block: "start" });
  }, [focus]);
  const consumable = stock.consumables.find((each) => each.code === code);
  const labelledEach = consumable !== undefined && (consumable.hair_system || consumable.tool);
  const at = { code, place };
  const access = useAccess();
  return (
    <Panel
      titleId="stock-labels"
      title={copy.title}
      ref={panel}
      actions={
        <>
          <LabelChoice
            label={copy.item}
            value={code}
            options={stock.consumables.map((each) => [each.code, each.name] as const)}
            onChange={setCode}
          />
          <LabelChoice label={copy.place} value={place} options={placeChoices(stock)} onChange={setPlace} />
        </>
      }
    >
      {access.mayCall("GET /api/stock/units/{code}") && <LabelFound stock={stock} />}
      {labelledEach ? (
        <PieceLabels key={`${code}:${place}`} name={consumable.name} at={at} />
      ) : (
        <LotLabels key={`${code}:${place}`} stock={stock} name={consumable?.name ?? code} at={at} />
      )}
    </Panel>
  );
}
