// Recording a movement of stock (docs/decisions/0087-consumables-and-stock.md): a delivery, a transfer, a count or a
// loss, checked first with what each place holds beside what it will (ADR 0071). A hair system's pieces are named by
// their scanned labels (docs/decisions/0162-scanning-labels.md); a top-up to a kit counts once the technician scans it
// in (docs/decisions/0164-the-kit-screen.md).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Toast } from "@maneman/ui/Toast";
import { type Choice } from "@maneman/ui/Field";
import { pluralOf, type Sku } from "@maneman/web-kit/figures";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { Checkbox, ChoiceGroup, Fieldset, Radio } from "@maneman/ui/Field";
import { Button } from "@maneman/ui/Button";
import { useState } from "react";
import { type Stock } from "../api.ts";
import { stock as copy } from "../content/stock.ts";
import { CheckPanel } from "@maneman/ui/CheckPanel";
import form from "@maneman/ui/forms.module.css";
import { notWhole } from "../lib/whole.ts";
import { LotFields } from "./LotFields.tsx";
import { PieceScans } from "./PieceScans.tsx";
import { holdingOf, skuOf } from "./holdings.ts";
import { FormRefusal } from "@maneman/ui/Refusal";
import { FormActions } from "@maneman/ui/FormActions";
import { NoteBox, Quantity, StockChoice, stockBoxes, type Refused } from "./StockBoxes.tsx";
import { EMPTY, startOfLot, type Draft, type Kind, type LotAt } from "./movement-draft.ts";
import { stockApi } from "./stock-api.ts";

type Step = { readonly step: "editing" | "checking" | "saving" | "recorded" } | ({ readonly step: "failed" } & Failure);

const WHOLE = /^\d{1,6}$/;

/**
 * The places a list offers, each by its name alone: a kit whose technician left, or a place closed, under its own
 * heading, after those in use.
 */
export const placeChoices = (stock: Stock): Choice[] =>
  stock.places.map((place) =>
    place.active ? [place.id, named(stock, place)] : [place.id, named(stock, place), copy.noLongerInUse],
  );

type Place = Stock["places"][number];

/** Whether the caller may record a movement at a place: one they see, but whose city their role does not act in, not. */
export const mayRecordAt = (stock: Stock, place: string) =>
  stock.recordable_places === null || stock.recordable_places.includes(place);

/** The places in use the caller may record a movement at. */
export const recordablePlaces = (stock: Stock): Place[] =>
  stock.places.filter((place) => place.active && mayRecordAt(stock, place.id));

/** The places a movement may name: those the caller may record at, by name, as `placeChoices` gives them. */
const recordableChoices = (stock: Stock): Choice[] => placeChoices(stock).filter(([id]) => mayRecordAt(stock, id));

/** Whether a transfer has two places to name, one to send from and another to send to. */
export const mayTransfer = (stock: Stock) => recordableChoices(stock).length > 1;

/** A place's name, with its city where another place has the same name: two technicians can share one. */
export function named(stock: Stock, place: Place): string {
  const same = [...stock.places, ...stock.other_places].filter((each) => each.name === place.name);
  return same.length > 1 && place.city !== null ? copy.inCity(place.name, place.city) : place.name;
}

/** A place by name: a kit by its technician's, marked once they left, and a hub or a stockroom marked once closed. */
export function placeName(stock: Stock, id: string): string {
  const place = [...stock.places, ...stock.other_places].find((each) => each.id === id);
  if (place === undefined) return id;
  if (place.active) return named(stock, place);
  return place.kind === "kit" ? copy.left(named(stock, place)) : copy.closed(named(stock, place));
}

/** The warehouse a delivery goes into, which is "central" in the ledger. */
const warehouseOf = (stock: Stock) => stock.places.find((each) => each.kind === "warehouse")?.id ?? "central";

/** What the movement moved, or the count found, in the item's unit: whole SKUs, and what was loose. */
const amountIn = (draft: Draft, item: Sku): number =>
  Number(draft.kind === "count" ? draft.counted : draft.quantity) * item.sku_size + Number(draft.loose);

/** What each place the movement touches holds now, beside what it will hold, and any that would go below nothing. */
function effectOf(stock: Stock, draft: Draft): { lines: string[]; warnings: string[] } {
  const item = skuOf(stock, draft.code);
  const held = (place: string) => holdingOf(stock, draft.code, place)?.quantity ?? 0;
  const said = (quantity: number) => copy.held(quantity, item);
  const moved = amountIn(draft, item);
  const changes: [string, number][] = [];
  if (draft.kind === "delivery") changes.push([warehouseOf(stock), moved]);
  // A top-up waiting for the technician's scan leaves now and arrives only then.
  const waiting = toAKit(stock, draft) && draft.waitForScan;
  if (draft.kind === "transfer")
    changes.push([draft.from, -moved], ...(waiting ? [] : [[draft.to, moved] as [string, number]]));
  if (draft.kind === "write_off") changes.push([draft.place, -moved]);
  if (draft.kind === "count") {
    const place = draft.place;
    if (moved === held(place)) return { lines: [copy.confirm.same], warnings: [] };
    changes.push([place, moved - held(place)]);
  }
  return {
    lines: [
      ...changes.map(([place, by]) =>
        copy.confirm.line(placeName(stock, place), said(held(place)), said(held(place) + by)),
      ),
      ...(waiting ? [copy.confirm.onItsWay(placeName(stock, draft.to))] : []),
    ],
    warnings: changes
      .filter(([place, by]) => held(place) + by < 0)
      .map(([place]) => copy.confirm.below(placeName(stock, place))),
  };
}

function readyOf(draft: Draft, max: number, item: Sku): boolean {
  const typed = [draft.kind === "count" ? draft.counted : draft.quantity, draft.loose].filter((text) => text !== "");
  if (draft.code === "" || typed.length === 0 || !typed.every((text) => WHOLE.test(text.trim()))) return false;
  const amount = amountIn(draft, item);
  if (amount < (draft.kind === "count" ? 0 : 1) || amount > max) return false;
  if (draft.kind === "transfer") return draft.from !== draft.to;
  if (draft.kind === "write_off") return draft.note.trim() !== "";
  return true;
}

async function sent(stock: Stock, draft: Draft) {
  const code = draft.code;
  const amount = amountIn(draft, skuOf(stock, code));
  const note = draft.note.trim() === "" ? null : draft.note.trim();
  switch (draft.kind) {
    case "delivery":
      return stockApi.recordDelivery({
        consumable_code: code,
        quantity: amount,
        note,
        lot_code: draft.lotCode.trim() === "" ? null : draft.lotCode.trim(),
        expires_on: draft.expiresOn === "" ? null : draft.expiresOn,
      });
    case "transfer":
      return stockApi.recordTransfer({
        consumable_code: code,
        quantity: amount,
        from: draft.from,
        to: draft.to,
        ...(draft.lotId === "" ? {} : { lot_id: draft.lotId }),
        ...scannedOf(draft),
        ...(toAKit(stock, draft) ? { wait_for_scan: draft.waitForScan } : {}),
      });
    case "count":
      return stockApi.recordCount({
        consumable_code: code,
        place_id: draft.place,
        counted: amount,
        note,
        lot_code: draft.lotCode.trim() === "" ? null : draft.lotCode.trim(),
        expires_on: draft.expiresOn === "" ? null : draft.expiresOn,
      });
    case "write_off":
      return stockApi.recordWriteOff({
        consumable_code: code,
        place_id: draft.place,
        quantity: amount,
        note: draft.note.trim(),
        lot_id: draft.lotId === "" ? null : draft.lotId,
        ...scannedOf(draft),
      });
  }
}

/** Whether a transfer goes to a technician's kit. */
const toAKit = (stock: Stock, draft: Draft) =>
  draft.kind === "transfer" && stock.places.some((place) => place.id === draft.to && place.kind === "kit");

/** The pieces named, where any were scanned. */
const scannedOf = (draft: Draft) => (draft.units.length === 0 ? {} : { units: [...draft.units] });

/** Whether the movement names its pieces: a hair system's transfer or loss. */
const scans = (stock: Stock, draft: Draft) =>
  (draft.kind === "transfer" || draft.kind === "write_off") &&
  stock.consumables.some((each) => each.code === draft.code && each.hair_system);

/** Whether a top-up to a kit waits for the technician to scan it in, as it does unless ops hand it over in person. */
function WaitForScan({ stock, draft, onDraft }: { stock: Stock; draft: Draft; onDraft: (draft: Draft) => void }) {
  if (!toAKit(stock, draft)) return null;
  return (
    <Checkbox
      label={copy.record.waitForScan}
      checked={draft.waitForScan}
      onChange={(event) => {
        onDraft({ ...draft, waitForScan: event.target.checked });
      }}
    />
  );
}

/**
 * How many: what a count found, or what moves, in SKUs, and what is loose of one already open, which a delivery never
 * is; nothing to type where pieces were scanned, which count themselves.
 */
function HowMany(props: {
  draft: Draft;
  item: Sku;
  onEdit: (field: "counted" | "quantity" | "loose") => (text: string) => void;
  refused: Refused;
}) {
  const { draft, item, onEdit, refused } = props;
  if (draft.units.length > 0) return null;
  const field = draft.kind === "count" ? "counted" : "quantity";
  return (
    <>
      <Quantity
        label={copy.record.inUnit(copy.record[field], pluralOf(item.sku))}
        value={draft[field]}
        onChange={onEdit(field)}
        error={refused(field) ?? notWhole(draft[field])}
      />
      {item.sku_size > 1 && draft.kind !== "delivery" && (
        <Quantity
          label={copy.record.inUnit(copy.record.loose, pluralOf(item.unit))}
          value={draft.loose}
          onChange={onEdit("loose")}
          error={notWhole(draft.loose)}
        />
      )}
    </>
  );
}

/** What moved: the kind of movement, the item, and the places it moved between or was counted or lost at. */
function WhatMoved(props: {
  stock: Stock;
  draft: Draft;
  kinds: readonly Kind[];
  places: readonly Choice[];
  onEdit: (field: Exclude<keyof Draft, "units" | "waitForScan">) => (value: string) => void;
  refused: Refused;
}) {
  const { stock, draft, kinds, places, refused } = props;
  const edit = props.onEdit;
  return (
    <>
      <ChoiceGroup legend={copy.record.what} inline>
        {kinds.map((kind) => (
          <Radio
            key={kind}
            label={copy.record.kinds[kind]}
            name="stock-kind"
            value={kind}
            checked={draft.kind === kind}
            onChange={() => {
              edit("kind")(kind);
            }}
          />
        ))}
      </ChoiceGroup>
      <div className={form.fields}>
        <StockChoice
          label={copy.record.consumable}
          value={draft.code}
          options={stock.consumables.map((each) => [each.code, each.name] as const)}
          onChange={edit("code")}
          error={refused("consumable_code")}
        />
        {draft.kind === "transfer" && (
          <>
            <StockChoice
              label={copy.record.from}
              value={draft.from}
              options={places}
              onChange={edit("from")}
              error={refused("from")}
            />
            <StockChoice
              label={copy.record.to}
              value={draft.to}
              options={places}
              onChange={edit("to")}
              error={refused("to")}
            />
          </>
        )}
        {(draft.kind === "count" || draft.kind === "write_off") && (
          <StockChoice
            label={copy.record.place}
            value={draft.place}
            options={places}
            onChange={edit("place")}
            error={refused("place_id")}
          />
        )}
      </div>
    </>
  );
}

/** The boxes the form draws for this movement, whose refusals their Fields say. */
const drawnBoxes = (stock: Stock, draft: Draft) =>
  stockBoxes(draft.kind, draft.units.length > 0, (holdingOf(stock, draft.code, draft.place)?.lots.length ?? 0) > 0);

/** Another place than the lot's for it to go to. */
const elsewhereThan = (stock: Stock, { place }: LotAt): string =>
  recordableChoices(stock).find(([id]) => id !== place)?.[0] ?? place;

/** The form as it opens: the first item still offered, at the place named, else the warehouse first where the
 * caller's roles reach it, else their first place. */
function startOf(stock: Stock, kind: Kind, at: string | undefined): Draft {
  const [first = "", second] = recordableChoices(stock).map(([value]) => value);
  return {
    ...EMPTY,
    kind,
    code: stock.consumables.find((each) => !each.retired)?.code ?? "",
    from: at === first ? (second ?? first) : first,
    to: at ?? second ?? first,
    place: at ?? first,
  };
}

/** Every box of the movement, locked while it sends. */
function Boxes(props: {
  stock: Stock;
  draft: Draft;
  kinds: readonly Kind[];
  refused: Refused;
  locked: boolean;
  onEdit: (field: Exclude<keyof Draft, "units" | "waitForScan">) => (value: string) => void;
  onScan: (units: readonly string[]) => void;
  onDraft: (draft: Draft) => void;
}) {
  const { stock, draft, kinds, refused, onEdit: edit } = props;
  return (
    <Fieldset legend={copy.record.title} legendLook="hidden" disabled={props.locked}>
      <WhatMoved
        stock={stock}
        draft={draft}
        kinds={kinds}
        places={recordableChoices(stock)}
        onEdit={edit}
        refused={refused}
      />
      <LotFields stock={stock} draft={draft} onEdit={edit} refused={refused} />
      {scans(stock, draft) && <PieceScans units={draft.units} onUnits={props.onScan} />}
      <div className={form.fields}>
        <WaitForScan stock={stock} draft={draft} onDraft={props.onDraft} />
        <HowMany draft={draft} item={skuOf(stock, draft.code)} onEdit={edit} refused={refused} />
        {draft.kind !== "transfer" && (
          <NoteBox lost={draft.kind === "write_off"} note={draft.note} onNote={edit("note")} error={refused("note")} />
        )}
      </div>
    </Fieldset>
  );
}

/** Records a movement of one of `kinds`: those the caller may record, in KINDS' order. */
export function StockForm({
  stock,
  at,
  lot,
  kinds,
  onRecorded,
}: {
  stock: Stock;
  /** The place it starts at, a technician's kit: what a transfer brings it, what is counted or written off there. */
  at?: string | undefined;
  /** The lot it starts on, where a row's own action opens it. */
  lot?: LotAt | undefined;
  kinds: readonly [Kind, ...Kind[]];
  onRecorded: (stock: Stock, recorded: { readonly kind: Kind; readonly code: string }) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() =>
    lot === undefined ? startOf(stock, kinds[0], at) : startOfLot(stock, kinds[0], lot, elsewhereThan(stock, lot)),
  );
  const [step, setStep] = useState<Step>({ step: "editing" });
  const edit = (field: Exclude<keyof Draft, "units" | "waitForScan">) => (value: string) => {
    // Pieces scanned belong to one stock code and one kind of movement.
    const cleared = field === "code" || field === "kind" ? { units: [], quantity: "", loose: "" } : {};
    // A lot is one item's, at one place.
    const elsewhere = ["code", "kind", "from", "place"].includes(field) ? { lotId: "" } : {};
    setDraft({ ...draft, [field]: value, ...cleared, ...elsewhere });
    setStep({ step: "editing" });
  };
  const scan = (units: readonly string[]) => {
    setDraft({ ...draft, units, quantity: units.length === 0 ? "" : String(units.length) });
    setStep({ step: "editing" });
  };
  const item = skuOf(stock, draft.code);
  const checking = step.step === "checking" || step.step === "saving";
  const failure = step.step === "failed" ? step : null;
  const refused = (box: string) => boxError(copy.errors, failure, box);
  const effect = effectOf(stock, draft);

  const send = async () => {
    setStep({ step: "saving" });
    const answer = await sent(stock, draft);
    if (!answer.ok) {
      setStep({ step: "failed", code: answer.code, fields: answer.fields });
      return;
    }
    onRecorded(answer.body, { kind: draft.kind, code: draft.code });
    setDraft({ ...draft, ...EMPTY });
    setStep({ step: "recorded" });
  };

  return (
    <div>
      <Boxes
        {...{ stock, draft, kinds, refused, onEdit: edit, onScan: scan }}
        locked={step.step === "saving"}
        onDraft={setDraft}
      />
      {checking ? (
        <CheckPanel
          lines={effect.lines}
          warnings={effect.warnings}
          busy={step.step === "saving"}
          onSend={() => void send()}
          onBack={() => {
            setStep({ step: "editing" });
          }}
        />
      ) : (
        <FormActions>
          <Button
            icon={ACTION_ICONS.check}
            variant="primary"
            size="small"
            disabled={!readyOf(draft, stock.max_quantity, item)}
            onClick={() => {
              setStep({ step: "checking" });
            }}
          >
            {copy.record.check}
          </Button>
        </FormActions>
      )}
      {step.step === "recorded" && <Toast>{copy.recorded}</Toast>}
      <FormRefusal className={form.error} errors={copy.errors} failure={failure} boxes={drawnBoxes(stock, draft)} />
    </div>
  );
}
