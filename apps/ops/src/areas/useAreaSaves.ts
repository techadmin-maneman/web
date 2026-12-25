// Settings › Areas' writes (./Served.tsx): each change is sent as it is made, a row's from its drawer, the chosen rows'
// from their bar and a file's once its changes are read. One that would message people waiting, or that the bar
// asks about, waits on ops's yes (docs/decisions/0071-what-ops-see-before-a-setting-changes.md).

import { errorText } from "@maneman/web-kit/refusal";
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
interface Asking {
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

export function useAreaSaves(pincodes: readonly ServedPincode[], setPincodes: ChangePincodes, onSaved: () => void) {
  const [saving, setSaving] = useState<Saving>({ step: "idle" });
  const [asking, setAsking] = useState<Asking | null>(null);
  const { off, switchedOn } = useContext(OffCities);
  const { waiting, told } = useContext(CitiesWaiting);

  const send = async (changes: readonly AreaChange[], notReadyReason?: string) => {
    const switching = switchedOnBy(pincodes, changes, off);
    const serving = servedIn(pincodes, changes);
    setSaving({ step: "saving" });
    const answer = await areasApi.setServiceArea(changes, notReadyReason);
    if (!answer.ok) {
      // One that needs a reason to go ahead is given it on the page (./NotReady.tsx); any other is said in the question.
      if (answer.code === "not_ready") setAsking(null);
      setSaving({ step: "failed", code: answer.code, changes });
      return;
    }
    setAsking(null);
    setPincodes((held) => afterSave(held, changes));
    if (switching.length > 0) switchedOn(switching);
    if (serving.length > 0) told(serving);
    setSaving({ step: "saved", changed: answer.body.changed, alerted: answer.body.alerted });
    onSaved();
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
    setSaving({ step: "idle" });
    if (launching.length > 0 || question !== null) setAsking({ changes, launching, inCities, question, switching });
    // A row or a file that would switch a city on asks as the bar does, naming what it serves.
    else if (switching.length > 0)
      setAsking({ changes, launching, inCities, question: serveQuestion(pincodes, changes), switching });
    else void send(changes);
  };

  // Why the change asked about was refused, said in its question and not on the page beneath it too.
  const refused =
    asking !== null && saving.step === "failed" ? errorText(areas.served.errors, { code: saving.code }) : null;
  return {
    saving: refused === null ? saving : ({ step: "idle" } as const),
    refused,
    asking,
    send,
    commit,
    cancel: () => {
      setAsking(null);
      setSaving({ step: "idle" });
    },
  };
}

export type AreaSaves = ReturnType<typeof useAreaSaves>;
