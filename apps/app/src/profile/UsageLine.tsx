// Measuring how the client uses the app, in Privacy beneath the consents (docs/posthog/DESIGN.md, 5.6): on until they
// turn it off, and not a consent, so a group of its own. One that did not go through says so and goes back.

import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Switch } from "@maneman/ui/Switch";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useEffect, useRef, useState } from "react";
import { api } from "../api.ts";
import { profile } from "../content.ts";
import { resumeUsage, stopUsage } from "@maneman/web-kit/usage";
import { usage } from "../lib/usage.ts";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import shared from "./profile.module.css";
import styles from "./consent-list.module.css";

/**
 * Turned on, PostHog measures again, under the key Home hands out next. Turned off, nothing is said of it: what PostHog
 * holds of the client is deleted (src/domain/analytics).
 */
function followChoice(on: boolean): void {
  if (!on) {
    stopUsage();
    return;
  }
  resumeUsage();
  usage({ name: "privacy_choice_changed", purpose: "usage_measurement", on });
}

export function UsageLine({ measured, onSwitched }: { measured: boolean; onSwitched: () => void }) {
  const copy = profile.usage;
  // The change the API kept, shown until the session's next read holds it.
  const [kept, setKept] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);
  // An answer was lost, so the choice kept may not be the one shown: nothing is measured until one is told.
  const unsure = useRef(false);
  const [busy, once] = useOneAtATime();
  useEffect(() => {
    setKept(null);
    setFailed(false);
  }, [measured]);
  const now = kept ?? measured;

  const switchTo = (next: boolean) =>
    once(async () => {
      setFailed(false);
      // The switch shows off from the press, so nothing they do while it is sent is measured.
      if (!next) stopUsage();
      const answer = await api.measureUsage(next);
      if (!answer.ok) {
        setFailed(true);
        // With no answer, or a failure of the API's, it may have been kept: nothing is measured, and the session tells.
        if (answer.status === 0 || answer.status >= 500) {
          unsure.current = true;
          onSwitched();
        } else if (!next && !unsure.current) resumeUsage();
        return;
      }
      unsure.current = false;
      setKept(answer.body.measured);
      followChoice(answer.body.measured);
      onSwitched();
    });

  return (
    <section aria-labelledby="usage" aria-busy={busy}>
      <h2 className={typeLook("secondary", classes(strong, styles.group))} id="usage">
        {copy.group}
      </h2>
      <ul className={shared.consents}>
        <li className={shared.consent}>
          <div className={shared.consentRow}>
            <div>
              <p className={typeLook("body")} id="usage-measured">
                {copy.name}
              </p>
              <p className={typeLook("secondary", shared.consentWhen)}>{copy.note}</p>
            </div>
            <Switch checked={now} busy={busy} labelledBy="usage-measured" onToggle={() => void switchTo(!now)} />
          </div>
          {failed && (
            <InlineMessage tone="error" className={shared.error}>
              {profile.switchFailed}
            </InlineMessage>
          )}
        </li>
      </ul>
    </section>
  );
}
