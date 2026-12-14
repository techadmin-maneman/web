// The patch a client wears that we did not supply (docs/decisions/0407-the-patch-they-wear.md), asked at the close of a
// consultation they are not going ahead after, and of a service of it: its type, one of which is always true, and the
// month it was fitted where they know. It starts from what was recorded before, and goes with the close.

import { DateInput, Field } from "@maneman/ui/Field";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { PATCH_KINDS } from "@rules/config/patch-kinds.ts";
import { MONTH } from "@rules/policy/current-patch.ts";
import { useId, useState } from "react";
import type { Job } from "../api.ts";
import { steps } from "../content.ts";
import { todayInIndia } from "../lib/when.ts";
import shared from "./steps.module.css";

const copy = steps.currentPatch;

/** The patch as a technician picks it; null until they have. */
export type PatchPicked = Job["current_patch"];

/**
 * The patch picked. Until one is, the one a refused close sent, or the card's, which may have been read again since the
 * step opened; a card kept by a build before it was asked has none. The third is what is sent: a month only part typed,
 * where the phone has no picker for one, is left out rather than refused.
 */
export function usePatchPicked(job: Job, sent: PatchPicked) {
  const [picked, setPicked] = useState<PatchPicked>(null);
  const patch = picked ?? sent ?? job.current_patch ?? null;
  const whole = patch !== null && MONTH.test(patch.fitted_month ?? "") ? patch.fitted_month : null;
  return [patch, setPicked, patch && { ...patch, fitted_month: whole }] as const;
}

export function CurrentPatch({ picked, onPick }: { picked: PatchPicked; onPick: (patch: PatchPicked) => void }) {
  const headId = useId();
  const worn = picked !== null && picked.kind !== "none";
  return (
    <div className={shared.reasons}>
      <p className={shared.reasonHead} id={headId}>
        {copy.title}
      </p>
      <ul className={shared.chips} aria-labelledby={headId}>
        {PATCH_KINDS.map((kind) => (
          <li key={kind}>
            <ToggleButton
              filled
              pressed={picked?.kind === kind}
              onClick={() => {
                onPick({ kind, fitted_month: kind === "none" ? null : (picked?.fitted_month ?? null) });
              }}
            >
              {copy.kinds[kind]}
            </ToggleButton>
          </li>
        ))}
      </ul>
      {worn && (
        <Field label={copy.fitted}>
          {(control) => (
            <DateInput
              month
              {...control}
              value={picked.fitted_month ?? ""}
              max={todayInIndia().slice(0, 7)}
              onChange={({ target }) => {
                onPick({ ...picked, fitted_month: target.value === "" ? null : target.value });
              }}
            />
          )}
        </Field>
      )}
    </div>
  );
}
