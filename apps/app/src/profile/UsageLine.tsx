// Measuring how the client uses the app, in Privacy beneath the consents (docs/posthog/DESIGN.md, 5.6): on until they
// turn it off, and not a consent, so a group of its own. One that did not go through says so and goes back.

import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Switch } from "@maneman/ui/Switch";
import { SectionHead } from "@maneman/ui/SectionHead";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useEffect, useRef, useState } from "react";
import { api } from "../api.ts";
import { profile } from "../content.ts";
import { resumeUsage, stopUsage } from "@maneman/web-kit/usage";
import { usage } from "../lib/usage.ts";
import { say, type Undo } from "@maneman/ui/say";
import { typeLook } from "@maneman/ui/type";
import { SAID } from "@maneman/ui/words";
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

/** `onChoosing` holds Home still while a choice is sent; what it gives back is called once it is answered, or lost. */
export function UsageLine({ measured, onChoosing }: { measured: boolean; onChoosing: () => () => void }) {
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

  /** Sends the choice, and measures by what the API kept: whether it did. */
  const send = async (next: boolean): Promise<boolean> => {
    // The switch shows off from the press, so nothing they do while it is sent is measured.
    if (!next) stopUsage();
    const answer = await api.measureUsage(next);
    if (!answer.ok) {
      // With no answer, or a failure of the API's, it may have been kept: nothing is measured, and the session tells.
      if (answer.status === 0 || answer.status >= 500) {
        unsure.current = true;
      } else if (!next && !unsure.current) resumeUsage();
      return false;
    }
    unsure.current = false;
    setKept(answer.body.measured);
    followChoice(answer.body.measured);
    return true;
  };
  const choose = async (next: boolean): Promise<boolean> => {
    const answered = onChoosing();
    try {
      return await send(next);
    } finally {
      answered();
    }
  };
  const putBack =
    (to: boolean): Undo =>
    async () =>
      (await choose(to)) ? null : { words: profile.switchFailed, undo: putBack(to) };
  const switchTo = (next: boolean) =>
    once(async () => {
      setFailed(false);
      if (await choose(next)) say({ words: SAID.saved, undo: putBack(!next) });
      else setFailed(true);
    });

  return (
    <section aria-labelledby="usage" aria-busy={busy}>
      <SectionHead size="group" stands="plain" id="usage" title={copy.group} className={styles.group} />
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
