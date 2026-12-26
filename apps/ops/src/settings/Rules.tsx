// A Settings page of policies: the rule groups it names (../route.ts, SETTINGS_PAGES), a panel each, every figure or
// choice a row of its own, changed where it reads (docs/decisions/0212-editing-in-place.md). A row saves its own
// figure at once, and says so beside it; a rule set by hand can be put back to its standard. A person who may only
// look sees each value as it reads.

import { VERBS } from "@maneman/brand/action-icons";
import { SettingPairs } from "@maneman/ui/SettingsLayout";
import { Button } from "@maneman/ui/Button";
import { Stack } from "@maneman/ui/Layout";
import { Note } from "@maneman/ui/Note";
import { Panel } from "@maneman/ui/Panel";
import { ProgressLine } from "@maneman/ui/Progress";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useState, type ReactNode } from "react";
import { type OpsSetting } from "../api.ts";
import { RefusedPress } from "@maneman/ui/Refusal";
import { useHeaderSub } from "../frame/PageHead.tsx";
import { OpsLink } from "../frame/Shell.tsx";
import { settings } from "../content/settings.ts";
import { useAccess } from "../lib/access.ts";
import { useTargetRow } from "@maneman/ui/target";
import { settingsPath } from "../route.ts";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { PanelWaits } from "../lib/PanelWaits.tsx";
import { RuleRows, saveRule } from "./RuleFields.tsx";
import { QcPoints } from "./QcPoints.tsx";
import {
  CHARGES_A_LATE_FEE,
  CONSOLE_GROUP,
  PURCHASING_GROUP,
  sectionsOf,
  type RuleGroupId,
  type RuleSection,
} from "./rule-groups.ts";
import { settingsApi } from "./settings-api.ts";
import { SETTING_AREAS } from "@rules/policy/areas.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./rules.module.css";

const copy = settings.rules;

/** Each group's heading, from content.ts; typed here, so a group left unnamed fails the build. */
const GROUP_NAMES: Readonly<Record<RuleGroupId, string>> = copy.groups;

/** What the person's access lets them do here: change the rules, and open where the late fees are priced. */
interface Allowed {
  readonly mayChange: boolean;
  readonly mayOpenPrices: boolean;
}

/**
 * A rule set by hand, put back to its standard figures in one press; and once put back, the figures it held, to put
 * back again in one more.
 */
function Standard({ rule, onSaved }: { readonly rule: OpsSetting; readonly onSaved: (saved: OpsSetting) => void }) {
  const [busy, once] = useOneAtATime();
  /** Refused of the rule as it stood: changed since in its row, there is nothing to try again. */
  const [refused, setRefused] = useState<{
    readonly said: string;
    readonly value: OpsSetting["value"] | null;
    readonly of: OpsSetting;
  } | null>(null);
  const [undo, setUndo] = useState<OpsSetting["value"] | null>(null);
  const send = (value: OpsSetting["value"] | null) =>
    once(async () => {
      setRefused(null);
      const held = rule.value;
      const said = await saveRule(rule, value, onSaved);
      if (said === null) setUndo(value === null ? held : null);
      else setRefused({ said, value, of: rule });
    });
  if (rule.set_by === null && undo === null) return null;
  return (
    <div className={styles.standard} data-roomed="">
      {rule.set_by === null ? (
        <>
          <span className={typeLook("body", styles.wasReset)}>{copy.wasReset}</span>
          <Button icon={VERBS.undo} variant="secondary" size="small" busy={busy} onClick={() => void send(undo)}>
            {copy.undo}
          </Button>
        </>
      ) : (
        <>
          <Button
            icon={VERBS.reset}
            variant="secondary"
            size="small"
            busy={busy}
            aria-label={copy.resetLabel(rule.title)}
            onClick={() => void send(null)}
          >
            {copy.reset}
          </Button>
        </>
      )}
      {refused?.of === rule && (
        <RefusedPress row={rule.title} said={refused.said} again={() => void send(refused.value)} />
      )}
    </div>
  );
}

function Rule({
  rule,
  allowed,
  onSaved,
}: {
  readonly rule: OpsSetting;
  readonly allowed: Allowed;
  readonly onSaved: (saved: OpsSetting) => void;
}) {
  const access = useAccess();
  const single = typeof rule.value === "number";
  const pricedInPrices = allowed.mayOpenPrices && CHARGES_A_LATE_FEE.includes(rule.name);
  const area = Object.entries(SETTING_AREAS).find(([name]) => name === rule.name)?.[1];
  const mayChange = allowed.mayChange && access.reaches({ level: "manage", area: area ?? [] });
  return (
    <div
      className={styles.rule}
      role="group"
      aria-label={rule.title}
      id={single ? undefined : rule.name}
      tabIndex={single ? undefined : -1}
    >
      {pricedInPrices && (
        <Note>
          <OpsLink to={settingsPath("services")}>{copy.lateFees}</OpsLink>
        </Note>
      )}
      <RuleRows rule={rule} mayChange={mayChange} onSaved={onSaved} />
      {mayChange && <Standard rule={rule} onSaved={onSaved} />}
    </div>
  );
}

/** One subject's rules: those of one figure together in a panel, two to a row, and each rule of several figures in a
 * panel of its own under its name, its figures two to a row; each row saved on its own. */
function Group({
  section,
  allowed,
  onSaved,
  children,
}: {
  readonly section: RuleSection<OpsSetting>;
  readonly allowed: Allowed;
  readonly onSaved: (saved: OpsSetting) => void;
  /** What the group shows above its rules. */
  readonly children?: ReactNode;
}) {
  const single = (rule: OpsSetting) => typeof rule.value === "number";
  const singles = section.rules.filter(single);
  return (
    <>
      {(singles.length > 0 || children !== undefined) && (
        <Panel id={section.id} titleId={`${section.id}-title`} title={GROUP_NAMES[section.id]}>
          {children}
          {singles.length > 0 && (
            <SettingPairs className={styles.singles}>
              {singles.map((rule) => (
                <Rule key={rule.name} rule={rule} allowed={allowed} onSaved={onSaved} />
              ))}
            </SettingPairs>
          )}
        </Panel>
      )}
      {section.rules
        .filter((rule) => !single(rule))
        .map((rule) => (
          <Panel key={rule.name} titleId={`${rule.name}-title`} title={rule.title}>
            <Rule rule={rule} allowed={allowed} onSaved={onSaved} />
          </Panel>
        ))}
    </>
  );
}

/** One store: its name, what it holds of what it may, and a line filled that far. */
function Meter({ name, held, most }: { readonly name: string; readonly held: number; readonly most: number }) {
  return (
    <div className={styles.meter}>
      <span>{name}</span>
      <span className={styles.held}>{settings.heldOf(held, most)}</span>
      <ProgressLine value={most > 0 ? held / most : 0} className={styles.line} />
    </div>
  );
}

/** What photographs and referral cards hold in R2, and the database. */
export function Storage() {
  const [loaded, retry] = useLoad(settingsApi.storage);
  if (loaded.state === "loading") return <PanelLoading shape="text" />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  const storage = loaded.value;
  return (
    <div className={typeLook("body", styles.storage)} data-roomed="">
      <Meter name={settings.stores.photos} held={storage.held_bytes} most={storage.share_bytes} />
      <Meter name={settings.stores.database} held={storage.database_bytes} most={storage.database_limit_bytes} />
    </div>
  );
}

export function Rules({ groups }: { readonly groups: readonly RuleGroupId[] }) {
  const [loaded, retry, setLatest] = useLoad(settingsApi.settings);
  const latest = valueOfLoad(loaded);
  const access = useAccess();
  const allowed: Allowed = {
    mayChange: access.mayCall("POST /api/settings/{name}"),
    mayOpenPrices: access.mayCall("GET /api/services"),
  };
  // A link to a rule, as the fees' link to the late-fee rule, lands on it once the rules are on the page.
  useTargetRow(loaded.state === "loaded", "start");
  useHeaderSub(allowed.mayChange ? undefined : copy.viewOnly);

  if (latest === null || loaded.state !== "loaded") {
    const [first] = groups;
    return (
      <Panel titleId="rules" title={first === undefined ? settings.title : GROUP_NAMES[first]}>
        {loaded.state !== "loaded" && <PanelWaits loaded={loaded} onRetry={retry} />}
      </Panel>
    );
  }

  const sections = sectionsOf(latest.settings).filter((section) => groups.includes(section.id));
  const keep = (next: OpsSetting) => {
    setLatest((now) => ({ ...now, settings: now.settings.map((rule) => (rule.name === next.name ? next : rule)) }));
  };

  return (
    <Stack>
      {sections.map((section) => (
        <Group key={section.id} section={section} allowed={allowed} onSaved={keep}>
          {section.id === CONSOLE_GROUP ? <Storage /> : undefined}
        </Group>
      ))}
      {groups.includes(PURCHASING_GROUP) && <QcPoints />}
    </Stack>
  );
}
