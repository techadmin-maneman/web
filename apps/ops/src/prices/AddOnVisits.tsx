// An add-on's "Different for" (docs/decisions/0431-add-ons.md): the services whose price or length for it are their own,
// each on one row as it reads to a client booking it, and a service added to them from the panel's head. A service's
// own price is the price book's `add_on:<code>:<kind>` under its tier, dated as every price is (./PriceRow.tsx).

import { AddForm } from "@maneman/ui/AddForm";
import { EditableRow } from "@maneman/ui/EditableRow";
import { Field, NumberInput, Select, type FieldControl } from "@maneman/ui/Field";
import form from "@maneman/ui/forms.module.css";
import { classes } from "@maneman/ui/classes";
import { addDays } from "@maneman/web-kit/dates";
import { rupeesTyped } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import { addOnItem, takesAddOns, type AddOnVisit } from "@rules/policy/add-ons.ts";
import { usualGst } from "@rules/policy/usual-gst.ts";
import type { PutBack } from "@maneman/ui/one-undo";
import { useRef, useState } from "react";
import type { OpsService, Price, ServiceCatalogue } from "../api.ts";
import { EDITING } from "../content/common.ts";
import { packagesCopy } from "../content/packages.ts";
import { settings } from "../content/settings.ts";
import { errors, openStep, saveBoth, type Both } from "./own-figures.ts";
import { priceBack, PriceBoxes, PricesToCome, priceText, type Box, type KeptPrice } from "./PriceRow.tsx";
import { pricesApi } from "./prices-api.ts";
import styles from "./add-on-panels.module.css";

const copy = settings.services.addOns;

export type AddOn = ServiceCatalogue["add_ons"][number];
type OwnFigures = AddOn["visits"][number];
type AddOnService = OpsService & { readonly kind: AddOnVisit };

/** A service an add-on goes with, and its own figures for it where it has any. */
export interface Visit {
  readonly service: AddOnService;
  readonly own: OwnFigures | undefined;
}

/** An add-on's usual price and minutes, from which a service's own differ. */
export interface Usual {
  readonly price: Price | undefined;
  readonly minutes: number | null;
  readonly today: string;
}

export const inForce = (prices: readonly Price[]): Price | undefined => prices.find((price) => price.in_force);

const nameOf = (service: AddOnService): string => copy.visitName(copy.kinds[service.kind], service.name);

const keyOf = (service: { readonly kind: string; readonly tier: string }) => `${service.kind}/${service.tier}`;

/** The services still offered that the add-on goes with, each with its own figures for it. */
function visitsOf(addOn: AddOn, catalogue: ServiceCatalogue): Visit[] {
  return catalogue.services
    .filter((service): service is AddOnService => service.offered && takesAddOns(service.kind))
    .filter((service) => addOn.goes_with.includes(service.kind))
    .map((service) => ({ service, own: addOn.visits.find((each) => keyOf(each) === keyOf(service)) }));
}

/** The services whose price or minutes for the add-on are their own. */
export const differingVisits = (addOn: AddOn, catalogue: ServiceCatalogue): Visit[] =>
  visitsOf(addOn, catalogue).filter((visit) => visit.own !== undefined);

/** The services that take the add-on's usual figures, any of which may be given its own. */
export const visitChoices = (addOn: AddOn, catalogue: ServiceCatalogue): Visit[] =>
  visitsOf(addOn, catalogue).filter((visit) => visit.own === undefined);

/** A count of minutes in its box, the row's control given its ids. */
export function MinutesBox(props: {
  readonly control: { readonly id: string };
  readonly value: string;
  readonly onType: (typed: string) => void;
}) {
  return (
    <NumberInput
      {...props.control}
      width="area"
      inputMode="numeric"
      value={props.value}
      onChange={(event) => {
        props.onType(event.target.value);
      }}
    />
  );
}

/** A whole figure in a box named over it, as the API refuses it by `box`. */
function FigureBox(props: {
  readonly label: string;
  readonly box: string;
  readonly width: "amount" | "figure";
  readonly value: string;
  readonly onType: (typed: string) => void;
  /** A row's refusal, where it was of this box. */
  readonly refused?: Omit<FieldControl, "id"> | undefined;
}) {
  return (
    <Field label={props.label} className={form.field} box={props.box}>
      {(own) => (
        <NumberInput
          {...own}
          {...props.refused}
          width={props.width}
          inputMode="numeric"
          value={props.value}
          onChange={(event) => {
            props.onType(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

const withoutId = ({ id: _id, ...refusal }: FieldControl) => refusal;

/** Both as the box opened with them, sent together: null where neither was changed, or the price cannot be put back. */
function bothBack(
  { addOn, visit, usual }: OwnVisitProps,
  kept: KeptPrice | null,
  saved: Both,
  was: Both,
): PutBack | null {
  const { kind, tier } = visit.service;
  const price = kept && priceBack(kept, usual.today);
  const isLength = saved.minutes !== was.minutes;
  if (price === null && (kept !== null || !isLength)) return null;
  return async () => {
    const [why, answer] = await Promise.all([
      price?.(),
      isLength ? pricesApi.setAddOnVisitMinutes(addOn.code, kind, tier, was.own) : undefined,
    ]);
    return why ?? (answer === undefined || answer.ok ? null : errorText(errors, answer));
  };
}

interface OwnVisitProps {
  readonly addOn: AddOn;
  readonly visit: Visit;
  readonly usual: Usual;
  readonly mayChange: boolean;
  readonly refresh: () => Promise<void>;
}

/** One service's own figures for the add-on: its price and length on one row, as it reads to a client booking it. */
export function OwnVisit(props: OwnVisitProps) {
  const { addOn, usual } = props;
  const { service } = props.visit;
  const ownPrices = props.visit.own?.prices ?? [];
  const price = inForce(ownPrices) ?? usual.price;
  const minutes = props.visit.own?.minutes ?? usual.minutes;
  const item = addOnItem(addOn.code, service.kind);
  const startFrom = ownPrices.find((each) => each.valid_from > usual.today) ?? price;
  // A first price of its own may start today; one after another waits for tomorrow, as the API asks.
  const firstDay = ownPrices.some((each) => each.valid_from <= usual.today) ? addDays(usual.today, 1) : usual.today;
  const [wrong, setWrong] = useState<Box | "minutes">("amount");
  const kept = useRef<KeptPrice | null>(null);
  const opened: Both = {
    rupees: startFrom === undefined ? "" : rupeesTyped(startFrom.amount),
    gst: String(startFrom?.gst_percent ?? usualGst(item)),
    from: firstDay,
    minutes: minutes === null ? "" : String(minutes),
    own: props.visit.own?.minutes ?? null,
  };
  const begun = () => openStep({ was: opened, prices: ownPrices, price });
  const step = useRef(begun());
  const shown = copy.both(
    price === undefined ? settings.services.unpriced : priceText(price),
    minutes === null ? copy.notSet : settings.services.minutes(minutes),
  );
  return (
    <div>
      <EditableRow<Both>
        label={nameOf(service)}
        words={EDITING}
        mayChange={props.mayChange}
        value={shown}
        start={() => {
          step.current = begun();
          return opened;
        }}
        save={async (typed) => {
          kept.current = null;
          const answer = await saveBoth(addOn.code, service, typed, step.current);
          await props.refresh();
          if (answer.refused === null) {
            kept.current = answer.kept;
            return null;
          }
          setWrong(answer.refused.box);
          return answer.refused.words;
        }}
        isNew={startFrom === undefined || startFrom !== price}
        undo={(saved, was) => bothBack(props, kept.current, saved, was)}
      >
        {(control, typed, type) => (
          <>
            <PriceBoxes
              control={control}
              wrong={wrong === "minutes" ? null : wrong}
              typed={typed}
              type={(next) => {
                type({ ...typed, ...next });
              }}
              firstDay={firstDay}
            />
            <FigureBox
              label={copy.minutes}
              box="minutes"
              refused={wrong === "minutes" ? withoutId(control) : undefined}
              width="figure"
              value={typed.minutes}
              onType={(next) => {
                type({ ...typed, minutes: next });
              }}
            />
          </>
        )}
      </EditableRow>
      {props.mayChange && (
        <PricesToCome prices={ownPrices} today={usual.today} item={item} tier={service.tier} onSaved={props.refresh} />
      )}
    </div>
  );
}

/** A service given its own figures for the add-on: chosen from those that take its usual ones, in a drawer. */
export function AddVisit(props: {
  readonly addOn: AddOn;
  readonly choices: readonly Visit[];
  readonly usual: Usual;
  readonly onAdded: () => Promise<void>;
  readonly onCancel: () => void;
}) {
  const { addOn, usual } = props;
  const [typed, setTyped] = useState({
    visit: "",
    rupees: usual.price === undefined ? "" : rupeesTyped(usual.price.amount),
    minutes: usual.minutes === null ? "" : String(usual.minutes),
  });
  const chosen = props.choices.find((visit) => keyOf(visit.service) === typed.visit)?.service;
  return (
    <AddForm
      title={copy.addVisit}
      words={{ add: copy.addVisit }}
      errors={errors}
      boxes={["visit", "amount", "gst_percent", "valid_from", "minutes"]}
      missing={chosen === undefined ? "visit" : null}
      send={async () => {
        if (chosen === undefined) return { ok: false as const, code: "invalid_request", fields: ["visit"] };
        const gst = usual.price?.gst_percent ?? usualGst(addOnItem(addOn.code, chosen.kind));
        const { refused } = await saveBoth(
          addOn.code,
          chosen,
          { rupees: typed.rupees, gst: String(gst), from: usual.today, minutes: typed.minutes },
          openStep({ was: null, prices: [], price: undefined }),
        );
        return refused === null
          ? { ok: true as const, body: null }
          : { ok: false as const, code: "invalid_request", fields: [refused.box] };
      }}
      onAdded={props.onAdded}
      onCancel={props.onCancel}
    >
      <div className={form.fields}>
        <Field label={copy.visit} className={form.field} box="visit">
          {(own) => (
            <Select
              {...own}
              value={typed.visit}
              onChange={(event) => {
                setTyped({ ...typed, visit: event.target.value });
              }}
            >
              <option value="">{copy.choose}</option>
              {props.choices.map(({ service }) => (
                <option key={keyOf(service)} value={keyOf(service)}>
                  {nameOf(service)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <div className={classes(form.fields, styles.pairs)}>
        <FigureBox
          label={packagesCopy.price.amount}
          box="amount"
          width="amount"
          value={typed.rupees}
          onType={(rupees) => {
            setTyped({ ...typed, rupees });
          }}
        />
        <FigureBox
          label={copy.minutes}
          box="minutes"
          width="figure"
          value={typed.minutes}
          onType={(minutes) => {
            setTyped({ ...typed, minutes });
          }}
        />
      </div>
    </AddForm>
  );
}
