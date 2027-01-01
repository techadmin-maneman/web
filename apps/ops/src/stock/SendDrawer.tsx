// The drawer that sends or orders what "To send" asks for (docs/decisions/0451-what-to-send-or-order.md), filled in: a
// group a parcel, its items each with how many. One refused stays with why, and what it asks now; the rest go.

import { VERBS } from "@maneman/brand/action-icons";
import { typeLook } from "@maneman/ui/type";
import { Button } from "@maneman/ui/Button";
import { classes } from "@maneman/ui/classes";
import { CancelButton } from "@maneman/ui/CancelButton";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Field, Fieldset, NumberInput } from "@maneman/ui/Field";
import { ActionBar } from "@maneman/ui/ActionBar";
import { Drawer } from "@maneman/ui/Drawer";
import form from "@maneman/ui/forms.module.css";
import { DrawerChanged } from "@maneman/ui/hold-open";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { PanelFailed } from "@maneman/ui/States";
import { CellDetail } from "@maneman/ui/Table";
import { dataChanged, useLoad } from "@maneman/ui/useLoad";
import { Refusal } from "@maneman/ui/Refusal";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { pluralOf, skusOf } from "@maneman/web-kit/figures";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { useCallback, useContext, useEffect, useId, useRef, useState, type RefObject } from "react";
import type { Stock } from "../api.ts";
import { stock as stockWords } from "../content/stock.ts";
import { stockLabels } from "../content/stock-labels.ts";
import { stockToSend } from "../content/stock-to-send.ts";
import { useAccess } from "../lib/access.ts";
import { useAsk } from "../lib/ask.ts";
import { goOnFrom } from "../lib/go-on-from.ts";
import { notWhole } from "../lib/whole.ts";
import { skuOf } from "./holdings.ts";
import {
  freeAt,
  goodAt,
  hasLabels,
  isPatch,
  isReady,
  labelsBy,
  lineOf,
  parcelsOf,
  PICKED,
  sourcesOf,
  unitsOf,
  withUnits,
} from "./send-lines.ts";
import type { Line, Pieces } from "./send-lines.ts";
import { LabelBox, PieceList } from "./PieceScans.tsx";
import { sendLines, type Ran } from "./send-run.ts";
import { StockChoice } from "./StockBoxes.tsx";
import { stockApi } from "./stock-api.ts";
import { mayRecordAt, recordablePlaces } from "./StockForm.tsx";
import { comesTooLate, type Move } from "./to-send.ts";
import { Day, itemName, leaves, reaches } from "./to-send-parts.tsx";
import styles from "./to-send.module.css";

const copy = stockToSend.drawer;

interface Drawn {
  readonly stock: Stock;
  readonly pieces: Pieces;
  /** The labels each line sends, by its key. */
  readonly labels: ReadonlyMap<string, readonly string[]>;
  readonly onLine: (line: Line) => void;
  /** Whether a press found a line with no figure, or nowhere to go. */
  readonly pressed: boolean;
  /** Takes a line off; none where it is the only one. */
  readonly onRemove: ((line: Line) => void) | null;
}

/** The city a line is for, where its parcel asks the same item for another too; null where nothing else reads the same. */
const cityApart = ({ move, key }: Line, parcel: readonly Line[]): string | null =>
  parcel.some((other) => other.key !== key && other.move.consumable_code === move.consumable_code)
    ? (move.need?.city ?? null)
    : null;

function kindOf(lines: readonly Line[]): "transfer" | "order" | "both" {
  const kinds = new Set(lines.map(({ move }) => move.kind));
  return kinds.size === 2 ? "both" : ([...kinds][0] ?? "transfer");
}

/** What the lines are asked by: one by its amount, several by how many. */
function askedOf(stock: Stock, lines: readonly Line[]): string {
  const [first] = lines;
  if (first === undefined || lines.length > 1) return copy.several[kindOf(lines)](lines.length);
  const { kind, consumable_code: code } = first.move;
  return stockToSend.asked(kind, stockToSend.amount(unitsOf(stock, first), skuOf(stock, code)));
}

/** Beneath a line's item: whom an order is for, or what is held there, of what visits need. */
function LineDetail({
  stock,
  line,
  city,
}: Pick<Drawn, "stock"> & { readonly line: Line; readonly city: string | null }) {
  const { move } = line;
  const { need, lead_days: lead, needed_on: day } = move;
  if (move.kind === "order") {
    return (
      <>
        <CellDetail>{copy.forPlace(reaches(move))}</CellDetail>
        {city !== null && need !== null && (
          <CellDetail>{stockToSend.has(need, city, skuOf(stock, move.consumable_code))}</CellDetail>
        )}
        {lead !== null && day !== null && comesTooLate(move, stock.today) && (
          <CellDetail>
            <span className={styles.late}>{copy.tooLate(lead, day)}</span>
          </CellDetail>
        )}
      </>
    );
  }
  const item = skuOf(stock, move.consumable_code);
  if (need !== null) {
    return <CellDetail>{stockToSend.has(need, need.of === "city" ? need.city : reaches(move), item)}</CellDetail>;
  }
  if (move.to === null) return null;
  return <CellDetail>{copy.holds(move.to.name, freeAt(stock, move.consumable_code, move.to.id), item)}</CellDetail>;
}

/** A hair patch's pieces, each taken off by its bin and another added by its label. */
function LinePieces({ line, labels, onLine }: Drawn & { readonly line: Line }) {
  const units = labels.get(line.key) ?? [];
  const drawn = {
    units,
    onUnits: (next: readonly string[]) => {
      onLine(withUnits(line, next, units));
    },
  };
  return (
    <>
      {units.length > 0 && <PieceList {...drawn} />}
      <div className={styles.labelBox}>
        <LabelBox {...drawn} />
      </div>
    </>
  );
}

function LineBox({ line, city, ...drawn }: Drawn & { readonly line: Line; readonly city: string | null }) {
  const { stock, pieces, pressed, onLine, onRemove } = drawn;
  const changed = useContext(DrawerChanged);
  const item = skuOf(stock, line.move.consumable_code);
  const name = itemName(stock, line.move.consumable_code);
  const named = city === null ? name : `${name}, ${city}`;
  const many = unitsOf(stock, line) / item.sku_size;
  return (
    <div className={classes(styles.line, onRemove !== null && styles.removable)}>
      <div>
        {name}
        {!line.over && !hasLabels(line, pieces) && <LineDetail stock={stock} line={line} city={city} />}
      </div>
      {!line.over && (
        <div className={typeLook("body", styles.skus)}>
          <Field
            label={copy.howMany(named, pluralOf(item.sku))}
            labelHidden
            error={notWhole(line.skus) ?? (pressed && many === 0 ? "" : null)}
          >
            {(control) => (
              <NumberInput
                {...control}
                width="figure"
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={line.skus}
                onChange={(event) => {
                  onLine({ ...line, ...PICKED, skus: event.target.value });
                }}
              />
            )}
          </Field>
          <span className={styles.sku}>{skusOf(many, item).replace(/^[\d,]+\s*/, "")}</span>
        </div>
      )}
      {onRemove !== null && (
        <Button
          icon={VERBS.delete}
          variant="secondary"
          size="small"
          className={styles.remove}
          aria-label={stockLabels.removeLabel(named)}
          onClick={() => {
            changed();
            onRemove(line);
          }}
        >
          {stockLabels.remove}
        </Button>
      )}
    </div>
  );
}

/** Where a transfer sent alone leaves, among the places that hold enough. */
function FromChoice({ stock, line, onLine }: Pick<Drawn, "stock" | "onLine"> & { readonly line: Line }) {
  const { move } = line;
  const places = sourcesOf(stock, line, (place) => mayRecordAt(stock, place));
  const held = (place: string) => stockToSend.amount(goodAt(stock, move, place), skuOf(stock, move.consumable_code));
  return (
    <StockChoice
      label={stockToSend.columns.from}
      value={move.from?.id ?? ""}
      options={places.map(({ id, name }) => [id, copy.source(name, held(id))])}
      onChange={(id) => {
        const from = places.find((place) => place.id === id);
        if (from !== undefined) onLine({ ...line, ...PICKED, move: { ...move, from: { id, name: from.name } } });
      }}
      error={null}
    />
  );
}

/** Where it goes, where its city has no stockroom, hub or technician to send it to. */
function ToChoice({
  stock,
  line,
  pressed,
  onLine,
}: Pick<Drawn, "stock" | "pressed" | "onLine"> & { readonly line: Line }) {
  const { move } = line;
  const places = recordablePlaces(stock).filter(({ id }) => id !== move.from?.id);
  return (
    <StockChoice
      label={stockToSend.columns.to}
      value={move.to?.id ?? ""}
      options={[["", copy.choose], ...places.map(({ id, name }) => [id, name] as const)]}
      onChange={(id) => {
        const to = places.find((place) => place.id === id);
        onLine({ ...line, move: { ...move, to: to === undefined ? null : { id, name: to.name } } });
      }}
      error={pressed && move.to === null ? "" : null}
    />
  );
}

function Parcel({ lines, alone, ...drawn }: Drawn & { readonly lines: readonly Line[]; readonly alone: boolean }) {
  const id = useId();
  const [first] = lines;
  if (first === undefined) return null;
  const { move } = first;
  const day = lines.flatMap((line) => line.move.needed_on ?? []).sort()[0] ?? null;
  return (
    <div role="group" aria-labelledby={id} className={styles.parcel}>
      <h3 id={id} className={typeLook("card", styles.parcelHead)}>
        <span>{move.kind === "order" || move.to === null ? leaves(move) : copy.ends(leaves(move), reaches(move))}</span>
        {day !== null && (
          <span className={typeLook("body", styles.parcelDay)}>
            <Day day={day} today={drawn.stock.today} />
          </span>
        )}
      </h3>
      {lines.map((line) => (
        <div key={line.key} className={lines.length > 1 ? styles.oneOf : undefined}>
          {line.refused !== null && (
            <InlineMessage tone="error" className={styles.refused}>
              {line.refused}
            </InlineMessage>
          )}
          {!line.over && (
            <div className={styles.choices}>
              {alone && move.kind === "transfer" && (
                <FromChoice stock={drawn.stock} onLine={drawn.onLine} line={line} />
              )}
              {line.choosesTo && (
                <ToChoice stock={drawn.stock} pressed={drawn.pressed} onLine={drawn.onLine} line={line} />
              )}
            </div>
          )}
          <LineBox {...drawn} line={line} city={cityApart(line, lines)} />
          {!line.over && hasLabels(line, drawn.pieces) && <LinePieces {...drawn} line={line} />}
        </div>
      ))}
    </div>
  );
}

const NO_PIECES: Pieces = new Map();

/** The labelled pieces at each of the places, by their IDs joined. */
async function piecesAt(places: string) {
  const ids = places === "" ? [] : places.split(" ");
  const answers = await Promise.all(ids.map((place_id) => stockApi.units({ place_id })));
  const pieces = new Map<string, Pieces extends ReadonlyMap<string, infer Items> ? Items : never>();
  for (const answer of answers) {
    if (!answer.ok) return answer;
    pieces.set(answer.body.place_id, answer.body.items);
  }
  return { ok: true as const, body: pieces };
}

/**
 * The pieces the lines' hair patches are chosen from, and how to read them again; by number, unlabelled, for one who may
 * not read them.
 */
function usePieces(stock: Stock, lines: readonly Line[]) {
  const reads = useAccess().mayCall("GET /api/stock/units");
  const patches = lines.filter(({ move, over }) => reads && !over && isPatch(stock, move.consumable_code));
  const places = [...new Set(patches.flatMap(({ move }) => move.from?.id ?? []))].sort().join(" ");
  const readPieces = useCallback(() => piecesAt(places), [places]);
  const [read, retry, setPieces] = useLoad<Pieces>(readPieces);
  return { read, retry, setPieces, readPieces };
}

/** Brings the first refusal in the form into view after each press: the button may be far from it. */
function useFirstRefusal(form: RefObject<HTMLElement | null>, presses: number) {
  useEffect(() => {
    if (presses > 0) form.current?.querySelector('[role="alert"]')?.scrollIntoView({ block: "center" });
  }, [form, presses]);
}

function SendQuestion(props: {
  readonly stock: Stock;
  readonly lines: readonly Line[];
  readonly onYes: () => Promise<void>;
  readonly onNo: () => void;
}) {
  const { stock, lines, onYes, onNo } = props;
  return (
    <ConfirmSheet
      act="stock.send"
      yes={copy.send[kindOf(lines)]}
      title={`${askedOf(stock, lines)}?`}
      onYes={async () => {
        await onYes();
        return null;
      }}
      onNo={onNo}
    />
  );
}

function SendForm(props: {
  readonly stock: Stock;
  readonly lines: readonly Line[];
  readonly onLines: (lines: readonly Line[]) => void;
  readonly onRan: (ran: Ran) => void;
  readonly onClose: () => void;
}) {
  const { stock, lines, onLines, onRan, onClose } = props;
  const [busy, once] = useOneAtATime();
  const { asking, ask, close } = useAsk();
  const [stopped, setStopped] = useState<Failure | null>(null);
  const { read, retry, setPieces, readPieces } = usePieces(stock, lines);
  const [presses, setPresses] = useState(0);
  const whole = useRef<HTMLDivElement>(null);
  const parcels = useRef<HTMLDivElement>(null);
  useFirstRefusal(whole, presses);
  const pieces = read.state === "loaded" ? read.value : NO_PIECES;
  const asks = lines.filter((line) => !line.over);
  const labels = labelsBy(stock, asks, pieces);
  const missing = useMissing({ lines: asks.every((line) => isReady(stock, line)) ? null : "" });
  const send = async () => {
    setStopped(null);
    const ran = await sendLines(stock, asks, pieces, readPieces);
    // What went before it was out of reach is not known for sure: the page reads for itself.
    if (ran.stopped !== null) dataChanged();
    if (ran.pieces !== null) setPieces(ran.pieces);
    setStopped(ran.stopped);
    close();
    onRan(ran);
    setPresses((before) => before + 1);
  };
  const remove = ({ key }: Line) => {
    onLines(lines.filter((line) => line.key !== key));
    // The button goes with its line: the keyboard goes on to those left.
    goOnFrom(() => parcels.current);
  };
  const kind = kindOf(asks.length === 0 ? lines : asks);
  return (
    <div ref={whole}>
      <Fieldset className={form.inDrawer} legend={copy.titles[kind]} legendLook="hidden" disabled={busy}>
        <div ref={parcels} tabIndex={-1}>
          {parcelsOf(lines).map((parcel) => (
            <Parcel
              key={parcel[0]?.key}
              stock={stock}
              pieces={pieces}
              labels={labels}
              pressed={missing.at("lines") !== null}
              lines={parcel}
              alone={lines.length === 1}
              onRemove={lines.length === 1 ? null : remove}
              onLine={(next) => {
                onLines(lines.map((line) => (line.key === next.key ? next : line)));
              }}
            />
          ))}
        </div>
      </Fieldset>
      {read.state === "failed" && <PanelFailed onRetry={retry} requestId={read.requestId} />}
      <div className={form.inDrawer}>
        {stopped !== null && <Refusal className={form.error} said={errorText(stockWords.errors, stopped)} />}
        <ActionBar cancel={<CancelButton onClick={onClose} />}>
          {asks.length > 0 && (
            <Button
              variant="primary"
              // Until the pieces it chooses from are read.
              disabled={read.state !== "loaded"}
              onClick={missing.press(ask)}
            >
              {copy.send[kind]}
            </Button>
          )}
        </ActionBar>
        {asking && <SendQuestion stock={stock} lines={asks} onYes={() => once(send)} onNo={close} />}
      </div>
    </div>
  );
}

/** `onRan`: what each press came to; it closes itself once nothing is left. */
export function SendDrawer(props: {
  readonly stock: Stock;
  readonly moves: readonly Move[];
  readonly listedAt: string;
  readonly onRan: (ran: Ran) => void;
  readonly onClose: () => void;
}) {
  const { stock, moves, listedAt, onRan, onClose } = props;
  const [lines, setLines] = useState<readonly Line[]>(() => moves.map((move) => lineOf(stock, move, listedAt)));
  return (
    <Drawer title={copy.titles[kindOf(lines)]} onClose={onClose}>
      <SendForm
        stock={stock}
        lines={lines}
        onLines={setLines}
        onRan={(ran) => {
          if (ran.left.length > 0) setLines(ran.left);
          onRan(ran);
        }}
        onClose={onClose}
      />
    </Drawer>
  );
}
