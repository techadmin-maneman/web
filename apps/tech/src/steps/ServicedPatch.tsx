// The hair patch in hand at a service of one we did not supply, beside the hair profile's other answers
// (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md): whose it is, its type and the month it was fitted, each
// needed, Not known being an answer. It starts from what is on record, to check.

import { Card } from "@maneman/ui/Card";
import { DatePicker } from "@maneman/ui/DatePicker";
import { Field, TextInput } from "@maneman/ui/Field";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { BRAND_MAX_CHARS, MONTH } from "@rules/policy/current-patch.ts";
import type { ReactNode } from "react";
import type { Job, ProfileRequest } from "../api.ts";
import { profile as copy } from "../content.ts";
import { todayInIndia } from "../lib/when.ts";
import { patchTypes, type WornType } from "./patch-types.ts";
import { Chips } from "./ProfileFields.tsx";
import { sayNow } from "../lang/index.ts";
import styles from "./profile-fields.module.css";

type Serviced = NonNullable<ProfileRequest["hair_patch"]>;

/** What is typed and tapped so far: a box's text stays as it was while Not known is on. */
export interface ServicedForm {
  readonly brand: string;
  readonly brandUnknown: boolean;
  readonly kind: WornType | null;
  readonly month: string;
  readonly monthUnknown: boolean;
}

/** What a refused step sent, every answer of it given; else the record's, where nothing said is still to ask. */
export function servicedFormOf(sent: Serviced | undefined, recorded: Job["current_patch"]): ServicedForm {
  if (sent !== undefined) {
    return {
      brand: sent.brand ?? "",
      brandUnknown: sent.brand === null,
      kind: sent.kind === "none" ? null : sent.kind,
      month: sent.fitted_month ?? "",
      monthUnknown: sent.fitted_month === null,
    };
  }
  const kind = recorded?.kind ?? "not_known";
  return {
    brand: recorded?.brand ?? "",
    brandUnknown: false,
    kind: kind === "none" || kind === "not_known" ? null : kind,
    month: recorded?.fitted_month ?? "",
    monthUnknown: false,
  };
}

const monthNow = (): string => todayInIndia().slice(0, 7);

/** Marks a box, its words being its own; null for one that is answered. */
export const mark = (isWaiting: boolean): string | null => (isWaiting ? "" : null);

/** What of it is still to give, each marked where it is asked; a month not one yet, or to come, is not given. */
export function servicedNeeds(form: ServicedForm | null) {
  return {
    brand: mark(form !== null && !form.brandUnknown && form.brand.trim() === ""),
    type: mark(form !== null && form.kind === null),
    month: mark(form !== null && !form.monthUnknown && (!MONTH.test(form.month) || form.month > monthNow())),
  };
}

/** The answers as they are sent; null while one is still to give. */
export function servicedOf(form: ServicedForm): Serviced | null {
  if (form.kind === null || Object.values(servicedNeeds(form)).some((each) => each !== null)) return null;
  return {
    brand: form.brandUnknown ? null : form.brand.trim(),
    kind: form.kind,
    fitted_month: form.monthUnknown ? null : form.month,
  };
}

/** A box and, beneath it, Not known, which stands in for it. */
function OrNotKnown(props: { label: string; unknown: boolean; onUnknown: (unknown: boolean) => void; box: ReactNode }) {
  return (
    <Card>
      <div role="group" aria-label={props.label}>
        {props.box}
        <div className={styles.orNotKnown}>
          <ToggleButton
            pressed={props.unknown}
            onClick={() => {
              props.onUnknown(!props.unknown);
            }}
          >
            {copy.patch.notKnown}
          </ToggleButton>
        </div>
      </div>
    </Card>
  );
}

export function ServicedPatch(props: {
  form: ServicedForm;
  missing: { readonly at: (need: string) => string | null };
  onChange: (form: ServicedForm) => void;
}) {
  const { form, missing, onChange } = props;
  const { brand, type, fitted } = copy.patch;
  return (
    <>
      <OrNotKnown
        label={brand}
        unknown={form.brandUnknown}
        onUnknown={(brandUnknown) => {
          onChange({ ...form, brandUnknown });
        }}
        box={
          <Field label={brand} error={missing.at("brand")}>
            {(control) => (
              <TextInput
                {...control}
                value={form.brandUnknown ? "" : form.brand}
                disabled={form.brandUnknown}
                maxLength={BRAND_MAX_CHARS}
                autoComplete="off"
                onChange={(event) => {
                  onChange({ ...form, brand: event.target.value });
                }}
              />
            )}
          </Field>
        }
      />
      <Chips
        title={type}
        options={patchTypes()}
        isChosen={(kind) => kind === form.kind}
        onChoose={(kind) => {
          onChange({ ...form, kind });
        }}
        isMissed={missing.at("type") !== null}
      />
      <OrNotKnown
        label={fitted}
        unknown={form.monthUnknown}
        onUnknown={(monthUnknown) => {
          onChange({ ...form, monthUnknown });
        }}
        box={
          <Field label={fitted} error={missing.at("month")}>
            {(control) => (
              <DatePicker
                sheet
                say={sayNow}
                month
                {...control}
                label={fitted}
                value={form.monthUnknown ? "" : form.month}
                disabled={form.monthUnknown}
                max={monthNow()}
                onDay={(day) => {
                  onChange({ ...form, month: day });
                }}
              />
            )}
          </Field>
        }
      />
    </>
  );
}
