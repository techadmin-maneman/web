// More, on a phone (ADR 0225): the city every page is narrowed to, then the navigation's entries the tab bar has no
// room for, by kind of work, each with how many wait in it, and Settings last; then the person signed in, the theme,
// and the way out, as the redesign draws them under "You".

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Initials } from "@maneman/ui/Initials";
import { Stack } from "@maneman/ui/Layout";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { typeLook } from "@maneman/ui/type";
import { useLoad } from "@maneman/ui/useLoad";
import type { ReactNode } from "react";
import { shell } from "../content.ts";
import { useMayCall, whoami } from "../lib/access.ts";
import { forgetClients } from "../lib/client-search.ts";
import { staffName, whoWords } from "../lib/who.ts";
import { firstSetting, NAV_GROUP_NAMES, NAV_GROUPS, SETTINGS_GROUPS_PATH, TAB_ENTRIES, type NavKey } from "../route.ts";
import { ThemeButtons, useAlertsChoice } from "./Account.tsx";
import { CityChips } from "./City.tsx";
import { NAV_ICONS, useNavLines, waitingLabel } from "./Navigation.tsx";
import styles from "./more.module.css";

const MORE = { page: "more" } as const;

/** A group's name over its rows. */
function Group({ name, children }: { readonly name: string; readonly children: ReactNode }) {
  return (
    <section className={styles.group} aria-label={name}>
      <h2 className={typeLook("caption", styles.name)}>{name}</h2>
      <ListRows>{children}</ListRows>
    </section>
  );
}

/** Who is signed in, the theme, this device's alerts, and the way out, which ends the Cloudflare Access session. */
function You() {
  const [loaded] = useLoad(whoami);
  const alerts = useAlertsChoice();
  if (loaded.state !== "loaded") return null;
  const { signed_in_as: who, sign_out: signOut } = loaded.value;
  const person = who.includes("@");
  const name = person ? staffName(who) : whoWords(who);
  return (
    <Group name={shell.account.you}>
      <ListRow mark={<Initials name={name} small />} title={name} meta={person ? who : undefined} />
      <ListRow
        icon={ACTION_ICONS.moon}
        title={shell.account.theme}
        action={
          <span className={styles.themes} role="group" aria-label={shell.account.theme}>
            <ThemeButtons />
          </span>
        }
      />
      {alerts !== null && (
        <ListRow
          icon={ACTION_ICONS.bell}
          title={shell.account.alerts.label}
          meta={alerts.note ?? undefined}
          action={
            <span className={styles.themes} role="group" aria-label={shell.account.alerts.label}>
              {alerts.buttons}
            </span>
          }
        />
      )}
      {signOut !== null && (
        <ListRow
          icon={ACTION_ICONS.logOut}
          title={shell.account.signOut}
          chevron={false}
          onClick={() => {
            forgetClients();
            window.location.assign(signOut);
          }}
        />
      )}
    </Group>
  );
}

export function MoreScreen() {
  const lines = useNavLines(MORE);
  const mayOpenSettings = firstSetting(useMayCall()) !== null;
  return (
    <Stack gap="24">
      <CityChips />
      {NAV_GROUPS.map(({ group, entries }) => {
        const shown = lines.filter(
          (line) => (entries as readonly NavKey[]).includes(line.entry) && !TAB_ENTRIES.includes(line.entry),
        );
        const settings = group === "admin" && mayOpenSettings;
        if (shown.length === 0 && !settings) return null;
        return (
          <Group key={group} name={NAV_GROUP_NAMES[group]}>
            {shown.map((line) => (
              <ListRow
                key={line.entry}
                to={line.to}
                icon={NAV_ICONS[line.entry]}
                title={line.name}
                end={line.waiting === undefined ? undefined : String(line.waiting.count)}
                endTone={line.waiting?.overdue === true ? "error" : "muted"}
                endFigure
                label={line.waiting === undefined ? undefined : waitingLabel(line.name, line.waiting)}
                chevron
              />
            ))}
            {settings && (
              <ListRow to={SETTINGS_GROUPS_PATH} icon={ACTION_ICONS.slidersHorizontal} title={shell.settings} chevron />
            )}
          </Group>
        );
      })}
      <You />
    </Stack>
  );
}
