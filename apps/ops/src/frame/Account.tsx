// Who is signed in: at a desk in the navigation's foot, their initials, name and e-mail; on a phone their initials at
// the top right. Either opens their e-mail, the theme, the message alerts of the device in hand, and the way out, which
// ends the Cloudflare Access session, the only session the console has.

import { Popover, PopoverGroup, PopoverLink, PopoverNote } from "@maneman/ui/Popover";
import { NavAccount } from "@maneman/ui/SideNav";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { useLoad } from "@maneman/ui/useLoad";
import type { ReactNode } from "react";
import { shell } from "../content.ts";
import { whoami } from "../lib/access.ts";
import { forgetClients } from "../lib/client-search.ts";
import { useMessageAlerts } from "../lib/message-alerts.tsx";
import { THEMES, useTheme } from "../lib/theme.ts";
import { nameParts, staffName, whoWords } from "../lib/who.ts";

/** "aditya.kumar@maneman.in" reads "AK", and "ops@maneman.in" "OP". */
function initialsOf(who: string): string {
  const [first = "", second = ""] = nameParts(who);
  const letters = second === "" ? first.slice(0, 2) : `${first.slice(0, 1)}${second.slice(0, 1)}`;
  return letters.toUpperCase();
}

/** The themes, a button each, the one in force pressed: here and in More's "You". */
export function ThemeButtons() {
  const [theme, choose] = useTheme();
  return THEMES.map((each) => (
    <ToggleButton
      key={each}
      pressed={theme === each}
      onClick={() => {
        choose(each);
      }}
    >
      {shell.account.themes[each]}
    </ToggleButton>
  ));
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
      <>
        <ToggleButton pressed={state === "on"} aria-busy={busy || undefined} onClick={() => void turnOn()}>
          {alerts.on}
        </ToggleButton>
        <ToggleButton pressed={state !== "on"} aria-busy={busy || undefined} onClick={turnOff}>
          {alerts.off}
        </ToggleButton>
      </>
    ),
    note: state === "blocked" && !asked ? shell.messages.alerts.blocked : null,
  };
}

function AlertsChoice() {
  const choice = useAlertsChoice();
  if (choice === null) return null;
  return (
    <PopoverGroup label={shell.account.alerts.label} note={choice.note}>
      {choice.buttons}
    </PopoverGroup>
  );
}

function ThemeChoice() {
  return (
    <PopoverGroup label={shell.account.theme}>
      <ThemeButtons />
    </PopoverGroup>
  );
}

/** What the account's button opens: who is signed in, the theme, this device's alerts, and the way out. */
function Panel({ who, signOut }: { readonly who: string; readonly signOut: string | null }) {
  return (
    <>
      <PopoverNote>{whoWords(who)}</PopoverNote>
      <ThemeChoice />
      <AlertsChoice />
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
  const initials = initialsOf(whoWords(who));
  return (
    <Popover label={shell.account.label(initials)} title={nameOf(who)} button={initials}>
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
    <NavAccount
      label={shell.account.named(name)}
      initials={initialsOf(whoWords(who))}
      name={name}
      detail={isPerson(who) ? who : undefined}
    >
      {() => <Panel who={who} signOut={signOut} />}
    </NavAccount>
  );
}
