// The prices a city sets apart from the book's: each from its day, before the national price there. One still to come
// may be withdrawn in its row, with Undo; the one in force and the spent ones stay, as an invoice may stand on them.

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { Toast } from "@maneman/ui/Toast";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { classes } from "@maneman/ui/classes";
import { ACTIONS, CellDetail, FIGURE, givesWay, RowHead, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { usePressed } from "@maneman/ui/usePressed";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { DatePicker } from "@maneman/ui/DatePicker";
import { Field, NumberInput, Select, TextInput } from "@maneman/ui/Field";
import { plainDay } from "@maneman/web-kit/plain-date";
import { paiseFromRupees, rupees } from "@maneman/web-kit/money";
import { usualGst } from "@rules/policy/usual-gst.ts";
import { useState } from "react";
import { AddForm } from "@maneman/ui/AddForm";
import { cities } from "../content/cities.ts";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { useTakeOff } from "../lib/take-off.tsx";
import form from "@maneman/ui/forms.module.css";
import styles from "./cities.module.css";
import type { Cities, CityPrice } from "./types.ts";
import { citiesApi } from "./cities-api.ts";

const copy = cities.prices;
type Item = keyof typeof copy.items;
/** A price's service as the list names it; an add-on's price, set through the API alone, by its item. */
const itemName = (item: CityPrice["item"]): string =>
  Object.hasOwn(copy.items, item) ? copy.items[item as Item] : item;
// A first fit and a replacement are priced by a hair system and its service visit, so a city prices those instead.
const ITEMS = (Object.keys(copy.items) as Item[]).filter((item) => item !== "first_fit" && item !== "replacement");

const serviceOf = (price: Pick<CityPrice, "item" | "tier">) => `${itemName(price.item)} · ${price.tier}`;
const keyOf = (price: Pick<CityPrice, "city" | "item" | "tier" | "valid_from">) =>
  `${price.city}/${price.item}/${price.tier}/${price.valid_from}`;

/** Each column sorts; a city and a service each narrow the list. */
const COLUMNS: readonly Column<CityPrice>[] = [
  { label: copy.columns.city, sort: (price) => price.city, choice: (price) => price.city, width: "short" },
  { label: copy.columns.service, sort: serviceOf, choice: (price) => itemName(price.item) },
  { label: copy.columns.price, sort: (price) => price.amount, figure: true, width: "amount" },
  { label: copy.columns.gst, sort: (price) => price.gst_percent, figure: true, width: "count", givesWay: "third" },
  { label: copy.columns.from, sort: (price) => price.valid_from, width: "short" },
];

/** The city prices listed: a first fit's or a replacement's own row, set before they were priced by parts, is read by nothing. */
const listed = (cities: Cities) => cities.prices.filter((price) => (ITEMS as readonly string[]).includes(price.item));

type Taking = Pick<ReturnType<typeof useTakeOff>, "busy" | "take">;

function PriceTable({ cities, taking, shows }: { cities: Cities; taking: Taking; shows: (now: Cities) => void }) {
  const mayWithdraw = useAccess().mayCall("POST /api/cities/{name}/prices/withdraw");
  const pressed = usePressed(taking.busy);
  const withdraw = ({ city, item, tier, valid_from }: CityPrice) => {
    taking.take({
      name: `${city} · ${serviceOf({ item, tier })}`,
      send: () => citiesApi.withdrawPrice(city, { item, tier, valid_from }),
      took: ({ undo }) => undo,
      putBack: (undo) => citiesApi.addPrice(city, undo),
      read: citiesApi.cities,
      isOn: (now) => now.prices.some((each) => keyOf(each) === keyOf({ city, item, tier, valid_from })),
      shows,
    });
  };
  const prices = listed(cities);
  const view = useTableView(prices, COLUMNS, { search: (price) => `${price.city} ${serviceOf(price)}` });
  if (prices.length === 0) return <EmptyState look="panel" line={copy.none} />;
  return (
    <>
      <Narrowing view={view} label={copy.find} />
      <TableScroll labelledBy="city-prices">
        <Table className={styles.prices}>
          <thead>
            <tr>
              <SortHeads view={view} />
              <th scope="col">
                <VisuallyHidden>{copy.columns.withdraw}</VisuallyHidden>
              </th>
            </tr>
          </thead>
          <tbody>
            {view.shown.map((price) => (
              <tr key={keyOf(price)}>
                <RowHead>{price.city}</RowHead>
                <td>{serviceOf(price)}</td>
                <td className={FIGURE}>
                  {rupees(price.amount)}
                  <CellDetail once="third" name={copy.columns.gst}>
                    {price.gst_percent}%
                  </CellDetail>
                </td>
                <td className={classes(FIGURE, givesWay("third"))}>{price.gst_percent}%</td>
                <td className={styles.day}>{price.in_force ? copy.inForce : plainDay(price.valid_from)}</td>
                <td className={ACTIONS}>
                  {mayWithdraw && price.valid_from > cities.today && (
                    <Button
                      variant="secondary"
                      tone="danger"
                      size="small"
                      inRow
                      words
                      className={styles.withdraw}
                      aria-label={copy.withdrawing.label(itemName(price.item), price.city)}
                      {...pressed(keyOf(price), () => {
                        withdraw(price);
                      })}
                    >
                      {copy.withdrawing.open}
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableScroll>
      <TableEnd view={view} />
    </>
  );
}

interface Draft {
  readonly city: string;
  readonly item: Item;
  readonly tier: string;
  readonly amount: string;
  readonly gst: string;
  readonly from: string;
}

function PriceBoxes({ cities, draft, edit }: { cities: Cities; draft: Draft; edit: (change: Partial<Draft>) => void }) {
  return (
    <div className={form.fields}>
      <Field label={copy.city} className={form.field}>
        {(control) => (
          <Select
            {...control}
            value={draft.city}
            onChange={(event) => {
              edit({ city: event.target.value });
            }}
          >
            {cities.cities.map((city) => (
              <option key={city.name} value={city.name}>
                {city.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={copy.item} className={form.field} box="item">
        {(control) => (
          <Select
            {...control}
            value={draft.item}
            onChange={(event) => {
              const item = event.target.value as Item;
              // A rate typed stays; the one the form gave the last choice, or none, gives way to this one's.
              const isTyped = !["", String(usualGst(draft.item))].includes(draft.gst.trim());
              edit({ item, ...(isTyped ? {} : { gst: String(usualGst(item)) }) });
            }}
          >
            {ITEMS.map((item) => (
              <option key={item} value={item}>
                {copy.items[item]}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <PriceFigures draft={draft} edit={edit} />
    </div>
  );
}

/** What the price is: its tier, its figures and its day. */
function PriceFigures({ draft, edit }: { draft: Draft; edit: (change: Partial<Draft>) => void }) {
  return (
    <>
      <Field label={copy.tier} className={form.field} box="tier">
        {(control) => (
          <TextInput
            {...control}
            width="figure"
            value={draft.tier}
            onChange={(event) => {
              edit({ tier: event.target.value });
            }}
          />
        )}
      </Field>
      <Field label={copy.amount} className={form.field} box="amount">
        {(control) => (
          <NumberInput
            {...control}
            width="amount"
            value={draft.amount}
            onChange={(event) => {
              edit({ amount: event.target.value });
            }}
          />
        )}
      </Field>
      <Field label={copy.gst} className={form.field} box="gst_percent">
        {(control) => (
          <NumberInput
            {...control}
            width="figure"
            value={draft.gst}
            onChange={(event) => {
              edit({ gst: event.target.value });
            }}
          />
        )}
      </Field>
      <Field label={copy.from} className={form.field} box="valid_from">
        {(control) => (
          <DatePicker
            ahead
            {...control}
            label={copy.from}
            value={draft.from}
            onDay={(day) => {
              edit({ from: day });
            }}
          />
        )}
      </Field>
    </>
  );
}

/** The boxes left with no figure: sent, each was a price of nothing, or one with no GST in it. */
const blankBoxes = (draft: Draft): string[] => [
  ...(draft.amount.trim() === "" ? ["amount"] : []),
  ...(draft.gst.trim() === "" ? ["gst_percent"] : []),
];

function PriceForm(props: { cities: Cities; onAdded: () => Promise<void>; onCancel: () => void }) {
  const [draft, setDraft] = useState<Draft>({
    city: props.cities.cities[0]?.name ?? "",
    item: "service",
    tier: "standard",
    amount: "",
    gst: String(usualGst("service")),
    from: "",
  });
  return (
    <AddForm
      title={copy.add}
      words={{ add: cities.form.add }}
      errors={copy.errors}
      boxes={["item", "tier", "amount", "gst_percent", "valid_from"]}
      send={() => {
        const blank = blankBoxes(draft);
        if (blank.length > 0) return Promise.resolve({ ok: false as const, code: "invalid_request", fields: blank });
        return citiesApi.addPrice(draft.city, {
          item: draft.item,
          tier: draft.tier.trim(),
          amount: paiseFromRupees(draft.amount),
          gst_percent: Number(draft.gst),
          valid_from: draft.from,
        });
      }}
      onAdded={props.onAdded}
      onCancel={props.onCancel}
    >
      <PriceBoxes
        cities={props.cities}
        draft={draft}
        edit={(change) => {
          setDraft({ ...draft, ...change });
        }}
      />
    </AddForm>
  );
}

export function CityPrices(props: {
  readonly cities: Cities;
  readonly reread: () => Promise<void>;
  readonly shows: (now: Cities) => void;
}) {
  const { cities, reread, shows } = props;
  const taking = useTakeOff(copy.errors);
  const mayAdd = useAccess().mayCall("POST /api/cities/{name}/prices");
  const [said, say] = useSaid();
  return (
    <Panel
      titleId="city-prices"
      title={copy.panel}
      count={listed(cities).length}
      actions={
        mayAdd && (
          <DrawerButton size="small" icon={VERBS.add} label={copy.add}>
            {(close) => (
              <PriceForm
                cities={cities}
                onAdded={async () => {
                  close();
                  say(copy.added);
                  await reread();
                }}
                onCancel={close}
              />
            )}
          </DrawerButton>
        )
      }
    >
      <PriceTable cities={cities} taking={taking} shows={shows} />
      {taking.refusal}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
    </Panel>
  );
}
