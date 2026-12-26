// Every action in the ops console is drawn as its icon, its words its name and its hover label
// (docs/decisions/0316-every-console-action-an-icon.md). A button that keeps its words is a record's own name or a
// piece of content: a client, a time, a quick reply's title. Each such file is counted here, so a new action without
// an icon fails, and so does one that takes an icon where a name stood.

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ROOT = "apps/ops/src";
const BUTTONS = new Set(["Button", "RowButton", "TextButton", "DrawerButton", "ButtonLink"]);
const COMPONENT = /<([A-Z][A-Za-z]*)(?![A-Za-z])/g;

/** The buttons in each file that are a record's name or a piece of content, so keep their words. */
const KEEPS_WORDS: Readonly<Record<string, number>> = {
  // A line's time, on Activity's page and on a client's History thread, opening what was kept.
  "activity/Entries.tsx": 2,
  // A link's name, and a figure that opens the people it counts.
  "campaign-links/CampaignLinksScreen.tsx": 2,
  // A cohort's name, and the figures that open the people they count.
  "cohorts/LeadGroups.tsx": 3,
  "cohorts/PosthogCohorts.tsx": 2,
  // A record's name, or its number, that opens it; on the Waitlist a city's people who gave no pincode too.
  "areas/Waiting.tsx": 2,
  "care/TeamTable.tsx": 1,
  "cities/CityList.tsx": 1,
  "deletion-requests/DeletionsScreen.tsx": 1,
  "discount-codes/CodesTable.tsx": 1,
  "grievances/GrievancesScreen.tsx": 1,
  "items/Consumables.tsx": 1,
  // A figure that opens the people it counts, the columns' way back to the view as it came, and a row's name that
  // opens the rows it is made of.
  "marketing/Brought.tsx": 2,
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
  // How many of the rows chosen it transfers, and how many it orders.
  "stock/ToSend.tsx": 1,
  // What a card's foot offers, a button the card's width and drawn in words, as the approved cards are.
  "stock/ToSendCards.tsx": 1,
  "supply-plan/Lines.tsx": 1,
  "technician-pay/PayRates.tsx": 1,
  "technician-pay/PayStatement.tsx": 1,
  "technician-pay/TechnicianPay.tsx": 1,
  "technicians/KitPanels.tsx": 1,
  "tools/ToolTable.tsx": 1,
  "words/WordsScreen.tsx": 1,
  // The day the board shows, a visit's client or time, a day's routes.
  "dispatch/BoardControls.tsx": 1,
  "dispatch/DayBoard.tsx": 2,
  "dispatch/Grid.tsx": 1,
  "dispatch/PhoneWeek.tsx": 1,
  // A quick reply's title, and a placeholder put into the reply; a photograph in a chat, pressed to open it whole.
  "care/QuickReplies.tsx": 2,
  "care/ChatPhoto.tsx": 1,
  // The way to mark someone, which says what it does to whoever has not met it (docs/decisions/0425).
  "clients/CurrentPatch.tsx": 1,
  // A flow's canvas drawn to fit and its paths opened, a condition's other choice, the drawer that switches it off, and
  // the way to its words to approve from where it is published, as approved; a fall-off's name, which opens it, and where it leads, gone to from there on a phone.
  "flows/FlowCanvas.tsx": 2,
  "flows/BranchRows.tsx": 1,
  // The same for whom a flow is for, as approved.
  "flows/StartRows.tsx": 1,
  "flows/SwitchFlow.tsx": 1,
  "flows/PublishDrawer.tsx": 1,
  "flows/WayRows.tsx": 2,
  // A kind of call approved, saved and brought back in words, and a row's name that opens it, as approved.
  "call-kinds/ApproveKind.tsx": 1,
  // What a notice about its agent leads to, and their words made a draft, each in words beside what it is about.
  "call-kinds/AgentSays.tsx": 2,
  "call-kinds/ChangedOutside.tsx": 1,
  "call-kinds/EditKind.tsx": 1,
  "call-kinds/KindActions.tsx": 2,
  "call-kinds/KindRows.tsx": 1,
  "calls/CallScreen.tsx": 1,
  "calls/ReviewDrawers.tsx": 1,
  "calls/ScorePanel.tsx": 1,
  // A library file's name, which opens it, the rest of its text, and it said to be right, replaced, retired and
  // brought back in words, as approved.
  "library/FileField.tsx": 1,
  "library/FileText.tsx": 1,
  "library/ItemDrawer.tsx": 4,
  "library/LibraryScreen.tsx": 1,
  "library/ReplaceFile.tsx": 1,
  // A step's words approved, a missing name put back in them, and a test of them sent, as approved.
  "flows/Approval.tsx": 1,
  "flows/SaidFoot.tsx": 1,
  "flows/SaidTop.tsx": 1,
  "flows/SendTest.tsx": 1,
  // The act a question asks about, with the sum, the order, the lot or the month it is about to act on.
  "lib/AskFirst.tsx": 1,
};

function filesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return filesUnder(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });
}

/**
 * Each action's opening tag, up to the > that closes it outside any {expression}: a button, a link drawn as a button,
 * or any element given a button's look.
 */
function buttonTags(text: string): string[] {
  const tags = [...text.matchAll(COMPONENT)].map((match) => {
    let depth = 0;
    let end = match.index;
    for (; end < text.length; end += 1) {
      const ch = text[end];
      if (ch === "{") depth += 1;
      else if (ch === "}") depth -= 1;
      else if (ch === ">" && depth === 0) break;
    }
    return { name: match[1] ?? "", tag: text.slice(match.index, end + 1) };
  });
  return tags.filter(({ name, tag }) => BUTTONS.has(name) || tag.includes("buttonLook(")).map(({ tag }) => tag);
}

function wordsOnly(): Record<string, number> {
  const found: Record<string, number> = {};
  for (const file of filesUnder(ROOT)) {
    const count = buttonTags(readFileSync(file, "utf8")).filter((tag) => !/\bicon=/.test(tag)).length;
    if (count > 0) found[file.slice(ROOT.length + 1)] = count;
  }
  return found;
}

describe("the console's actions", () => {
  it("each name an icon, but for a record's name or a piece of content", () => {
    expect(wordsOnly()).toEqual(KEEPS_WORDS);
  });

  it("would catch a button without one", () => {
    const tags = buttonTags(
      `<Button variant="outline" onClick={() => { go(); }}>Go</Button><RowButton icon={x}>` +
        `<OpsLink className={buttonLook({ variant: "outline", size: "small" })} to="/x">Open</OpsLink><Panel title="x">`,
    );
    expect(tags.map((tag) => /\bicon=/.test(tag))).toEqual([false, true, false]);
  });
});
