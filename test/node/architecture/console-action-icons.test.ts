// Every button in the ops console says what it does one way: the main act of a page or a drawer, and the last press of
// what cannot be undone, in words; any other as the icon of its verb, from VERBS, its words its name and its tip; and
// one whose verb has no icon in words, asked for with `words` (docs/decisions/0460-the-main-act-in-words.md). A record's
// own name, or a piece of content, is a TextButton, and each file that has one is counted here.

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { VERBS } from "../../../packages/brand/action-icons.ts";

const ROOT = "apps/ops/src";
const BUTTONS = new Set([
  "Button",
  "RowButton",
  "DrawerButton",
  "ButtonLink",
  "OpsButtonLink",
  "PostHogLink",
  "IconButton",
]);
const COMPONENT = /<([A-Z][A-Za-z]*)(?![A-Za-z])/g;

/** The records' names and pieces of content in each file. */
const NAMES: Readonly<Record<string, number>> = {
  "activity/Entries.tsx": 2,
  "areas/Waiting.tsx": 2,
  "call-kinds/KindRows.tsx": 1,
  "campaign-links/CampaignLinksScreen.tsx": 2,
  "care/ChatPhoto.tsx": 1,
  "care/TeamTable.tsx": 1,
  "cities/CityList.tsx": 1,
  "cohorts/LeadGroups.tsx": 3,
  "cohorts/PosthogCohorts.tsx": 2,
  "deletion-requests/DeletionsScreen.tsx": 1,
  "discount-codes/CodesTable.tsx": 1,
  "dispatch/DayBoard.tsx": 2,
  "grievances/GrievancesScreen.tsx": 1,
  "items/Consumables.tsx": 1,
  "library/FileField.tsx": 1,
  "library/LibraryScreen.tsx": 1,
  "marketing/Brought.tsx": 1,
  "marketing/Name.tsx": 1,
  "number-changes/ChangeRows.tsx": 1,
  "packages/HairSystems.tsx": 1,
  "packages/PackagesScreen.tsx": 1,
  "purchasing/Claims.tsx": 1,
  "purchasing/OrdersTable.tsx": 1,
  "quality/QualityScreen.tsx": 1,
  "referrals/Partners.tsx": 1,
  "roles/Roles.tsx": 1,
  "staff/Staff.tsx": 1,
  "stock/PlaceList.tsx": 1,
  "supply-plan/Lines.tsx": 1,
  "technician-pay/PayRates.tsx": 1,
  "technician-pay/PayStatement.tsx": 1,
  "technician-pay/TechnicianPay.tsx": 1,
  "technicians/KitPanels.tsx": 1,
  "tools/ToolTable.tsx": 1,
  "words/WordsScreen.tsx": 1,
};

/** The flows' screens, drawn to a design of their own: a button there names any icon, or is counted here. */
const FLOWS: Readonly<Record<string, number>> = {
  // A condition's other choice, and the canvas drawn to fit and its paths opened.
  "flows/BranchRows.tsx": 1,
  "flows/FlowCanvas.tsx": 2,
  // A missing name put back in a step's words, and another way for a flow to start.
  "flows/SaidTop.tsx": 1,
  "flows/StartRows.tsx": 1,
  // A fall-off's name, which opens it, and where it leads.
  "flows/WayRows.tsx": 2,
};

interface Tag {
  readonly name: string;
  readonly text: string;
}

function filesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return filesUnder(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });
}

/** Each element's opening tag, up to the > that closes it outside any {expression}. */
function tagsIn(source: string): Tag[] {
  return [...source.matchAll(COMPONENT)].map((match) => {
    let depth = 0;
    let end = match.index;
    for (; end < source.length; end += 1) {
      const ch = source[end];
      if (ch === "{") depth += 1;
      else if (ch === "}") depth -= 1;
      else if (ch === ">" && depth === 0) break;
    }
    return { name: match[1] ?? "", text: source.slice(match.index, end + 1) };
  });
}

/** The value given to a prop, up to its closing brace or quote; undefined where it is not given one. */
function propOf(tag: string, prop: string): string | undefined {
  const start = new RegExp(`\\s${prop}=(["{])`).exec(tag);
  if (start === null) return undefined;
  const from = start.index + start[0].length;
  if (start[1] === '"') return tag.slice(from, tag.indexOf('"', from));
  let depth = 1;
  let end = from;
  for (; end < tag.length && depth > 0; end += 1) {
    if (tag[end] === "{") depth += 1;
    else if (tag[end] === "}") depth -= 1;
  }
  return tag.slice(from, end - 1);
}

/** A main act, or the last press of what cannot be undone, in every look it may take. */
const isMain = (tag: string) => {
  const look = propOf(tag, "variant") ?? "";
  return /primary|destructive|gold|APPROVE_LOOK/.test(look) && !/secondary|onNavy/.test(look);
};
/** WhatsApp's own mark stands for WhatsApp; a name such as `each.icon` is what a list above it gave. */
const fromVerbs = (icon: string) => !/ICONS\.|GLYPHS\./.test(icon);

/** What is wrong with how a button is drawn; null for one that is right. */
function wrongWith({ name, text }: Tag): string | null {
  const icon = propOf(text, name === "IconButton" ? "d" : "icon");
  if (icon !== undefined) return fromVerbs(icon) ? null : "an icon that is not a verb's";
  if (isMain(text) || /\swords(?=[\s=/>])/.test(text) || /\{\.\.\.(rest|props)\}/.test(text)) return null;
  return "neither a verb's icon nor words";
}

const isFlow = (file: string) => file.startsWith("flows/");

const FILES = filesUnder(ROOT).map((path) => ({
  file: path.slice(ROOT.length + 1),
  tags: tagsIn(readFileSync(path, "utf8")),
}));

function counted(of: (file: string, tag: Tag) => boolean): Record<string, number> {
  return Object.fromEntries(
    FILES.map(({ file, tags }) => [file, tags.filter((tag) => of(file, tag)).length] as const).filter(
      ([, count]) => count > 0,
    ),
  );
}

describe("the console's buttons", () => {
  it("are each their verb's icon, or words", () => {
    const wrong = FILES.filter(({ file }) => !isFlow(file)).flatMap(({ file, tags }) =>
      tags
        .filter(({ name }) => BUTTONS.has(name))
        .flatMap((tag) => {
          const why = wrongWith(tag);
          return why === null ? [] : [`${file}: ${why}: ${tag.text.replace(/\s+/g, " ").slice(0, 120)}`];
        }),
    );
    expect(wrong).toEqual([]);
  });

  // A pencil opens something to edit. One press that puts a closed place back in use is not that.
  it("never show the pencil on one that sends as it is pressed", () => {
    const sends = /<\w*Button\b(?=[^>]*\bVERBS\.change\b)[^>]*\bbusy=/;
    const files = readdirSync(ROOT, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".tsx"));
    expect(files.filter((file) => sends.test(readFileSync(`${ROOT}/${file}`, "utf8")))).toEqual([]);
    expect(sends.test(`<Button icon={VERBS.change} size="small" busy={busy} onClick={reopen}>`)).toBe(true);
  });

  it("name only verbs there are", () => {
    const named = FILES.flatMap(({ file }) =>
      [...readFileSync(`${ROOT}/${file}`, "utf8").matchAll(/\bVERBS\.(\w+)/g)].map((match) => match[1] ?? ""),
    );
    expect(named.filter((verb) => !Object.hasOwn(VERBS, verb))).toEqual([]);
  });

  it("are a TextButton for a record's name or a piece of content alone", () => {
    expect(counted((file, { name }) => name === "TextButton" && !isFlow(file))).toEqual(NAMES);
  });

  it("keep their words on the flows' screens where they always have", () => {
    expect(
      counted(
        (file, { name, text }) =>
          isFlow(file) &&
          (BUTTONS.has(name) || name === "TextButton") &&
          !isMain(text) &&
          propOf(text, name === "IconButton" ? "d" : "icon") === undefined,
      ),
    ).toEqual(FLOWS);
  });

  it("would each be caught", () => {
    const [drawn, bare, main, asked, either] = tagsIn(
      `<Button variant="secondary" icon={ACTION_ICONS.pencil} onClick={() => { go(); }}><Button variant="secondary">` +
        `<Button variant="primary" busy={busy}><RowButton words onClick={go}>` +
        `<Button variant={due ? "primary" : "secondary"} onClick={go}>`,
    ).map(wrongWith);
    expect([drawn, bare, main, asked, either]).toEqual([
      "an icon that is not a verb's",
      "neither a verb's icon nor words",
      null,
      null,
      "neither a verb's icon nor words",
    ]);
  });
});
