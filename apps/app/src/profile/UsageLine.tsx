// Measuring how the client uses the app, in Privacy beneath the consents (docs/posthog/DESIGN.md, 5.6): on until they
// turn it off, and not a consent, so a group of its own. Like a consent's, the switch moves only once the API has kept
// the change, and one that did not go through says so and stays as it was.

import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Switch } from "@maneman/ui/Switch";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useEffect, useState } from "react";
import { api } from "../api.ts";
import { profile } from "../content.ts";
import { resumeUsage, stopUsage } from "@maneman/web-kit/usage";
import { usage } from "../lib/usage.ts";
import shared from "./profile.module.css";
import styles from "./consent-list.module.css";

/**
 * PostHog follows the switch at once. Turned off, nothing more is measured, and nothing is said of it: what PostHog holds
 * of the client is deleted (src/domain/analytics). Turned on, it measures again, under the key Home hands out next.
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
  const [busy, once] = useOneAtATime();
  useEffect(() => {
    setKept(null);
  }, [measured]);
  const now = kept ?? measured;

  const switchTo = (next: boolean) =>
    once(async () => {
      setFailed(false);
      const answer = await api.measureUsage(next);
      if (!answer.ok) {
        setFailed(true);
        return;
      }
      setKept(answer.body.measured);
      followChoice(answer.body.measured);
      onSwitched();
    });

  return (
    <section aria-labelledby="usage" aria-busy={busy}>
      <h2 className={styles.group} id="usage">
        {copy.group}
      </h2>
      <ul className={shared.consents}>
        <li className={shared.consent}>
          <div className={shared.consentRow}>
            <div>
              <p className={shared.consentName} id="usage-measured">
                {copy.name}
              </p>
              {now && <p className={shared.consentWhen}>{copy.note}</p>}
            </div>
            <Switch checked={now} labelledBy="usage-measured" onToggle={() => void switchTo(!now)} />
          </div>
          {/* Always in the page, so a screen reader hears the line come and go with the switch. */}
          <div role="status">{!now && <p className={shared.consequence}>{copy.off}</p>}</div>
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
