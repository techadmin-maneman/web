// A price on a line of its own, changed where it reads (@maneman/ui/EditableRow): the one in force, those to come beneath
// it. A new one opens on the price in force, so no change of rate slips through unseen (docs/decisions/0071), a first on
// what its kind carries (docs/decisions/0415-gst-by-what-is-sold.md); from tomorrow where one applies already, today for
// a first (src/policy/prices.ts).

import { RefusedPress } from "@maneman/ui/Refusal";
import { Button } from "@maneman/ui/Button";
import { DatePicker } from "@maneman/ui/DatePicker";
import { Field, NumberInput, type FieldControl } from "@maneman/ui/Field";
import { EditableRow } from "@maneman/ui/EditableRow";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { usePressed } from "@maneman/ui/usePressed";
import { InDrawer } from "@maneman/ui/Drawer";
import { classes } from "@maneman/ui/classes";
import type { PutBack } from "@maneman/ui/one-undo";
import { useContext, useRef, useState } from "react";
import { addDays } from "@maneman/web-kit/dates";
import { paiseFromRupees, rupees, rupeesTyped } from "@maneman/web-kit/money";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { plainDay } from "@maneman/web-kit/plain-date";
import type { Price, PriceChange } from "../api.ts";
import { EDITING } from "../content/common.ts";
import { packagesCopy } from "../content/packages.ts";
import { usualGst } from "@rules/policy/usual-gst.ts";
import { pricesApi } from "./index.ts";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import styles from "./price-row.module.css";

const copy = packagesCopy.price;
const errors = packagesCopy.errors;
const withdrawErrors = { ...errors, ...copy.notWithdrawn };
const undoErrors = { ...withdrawErrors, was_valid_from: copy.notWithdrawn.valid_from, not_found: copy.changed };

/** "Rs. 2,200", what the client pays, with the GST in it where it has some. */
export const priceText = (price: { readonly amount: number; readonly gst_percent: number }): string =>
  copy.gstOf(rupees(price.amount), price.gst_percent);

export interface Typed {
  readonly rupees: string;
  readonly gst: string;
  readonly from: string;
}

/** A price just kept, and that very day's price it wrote over: null for none, left out where the API did not say. */
export interface KeptPrice {
  readonly price: PriceChange;
  readonly replaced?: { readonly amount: number; readonly gst_percent: number } | null | undefined;
}

/**
 * How a price just kept is taken back: withdrawn, or the one it wrote over set again, each only while the day still holds
 * it. Null for one in force since today, which no route takes back, and for one that wrote over its own figure, sent
 * before with its answer lost: what stood before that is not known.
 */
export function priceBack({ price, replaced }: KeptPrice, today: string): PutBack | null {
  const { item, tier, valid_from, amount, gst_percent } = price;
  if (valid_from <= today || replaced === undefined) return null;
  if (replaced?.amount === amount && replaced.gst_percent === gst_percent) return null;
  const holds = { amount, gst_percent };
  return async () => {
    const answer =
      replaced === null
        ? await pricesApi.withdrawPrice({ item, tier, valid_from, holds })
        : await pricesApi.correctPrice({
            item,
            tier,
            valid_from,
            ...replaced,
            was_valid_from: valid_from,
            was_holds: holds,
          });
    return answer.ok ? null : errorText(undoErrors, answer);
  };
}

interface PriceRowProps {
  readonly label: string;
  readonly item: Price["item"];
  readonly tier: string;
  /** Every price it has had and is to have, newest first. */
  readonly prices: readonly Price[];
  readonly today: string;
  readonly mayChange: boolean;
  /** Reads the page again once a price is set or withdrawn. */
  readonly onSaved: () => Promise<void>;
  readonly unpriced: string;
}

export function PriceRow(props: PriceRowProps) {
  const followed = props.mayChange && props.prices.some((price) => price.valid_from > props.today);
  return (
    <>
      <PriceEditor {...props} className={followed ? styles.followed : undefined} />
      {props.mayChange && (
        <PricesToCome
          prices={props.prices}
          today={props.today}
          item={props.item}
          tier={props.tier}
          onSaved={props.onSaved}
        />
      )}
    </>
  );
}

/** The price in force, and, for a person who may only look, each still to come. */
function PriceEditor(props: PriceRowProps & { readonly className?: string | undefined }) {
  const { prices, today } = props;
  const inForce = prices.find((price) => price.in_force);
  const toCome = prices.filter((price) => price.valid_from > today).reverse();
  // A price on or before today may be quoted already, so a new one waits for tomorrow; a first may start today, as the
  // API asks (src/policy/prices.ts).
  const firstDay = prices.some((price) => price.valid_from <= today) ? addDays(today, 1) : today;
  const startFrom = toCome.at(-1) ?? inForce;

  const [wrong, setWrong] = useState<Box>("amount");
  const kept = useRef<KeptPrice | null>(null);
  const save = async (typed: Typed): Promise<string | null> => {
    kept.current = null;
    // An emptied box is no figure: sent, it was a price of nothing, or one with no GST in it.
    const blank = typed.rupees.trim() === "" ? "amount" : "gst_percent";
    if (typed.rupees.trim() === "" || typed.gst.trim() === "") {
      setWrong(blank);
      return errors[blank];
    }
    const price = {
      ...{ item: props.item, tier: props.tier, valid_from: typed.from },
      ...{ amount: paiseFromRupees(typed.rupees), gst_percent: Number(typed.gst) },
    };
    const answer = await pricesApi.setPrice(price);
    if (!answer.ok) {
      setWrong(BOXES.find((box) => answer.fields.includes(box)) ?? "amount");
      return errorText(errors, answer);
    }
    kept.current = { price, replaced: answer.body.replaced };
    await props.onSaved();
    return null;
  };

  return (
    <EditableRow<Typed>
      className={props.className}
      label={props.label}
      words={EDITING}
      mayChange={props.mayChange}
      value={
        <span className={styles.prices}>
          <span>{inForce === undefined ? props.unpriced : priceText(inForce)}</span>
          {!props.mayChange &&
            toCome.map((price) => (
              <span key={price.valid_from} className={styles.toCome}>
                {copy.upcoming(priceText(price), plainDay(price.valid_from))}
              </span>
            ))}
        </span>
      }
      now={inForce === undefined ? props.unpriced : priceText(inForce)}
      start={() => ({
        rupees: startFrom === undefined ? "" : rupeesTyped(startFrom.amount),
        gst: String(startFrom?.gst_percent ?? usualGst(props.item)),
        from: firstDay,
      })}
      save={save}
      isNew={inForce === undefined || toCome.length > 0}
      undo={() => kept.current && priceBack(kept.current, today)}
    >
      {(control, typed, type) => (
        <PriceBoxes control={control} wrong={wrong} typed={typed} type={type} firstDay={firstDay} />
      )}
    </EditableRow>
  );
}

/** The boxes a price is refused by, as the API names them. */
export const BOXES = ["amount", "gst_percent", "valid_from"] as const;
export type Box = (typeof BOXES)[number];

/**
 * A new price's three boxes, each named over it: the figure, which the row's own name labels, its GST and its day. What was
 * refused is said once, beneath them all, and `wrong` is the box it was of, until the next save: null where it was of a
 * box beside them.
 */
export function PriceBoxes(props: {
  readonly control: FieldControl;
  readonly wrong: Box | null;
  readonly typed: Typed;
  readonly type: (next: Typed) => void;
  readonly firstDay: string;
}) {
  const { control, wrong, typed, type } = props;
  const { id, ...refusal } = control;
  const said = (box: Box) => (box === wrong ? refusal : { "aria-describedby": undefined, "aria-invalid": undefined });
  return (
    <div className={classes(form.fields, styles.fields)}>
      <Field id={id} label={copy.amount}>
        {(amount) => (
          <NumberInput
            {...amount}
            {...said("amount")}
            type="text"
            aria-label={copy.amount}
            width="amount"
            inputMode="numeric"
            value={typed.rupees}
            onChange={(event) => {
              type({ ...typed, rupees: event.target.value });
            }}
          />
        )}
      </Field>
      <Field label={copy.gst}>
        {(gst) => (
          <NumberInput
            {...gst}
            {...said("gst_percent")}
            width="figure"
            inputMode="numeric"
            value={typed.gst}
            onChange={(event) => {
              type({ ...typed, gst: event.target.value });
            }}
          />
        )}
      </Field>
      <Field label={copy.from}>
        {(from) => (
          <DatePicker
            label={copy.from}
            {...from}
            {...said("valid_from")}
            min={props.firstDay}
            value={typed.from}
            onDay={(day) => {
              type({ ...typed, from: day });
            }}
          />
        )}
      </Field>
    </div>
  );
}

/** A price that can be withdrawn no more: gone already, or in force by now. */
const isGone = ({ code }: Failure): boolean => code === "not_found" || code === "invalid_request";

/**
 * Each price still to come, a way to withdraw it beside it, for a person who may change prices. One that can be
 * withdrawn no more says why, with the prices read again, so it may be said with none left to come.
 */
export function PricesToCome(props: {
  readonly prices: readonly Price[];
  readonly today: string;
  readonly item: Price["item"];
  readonly tier: string;
  readonly onSaved: () => Promise<void>;
}) {
  const [busy, once] = useOneAtATime();
  const pressed = usePressed(busy);
  const [refused, setRefused] = useState<{ readonly price: Price; readonly failure: Failure } | null>(null);
  // On a page the price reads at its row's end, as a setting does; those to come stand beneath it there.
  const onPage = !useContext(InDrawer);
  const toCome = props.prices.filter((price) => price.valid_from > props.today).reverse();
  if (toCome.length === 0 && refused === null) return null;
  const nameOf = (price: Price) => copy.upcoming(priceText(price), plainDay(price.valid_from));
  const withdraw = (price: Price) =>
    once(async () => {
      setRefused(null);
      const { item, tier } = props;
      const answer = await pricesApi.withdrawPrice({ item, tier, valid_from: price.valid_from });
      if (!answer.ok) setRefused({ price, failure: answer });
      if (answer.ok || isGone(answer)) await props.onSaved();
    });
  return (
    <>
      {toCome.length > 0 && (
        <ul className={classes(styles.list, onPage && styles.onPage)}>
          {toCome.map((price) => (
            <li key={price.valid_from} className={typeLook("body", styles.line)}>
              <span>{nameOf(price)}</span>
              <Button
                variant="secondary"
                size="small"
                words
                aria-label={copy.takeBack(plainDay(price.valid_from))}
                {...pressed(price.valid_from, () => withdraw(price))}
              >
                {copy.withdraw}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {refused !== null && (
        <RefusedPress
          row={nameOf(refused.price)}
          said={errorText(withdrawErrors, refused.failure)}
          again={isGone(refused.failure) ? undefined : () => void withdraw(refused.price)}
        />
      )}
    </>
  );
}
