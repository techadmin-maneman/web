// The tools an agent has at Bolna: ours, by which it finds free times and books or moves a visit
// (docs/decisions/0481-an-agent-books-and-moves.md), and its own that passes a caller to Care. What holds a tool or our
// token is held against what we sent apart from the rest, as Bolna may give it back written another way.

import type { AgentSpec } from "../../policy/call-agents.ts";
import { booksDemos, movesVisits } from "../../policy/call-kinds.ts";
import { BOOK_DEMO, FREE_TIMES, MOVE_VISIT } from "../../policy/visit-words.ts";
import { PASSES_ON } from "../../policy/words-to-us.ts";
import type { Edited } from "./agents.ts";
import { differences, isEmpty, isObject, withoutValues } from "./bolna-held.ts";
import { ASKS_AT, type AsksUs, foundAt } from "./bolna-line.ts";

const LOOKING = {
  en: "One moment, I am looking at our free times near you. It takes a few seconds.",
  hi: "One moment, आपके पास के free times देखते हैं। इसमें कुछ seconds लगेंगे।",
};
/** Said before anything is done, so it never says booked. */
const PUTTING_IN = {
  en: "One moment, I am putting that in for you. It takes a few seconds.",
  hi: "One moment, आपकी request डालते हैं। इसमें कुछ seconds लगेंगे।",
};

type Fields = Readonly<Record<string, string>>;
interface OwnTool {
  readonly name: string;
  /** The end of its route's address (src/routes/hooks/call-bookings.ts). */
  readonly route: string;
  readonly when: string;
  readonly says: typeof LOOKING;
  /** What it sends, each with what that is; it may leave out what `may` has. */
  readonly needs: Fields;
  readonly may: Fields;
}

const REFERENCE = { reference: "The reference at the end of your words, whole and unchanged. Never ask for it" };
const PINCODE = { pincode: "The six figures of their pincode. Leave it out where they have not said one" };
const THE_TIME = {
  day: 'The "day" of the free time they said yes to, copied as it was given to you, such as 2026-01-31',
  time: 'The "time" of the same free time, copied as it was given to you, such as 14:30. Never what "said" has, or what you heard',
};
const MESSAGES = {
  messages: "yes or no: whether we may message them on WhatsApp. Leave it out where they did not answer",
};

/** The tools for what a kind may book. */
const ownTools = (books: AgentSpec["books"]): OwnTool[] => [
  ...(books === "none"
    ? []
    : [
        {
          ...{ name: FREE_TIMES, route: "times", says: LOOKING, needs: REFERENCE },
          when: "Gives our free times. Use it before you offer any time.",
          may: {
            day: "A day they ask for, written as 2026-01-31. Leave it out where they named none",
            ...(booksDemos(books) ? PINCODE : {}),
          },
        },
      ]),
  ...(booksDemos(books)
    ? [
        {
          ...{ name: BOOK_DEMO, route: "demo", says: PUTTING_IN, needs: { ...REFERENCE, ...THE_TIME } },
          when: "Books a demo at a free time you were given. Use it only once they said yes to that day and time.",
          may: { ...PINCODE, name: "Their first name. Leave it out where they have not said it", ...MESSAGES },
        },
      ]
    : []),
  ...(movesVisits(books)
    ? [
        {
          ...{ name: MOVE_VISIT, route: "move", says: PUTTING_IN, needs: { ...REFERENCE, ...THE_TIME } },
          when: "Moves their visit to a free time you were given. Use it only once they said yes to the new day and time.",
          may: MESSAGES,
        },
      ]
    : []),
];

/** https://www.bolna.ai/docs/tool-calling/custom-function-schema.md, all of it sent as text. */
const custom = ({ name, route, when, says, needs, may }: OwnTool, asks: AsksUs) => {
  const fields = Object.entries({ ...needs, ...may });
  return {
    tool: {
      ...{ name, key: "custom_task", description: when, pre_call_message: says },
      parameters: {
        type: "object",
        properties: Object.fromEntries(fields.map(([field, description]) => [field, { type: "string", description }])),
        required: Object.keys(needs),
      },
    },
    params: {
      ...{ method: "POST", url: `${asks.url}/${route}`, api_token: `Bearer ${asks.token}` },
      headers: { "Content-Type": "application/json" },
      param: Object.fromEntries(fields.map(([field]) => [field, `%(${field})s`])),
    },
  };
};

/** Bolna's own transfer tool, as https://www.bolna.ai/docs/api-reference/agent/v3/create.md has it. */
const passesOn = (careNumber: string) => ({
  tool: {
    ...{ name: PASSES_ON, key: "transfer_call" },
    description: "Passes the caller to Care, where your words say Care are there and they ask for a person.",
    parameters: {
      type: "object",
      properties: { call_sid: { type: "string", description: "unique call id" } },
      required: ["call_sid"],
    },
  },
  params: {
    ...{ method: "POST", url: null, api_token: null },
    param: JSON.stringify({ call_transfer_number: careNumber, call_sid: "%(call_sid)s" }),
  },
});

export function toolsOf({ books, toUs }: AgentSpec, asks: AsksUs | null) {
  const all = [
    ...(typeof toUs?.care_number === "string" ? [passesOn(toUs.care_number)] : []),
    ...(asks === null ? [] : ownTools(books).map((own) => custom(own, asks))),
  ];
  if (all.length === 0) return {};
  const tools_params = Object.fromEntries(all.map(({ tool, params }) => [tool.name, params]));
  return { api_tools: { tools: all.map(({ tool }) => tool), tools_params } };
}

const TOOLS_AT = "tasks.0.tools_config.api_tools";
export const HELD_APART: readonly string[] = [ASKS_AT, TOOLS_AT];
export const isHeldApart = (part: string): boolean => HELD_APART.some((path) => part.startsWith(path));
/** Our token may be given back masked, which is no change of anybody's. */
const isToken = (part: string): boolean => part === `${ASKS_AT}.source_auth_token` || part.endsWith(".api_token");

/** An object or a list may be given back as its JSON text: each is read as what it says. */
function unfolded(value: unknown): unknown {
  if (typeof value === "string" && /^[[{]/.test(value)) {
    try {
      return unfolded(JSON.parse(value));
    } catch {
      return value;
    }
  }
  if (Array.isArray(value)) return value.map(unfolded);
  return isObject(value)
    ? Object.fromEntries(Object.entries(value).map(([name, each]) => [name, unfolded(each)]))
    : value;
}

/** Whether a tool has something we never sent: a field with words of its own, another address, somebody told first. */
const hasMore = (ours: unknown, theirs: unknown): boolean =>
  isObject(theirs) &&
  Object.entries(theirs).some(([name, each]) => {
    const own = isObject(ours) ? ours[name] : undefined;
    return own === undefined || own === null ? !isEmpty(each) : hasMore(own, each);
  });

/** What of the two is not as we sent it, by the names of its settings alone: they hold our token and a number. */
export function changedApart(sent: unknown, held: unknown, notGiven: string[]): Edited[] {
  return HELD_APART.flatMap((path) => {
    const ours = foundAt(sent, path);
    if (ours === undefined) return [];
    const theirs = unfolded(foundAt(held, path));
    const missing: string[] = [];
    const isChanged =
      differences(unfolded(ours), theirs, path, missing).some(({ part }) => !isToken(part)) ||
      (path === TOOLS_AT && hasMore(unfolded(ours), theirs));
    notGiven.push(...missing.filter((part) => !isToken(part)));
    return isChanged ? [{ part: path, now: withoutValues(theirs) }] : [];
  });
}
