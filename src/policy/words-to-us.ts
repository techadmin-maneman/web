// What the agent that answers our line is told beside its kind's own words (docs/decisions/0472-the-main-line-answered.md). It has no
// script and no questions a call brings, so what it finds out is in its words, and whether Care can take the call is told
// as somebody calls.

import type { Find } from "./call-kinds.ts";
import type { CallRules } from "./call-rules.ts";

/** What each call is told of Care: whether they can be passed to them now. Anything else, or nothing, is away. */
export const CARE_THERE = "there";
export const CARE_AWAY = "away";

/** The tool that passes a call on, by the name its words have it by. */
export const PASSES_ON = "transfer_call";

/** The rules ops set that its words and its tool are made of. */
export type RulesToUs = Pick<CallRules, "care_number" | "away_en" | "away_hi">;

const PURPOSE = [
  "They called us. Find out why, and help them with what you know.",
  "If they ask what anything costs, say no price and no range: the technician tells them at the demo.",
].join("\n");
const PROBLEM = [
  "# If something is wrong with the hair patch they wear",
  "Ask what is wrong and since when, one question at a time, and say Care will be told today.",
].join("\n\n");
export const FOR_CARE = "If they ask for a person, or for Care";
const ASKS_FOR_CARE = [
  `# ${FOR_CARE}`,
  "Do what follows here too where they want to cancel a visit, or want one booked or moved and you cannot do it, whatever is said above of a call back.",
].join("\n\n");

const askedOf = (find: Find): string =>
  find.type === "one_of" ? `- ${find.name}: ${find.options.join(", ")}` : `- ${find.name}`;

const awayWords = ({ away_en: en, away_hi: hi }: RulesToUs): string =>
  [
    "say this, in the language you are speaking:",
    `English: "${en}"`,
    `Hindi: "${hi}"`,
    "Then ask when they would like to be called back, and say the day and the time back to them.",
  ].join("\n");

type Part = { readonly text: string } | { readonly slot: "care" };

/** All of it, between the kind's own words and what is known of the caller. */
export function wordsToUs(finds: readonly Find[], rules: RulesToUs, plain: (text: string) => string): Part[] {
  const said = plain(awayWords(rules));
  const asked = finds.length === 0 ? [] : ["# What to find out, where it fits", plain(finds.map(askedOf).join("\n"))];
  const before = [PURPOSE, ...asked, PROBLEM, ASKS_FOR_CARE].join("\n\n");
  if (rules.care_number === null)
    return [{ text: `${before}\n\nNobody can take the call, and you cannot pass it on: ${said}` }];
  return [
    { text: `${before}\n\nCare now: ` },
    { slot: "care" },
    {
      text: [
        `\n\nOnly where that says "${CARE_THERE}", say you are passing them to Care, then use ${PASSES_ON}.`,
        `Where it says anything else, or nothing, never use ${PASSES_ON}, and ${said}`,
      ].join("\n"),
    },
  ];
}
