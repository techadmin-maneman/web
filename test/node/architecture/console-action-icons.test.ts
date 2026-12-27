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
  "call-kinds/KindTries.tsx": 1,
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

/** Each act that once had several icons, by its verb: the files it is in, and its words there. */
const DRAWN: Readonly<Partial<Record<keyof typeof VERBS, Readonly<Record<string, string>>>>> = {
  delete: {
    "care/ChatPhoto.tsx": "copy.compose.removePhoto",
    "clients/StaffNotes.tsx": "copy.takeOff",
    "clients/TagToLink.tsx": "copy.removing",
    "clients/VisitCode.tsx": "copy.removeLabel",
    "spend/SpendTable.tsx": "copy.remove",
    "staff/Staff.tsx": "words.removing",
    "supply-plan/DemandEvents.tsx": "copy.removeShort",
  },
  restore: {
    "call-kinds/KindActions.tsx": "copy.restore.button",
    "library/ItemDrawer.tsx": "copy.restore.button",
    "items/Retirement.tsx": "copy.restore",
    "leads/LeadRows.tsx": "copy.lost.reopen",
    "packages/PackageFoot.tsx": "copy.foot.restore",
    "settings/ListEditor.tsx": "copy.putBackButton",
    "stock/PlacesPanel.tsx": "copy.change.open",
    "suppliers/SupplierRecord.tsx": "copy.restore",
    "tasks/SnoozedTasks.tsx": "copy.unsnooze",
  },
  done: {
    "care/Composer.tsx": "compose.closeChat",
    "dispatch/BlockDrawer.tsx": "copy.closeByHand",
    "tasks/BulkActions.tsx": "words.open",
    "tasks/TaskActions.tsx": 'opens("close")',
  },
  assign: {
    "dispatch/TrayDrawer.tsx": "copy.assign",
    "tasks/BulkActions.tsx": "copy.assignTo",
    "tasks/TaskActions.tsx": 'opens("give")',
  },
  change: {
    "clients/FoundUs.tsx": "copy.tagging.open",
    "clients/Payments.tsx": "creditCopy.adjust",
  },
  issue: {
    "kit-templates/TemplateTable.tsx": "words.issue",
    "technicians/KitPanels.tsx": "kits.issue.title",
  },
  logCall: {
    "clients/LogCall.tsx": "words.open",
    "leads/LeadRows.tsx": "copy.log.open",
  },
  switchOff: {
    "care/CareTeam.tsx": "copy.goOff",
    "discount-codes/CodeRecord.tsx": "copy.switching",
    "technicians/TechnicianSwitch.tsx": "copy.openLabel",
  },
  retire: { "library/ItemDrawer.tsx": "copy.retire.button" },
  retry: {
    "call-kinds/AgentSays.tsx": "copy.agent.tryAgain",
  },
  switchOn: { "staff/Enforcement.tsx": "words.starting" },
  undo: {
    "clients/PieceFailure.tsx": "copy.undo",
    "settings/Rules.tsx": "copy.undo",
  },
};

/**
 * Acts that say a verb with an icon and are in words all the same, by the file and the words, with why. Each is another
 * act than the icon says, or the last press of one.
 */
const IN_WORDS: Readonly<Record<string, string>> = {
  "areas/NotReady.tsx copy.launch": "the last press of the launch, its reason typed above it",
  "call-kinds/ApproveKind.tsx isKept || isUntested ? copy.approve.anyway : copy.approve.button":
    "the last press of an approval, anyway where a test call did worse, which a tick would not say",
  "call-kinds/KindActions.tsx copy.approve.button":
    "the page's main act once its draft was tried, and the same words until then",
  "call-kinds/KindTries.tsx callKinds.approve.button": "the same act, on the page of the kind's callers",
  "care/CareTeam.tsx copy.takeBack": "cancels a leave, where the hand takes a task",
  "deletion-requests/DeletionDecision.tsx copy.delete": "erases a person, where the bin deletes a thing",
  "deletion-requests/DeletionsScreen.tsx copy.delete": "erases a person, where the bin deletes a thing",
  "deletion-requests/DeletionDecision.tsx copy.reject": "keeps the account, where the crossed circle declines an ask",
  "deletion-requests/DeletionsScreen.tsx copy.reject": "keeps the account, where the crossed circle declines an ask",
  "dispatch/VisitStory.tsx copy.sendBack.action":
    "sends a visit back to its technician, where the plane sends a message",
  "items/Retirement.tsx copy.retire": "the last press of the retiring, its day chosen above it",
  "library/FileText.tsx copy.showAll(pagesOf(text))": "the rest of a text, where the eye shows what is hidden",
  "marketing/Brought.tsx copy.brought.reset": "the columns, in the panel that chooses them",
  "purchasing/Receiving.tsx copy.receive.close": "closes an order, where the cross closes a panel",
  "quality/Recall.tsx copy.close": "closes a recall, where the cross closes a panel",
  "technicians/TechnicianLeave.tsx copy.take": "cancels a leave, where the hand takes a task",
};

/** A verb by another name in the words' own keys. */
const ALSO: Readonly<Record<string, keyof typeof VERBS>> = {
  tryAgain: "retry",
  reject: "decline",
  refuse: "decline",
  remove: "delete",
  takeOff: "delete",
  putBack: "restore",
  bringBack: "restore",
  reopen: "restore",
};

/** A tag's own props, without what is inside their {expressions}. */
const outsideBraces = (tag: string): string => {
  let depth = 0;
  let outside = "";
  for (let at = 0; at < tag.length; at += 1) {
    const ch = tag.charAt(at);
    if (ch === "}") depth -= 1;
    if (depth === 0) outside += ch;
    if (ch === "{") depth += 1;
  }
  return outside;
};

/** Whether a name or a literal opens with a verb: `retireNow`, `refuseButton`, "Put back". */
const saysVerb = (words: string) => {
  const parts = words.match(/[A-Z]?[a-z]+/g)?.map((each) => each.toLowerCase()) ?? [];
  return parts.some((_, count) => {
    const verb = parts
      .slice(0, count + 1)
      .map((each, at) => (at === 0 ? each : each.charAt(0).toUpperCase() + each.slice(1)))
      .join("");
    return Object.hasOwn(VERBS, ALSO[verb] ?? verb);
  });
};

/** The words of each button drawn in words though an icon says its verb: a name, a call, a choice of two or a literal. */
const inWordsOf = (source: string): string[] =>
  tagsIn(source)
    .filter(({ name, text }) => BUTTONS.has(name) && /\swords(?=[\s=/>])/.test(outsideBraces(text)) && !isMain(text))
    .flatMap(({ name, end }) => {
      const words = source.slice(end, source.indexOf(`</${name}>`, end)).trim();
      // `copy` is what holds the words, not an act.
      const keys = words.replace(/\bcopy\./g, "").match(/[A-Za-z]+/g) ?? [];
      const literals = words.startsWith("{")
        ? [...words.matchAll(/["'`]([^"'`]+)["'`]/g)].map((each) => each[1])
        : [words];
      return [...literals, ...keys].some((each) => saysVerb(each ?? "")) ? [words.replace(/^\{|\}$/g, "")] : [];
    });

/** The verb whose icon stands last before an act's words, where it stands in the same element. */
const verbBefore = (source: string, words: string) =>
  [...source.matchAll(/VERBS\.(\w+)/g)]
    .filter(({ index }) => {
      const at = source.indexOf(words, index);
      return at !== -1 && at - index < 400 && !source.slice(index + 1, at).includes("VERBS.");
    })
    .map((match) => match[1]);

interface Tag {
  readonly name: string;
  readonly text: string;
  /** Where its children start in the file. */
  readonly end: number;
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
    return { name: match[1] ?? "", text: source.slice(match.index, end + 1), end: end + 1 };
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

  it("draw one act with one icon, wherever it is", () => {
    const other = Object.entries(DRAWN).flatMap(([verb, places]) =>
      Object.entries(places)
        .filter(([file, words]) => !verbBefore(readFileSync(`${ROOT}/${file}`, "utf8"), words).includes(verb))
        .map(([file, words]) => `${file}: ${words} is not drawn as ${verb}`),
    );
    expect(other).toEqual([]);
  });

  it("are in words only where no icon says the act, or for a reason named here", () => {
    const found = FILES.filter(({ file }) => !isFlow(file)).flatMap(({ file }) =>
      inWordsOf(readFileSync(`${ROOT}/${file}`, "utf8")).map((words) => `${file} ${words}`),
    );
    expect(found.toSorted()).toEqual(Object.keys(IN_WORDS).toSorted());
  });

  it.each([
    "{copy.agent.tryAgain}",
    "{copy.retire.button(name)}",
    "{busy ? copy.sending : copy.close}",
    "{retire}",
    "{copy.refuse}",
    "{copy.putBackButton}",
    "{copy.refuseButton}",
    "{copy.retireNow}",
    "{copy.bringBack}",
    '{"Refuse"}',
    "Retire",
    "Put back",
  ])("would be caught in words as %s", (words) => {
    expect(inWordsOf(`<Button words size="small" onClick={() => { go(); }}>\n  ${words}\n</Button>`)).toHaveLength(1);
  });

  it("may say in words what no icon does", () => {
    expect(inWordsOf(`<Button words size="small">{copy.uphold}</Button>`)).toEqual([]);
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
