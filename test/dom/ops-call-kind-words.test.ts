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
import { triesFor } from "./kind-not-tried.ts";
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
  "something else changed there, and put back": { back: EARLIER, part: "other" },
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

const LONG = { pages: 3, longest: { id: "library_questions", name: "Demo questions" } };
const agentOf = ({ state, waits, isSynced, fault, again = false, changed }: Truth): Agent => ({
  ...{ state, waits, synced: isSynced ? EARLIER : null },
  fault: fault === null ? null : { why: fault, too_long: fault === "too_long" ? LONG : null, again, since: EARLIER },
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
  ["Up to date, 4:12 pm", ({ goesBy }) => goesBy === "approved"],
  ["Calls use the words before", ({ goesBy }) => goesBy === "before"],
  ["Calls wait for it", ({ goesBy }) => goesBy === "none"],
  ["We try again every 15 minutes", ({ fault }) => fault === "unreachable"],
  ["refused these words", ({ fault, again }, hasDraft) => fault === "refused" && again !== true && !hasDraft],
  ["refused the approved words at", ({ fault, again }, hasDraft) => fault === "refused" && again !== true && hasDraft],
  ["Refused again", ({ again }, hasDraft) => again === true && !hasDraft],
  ["refused the approved words again", ({ again }, hasDraft) => again === true && hasDraft],
  ["The library items are too long together, by about 3 pages", ({ fault }) => fault === "too_long"],
  ["Changed outside the console", ({ changed }) => changed !== null],
  // Ours is on its way back but where the newest words wait for somebody, whose turn it is.
  ["being put back", ({ isTheirs, state }) => isTheirs && state !== "not_updated"],
  ["and put back", ({ changed, isTheirs }) => changed !== null && !isTheirs],
];
interface Seen {
  readonly hasDraft: boolean;
  readonly mine: boolean;
}
const BUTTONS: readonly (readonly [string, (truth: Truth, seen: Seen) => boolean])[] = [
  ["Try again", ({ fault }, { mine }) => fault === "refused" && mine],
  ["See what changed", ({ changed }) => changed?.part === "brief"],
  // The versions to see, beside a draft: ours is on calls, or only approved.
  ["On calls now", ({ goesBy }, { hasDraft }) => hasDraft && goesBy === "approved"],
  ["Approved", ({ goesBy }, { hasDraft }) => hasDraft && goesBy !== "approved"],
];
const BADGES = { up_to_date: null, updating: "Updating", getting_ready: "Getting ready", not_updated: "Not updated" };
/** What is to be done, in the list: of its draft where it has one, else of its agent. */
const LISTED: readonly (readonly [string, (truth: Truth, hasDraft: boolean) => boolean])[] = [
  ["Draft to approve", (_truth, hasDraft) => hasDraft],
  ["Refused by the call provider", ({ fault }, hasDraft) => !hasDraft && fault === "refused"],
  ["The library items are too long together", ({ fault }, hasDraft) => !hasDraft && fault === "too_long"],
  [
    "See what changed outside",
    ({ changed, state }, hasDraft) => !hasDraft && changed?.part === "brief" && state !== "not_updated",
  ],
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
      if (pathname.endsWith("/tries")) return Promise.resolve(Response.json(triesFor(kind)));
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

const say = (wrong: string[], when: string) => (what: string, is: boolean, should: boolean) => {
  if (is !== should) wrong.push(`${when}: ${what} is ${is ? "" : "not "}said`);
};
const kindOf = (agent: Agent | null, { hasDraft, mine }: Seen, retired: typeof did | null = null): Kind => ({
  ...{ id: "demo_booking", name: "Demo booking", team: "growth", mine, retired, keeps: false },
  ...{ used_by: [], held_by: [], history: [], files: [], too_long: null, agent },
  live: { version: 1, shape: LIVE, set: did, approved: did },
  draft: hasDraft ? { version: 2, shape: { ...LIVE, brief: "Ask two." }, set: did, approved: null } : null,
  revision: "11111111-1111-4111-8111-000000000001",
});
const buttons = () => [...page.querySelectorAll("button")].map((each) => each.textContent);

it.each(Object.keys(STANDINGS) as Standing[])("says of an agent %s only what is so", async (standing) => {
  const wrong: string[] = [];
  for (const outside of Object.keys(OUTSIDE) as Outside[])
    for (const hasDraft of [false, true])
      for (const mine of [true, false]) {
        const truth = truthOf(standing, outside);
        const seen = { hasDraft, mine };
        const when = `${outside}, ${hasDraft ? "with a draft" : "with none"}, ${mine ? "theirs to change" : "to look at"}`;
        const says = say(wrong, when);
        kind = kindOf(agentOf(truth), seen);
        const said = await textOf(KindScreen, { kindId: "demo_booking" });
        for (const [words, isSo] of SAID) says(words, said.includes(words), isSo(truth, hasDraft));
        for (const [words, isSo] of BUTTONS) says(words, buttons().includes(words), isSo(truth, seen));
        // What a draft let go leaves, and what stands of a part, are said by this too.
        says("that calls go by the version approved", isOnCalls(kind), truth.goesBy === "approved");
        const badge = BADGES[truth.state];
        const badges = head?.badges.map(({ words }) => words) ?? [];
        says("On", badges.includes("On"), truth.goesBy !== "none");
        for (const each of Object.values(BADGES)) if (each !== null) says(each, badges.includes(each), each === badge);
      }
  expect(wrong).toEqual([]);
});

it.each(Object.keys(STANDINGS) as Standing[])(
  "says of an agent %s only what is so in the list, at a desk and on a phone",
  async (standing) => {
    const wrong: string[] = [];
    for (const isPhone of [false, true]) {
      const nobody = { addEventListener: nothing, removeEventListener: nothing };
      vi.stubGlobal("matchMedia", () => ({ matches: isPhone, ...nobody }));
      for (const outside of Object.keys(OUTSIDE) as Outside[])
        for (const hasDraft of [false, true]) {
          const truth = truthOf(standing, outside);
          const { state, fault, changed } = truth;
          const says = say(
            wrong,
            `${isPhone ? "phone" : "desk"}, ${outside}, ${hasDraft ? "with a draft" : "with none"}`,
          );
          listed = {
            ...{
              id: "demo_booking",
              name: "Demo booking",
              team: "growth",
              retired: false,
              last_test: null,
              approved: true,
              missing: [],
            },
            changed: hasDraft,
            agent: { state, why: fault, changed_outside: changed?.part === "brief" },
          };
          const row = await textOf(KindsScreen, {});
          says("its name", row.includes("Demo booking"), true);
          for (const [words, isSo] of LISTED) says(words, row.includes(words), isSo(truth, hasDraft));
          for (const each of Object.values(BADGES))
            if (each !== null) says(each, row.includes(each), each === BADGES[state]);
          says("Try again", buttons().includes("Try again"), fault === "refused" && !isPhone);
        }
    }
    expect(wrong).toEqual([]);
  },
);

it.each([
  ["retired", did],
  ["at no provider", null],
] as const)("says nothing of an agent where there is none, as its kind is %s", async (_why, retired) => {
  const wrong: string[] = [];
  for (const hasDraft of [false, true]) {
    kind = kindOf(null, { hasDraft, mine: true }, retired);
    const said = await textOf(KindScreen, { kindId: "demo_booking" });
    const says = say(wrong, hasDraft ? "with a draft" : "with none");
    for (const [words] of SAID) says(words, said.includes(words), false);
    for (const each of Object.values(BADGES)) if (each !== null) says(each, said.includes(each), false);
    for (const words of ["Try again", "See what changed"]) says(words, buttons().includes(words), false);
  }
  expect(wrong).toEqual([]);
});
