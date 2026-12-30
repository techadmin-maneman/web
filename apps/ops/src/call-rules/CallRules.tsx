// Settings · Calls · Call rules: what is set for the calls made to us (docs/decisions/0472-the-main-line-answered.md): whom a caller
// is passed to, the number the assistant answers, and what it says while Care are away, each changed where it reads.

import { Stack } from "@maneman/ui/Layout";
import { Notice } from "@maneman/ui/Notice";
import { Panel } from "@maneman/ui/Panel";
import { ReadRow } from "@maneman/ui/RecordRows";
import { PageRefresh } from "@maneman/ui/refresh";
import { TextLink } from "@maneman/ui/TextLink";
import { useLoad } from "@maneman/ui/useLoad";
import { SettingPairs, ValueRow } from "@maneman/ui/ValueRow";
import { LONGEST_AWAY } from "@rules/policy/call-rules.ts";
import { callRules as copy } from "../content/call-rules.ts";
import { useAccess, useMayCall, useOnceSettled } from "../lib/access.ts";
import { PanelWaits } from "../lib/PanelWaits.tsx";
import { phoneWords } from "../lib/phone.ts";
import { clockText, hoursFromTo } from "../lib/written.ts";
import { mayOpenSetting, settingsPath } from "../route.ts";
import { callRulesApi, type Rules } from "./call-rules-api.ts";
import { putBackRule, setRule } from "./setting.ts";
import styles from "./call-rules.module.css";

const NUMBERS = ["care_number", "line_number"] as const;
const WORDS = ["away_en", "away_hi"] as const;
/** A rule somebody else set first is read again behind its step (./setting.ts), which stays open with what was typed. */
const PAGE_STAYS = () => undefined;

function CareHours({ opens, closes }: Rules["care_hours"]) {
  const hours = hoursFromTo(clockText(opens), clockText(closes));
  const mayOpen = mayOpenSetting(useMayCall(), "care-hours");
  return (
    <ReadRow
      label={copy.hours}
      value={
        mayOpen ? (
          <TextLink tight to={settingsPath("care-hours")}>
            {hours}
          </TextLink>
        ) : (
          hours
        )
      }
    />
  );
}

export function CallRules() {
  const [read, retry, setLatest] = useLoad(callRulesApi.rules);
  const loaded = useOnceSettled(read);
  const mayCall = useAccess().mayCall("PATCH /api/call-rules/{rule}");
  if (loaded.state !== "loaded") {
    return (
      <Panel titleId="calls-to-us" title={copy.title}>
        <PanelWaits loaded={loaded} onRetry={retry} />
      </Panel>
    );
  }
  const { rules, care_hours: hours, mine } = loaded.value;
  const row = (key: (typeof NUMBERS | typeof WORDS)[number]) => ({
    label: copy.names[key],
    mayChange: mayCall && mine,
    save: (typed: string) => setRule({ key, typed, was: rules[key] }, setLatest),
    // To what the row held as it was saved over: its box may have opened before somebody else set it.
    undo: (saved: string) => () => putBackRule({ key, saved, was: rules[key] ?? "" }, setLatest),
  });
  const unset = NUMBERS.filter((key) => rules[key] === null);
  return (
    <Panel titleId="calls-to-us" title={copy.title}>
      {unset.length > 0 && (
        <Stack gap="8" className={styles.notices}>
          {unset.map((key) => (
            <Notice key={key} tone="warning">
              {copy.without[key]}
            </Notice>
          ))}
        </Stack>
      )}
      <PageRefresh value={PAGE_STAYS}>
        <SettingPairs>
          {NUMBERS.map((key) => {
            const number = rules[key] === null ? "" : phoneWords(rules[key]);
            return (
              <ValueRow
                key={key}
                kind="words"
                {...row(key)}
                type="tel"
                maxLength={20}
                value={number}
                shown={number === "" ? copy.notSet : undefined}
              />
            );
          })}
          <CareHours {...hours} />
          {WORDS.map((key) => (
            <ValueRow key={key} kind="lines" {...row(key)} maxLength={LONGEST_AWAY} value={rules[key]} />
          ))}
        </SettingPairs>
      </PageRefresh>
    </Panel>
  );
}
