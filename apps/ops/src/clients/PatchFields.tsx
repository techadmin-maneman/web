// What staff say of the patch a person wears that we did not supply (docs/decisions/0407-the-patch-they-wear.md): its
// brand, its type, the month it was fitted and when another place last serviced it. When it is due to be replaced and
// serviced follow, and are said beneath. On their page (./CurrentPatch.tsx), and as a contact with a lead is logged
// (../leads/LogContact.tsx).

import { DateInput, Field, Select, TextInput } from "@maneman/ui/Field";
import { Note } from "@maneman/ui/Note";
import { apiNow } from "@maneman/web-kit/clock";
import { dotted } from "@maneman/web-kit/kept-whole";
import { addDays, longDate, monthInIndia, shortMonth, todayInIndia } from "@maneman/web-kit/dates";
import { PATCH_KINDS, type PatchKind } from "@rules/config/patch-kinds.ts";
import { BRAND_MAX_CHARS, endsMonth, MONTH, type MonthsWorn } from "@rules/policy/current-patch.ts";
import { isOneOf } from "@rules/lib/one-of.ts";
import form from "@maneman/ui/forms.module.css";
import { classes } from "@maneman/ui/classes";
import { useState } from "react";
import { currentPatch as copy } from "../content/current-patch.ts";
import styles from "./clients.module.css";

/** The patch as it stands. */
interface Worn {
  readonly brand: string | null;
  readonly kind: PatchKind;
  readonly fitted_month: string | null;
  readonly ends_month: string | null;
  readonly last_service_date: string | null;
}

/** How long each type is worn, and the days from one service to the next. */
interface Lengths {
  readonly months: MonthsWorn;
  readonly serviceDays: number;
}

export const PATCH_BOXES = ["brand", "kind", "fitted_month", "last_service_date"] as const;
type PatchBox = (typeof PATCH_BOXES)[number];

/** What the form holds: the patch as it stands, and what is changed of it. */
export function usePatchAsked(patch: Worn | null, lengths: Lengths) {
  const [brand, setBrand] = useState(patch?.brand ?? "");
  const [kind, setKind] = useState<PatchKind | "">(patch?.kind ?? "");
  const [fitted, setFitted] = useState(patch?.fitted_month ?? "");
  const [serviced, setServiced] = useState(patch?.last_service_date ?? "");
  const worn = kind !== "" && kind !== "none";
  // One typed before ends were worked out stands until its type or its month is changed.
  const asItWas = patch !== null && kind === patch.kind && fitted === (patch.fitted_month ?? "");
  const named = brand.trim();
  return {
    ...{ brand, setBrand, kind, setKind, fitted, setFitted, serviced, setServiced, worn },
    ends: asItWas ? patch.ends_month : endsMonth(kind === "" ? "not_known" : kind, fitted, lengths.months),
    nextService: serviced === "" ? null : addDays(serviced, lengths.serviceDays),
    /** The month only part typed, where the browser has no picker for one. */
    parts: worn && fitted !== "" && !MONTH.test(fitted) ? (["fitted_month"] as const) : [],
    /** The patch to send; null until its type is picked. */
    said:
      kind === ""
        ? null
        : {
            brand: worn && named !== "" ? named : null,
            kind,
            fitted_month: worn && fitted !== "" ? fitted : null,
            last_service_date: worn && serviced !== "" ? serviced : null,
          },
  };
}
export type PatchAsked = ReturnType<typeof usePatchAsked>;

/** When it is due to be replaced and serviced, by what is said so far; or that a date may be left empty. */
function Dues({ asked }: { readonly asked: PatchAsked }) {
  const service = asked.ends === null ? copy.serviceAlone : copy.serviceOn;
  const dues = dotted(
    asked.ends === null ? null : copy.endsIn(shortMonth(asked.ends)),
    asked.nextService === null ? null : service(longDate(asked.nextService)),
  );
  return (
    <div className={classes(form.wide, styles.patchNote)}>
      <Note>{dues === "" ? copy.leaveEmpty : dues}</Note>
    </div>
  );
}

/** Its boxes: the brand and the type, and when it was fitted and serviced where one is worn. */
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
  return (
    <>
      {asked.kind !== "none" && (
        <Field label={copy.brand} className={form.field} error={refused("brand")}>
          {(control) => (
            <TextInput
              {...control}
              value={asked.brand}
              maxLength={BRAND_MAX_CHARS}
              autoComplete="off"
              disabled={busy}
              onChange={({ target }) => {
                asked.setBrand(target.value);
              }}
            />
          )}
        </Field>
      )}
      <Field label={copy.kind} className={form.field} error={refused("kind")}>
        {(control) => (
          <Select
            {...control}
            value={asked.kind}
            disabled={busy}
            onChange={({ target }) => {
              asked.setKind(isOneOf(PATCH_KINDS, target.value) ? target.value : "");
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
      {asked.worn && (
        <>
          <Field label={copy.fitted} className={form.field} error={refused("fitted_month")}>
            {(control) => (
              <DateInput
                month
                {...control}
                value={asked.fitted}
                max={monthInIndia(apiNow())}
                disabled={busy}
                onChange={({ target }) => {
                  asked.setFitted(target.value);
                }}
              />
            )}
          </Field>
          <Field label={copy.lastService} className={form.field} error={refused("last_service_date")}>
            {(control) => (
              <DateInput
                {...control}
                value={asked.serviced}
                max={todayInIndia(apiNow())}
                disabled={busy}
                onChange={({ target }) => {
                  asked.setServiced(target.value);
                }}
              />
            )}
          </Field>
          <Dues asked={asked} />
        </>
      )}
    </>
  );
}
