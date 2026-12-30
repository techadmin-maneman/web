// Who is signed in: at a desk in the navigation's foot, their initials, name and e-mail; on a phone their initials at
// the top right. Either opens their e-mail, the theme, the message alerts of the device in hand, and the way out, which
// ends the Cloudflare Access session, the only session the console has.

import { initialsOf } from "@maneman/ui/Initials";
import { Popover, PopoverGroup, PopoverLink, PopoverNote } from "@maneman/ui/Popover";
import { Segmented } from "@maneman/ui/Segmented";
import { NavAccount } from "@maneman/ui/SideNav";
import { useLoad } from "@maneman/ui/useLoad";
import type { ReactNode } from "react";
import { shell } from "../content.ts";
import { whoami } from "../lib/access.ts";
import { forgetClients } from "../lib/client-search.ts";
import { useMessageAlerts } from "../lib/message-alerts.tsx";
import { THEMES, useTheme } from "../lib/theme.ts";
import { staffName, whoWords } from "../lib/who.ts";

/** The themes, the one in force pressed: here and in More's "You". */
export function ThemeChoice() {
  const [theme, choose] = useTheme();
  const { theme: label, themes } = shell.account;
  return (
    <Segmented
      pressed
      label={label}
      options={THEMES.map((each) => [each, themes[each]] as const)}
      value={theme}
      onChange={choose}
    />
  );
}

/**
 * The message alerts of the device in hand, On and Off, the one in force pressed: here and in More's "You", for someone
 * whose phones ring. One whose browser blocks them says so, until it is asked again and the banner does.
 */
export function useAlertsChoice(): { readonly buttons: ReactNode; readonly note: string | null } | null {
  const { device } = useMessageAlerts();
  if (device === null) return null;
  const { state, busy, asked, turnOn, turnOff } = device;
  const { alerts } = shell.account;
  return {
    buttons: (
      <Segmented
        pressed
        label={alerts.label}
        options={[
          ["on", alerts.on],
          ["off", alerts.off],
        ]}
        value={state === "on" ? "on" : "off"}
        busy={busy}
        onChange={(chosen) => {
          if (chosen === "on") void turnOn();
          else turnOff();
        }}
      />
    ),
    note: state === "blocked" && !asked ? shell.messages.alerts.blocked : null,
  };
}

/** What the account's button opens: who is signed in, the theme, this device's alerts, and the way out. */
function Panel({ who, signOut }: { readonly who: string; readonly signOut: string | null }) {
  const alerts = useAlertsChoice();
  return (
    <>
      <PopoverNote>{whoWords(who)}</PopoverNote>
      <PopoverGroup label={shell.account.theme}>
        <ThemeChoice />
      </PopoverGroup>
      {alerts !== null && (
        <PopoverGroup label={shell.account.alerts.label} note={alerts.note}>
          {alerts.buttons}
        </PopoverGroup>
      )}
      {signOut !== null && (
        <PopoverLink href={signOut} onClick={forgetClients}>
          {shell.account.signOut}
        </PopoverLink>
      )}
    </>
  );
}

const isPerson = (who: string): boolean => who.includes("@");

/** Their name; a token's, System. */
const nameOf = (who: string): string => (isPerson(who) ? staffName(who) : whoWords(who));

/** On a phone: their initials at the top right, and the sheet they open, headed by their name. */
export function Account() {
  const [loaded] = useLoad(whoami);
  if (loaded.state !== "loaded") return null;
  const { signed_in_as: who, sign_out: signOut } = loaded.value;
  const initials = initialsOf(nameOf(who));
  return (
    <Popover label={shell.account.label(initials)} title={nameOf(who)} button={initials} look="box">
      {() => <Panel who={who} signOut={signOut} />}
    </Popover>
  );
}

/** At a desk: the navigation's foot, their name over their e-mail; a token's, System. */
export function FootAccount() {
  const [loaded] = useLoad(whoami);
  if (loaded.state !== "loaded") return null;
  const { signed_in_as: who, sign_out: signOut } = loaded.value;
  const name = nameOf(who);
  return (
    <NavAccount label={shell.account.named(name)} name={name} detail={isPerson(who) ? who : undefined}>
      {() => <Panel who={who} signOut={signOut} />}
    </NavAccount>
  );
}
