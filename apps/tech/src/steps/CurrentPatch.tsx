// The patch a client wears that we did not supply (docs/decisions/0407-the-patch-they-wear.md), asked at the close of a
// consultation they are not going ahead after: whether they wear one, and if so whose it is, its type, the month it was
// fitted and its last service, where they know. It starts from what was recorded before, and goes with the close.

import { ChoiceGroup, DateInput, Field, Radio, TextInput } from "@maneman/ui/Field";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { BRAND_MAX_CHARS, MONTH } from "@rules/policy/current-patch.ts";
import { useId, useState } from "react";
import type { Job } from "../api.ts";
import { steps } from "../content.ts";
import { todayInIndia } from "../lib/when.ts";
import { patchTypes, type WornType } from "./patch-types.ts";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import shared from "./steps.module.css";

const copy = steps.currentPatch;

/** The patch as it is sent; null until it is said. */
export type PatchPicked = Job["current_patch"];

interface PatchForm {
  /** Null until they say. */
  readonly wears: boolean | null;
  readonly brand: string;
  readonly kind: WornType | null;
  readonly month: string;
  readonly lastService: string;
}

function formOf(patch: PatchPicked): PatchForm {
  return {
    wears: patch === null ? null : patch.kind !== "none",
    brand: patch?.brand ?? "",
    kind: patch === null || patch.kind === "none" ? null : patch.kind,
    month: patch?.fitted_month ?? "",
    lastService: patch?.last_service_date ?? "",
  };
}

const NOTHING = { brand: null, fitted_month: null, last_service_date: null };

/**
 * What is sent; null while the question, or the type of one they wear, is unanswered. A month only part typed, where the
 * phone has no picker for one, is left out rather than refused, and so is a date still to come.
 */
function pickedOf({ wears, brand, kind, month, lastService }: PatchForm): PatchPicked {
  if (wears === false) return { kind: "none", ...NOTHING };
  if (wears === null || kind === null) return null;
  const today = todayInIndia();
  return {
    kind,
    brand: brand.trim() === "" ? null : brand.trim(),
    fitted_month: MONTH.test(month) && month <= today.slice(0, 7) ? month : null,
    last_service_date: lastService !== "" && lastService <= today ? lastService : null,
  };
}

/**
 * The patch as it is being said. Until anything is, what a refused close sent, or the card's, which may have been read
 * again since the step opened; a card kept by a build before it was asked has none. The third is what is sent.
 */
export function usePatchPicked(job: Job, sent: PatchPicked) {
  const [changed, setChanged] = useState<PatchForm | null>(null);
  const form = changed ?? formOf(sent ?? job.current_patch ?? null);
  return [form, setChanged, pickedOf(form)] as const;
}

/** Of the one they wear: whose it is, its type, and the dates they know. */
function Worn({ form, onChange }: { form: PatchForm; onChange: (form: PatchForm) => void }) {
  const typeId = useId();
  const look = { label: shared.fieldLabel };
  const today = todayInIndia();
  return (
    <>
      <Field label={copy.brand} look={look}>
        {(control) => (
          <TextInput
            {...control}
            className={shared.box64}
            value={form.brand}
            maxLength={BRAND_MAX_CHARS}
            autoComplete="off"
            onChange={({ target }) => {
              onChange({ ...form, brand: target.value });
            }}
          />
        )}
      </Field>
      <p className={typeLook("secondary", classes(strong, shared.reasonHead))} id={typeId}>
        {copy.type}
      </p>
      <ul className={shared.chips} aria-labelledby={typeId}>
        {patchTypes().map(({ id, label }) => (
          <li key={id}>
            <ToggleButton
              filled
              pressed={form.kind === id}
              onClick={() => {
                onChange({ ...form, kind: id });
              }}
            >
              {label}
            </ToggleButton>
          </li>
        ))}
      </ul>
      <Field label={copy.fitted} look={look}>
        {(control) => (
          <DateInput
            month
            {...control}
            className={shared.box64}
            value={form.month}
            max={today.slice(0, 7)}
            onChange={({ target }) => {
              onChange({ ...form, month: target.value });
            }}
          />
        )}
      </Field>
      <Field label={copy.lastService} look={look}>
        {(control) => (
          <DateInput
            {...control}
            className={shared.box64}
            value={form.lastService}
            max={today}
            onChange={({ target }) => {
              onChange({ ...form, lastService: target.value });
            }}
          />
        )}
      </Field>
    </>
  );
}

export function CurrentPatch({ form, onChange }: { form: PatchForm; onChange: (form: PatchForm) => void }) {
  const wears = (said: boolean) => () => {
    onChange({ ...form, wears: said });
  };
  return (
    <div className={shared.reasons}>
      <ChoiceGroup legend={copy.title} legendLook="title" ruled>
        <Radio name="wears" label={copy.yes} checked={form.wears === true} onChange={wears(true)} />
        <Radio name="wears" label={copy.no} checked={form.wears === false} onChange={wears(false)} />
      </ChoiceGroup>
      {form.wears === true && <Worn form={form} onChange={onChange} />}
    </div>
  );
}
