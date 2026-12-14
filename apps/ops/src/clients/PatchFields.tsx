// What staff say of the patch a person wears that we did not supply (docs/decisions/0407-the-patch-they-wear.md): its
// type, and the months it was fitted and ends. The end follows the type and the month it was fitted, and may be set by
// hand. On their page (./CurrentPatch.tsx), and as a contact with a lead is logged (../leads/LogContact.tsx).

import { DateInput, Field, Select } from "@maneman/ui/Field";
import { apiNow } from "@maneman/web-kit/clock";
import { monthInIndia } from "@maneman/web-kit/dates";
import { PATCH_KINDS, type PatchKind } from "@rules/config/patch-kinds.ts";
import { endsMonth, MONTH, type MonthsWorn } from "@rules/policy/current-patch.ts";
import { isOneOf } from "@rules/lib/one-of.ts";
import form from "@maneman/ui/forms.module.css";
import { useState } from "react";
import { currentPatch as copy } from "../content/current-patch.ts";

/** The patch as it stands, the months it has. */
interface Worn {
  readonly kind: PatchKind;
  readonly fitted_month: string | null;
  readonly ends_month: string | null;
}

export const PATCH_BOXES = ["kind", "fitted_month", "ends_month"] as const;
type PatchBox = (typeof PATCH_BOXES)[number];

/** What the form holds: the patch as it stands, and what is changed of it. */
export function usePatchAsked(patch: Worn | null, worn: MonthsWorn) {
  const [kind, setKind] = useState<PatchKind | "">(patch?.kind ?? "");
  const [fitted, setFitted] = useState(patch?.fitted_month ?? "");
  const [ends, setEnds] = useState(patch?.ends_month ?? "");
  const endOf = (ofKind: PatchKind | "", month: string) => (ofKind === "" ? null : endsMonth(ofKind, month, worn));
  /** The end its type and month give, over any before it; where they give none, one set by hand stays. */
  const follow = (nextKind: PatchKind | "", nextFitted: string) => {
    setEnds(endOf(nextKind, nextFitted) ?? (ends === endOf(kind, fitted) ? "" : ends));
  };
  const isWorn = kind !== "" && kind !== "none";
  const months = { kind: "", fitted_month: fitted, ends_month: ends };
  return {
    kind,
    worn: isWorn,
    fitted,
    ends,
    setEnds,
    pickKind: (next: PatchKind | "") => {
      setKind(next);
      follow(next, fitted);
    },
    pickFitted: (next: string) => {
      setFitted(next);
      follow(kind, next);
    },
    /** The months only part typed, where the browser has no picker for one. */
    parts: PATCH_BOXES.filter((box) => isWorn && months[box] !== "" && !MONTH.test(months[box])),
    /** The patch to send; null until its type is picked. */
    said:
      kind === ""
        ? null
        : {
            kind,
            fitted_month: isWorn && fitted !== "" ? fitted : null,
            ends_month: isWorn && ends !== "" ? ends : null,
          },
  };
}
export type PatchAsked = ReturnType<typeof usePatchAsked>;

/** Its boxes: the type, and the months where one is worn. */
export function PatchFields(props: {
  readonly asked: PatchAsked;
  readonly busy: boolean;
  /** Why a box was refused; null while it was not. */
  readonly refused: (box: PatchBox) => string | null;
  /** That they wear one is said already, so None is not offered. */
  readonly onlyWorn?: boolean;
}) {
  const { asked, busy, refused } = props;
  const kinds = PATCH_KINDS.filter((each) => props.onlyWorn !== true || each !== "none");
  const month = (
    box: "fitted_month" | "ends_month",
    label: string,
    picked: { readonly value: string; readonly set: (next: string) => void; readonly max?: string },
  ) => (
    <Field label={label} className={form.field} error={refused(box)}>
      {(control) => (
        <DateInput
          month
          {...control}
          value={picked.value}
          max={picked.max}
          disabled={busy}
          onChange={({ target }) => {
            picked.set(target.value);
          }}
        />
      )}
    </Field>
  );
  return (
    <>
      <Field label={copy.kind} className={form.field} error={refused("kind")}>
        {(control) => (
          <Select
            {...control}
            value={asked.kind}
            disabled={busy}
            onChange={({ target }) => {
              asked.pickKind(isOneOf(PATCH_KINDS, target.value) ? target.value : "");
            }}
          >
            {asked.kind === "" && <option value="">{copy.choose}</option>}
            {kinds.map((each) => (
              <option key={each} value={each}>
                {copy.kinds[each]}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {asked.worn &&
        month("fitted_month", copy.fitted, { value: asked.fitted, set: asked.pickFitted, max: monthInIndia(apiNow()) })}
      {asked.worn && month("ends_month", copy.ends, { value: asked.ends, set: asked.setEnds })}
    </>
  );
}
