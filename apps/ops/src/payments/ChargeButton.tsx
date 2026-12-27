// A no-show case's charge (./NoShowsScreen.tsx), in the words that fit what it would keep: Close as no-show where
// it keeps nothing, Charge where it keeps money or a free visit.

import { Button } from "@maneman/ui/Button";
import { type Loaded, useLoad } from "@maneman/ui/useLoad";
import { useCallback, type ComponentProps } from "react";
import { type ChargePreview } from "../api.ts";
import { noShows } from "../content.ts";
import { paymentsApi } from "./payments-api.ts";

const copy = noShows.queue;

/** Nothing paid and no free visit used: the rule charges nothing, so the case is closed as a no-show, not charged. */
export const keepsNothing = (preview: Loaded<ChargePreview>): boolean =>
  preview.state === "loaded" && preview.value.paid === 0 && !preview.value.credit_kept;

export function ChargeButton(props: {
  caseId: string;
  disabled: boolean;
  onClick: ComponentProps<typeof Button>["onClick"];
}) {
  const { caseId } = props;
  const [preview] = useLoad(useCallback(() => paymentsApi.chargePreview(caseId), [caseId]));
  const closes = keepsNothing(preview);
  const words = closes ? copy.closeNoShow : copy.charge;
  return (
    <Button variant="primary" size="small" disabled={props.disabled} onClick={props.onClick}>
      {words}
    </Button>
  );
}
