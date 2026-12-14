// What every console page says of the messages waiting on us (docs/decisions/0388-every-message-in-the-chat.md), read
// once for the page and all its parts, again every half minute while it is in view, and at once after a write: the
// banner, the count beside Messages, and this device's own alerts with the way to turn them on and off
// (docs/decisions/0412-message-alerts-beside-the-theme.md). What was chosen is kept in this browser alone.

import { useLiveLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, type MessageAlerts } from "../api.ts";
import { useAccess, useAccessSettled } from "./access.ts";
import { useCity } from "./city.ts";
import {
  keepMessageAlerts,
  notificationsHere,
  turnOffMessageAlerts,
  turnOnMessageAlerts,
  type OnThisPhone,
} from "./message-push.ts";

/** How often it is asked again: a message must reach a screen left open within the minute. */
const READ_EVERY_MS = 30_000;

interface Alerts {
  /** As last read, the banner's; null until it has been, and for a person who may not read chats. */
  readonly messages: MessageAlerts | null;
  /** The same once read for the header's city, the count's: another city's is never shown as this one's. */
  readonly inCity: MessageAlerts | null;
  /** This device's alerts, where a message would ring it: null where none would, or it can take none. */
  readonly device: {
    readonly state: OnThisPhone;
    /** Whether the state is the browser's answer to a tap on this page, rather than as the page found it. */
    readonly asked: boolean;
    /** Whether someone turned them off here: the banner asks no more. */
    readonly turnedOff: boolean;
    readonly busy: boolean;
    readonly turnOn: TurnOn;
    readonly turnOff: () => void;
  } | null;
}

/** Asks the browser, from the person's tap, and answers with what came of it; null while an ask is under way. */
type TurnOn = () => Promise<OnThisPhone | null>;

const NONE: Alerts = { messages: null, inCity: null, device: null };
const Read = createContext<Alerts>(NONE);

export const useMessageAlerts = (): Alerts => useContext(Read);

const notAsked = () => Promise.resolve({ ok: false, status: 0, requestId: null } as const);

const CHOSEN = "mm-ops-alerts";

/** What was chosen on this device; null while nobody has, or where the browser keeps nothing. */
function chosenHere(): string | null {
  try {
    return localStorage.getItem(CHOSEN);
  } catch {
    return null;
  }
}

function keepChosen(chosen: "on" | "off"): void {
  try {
    localStorage.setItem(CHOSEN, chosen);
  } catch {
    // Kept for this page alone.
  }
}

/** This device's alerts as the page finds them: off where they were turned off here, though the browser allows them. */
function alertsHere(): OnThisPhone {
  const allowed = notificationsHere();
  return allowed === "on" && chosenHere() === "off" ? "off" : allowed;
}

/** Whether this page has given the device's subscription again: once a load. */
let kept = false;

/** This device's alerts, for someone whose phones ring: given again as the console opens, where they are on. */
function useDevice(messages: MessageAlerts | null): Alerts["device"] {
  const [state, setState] = useState<OnThisPhone>(alertsHere);
  const [turnedOff, setTurnedOff] = useState(() => chosenHere() === "off");
  const [asked, setAsked] = useState(false);
  const [busy, once] = useOneAtATime();
  const key = messages?.rings === true ? messages.push_key : null;
  useEffect(() => {
    if (kept || key === null || state !== "on") return;
    kept = true;
    keepMessageAlerts(key).catch(() => undefined);
  }, [key, state]);
  if (key === null || state === "unsupported") return null;
  const choose = (choice: "on" | "off") => {
    keepChosen(choice);
    setTurnedOff(choice === "off");
  };
  const turnOn: TurnOn = async () => {
    let came: OnThisPhone | null = null;
    await once(async () => {
      came = await turnOnMessageAlerts(key);
      // Given just now, so not again this load.
      if (came === "on") {
        kept = true;
        choose("on");
      }
      setState(came);
      setAsked(true);
    });
    return came;
  };
  const turnOff = () =>
    void once(async () => {
      // Kept first: off here whatever comes of telling the API, and though the page is closed before it answers.
      choose("off");
      await turnOffMessageAlerts().catch(() => undefined);
      setState((was) => (was === "blocked" ? was : "off"));
      setAsked(false);
    });
  return { state, asked, turnedOff, busy, turnOn, turnOff };
}

export function MessageAlertsRead({ children }: { readonly children: ReactNode }) {
  const access = useAccess();
  const mayRead = useAccessSettled() && access.mayCall("GET /api/message-alerts");
  const { city } = useCity();
  const load = useCallback(() => (mayRead ? api.messageAlerts(city) : notAsked()), [mayRead, city]);
  const { loaded } = useLiveLoad(load, READ_EVERY_MS, `message alerts ${String(mayRead)} ${city ?? ""}`);
  const inCity = loaded.state === "loaded" ? loaded.value : null;
  const [messages, setMessages] = useState<MessageAlerts | null>(null);
  if (inCity !== null && inCity !== messages) setMessages(inCity);
  const device = useDevice(messages);
  return <Read value={{ messages, inCity, device }}>{children}</Read>;
}
