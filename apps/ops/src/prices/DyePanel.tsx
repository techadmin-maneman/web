// Settings · Services and fees: dye's price and length, and the visits where either differs
// (docs/decisions/0428-dye.md). Its prices are the price book's, dated as every price is (./PriceRow.tsx); its minutes
// change from now on. Until it has both a price and a length, no one is offered dye.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { AddForm } from "@maneman/ui/AddForm";
import { EditableRow } from "@maneman/ui/EditableRow";
import { Field, NumberInput, Select } from "@maneman/ui/Field";
import { Panel } from "@maneman/ui/Panel";
import { RowGroupTitle } from "@maneman/ui/RowGroupTitle";
import { SettingPairs } from "@maneman/ui/SettingsLayout";
import { TextButton } from "@maneman/ui/TextLink";
import { addDays } from "@maneman/web-kit/dates";
import { paiseFromRupees, rupeesTyped } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { takesDye, type DyeVisit } from "@rules/policy/dye.ts";
import { usualGst } from "@rules/policy/usual-gst.ts";
import type { OpsService, Price, ServiceCatalogue } from "../api.ts";
import { EDITING } from "../content/common.ts";
import { packagesCopy } from "../content/packages.ts";
import { settings } from "../content/settings.ts";
import { useAccess } from "../lib/access.ts";
import { BOXES, PriceBoxes, PriceRow, PricesToCome, priceText, type Box, type Typed } from "./PriceRow.tsx";
import { pricesApi } from "./prices-api.ts";
import styles from "./dye-panel.module.css";

const copy = settings.services.dye;
const errors = { ...settings.services.errors, ...packagesCopy.errors, ...copy.errors };

type DyeService = OpsService & { readonly kind: DyeVisit; readonly dye: NonNullable<OpsService["dye"]> };

const takesItsDye = (service: OpsService): service is DyeService => takesDye(service.kind) && service.dye !== null;

/** Where dye's price or minutes on this service are its own. */
const differs = (service: DyeService): boolean => service.dye.minutes !== null || service.dye.prices.length > 0;

const inForce = (prices: readonly Price[]): Price | undefined => prices.find((price) => price.in_force);

const nameOf = (service: DyeService): string => copy.visitName(copy.kinds[service.kind], service.name);

interface Usual {
  readonly price: Price | undefined;
  readonly minutes: number | null;
  readonly today: string;
}

/** Dye's usual minutes, which change from now on. */
function UsualLength(props: {
  readonly minutes: number | null;
  readonly mayChange: boolean;
  readonly onChanged: (catalogue: ServiceCatalogue) => void;
}) {
  return (
    <EditableRow<string>
      label={settings.services.rows.length}
      words={EDITING}
      mayChange={props.mayChange}
      value={props.minutes === null ? copy.notSet : settings.services.minutes(props.minutes)}
      unit={settings.services.unit}
      start={() => (props.minutes === null ? "" : String(props.minutes))}
      save={async (typed) => {
        const answer = await pricesApi.setDyeMinutes(Number(typed));
        if (!answer.ok) return errorText(errors, answer);
        props.onChanged(answer.body);
        return null;
      }}
    >
      {(control, typed, type) => (
        <NumberInput
          {...control}
          width="figure"
          inputMode="numeric"
          value={typed}
          onChange={(event) => {
            type(event.target.value);
          }}
        />
      )}
    </EditableRow>
  );
}

/** A whole figure in a box named over it, as the API refuses it by `box`. */
function FigureBox(props: {
  readonly label: string;
  readonly box: string;
  readonly width: "amount" | "figure";
  readonly value: string;
  readonly onType: (typed: string) => void;
}) {
  return (
    <Field label={props.label} box={props.box}>
      {(own) => (
        <NumberInput
          {...own}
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

type Both = Typed & { readonly minutes: string };

/** A price's three boxes and dye's length beside them. */
function BothBoxes(props: {
  readonly control: Parameters<typeof PriceBoxes>[0]["control"];
  readonly wrong: Box | "minutes";
  readonly typed: Both;
  readonly type: (next: Both) => void;
  readonly firstDay: string;
}) {
  const { typed, type } = props;
  return (
    <>
      <PriceBoxes
        control={props.control}
        wrong={props.wrong === "minutes" ? "amount" : props.wrong}
        typed={typed}
        type={(price) => {
          type({ ...typed, ...price });
        }}
        firstDay={props.firstDay}
      />
      <FigureBox
        label={copy.minutes}
        box="minutes"
        width="figure"
        value={typed.minutes}
        onType={(minutes) => {
          type({ ...typed, minutes });
        }}
      />
    </>
  );
}

/** The writes a typed price and length make on one service: each only where it changed; null once all are kept. */
async function saveBoth(
  service: DyeService,
  typed: Both,
  was: { readonly price: Price | undefined; readonly minutes: number | null },
): Promise<{ readonly box: Box | "minutes"; readonly words: string } | null> {
  if (typed.rupees.trim() === "" || typed.gst.trim() === "") {
    const box = typed.rupees.trim() === "" ? "amount" : "gst_percent";
    return { box, words: errors[box] };
  }
  const minutes = Number(typed.minutes);
  if (typed.minutes.trim() === "" || minutes !== was.minutes) {
    const answer = await pricesApi.setServiceDyeMinutes(service.kind, service.tier, minutes);
    if (!answer.ok) return { box: "minutes", words: errorText(errors, answer) };
  }
  const amount = paiseFromRupees(typed.rupees);
  const gst = Number(typed.gst);
  if (amount !== was.price?.amount || gst !== was.price.gst_percent) {
    const answer = await pricesApi.setPrice({
      item: `dye_${service.kind}`,
      tier: service.tier,
      amount,
      gst_percent: gst,
      valid_from: typed.from,
    });
    if (!answer.ok) {
      const box = BOXES.find((each) => answer.fields.includes(each)) ?? "amount";
      return { box, words: errorText(errors, answer) };
    }
  }
  return null;
}

/** One visit's own dye: its price and length on one row, as it reads to a client booking it. */
function OwnDye(props: {
  readonly service: DyeService;
  readonly usual: Usual;
  readonly mayChange: boolean;
  readonly refresh: () => Promise<void>;
}) {
  const { service, usual } = props;
  const own = inForce(service.dye.prices);
  const price = own ?? usual.price;
  const minutes = service.dye.minutes ?? usual.minutes;
  const toCome = service.dye.prices.filter((each) => each.valid_from > usual.today).reverse();
  const startFrom = toCome.at(-1) ?? price;
  // A first price of its own may start today; one after another waits for tomorrow, as the API asks.
  const firstDay = service.dye.prices.some((each) => each.valid_from <= usual.today)
    ? addDays(usual.today, 1)
    : usual.today;
  const [wrong, setWrong] = useState<Box | "minutes">("amount");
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
        start={() => ({
          rupees: startFrom === undefined ? "" : rupeesTyped(startFrom.amount),
          gst: String(startFrom?.gst_percent ?? usualGst(`dye_${service.kind}`)),
          from: firstDay,
          minutes: minutes === null ? "" : String(minutes),
        })}
        save={async (typed) => {
          const refused = await saveBoth(service, typed, { price, minutes });
          if (refused !== null) {
            setWrong(refused.box);
            await props.refresh();
            return refused.words;
          }
          await props.refresh();
          return null;
        }}
      >
        {(control, typed, type) => (
          <BothBoxes control={control} wrong={wrong} typed={typed} type={type} firstDay={firstDay} />
        )}
      </EditableRow>
      {props.mayChange && (
        <PricesToCome
          prices={service.dye.prices}
          today={usual.today}
          item={`dye_${service.kind}`}
          tier={service.tier}
          onSaved={props.refresh}
        />
      )}
    </div>
  );
}

/** A visit whose dye is to differ: chosen from those that do not yet, with its price and length. */
function AddVisit(props: {
  readonly choices: readonly DyeService[];
  readonly usual: Usual;
  readonly onAdded: () => Promise<void>;
  readonly onCancel: () => void;
}) {
  const { usual } = props;
  const [typed, setTyped] = useState({
    visit: "",
    rupees: usual.price === undefined ? "" : rupeesTyped(usual.price.amount),
    minutes: usual.minutes === null ? "" : String(usual.minutes),
  });
  const chosen = props.choices.find((service) => `${service.kind}/${service.tier}` === typed.visit);
  return (
    <AddForm
      title={copy.add}
      words={{ add: copy.add }}
      errors={errors}
      boxes={["visit", "amount", "gst_percent", "valid_from", "minutes"]}
      missing={chosen === undefined ? "visit" : null}
      send={async () => {
        if (chosen === undefined) return { ok: false as const, code: "invalid_request", fields: ["visit"] };
        const gst = usual.price?.gst_percent ?? usualGst(`dye_${chosen.kind}`);
        const refused = await saveBoth(
          chosen,
          { rupees: typed.rupees, gst: String(gst), from: usual.today, minutes: typed.minutes },
          { price: undefined, minutes: null },
        );
        return refused === null
          ? { ok: true as const, body: null }
          : { ok: false as const, code: "invalid_request", fields: [refused.box] };
      }}
      onAdded={props.onAdded}
      onCancel={props.onCancel}
    >
      <Field label={copy.visit} box="visit">
        {(own) => (
          <Select
            {...own}
            value={typed.visit}
            onChange={(event) => {
              setTyped({ ...typed, visit: event.target.value });
            }}
          >
            <option value="">{copy.choose}</option>
            {props.choices.map((service) => (
              <option key={`${service.kind}/${service.tier}`} value={`${service.kind}/${service.tier}`}>
                {nameOf(service)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <FigureBox
        label={copy.amount}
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
    </AddForm>
  );
}

/** The visits whose dye differs, each changed where it reads, and a way to add one. */
function DifferentFor(props: {
  readonly offered: readonly DyeService[];
  readonly usual: Usual;
  readonly mayChange: boolean;
  readonly refresh: () => Promise<void>;
}) {
  const [adding, setAdding] = useState(false);
  const differing = props.offered.filter(differs);
  if (differing.length === 0 && !props.mayChange) return null;
  return (
    <div className={styles.differentFor}>
      <RowGroupTitle>{copy.differentFor}</RowGroupTitle>
      {differing.length > 0 && (
        <SettingPairs>
          {differing.map((service) => (
            <OwnDye
              key={`${service.kind}/${service.tier}`}
              service={service}
              usual={props.usual}
              mayChange={props.mayChange}
              refresh={props.refresh}
            />
          ))}
        </SettingPairs>
      )}
      {props.mayChange &&
        (adding ? (
          <AddVisit
            choices={props.offered.filter((service) => !differs(service))}
            usual={props.usual}
            onAdded={async () => {
              setAdding(false);
              await props.refresh();
            }}
            onCancel={() => {
              setAdding(false);
            }}
          />
        ) : (
          <p className={styles.add}>
            <TextButton
              icon={ACTION_ICONS.plus}
              compact
              onClick={() => {
                setAdding(true);
              }}
            >
              {copy.add}
            </TextButton>
          </p>
        ))}
    </div>
  );
}

export function DyePanel(props: {
  readonly catalogue: ServiceCatalogue;
  readonly onChanged: (catalogue: ServiceCatalogue) => void;
  readonly refresh: () => Promise<void>;
}) {
  const { catalogue } = props;
  const access = useAccess();
  const mayPrice = access.mayCall("POST /api/prices");
  const mayTime = access.mayCall("POST /api/dye/minutes");
  const usual: Usual = {
    price: inForce(catalogue.dye.prices),
    minutes: catalogue.dye.minutes,
    today: catalogue.today,
  };
  // Each visit differs from the usual price and length, so there is nothing to differ from until both are set.
  const isSet = usual.price !== undefined && usual.minutes !== null;
  return (
    <Panel titleId="dye" title={copy.title}>
      <SettingPairs>
        <div>
          <PriceRow
            label={settings.services.rows.price}
            item="dye"
            tier="standard"
            prices={catalogue.dye.prices}
            today={catalogue.today}
            mayChange={mayPrice}
            onSaved={props.refresh}
            unpriced={settings.services.unpriced}
          />
        </div>
        <UsualLength minutes={usual.minutes} mayChange={mayTime} onChanged={props.onChanged} />
      </SettingPairs>
      {isSet && (
        <DifferentFor
          offered={catalogue.services.filter((service) => service.offered).filter(takesItsDye)}
          usual={usual}
          mayChange={mayPrice && mayTime}
          refresh={props.refresh}
        />
      )}
    </Panel>
  );
}
