// Stock · Places (docs/decisions/0155-the-stock-place-tree.md): where stock is kept, a tree under the warehouse, for
// national managers. A hub is added for a zone and a stockroom for a city. A place's row opens its record, where its
// name and the place above change where they read (ADR 0212), and it closes once empty with nothing open under it, with
// Undo. A technician's kit comes with them and is only moved. The closed ones are folded apart beneath.

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { Field, Select, TextInput } from "@maneman/ui/Field";
import { Panel } from "@maneman/ui/Panel";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { api, type Stock, type StockPlaceChange } from "../api.ts";
import { AddForm } from "@maneman/ui/AddForm";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { Drawer } from "@maneman/ui/Drawer";
import { Fact } from "@maneman/ui/DescriptionList";
import { ValueRow } from "@maneman/ui/ValueRow";
import { RefusedPress } from "@maneman/ui/Refusal";
import { stockPlaces as copy } from "../content/stock-places.ts";
import { TakeOff } from "../lib/take-off.tsx";
import form from "@maneman/ui/forms.module.css";
import { keptIn, type Place } from "./kept-stock.ts";
import { areaOf, focusRow, PlaceRows } from "./PlaceList.tsx";
import { placeName } from "./StockForm.tsx";
import styles from "./places-panel.module.css";
import { stockApi } from "./stock-api.ts";

type Kind = Place["kind"];

/** How far down the tree each kind sits: a place hangs only from an open one above it. */
const DEPTH: Readonly<Record<Kind, number>> = { warehouse: 0, hub: 1, stockroom: 2, kit: 3 };

/** The places in tree order, each followed by those under it; any whose place above is not listed goes last. */
function treeOf(places: readonly Place[]): { place: Place; depth: number }[] {
  const rows: { place: Place; depth: number }[] = [];
  const visit = (parent: string | null, depth: number) => {
    for (const place of places.filter((each) => each.parent_id === parent)) {
      rows.push({ place, depth });
      visit(place.id, depth + 1);
    }
  };
  visit(null, 0);
  const listed = new Set(rows.map((row) => row.place.id));
  return [...rows, ...places.filter((place) => !listed.has(place.id)).map((place) => ({ place, depth: 0 }))];
}

/** The open places a place of `kind` may hang from, by name. */
const parentsFor = (stock: Stock, kind: Kind, except?: string) =>
  stock.places
    .filter((place) => place.active && DEPTH[place.kind] < DEPTH[kind] && place.id !== except)
    .map((place) => [place.id, placeName(stock, place.id)] as const);

function PlaceChoice(props: {
  label: string;
  box: string;
  value: string;
  options: readonly (readonly [string, string])[];
  onChange: (value: string) => void;
}) {
  return (
    <Field label={props.label} className={form.field} box={props.box}>
      {(control) => (
        <Select
          {...control}
          width="choice"
          value={props.value}
          onChange={(event) => {
            props.onChange(event.target.value);
          }}
        >
          {props.options.map(([value, words]) => (
            <option key={value} value={value}>
              {words}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

function AddPlace({
  stock,
  onAdded,
  onCancel,
}: {
  stock: Stock;
  onAdded: (stock: Stock) => void;
  onCancel: () => void;
}) {
  const [kind, setKind] = useState<"hub" | "stockroom">("stockroom");
  const [name, setName] = useState("");
  const [under, setUnder] = useState("");
  const [area, setArea] = useState("");
  const parents = parentsFor(stock, kind);
  const areas = kind === "hub" ? stock.zones : stock.cities;
  const parentId = parents.some(([id]) => id === under) ? under : (parents[0]?.[0] ?? "");
  const where = areas.includes(area) ? area : (areas[0] ?? "");
  return (
    <AddForm
      title={copy.add.title}
      words={copy.add}
      errors={copy.errors}
      boxes={["name", "parent_id", "zone", "city"]}
      send={() =>
        stockApi.addStockPlace(
          kind === "hub"
            ? { kind, name: name.trim(), parent_id: parentId, zone: where }
            : { kind, name: name.trim(), parent_id: parentId, city: where },
        )
      }
      onAdded={onAdded}
      onCancel={onCancel}
    >
      <div className={form.fields}>
        <PlaceChoice
          label={copy.add.kind}
          box="kind"
          value={kind}
          options={[
            ["stockroom", copy.kinds.stockroom],
            ["hub", copy.kinds.hub],
          ]}
          onChange={(value) => {
            setKind(value === "hub" ? "hub" : "stockroom");
          }}
        />
        <Field label={copy.add.name} className={form.field} box="name">
          {(control) => (
            <TextInput
              {...control}
              maxLength={60}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          )}
        </Field>
        <PlaceChoice label={copy.add.under} box="parent_id" value={parentId} options={parents} onChange={setUnder} />
        <PlaceChoice
          label={kind === "hub" ? copy.add.zone : copy.add.city}
          box={kind === "hub" ? "zone" : "city"}
          value={where}
          options={areas.map((each) => [each, each] as const)}
          onChange={setArea}
        />
      </div>
    </AddForm>
  );
}

/** Closes a place; a refusal names one field, the last: what is to arrive there, or else that it is not empty. */
async function close(id: string) {
  const answer = await stockApi.changeStockPlace(id, { active: false });
  return answer.ok ? answer : { ...answer, fields: answer.fields.slice(-1) };
}

/** Closing a hub or a stockroom, or opening one again, on one press. */
function PlaceFoot(props: { place: Place; name: string; onChanged: (stock: Stock) => void }) {
  const { place } = props;
  const [busy, once] = useOneAtATime();
  const [refused, setRefused] = useState<string | null>(null);
  if (place.kind !== "hub" && place.kind !== "stockroom") return null;
  const reopen = () =>
    once(async () => {
      setRefused(null);
      const answer = await stockApi.changeStockPlace(place.id, { active: true });
      if (!answer.ok) {
        setRefused(errorText(copy.errors, answer));
        return;
      }
      props.onChanged(answer.body);
      say({ words: SAID.saved });
    });
  return (
    <div className={form.recordFoot}>
      {place.active ? (
        <TakeOff
          {...{ icon: VERBS.retire, label: copy.closing.label(props.name) }}
          errors={{ ...copy.errors, awaited: copy.closing.awaited, in_transit: copy.closing.in_transit }}
          removal={{
            ...{ name: props.name, says: copy.closed, send: () => close(place.id) },
            took: ({ undo }) => undo,
            putBack: (active) => stockApi.changeStockPlace(place.id, { active }),
            read: api.stock,
            isOn: (now) => now.places.some((each) => each.id === place.id && each.active),
            shows: props.onChanged,
          }}
        >
          {copy.closing.open}
        </TakeOff>
      ) : (
        <Button icon={VERBS.restore} variant="secondary" size="small" busy={busy} onClick={() => void reopen()}>
          {copy.change.open}
        </Button>
      )}
      <RefusedPress row={props.name} said={refused} again={() => void reopen()} />
    </div>
  );
}

/**
 * Where a supplier delivers to this place, as a purchase order prints it, a line at a time: a hub's or stockroom's
 * changed here, the warehouse's read from the letterhead, where it is changed. A kit has none.
 */
function DeliveryAddress(props: { place: Place; save: (change: StockPlaceChange) => Promise<string | null> }) {
  const { place } = props;
  const shown = <span className={styles.address}>{place.delivery_address ?? copy.change.notSet}</span>;
  if (place.kind === "kit") return null;
  if (place.kind === "warehouse") return <Fact term={copy.change.deliveryAddress} details={shown} />;
  return (
    <ValueRow
      kind="lines"
      label={copy.change.deliveryAddress}
      value={place.delivery_address ?? ""}
      shown={shown}
      maxLength={400}
      mayChange
      save={async (typed) => {
        const address = typed.trim() === "" ? null : typed.trim();
        const refused = await props.save({ delivery_address: address });
        return address === null && refused === copy.errors.delivery_address ? copy.change.awaited : refused;
      }}
    />
  );
}

/** A place's record: its name and the place above it, each changed where it reads, and what kind it is and where. */
function PlaceRecord(props: { stock: Stock; place: Place; onChanged: (stock: Stock) => void }) {
  const { stock, place } = props;
  const save = async (change: StockPlaceChange) => {
    const answer = await stockApi.changeStockPlace(place.id, change);
    if (!answer.ok) return errorText(copy.errors, answer);
    props.onChanged(answer.body);
    return null;
  };
  return (
    <>
      <div className={form.record}>
        {place.kind !== "kit" && (
          <ValueRow
            kind="words"
            label={copy.change.name}
            value={place.name}
            maxLength={60}
            mayChange
            save={(typed) => save({ name: typed.trim() })}
          />
        )}
        {place.kind !== "warehouse" && (
          <ValueRow
            kind="choice"
            label={copy.change.under}
            value={place.parent_id ?? ""}
            choices={parentsFor(stock, place.kind, place.id)}
            mayChange
            save={(parent) => save({ parent_id: parent })}
          />
        )}
        <Fact term={copy.columns[1] ?? ""} details={copy.kinds[place.kind]} />
        <Fact term={copy.columns[2] ?? ""} details={areaOf(place) ?? ""} />
        <DeliveryAddress place={place} save={save} />
      </div>
      <PlaceFoot place={place} name={placeName(stock, place.id)} onChanged={props.onChanged} />
    </>
  );
}

export function PlacesPanel({ stock, onChanged }: { stock: Stock; onChanged: (stock: Stock) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const place = stock.places.find((each) => each.id === open);
  const keptBy = Map.groupBy(keptIn(stock), (each) => each.place.id);
  const rows = treeOf(stock.places).map((row) => ({ ...row, kept: keptBy.get(row.place.id) ?? [] }));
  const closed = rows.filter((row) => !row.place.active).map((row) => ({ ...row, depth: 0 }));
  return (
    <>
      <Panel
        titleId="stock-places"
        title={copy.title}
        actions={
          <DrawerButton size="small" icon={VERBS.add} label={copy.add.title}>
            {(close) => (
              <AddPlace
                stock={stock}
                onAdded={(next) => {
                  onChanged(next);
                  close();
                  say({ words: SAID.added });
                }}
                onCancel={close}
              />
            )}
          </DrawerButton>
        }
      >
        <PlaceRows
          stock={stock}
          rows={rows.filter((row) => row.place.active)}
          onOpen={setOpen}
          label={copy.title}
          labelledBy="stock-places"
        />
      </Panel>
      {closed.length > 0 && (
        <Panel folded titleId="stock-places-closed" title={copy.closed} count={closed.length}>
          <PlaceRows
            stock={stock}
            rows={closed}
            onOpen={setOpen}
            label={copy.closed}
            labelledBy="stock-places-closed"
          />
        </Panel>
      )}
      {place !== undefined && (
        <Drawer
          title={placeName(stock, place.id)}
          onClose={() => {
            setOpen(null);
            requestAnimationFrame(() => {
              focusRow(place.id);
            });
          }}
        >
          <PlaceRecord
            {...{ stock, place }}
            onChanged={(next) => {
              // One closed leaves the list, and its record with it, which an Undo does not open again.
              if (!next.places.some((each) => each.id === place.id)) setOpen(null);
              onChanged(next);
            }}
          />
        </Drawer>
      )}
    </>
  );
}
