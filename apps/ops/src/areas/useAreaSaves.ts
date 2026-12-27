// Settings › Areas' writes (./Served.tsx): each change is sent as it is made, a row's from its drawer, the chosen rows'
// from their bar and a file's once its changes are read. One that would message people waiting, or that the bar
// asks about, waits on ops's yes (docs/decisions/0071-what-ops-see-before-a-setting-changes.md).

import { errorText } from "@maneman/web-kit/refusal";
import { useContext, useRef, useState } from "react";
import type { AreaChange, CityWaiting, ServedPincode } from "../api.ts";
import { afterSave, launchesIn } from "./served-draft.ts";
import { areasApi } from "./areas-api.ts";
import { areas } from "../content/areas.ts";
import { CitiesWaiting } from "./cities-waiting.ts";
import { newlyServed, OffCities, servedIn, switchedOnBy } from "./off-cities.tsx";

export interface Refused {
  readonly code: string;
  readonly changes: readonly AreaChange[];
  /** The pincodes, where others were sent beside them. */
  readonly of: string | null;
}

/** How the changes sent from the page went: the last taken, and those refused, each said until another is made. */
export interface Went {
  readonly saved: {
    readonly nth: number;
    readonly changed: number;
    readonly alerted: number;
    readonly of: string | null;
  } | null;
  readonly failed: readonly Refused[];
}

const NOTHING: Went = { saved: null, failed: [] };

/** Tells saves sent close together apart: each by its pincodes, for as long as any of them is out. */
function useCrowd() {
  const crowd = useRef({ out: 0, isCrowded: false });
  return (changes: readonly AreaChange[]) => {
    const now = crowd.current;
    if (now.out === 0) now.isCrowded = false;
    now.out += 1;
    if (now.out > 1) now.isCrowded = true;
    return (): string | null => {
      now.out -= 1;
      return now.isCrowded ? areas.served.named(changes.map((each) => each.pincode)) : null;
    };
  };
}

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

const refusedFor = (code: string | null) => (code === null ? null : errorText(areas.served.errors, { code }));

/** Changes the pincodes the page shows, as a write left them, until they are read again. */
export type ChangePincodes = (change: (now: readonly ServedPincode[]) => readonly ServedPincode[]) => void;

export function useAreaSaves(
  pincodes: readonly ServedPincode[],
  setPincodes: ChangePincodes,
  /** Saved, and whether a question is still open, which what is chosen stays for. */
  onSaved: (changes: readonly AreaChange[], isAsking: boolean) => void,
) {
  const [went, setWent] = useState(NOTHING);
  const joins = useCrowd();
  const [asking, setAsking] = useState<Asking | null>(null);
  /** How the question's own changes stand: on their way, or refused. */
  const [answer, setAnswer] = useState<{ readonly code: string | null } | null>(null);
  /** The saves not answered yet: one may be sent from a drawer while a file's is on its way. */
  const [out, setOut] = useState<readonly (readonly AreaChange[])[]>([]);
  // The question open as an answer comes, which may be to another change than the one it asks about.
  const open = useRef<Asking | null>(null);
  const { off, switchedOn } = useContext(OffCities);
  const { waiting, told } = useContext(CitiesWaiting);

  const ask = (question: Asking | null) => {
    open.current = question;
    setAsking(question);
    setAnswer(null);
  };

  /** Sends changes: the page's, or those `from` a question, which alone hears how they went and closes on it. */
  const send = async (changes: readonly AreaChange[], from: Asking | null, notReadyReason?: string) => {
    const switching = switchedOnBy(pincodes, changes, off);
    const serving = servedIn(pincodes, changes);
    /** Whether this, once saved, leaves a question of old settings, or of people it has told itself. */
    const outdates = (asked: Asking) =>
      asked.changes.some((one) => changes.some((each) => each.pincode === one.pincode)) ||
      servedIn(pincodes, asked.changes).some((city) => serving.includes(city));
    if (from === null) setWent(NOTHING);
    else setAnswer({ code: null });
    const leaves = joins(changes);
    setOut((now) => [...now, changes]);
    const answered = await areasApi.setServiceArea(changes, notReadyReason);
    setOut((now) => now.filter((each) => each !== changes));
    const of = leaves();
    const isAsked = from !== null && open.current === from;
    if (!answered.ok) {
      // One that needs a reason to go ahead is given it on the page (./NotReady.tsx); any other is said in its question.
      if (isAsked && answered.code !== "not_ready") {
        setAnswer({ code: answered.code });
        return;
      }
      if (isAsked) ask(null);
      setWent((now) => ({ ...now, failed: [...now.failed, { code: answered.code, changes, of }] }));
      return;
    }
    if (isAsked || (open.current !== null && outdates(open.current))) ask(null);
    setPincodes((held) => afterSave(held, changes));
    if (switching.length > 0) switchedOn(switching);
    if (serving.length > 0) told(serving);
    const { changed, alerted } = answered.body;
    setWent((now) => ({ ...now, saved: { nth: (now.saved?.nth ?? 0) + 1, changed, alerted, of } }));
    onSaved(changes, open.current !== null);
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
    setWent(NOTHING);
    if (launching.length > 0 || question !== null) ask({ changes, launching, inCities, question, switching });
    // A row or a file that would switch a city on asks as the bar does, naming what it serves.
    else if (switching.length > 0)
      ask({ changes, launching, inCities, question: serveQuestion(pincodes, changes), switching });
    else void send(changes, null);
  };

  /** What is given up goes with the question it waits on, and with the refusal it could be sent again from. */
  const putAside = (given: (changes: readonly AreaChange[]) => boolean) => {
    if (asking !== null && given(asking.changes)) ask(null);
    setWent((now) => ({ ...now, failed: now.failed.filter((each) => !given(each.changes)) }));
  };

  return {
    went,
    out,
    asking,
    busy: answer !== null && answer.code === null,
    /** Why the changes asked about were refused, said in their question alone. */
    refused: refusedFor(answer?.code ?? null),
    putAside,
    send,
    commit,
    cancel: () => {
      ask(null);
    },
  };
}

export type AreaSaves = ReturnType<typeof useAreaSaves>;
