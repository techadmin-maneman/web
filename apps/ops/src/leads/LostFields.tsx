// Why a lead is lost, as staff say it: the reason, their own words, and a day to try them again, or that they asked us
// not to contact them. As a contact is logged (./LogContact.tsx), and on its own (./MarkLost.tsx).

import { Checkbox, DateInput, Field } from "@maneman/ui/Field";
import { SelectField, TextField } from "@maneman/ui/FieldRows";
import form from "@maneman/ui/forms.module.css";
import { apiNow } from "@maneman/web-kit/clock";
import { addDays, todayInIndia } from "@maneman/web-kit/dates";
import { LOST_OBJECTION_MAX } from "@rules/policy/lost-leads.ts";
import { useState } from "react";
import { leads } from "../content/leads.ts";
import type { LeadChoices, LostLead } from "./leads-api.ts";

const copy = leads.lost;

/** What the form holds of it, as it opens; `said` is what to send, null until a reason is picked. */
export function useLostAsked(opened: { readonly reason?: string; readonly never?: boolean } = {}) {
  const [reason, setReason] = useState(opened.reason ?? "");
  const [objection, setObjection] = useState("");
  const [tryOn, setTryOn] = useState("");
  const [never, setNever] = useState(opened.never ?? false);
  const words = objection.trim();
  /** Whether they had asked before: the ask is theirs to take back, not ours, and is not sent as one told to us now. */
  const askedBefore = opened.never === true;
  const said: LostLead | null =
    reason === ""
      ? null
      : {
          reason,
          ...(words === "" ? {} : { objection: words }),
          ...(tryOn === "" || never ? {} : { try_on: tryOn }),
          ...(never && !askedBefore ? { no_contact: true } : {}),
        };
  return { reason, setReason, objection, setObjection, tryOn, setTryOn, never, setNever, askedBefore, said };
}
export type LostAsked = ReturnType<typeof useLostAsked>;

export function LostFields(props: {
  readonly asked: LostAsked;
  readonly reasons: LeadChoices["lost_reasons"];
  readonly busy: boolean;
  readonly refused: (box: "reason" | "objection" | "try_on") => string | null;
  /**
   * What is asked beside the reason: nothing of a wrong number, which has no words of theirs and nobody to try again; a
   * day to try again, of one who never answered. One who asked us before not to contact them is said to have, beside
   * either.
   */
  readonly beside?: "all" | "again" | "nothing";
}) {
  const { asked, busy, refused, beside = "all" } = props;
  return (
    <>
      <SelectField
        label={copy.reason}
        error={refused("reason")}
        value={asked.reason}
        choices={[
          ...(asked.reason === "" ? [["", leads.log.choose] as const] : []),
          ...props.reasons.map(({ code, label }) => [code, label] as const),
        ]}
        onChange={asked.setReason}
      />
      {beside === "all" && (
        <TextField
          label={copy.objection}
          className={form.wide}
          error={refused("objection")}
          maxLength={LOST_OBJECTION_MAX}
          value={asked.objection}
          onChange={asked.setObjection}
        />
      )}
      {beside !== "nothing" && (
        <Field
          label={copy.again}
          hint={asked.never ? undefined : copy.againHint}
          className={form.wide}
          error={refused("try_on")}
        >
          {(control) => (
            <DateInput
              {...control}
              min={addDays(todayInIndia(apiNow()), 1)}
              value={asked.never ? "" : asked.tryOn}
              disabled={busy || asked.never}
              onChange={(event) => {
                asked.setTryOn(event.target.value);
              }}
            />
          )}
        </Field>
      )}
      {(beside === "all" || (beside === "again" && asked.askedBefore)) && (
        <Checkbox
          className={form.wide}
          label={copy.never}
          checked={asked.never}
          disabled={busy || asked.askedBefore}
          onChange={(event) => {
            asked.setNever(event.target.checked);
          }}
        />
      )}
    </>
  );
}
