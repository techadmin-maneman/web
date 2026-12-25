// Settings › Areas' writes (./Served.tsx): each change is sent as it is made, a row's from its drawer, the chosen rows'
// from their bar and a file's once its changes are read. One that would message people waiting, or that the bar
// asks about, waits on ops's yes (docs/decisions/0071-what-ops-see-before-a-setting-changes.md).

import { useContext, useState } from "react";
import type { AreaChange, CityWaiting, ServedPincode } from "../api.ts";
import { afterSave, launchesIn } from "./served-draft.ts";
import { areasApi } from "./areas-api.ts";
import { areas } from "../content.ts";
import { CitiesWaiting } from "./cities-waiting.ts";
import { newlyServed, OffCities, servedIn, switchedOnBy } from "./off-cities.tsx";

export type Saving =
  | { readonly step: "idle" | "saving" }
  | { readonly step: "saved"; readonly changed: number; readonly alerted: number }
  | { readonly step: "failed"; readonly code: string; readonly changes: readonly AreaChange[] };

/** Changes waiting on ops's yes: the launch check where they would message people, else the bar's own question. */
export interface Asking {
  readonly changes: readonly AreaChange[];
  readonly launching: readonly ServedPincode[];
  /** Those waiting in their cities with no pincode given, once a city. */
  readonly inCities: readonly CityWaiting[];
  readonly question: string | null;
  /** The cities switched off that serving these switches on. */
  readonly switching: readonly string[];
}

/** "Serve 2 pincodes in Gurgaon?", as the bar asks it. */
function serveQuestion(pincodes: readonly ServedPincode[], changes: readonly AreaChange[]): string {
  const cities = servedIn(pincodes, changes);
  const named = cities.length < 2 ? (cities[0] ?? "") : `${cities.slice(0, -1).join(", ")} and ${cities.at(-1) ?? ""}`;
  return areas.served.chosen.serveCheck(newlyServed(pincodes, changes).length, named);
}

/** Changes the pincodes the page shows, as a write left them, until they are read again. */
export type ChangePincodes = (change: (now: readonly ServedPincode[]) => readonly ServedPincode[]) => void;

export function useAreaSaves(
  pincodes: readonly ServedPincode[],
  setPincodes: ChangePincodes,
  onSaved: (changes: readonly AreaChange[]) => void,
) {
  const [saving, setSaving] = useState<Saving>({ step: "idle" });
  const [asking, setAsking] = useState<Asking | null>(null);
  /** The saves not answered yet: one may be sent from a drawer while a file's is on its way. */
  const [out, setOut] = useState<readonly (readonly AreaChange[])[]>([]);
  const { off, switchedOn } = useContext(OffCities);
  const { waiting, told } = useContext(CitiesWaiting);

  const send = async (changes: readonly AreaChange[], notReadyReason?: string) => {
    const switching = switchedOnBy(pincodes, changes, off);
    const serving = servedIn(pincodes, changes);
    /** Whether this, once saved, leaves a question of old settings, or of people it has told itself. */
    const outdates = (asked: Asking) =>
      asked.changes.some((one) => changes.some((each) => each.pincode === one.pincode)) ||
      servedIn(pincodes, asked.changes).some((city) => serving.includes(city));
    setSaving({ step: "saving" });
    setOut((now) => [...now, changes]);
    const answer = await areasApi.setServiceArea(changes, notReadyReason);
    setOut((now) => now.filter((each) => each !== changes));
    setAsking((now) => (now === null || now.changes === changes || (answer.ok && outdates(now)) ? null : now));
    if (!answer.ok) {
      setSaving({ step: "failed", code: answer.code, changes });
      return;
    }
    setPincodes((held) => afterSave(held, changes));
    if (switching.length > 0) switchedOn(switching);
    if (serving.length > 0) told(serving);
    setSaving({ step: "saved", changed: answer.body.changed, alerted: answer.body.alerted });
    onSaved(changes);
  };

  /**
   * Sends the changes at once, unless they would message people waiting, switch a city on, or come with a question to
   * ask first.
   */
  const commit = (changes: readonly AreaChange[], question: string | null = null) => {
    if (changes.length === 0) return;
    const launching = launchesIn(pincodes, changes, waiting);
    const serving = servedIn(pincodes, changes);
    const inCities = waiting.filter((each) => serving.includes(each.city) && each.waiting > 0);
    const switching = switchedOnBy(pincodes, changes, off);
    if (launching.length > 0 || question !== null) setAsking({ changes, launching, inCities, question, switching });
    // A row or a file that would switch a city on asks as the bar does, naming what it serves.
    else if (switching.length > 0)
      setAsking({ changes, launching, inCities, question: serveQuestion(pincodes, changes), switching });
    else void send(changes);
  };

  /** What is given up goes with the question it waits on, and with the refusal it could be sent again from. */
  const putAside = (given: (changes: readonly AreaChange[]) => boolean) => {
    if (asking !== null && given(asking.changes)) setAsking(null);
    if (saving.step === "failed" && given(saving.changes)) setSaving({ step: "idle" });
  };

  return {
    saving,
    out,
    busy: out.length > 0,
    asking,
    putAside,
    send,
    commit,
    cancel: () => {
      setAsking(null);
    },
  };
}
