// Every state a kind's agent can stand in, by each thing its page and the list say of it (apps/ops/src/call-kinds/): said
// where it is so, and nowhere else. The states are what the server says (../fixtures/agent-standings.ts, held to it by
// ../worker/calls/agent-table-rows.ts). Every person and word is made up.

import { act, createElement, type FunctionComponent } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { isOnCalls, type Agent } from "../../apps/ops/src/call-kinds/agent-state.ts";
import { KindScreen } from "../../apps/ops/src/call-kinds/KindScreen.tsx";
import { KindsScreen } from "../../apps/ops/src/call-kinds/KindsScreen.tsx";
import type { Kind, KindListed } from "../../apps/ops/src/call-kinds/kinds-api.ts";
import { PageHead, type RecordHead } from "../../apps/ops/src/frame/PageHead.tsx";
import { newKind } from "../../src/policy/call-kinds.ts";
import { STANDINGS, type Standing } from "../fixtures/agent-standings.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

/** 4:32 pm in India, a Sunday. */
const NOW = "2026-12-20T11:02:00.000Z";
const EARLIER = "2026-12-20T10:42:00.000Z";
const did = { by: "asha@team.test", at: "2026-12-10T06:00:00.000Z" };
const LIVE = {
  ...newKind("growth"),
  ...{ opening_en: "Hello {{1}}.", opening_hi: "नमस्ते {{1}}", voice: "asha" as const, brief: "Ask one thing." },
};

const OUTSIDE = {
  "as we left it": null,
  "our words changed there, and not back": { back: null, part: "brief" },
  "our words changed there, and put back": { back: EARLIER, part: "brief" },
  "something else changed there, and not back": { back: null, part: "other" },
} as const;
type Outside = keyof typeof OUTSIDE;

/** What is so of a kind in a state, by which the words are judged. */
function truthOf(standing: Standing, outside: Outside) {
  const { goesBy, ...agent } = STANDINGS[standing];
  const changed = OUTSIDE[outside];
  const isTheirs = changed?.back === null;
  // One whose words are not back is on its way to them, as the server says.
  const state = isTheirs && agent.state === "up_to_date" ? "updating" : agent.state;
  return { ...agent, state, goesBy: goesBy !== "none" && isTheirs ? "theirs" : goesBy, isTheirs, changed };
}
type Truth = ReturnType<typeof truthOf>;

const agentOf = ({ state, waits, isSynced, fault, changed }: Truth): Agent => ({
  ...{ state, waits, synced: isSynced ? EARLIER : null },
  fault: fault === null ? null : { why: fault, over: fault === "too_long" ? 40 : null, again: false, since: EARLIER },
  changed_outside:
    changed === null
      ? null
      : {
          found: EARLIER,
          put_back: changed.back,
          parts: [{ part: changed.part, now: changed.part === "brief" ? "Ask." : "" }],
        },
});

/** Each thing the page says of the agent or of what calls go by, and when it is so. */
const SAID: readonly (readonly [string, (truth: Truth, hasDraft: boolean) => boolean])[] = [
  ["On calls now", ({ goesBy }, hasDraft) => hasDraft && goesBy === "approved"],
  ["Up to date, 4:12 pm", ({ goesBy }) => goesBy === "approved"],
  ["Calls use the words before", ({ goesBy }) => goesBy === "before"],
  ["Calls wait for it", ({ goesBy }) => goesBy === "none"],
  ["We try again every 15 minutes", ({ fault }) => fault === "unreachable"],
  ["The call provider refused these words", ({ fault }) => fault === "refused"],
  ["too long for a call", ({ fault }) => fault === "too_long"],
  ["Changed outside the console", ({ changed }) => changed !== null],
  // Ours is on its way back but where the newest words wait for somebody, whose turn it is.
  ["being put back", ({ isTheirs, state }) => isTheirs && state !== "not_updated"],
  ["and put back", ({ changed, isTheirs }) => changed !== null && !isTheirs],
];
const BUTTONS: readonly (readonly [string, (truth: Truth) => boolean])[] = [
  ["Try again", ({ fault }) => fault === "refused"],
  ["Change brief", ({ fault }) => fault === "too_long"],
  ["See what changed", ({ changed }) => changed?.part === "brief"],
];
const BADGES = { up_to_date: null, updating: "Updating", getting_ready: "Getting ready", not_updated: "Not updated" };
const LISTED: readonly (readonly [string, (truth: Truth) => boolean])[] = [
  ["Refused by the call provider", ({ fault }) => fault === "refused"],
  ["Shorten the brief", ({ fault }) => fault === "too_long"],
  ["See what changed outside", ({ changed, state }) => changed?.part === "brief" && state !== "not_updated"],
];

let kind: Kind;
let listed: KindListed;
let page: HTMLDivElement;
/** What the page has the frame draw beside its name. */
let head: RecordHead | undefined;
let root: Root;
beforeEach(() => {
  openDialogsAsJsdomCan();
  vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date", "setInterval", "clearInterval"] });
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string) => {
      const { pathname } = new URL(url, "https://ops.maneman.test");
      if (pathname === "/api/whoami") return Promise.reject(new TypeError("not asked here"));
      return Promise.resolve(
        Response.json(pathname === "/api/call-kinds" ? { kinds: [listed], teams: ["growth"] } : { kind }),
      );
    }),
  );
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const nothing = () => undefined;
const FRAME = {
  ...{ setSub: nothing, setOver: nothing, setRecord: nothing, setHeading: nothing, actions: null, aside: null },
  setRecordHead: (given: RecordHead | undefined) => {
    head = given ?? head;
  },
};
async function textOf<Props extends object>(screen: FunctionComponent<Props>, props: Props): Promise<string> {
  act(() => {
    const drawn = createElement(screen, { ...props, key: crypto.randomUUID() });
    root.render(createElement(PageHead.Provider, { value: FRAME }, drawn));
  });
  for (let turn = 0; turn < 4; turn += 1) await answered();
  const beside = [...(head?.badges.map(({ words }) => words) ?? []), ...(head?.facts ?? [])];
  return [page.textContent, ...beside].join("\n").replaceAll("\u00a0", " ");
}

it.each(Object.keys(STANDINGS) as Standing[])("says of an agent %s only what is so", async (standing) => {
  const wrong: string[] = [];
  for (const outside of Object.keys(OUTSIDE) as Outside[])
    for (const hasDraft of [false, true]) {
      const truth = truthOf(standing, outside);
      const agent = agentOf(truth);
      const say = (what: string, is: boolean, should: boolean) => {
        const when = `${outside}, ${hasDraft ? "with a draft" : "with none"}`;
        if (is !== should) wrong.push(`${when}: ${what} is ${is ? "" : "not "}said`);
      };
      const live = { version: 1, shape: LIVE, set: did, approved: did };
      kind = {
        ...{ id: "demo_booking", name: "Demo booking", team: "growth", mine: true, retired: null, keeps: false },
        ...{ used_by: [], held_by: [], history: [], files: [], too_long: null, agent, live },
        draft: hasDraft ? { version: 2, shape: { ...LIVE, brief: "Ask two." }, set: did, approved: null } : null,
        revision: "11111111-1111-4111-8111-000000000001",
      };
      const said = await textOf(KindScreen, { kindId: "demo_booking" });
      const buttons = [...page.querySelectorAll("button")].map((each) => each.textContent);
      for (const [words, isSo] of SAID) say(words, said.includes(words), isSo(truth, hasDraft));
      for (const [words, isSo] of BUTTONS) say(words, buttons.includes(words), isSo(truth));
      // What a draft let go leaves, and what stands of a part, are said by this too.
      say("that calls go by the version approved", isOnCalls(kind), truth.goesBy === "approved");
      const badge = BADGES[truth.state];
      const badges = head?.badges.map(({ words }) => words) ?? [];
      say("On", badges.includes("On"), truth.goesBy !== "none");
      for (const each of Object.values(BADGES)) if (each !== null) say(each, badges.includes(each), each === badge);

      const { state, fault, changed } = truth;
      listed = {
        ...{ id: "demo_booking", name: "Demo booking", team: "growth", retired: false, approved: true, missing: [] },
        changed: hasDraft,
        agent: { state, why: fault, changed_outside: changed?.part === "brief" },
      };
      const row = await textOf(KindsScreen, {});
      for (const [words, isSo] of LISTED) say(`in the list, ${words}`, row.includes(words), isSo(truth));
      for (const each of Object.values(BADGES))
        if (each !== null) say(`in the list, ${each}`, row.includes(each), each === badge);
    }
  expect(wrong).toEqual([]);
});
