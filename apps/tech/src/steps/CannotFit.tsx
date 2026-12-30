// "Can't fit today" (docs/decisions/0270-the-design-checks-api-side.md), as the prototype draws it: a button beneath the
// scanner, then a light sheet asking why, from the reasons ops keep; a close pressed with none marks them. The fit
// closes as not fitted from here, and ops are given its refit to book. A card kept before the list reached the phone
// has none to offer, and closes with no reason, as it did.

import { Button } from "@maneman/ui/Button";
import { Sheet } from "@maneman/ui/Sheet";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { useMissing } from "@maneman/ui/useMissing";
import { useState } from "react";
import type { Job } from "../api.ts";
import { steps } from "../content.ts";
import { Reasons } from "../frame/Needed.tsx";
import { sayKnown } from "../lang/index.ts";
import { useSheetKeeps } from "../lib/useSheetKeeps.ts";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./cannot-fit.module.css";

const copy = steps.piece.cannotFit;

function CannotFitSheet(props: {
  readonly reasons: Job["not_fitted_reasons"];
  readonly onClose: (reason: string | null) => Promise<void>;
  readonly onCancel: () => void;
}) {
  const [reason, setReason] = useState<string | null>(null);
  const [busy, keep] = useSheetKeeps(props.onCancel);
  const asks = props.reasons.length > 0;
  const missing = useMissing({ why: asks && reason === null ? "" : null });
  return (
    <Sheet
      title={copy.title}
      closeLabel={copy.dismiss}
      held={busy}
      foot={
        <Button
          variant="primary"
          size="action"
          busy={busy}
          onClick={missing.press(() => keep(() => props.onClose(reason)))}
        >
          {copy.close}
        </Button>
      }
      onClose={props.onCancel}
    >
      <div className={styles.panel}>
        {asks && (
          <>
            <p className={typeLook("secondary", classes(strong, styles.why))} aria-hidden="true">
              {copy.why}
            </p>
            <Reasons why={copy.why} isMissed={missing.at("why") !== null}>
              {props.reasons.map((each) => (
                <ToggleButton
                  key={each.id}
                  disabled={busy}
                  pressed={reason === each.id}
                  onClick={() => {
                    setReason(each.id);
                  }}
                >
                  {sayKnown(each.label)}
                </ToggleButton>
              ))}
            </Reasons>
          </>
        )}
      </div>
    </Sheet>
  );
}

/** The button, and the sheet it opens. `onClose` closes the fit as not fitted, with the reason picked. */
export function CannotFit({
  reasons,
  onClose,
}: {
  readonly reasons: Job["not_fitted_reasons"];
  readonly onClose: (reason: string | null) => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Button
        variant="secondary"
        size="control"
        onClick={() => {
          setAsking(true);
        }}
      >
        {copy.action}
      </Button>
      {asking && (
        <CannotFitSheet
          reasons={reasons}
          onClose={onClose}
          onCancel={() => {
            setAsking(false);
          }}
        />
      )}
    </>
  );
}
