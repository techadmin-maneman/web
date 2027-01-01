// Nothing of the console or the two apps goes round the one gate an Undo stands behind (packages/ui/one-undo.ts,
// docs/decisions/0474-one-undo-at-a-time.md). It hears presses, so what acts with none is named here with what it does;
// what a screen sends goes through its app's one client, where it waits; and what the console shows is read by the two
// hooks that are asked again after an Undo. Read from the source alone: no screen is opened.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const listed = (...paths: string[]) =>
  execFileSync("git", ["ls-files", "--", ...paths], { encoding: "utf8" })
    .split("\n")
    .filter((file) => file !== "" && !file.includes("/shown/") && !file.endsWith("api-schema.ts"))
    .map((file) => ({ file, source: readFileSync(file, "utf8") }));

const CONSOLE = listed("apps/ops/src/*.ts", "apps/ops/src/*.tsx");
const TECH = listed("apps/tech/src/*.ts", "apps/tech/src/*.tsx");
const APP = listed("apps/app/src/*.ts", "apps/app/src/*.tsx");
const FRONTS = [...APP, ...CONSOLE, ...TECH, ...listed("packages/ui/*.ts", "packages/ui/*.tsx")];
const filesWith = (among: typeof CONSOLE, found: RegExp) =>
  among.filter(({ source }) => found.test(source)).map(({ file }) => file);

/** The shared message (packages/ui/say.ts), and not a screen's own function of that name. */
const SAYS = /import \{[^}]*\bsay\b[^}]*\} from "(?:@maneman\/ui\/say|\.\/say\.ts)"/;
/** Whether a file says something with an Undo in it: `say({ undo })`, or a message made elsewhere, which may hold one. */
function offersUndo(source: string): boolean {
  if (!SAYS.test(source)) return false;
  let offers = false;
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && node.expression.getText() === "say") {
      const [said] = node.arguments;
      if (said !== undefined && ts.isObjectLiteralExpression(said))
        offers ||= said.properties.some((each) => each.name?.getText() === "undo" || ts.isSpreadAssignment(each));
      else offers = true;
    }
    node.forEachChild(visit);
  };
  visit(ts.createSourceFile("a.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
  return offers;
}

/** What may act with no press on a button: a key, a pointer, a box left, something dropped, or time. */
const NO_PRESS =
  /\bon(?:Key|Pointer|Mouse|Touch)[A-Z]\w*=|\bon(?:Blur|Input|Drop)(?:Capture)?=|"(?:key(?:down|up|press)|(?:pointer|mouse|touch)[a-z]+|blur|focusout|input|drop)"|\bset(?:Timeout|Interval)\(/;
/** Each file of the console that does, and what it does then: none of them sends a write. */
const ACTS_ALONE: Readonly<Record<string, string>> = {
  "apps/ops/src/App.tsx": "fetches the code of the other screens",
  "apps/ops/src/areas/Served.tsx": "takes the focus to the bar of what was chosen",
  "apps/ops/src/call-kinds/TestKind.tsx": "reads how a test call stands",
  "apps/ops/src/call-kinds/agent-state.ts": "reads whether an agent is up to date",
  "apps/ops/src/care/MessagesScreen.tsx": "searches as words are typed",
  "apps/ops/src/clients/FindClientScreen.tsx": "searches as words are typed",
  "apps/ops/src/clients/book-availability.ts": "says that it is still looking",
  "apps/ops/src/discount-codes/EveryUse.tsx": "searches as words are typed",
  "apps/ops/src/discount-codes/FindCode.tsx": "searches as words are typed",
  "apps/ops/src/dispatch/useBoard.ts": "reads the board",
  "apps/ops/src/dispatch/useMove.ts": "Escape lets go of a job not yet sent",
  "apps/ops/src/flows/TestCall.tsx": "reads how a test call stands",
  "apps/ops/src/frame/Search.tsx": "takes the keyboard to the search",
  "apps/ops/src/frame/Shell.tsx": "Escape closes the menu",
  "apps/ops/src/frame/SosBanner.tsx": "reads the calls for help",
  "apps/ops/src/leads/LeadsScreen.tsx": "searches as words are typed",
  "apps/ops/src/lib/clients-found.ts": "searches as words are typed",
  "apps/ops/src/lib/focus-head.ts": "notes that the person has gone on",
  "apps/ops/src/lib/may-be-in.ts": "waits only so long for a read",
  "apps/ops/src/purchasing/order-show.ts": "follows the address",
  "apps/ops/src/tasks/ClientChoice.tsx": "keeps Enter from sending a task not ready",
  "apps/ops/src/tasks/TaskTable.tsx": "moves between rows, and ticks one",
};
/** And of the technician app: what two of them send goes through its client, where it waits, or is the SOS's. */
const TECH_ACTS_ALONE: Readonly<Record<string, string>> = {
  "apps/tech/src/lib/after-sheet.ts": "gives a heading the focus as a sheet goes",
  "apps/tech/src/frame/Safety.tsx": "says that an SOS is slow to go",
  "apps/tech/src/frame/SharePosition.tsx": "sends where the technician is, for their open SOS",
  "apps/tech/src/job/CheckIn.tsx": "opens the check-in at its time",
  "apps/tech/src/job/DoorScreen.tsx": "counts the wait at the door",
  "apps/tech/src/kit/Arriving.tsx": "adds a label typed to the list on screen",
  "apps/tech/src/lib/parts.ts": "stops waiting for the code of a screen the phone does not keep",
  "apps/tech/src/steps/useStep.ts": "goes on to the plan from a finished step that Back reached",
  "apps/tech/src/lib/useDay.ts": "stops waiting for the phone's own copy",
  "apps/tech/src/lib/useRefreshTick.ts": "reads the day",
  "apps/tech/src/lib/useSessionLifecycle.ts": "reads who is signed in",
  "apps/tech/src/lib/useSignedIn.ts": "fetches the code of the other screens",
  "apps/tech/src/lib/where.ts": "stops waiting for the phone's position",
  "apps/tech/src/session.ts": "asks the phone whether it has a network",
  "apps/tech/src/steps/FitApproval.tsx": "reads the client's answer",
  "apps/tech/src/steps/OwnPatchAsk.tsx": "reads the client's answer",
  "apps/tech/src/steps/PieceScan.tsx": "takes the keyboard to the label's box",
  "apps/tech/src/steps/ProfileFields.tsx": "checks a field left",
  "apps/tech/src/steps/SignOff.tsx": "reads the client's answer",
  "apps/tech/src/store/connection.ts": "gives up on a store that says nothing",
  "apps/tech/src/store/db.ts": "stops waiting for a store being wiped",
  "apps/tech/src/store/deliver-counts.ts": "stops waiting for another window's turn",
  "apps/tech/src/store/next-round.ts": "sends what the phone holds",
};
/** And of the client app: the one that sends lets a time go as it runs out, through its client, where it waits. */
const APP_ACTS_ALONE: Readonly<Record<string, string>> = {
  "apps/app/src/api.ts": "has a sign in stop waiting for a log out on its way",
  "apps/app/src/booking/checkout.ts": "gives up on Checkout, or closes it as the time held runs out",
  "apps/app/src/booking/hold-clocks.ts": "lets a time go as it runs out, and reads whether one is paid",
  "apps/app/src/frame/EditSheet.tsx": "notes that something was typed",
  "apps/app/src/home/LiveCard.tsx": "reads Home while a visit is live",
  "apps/app/src/home/fit-answers.ts": "reads Home as a payment lands",
  "apps/app/src/issues/small-photo.ts": "gives up on a photograph the phone does not read",
  "apps/app/src/lib/tries.ts": "waits before Home is read again, or a log out still owed sent again",
  "apps/app/src/photos/PhotoCompare.tsx": "takes away a photograph that has faded",
  "apps/app/src/refer/stands.ts": "reads the invite again while its preview stays in view",
};

/** What only closes, marked where it is drawn, and the two that ask before typed words are lost. */
const MARKS_LEAVING = ["CancelButton", "ConfirmSheet", "PanelHead", "ScreenHead", "Sheet", "drawer-inside"].map(
  (part) => `packages/ui/${part}.tsx`,
);
/** The technician's ways to the SOS the shared head does not draw: out of the camera, and "I'm safe". */
const LEAVES_TO_SOS = ["camera/CaptureScreen", "frame/Safety"].map((part) => `apps/tech/src/${part}.tsx`);
const ASKS_TO_LEAVE = ["apps/ops/src/lib/Unsaved.tsx", "packages/ui/leave-first.tsx"];

/** What the console puts back in a way of its own, and two with a button named Undo in the page itself. */
const OWN_UNDO = [
  "apps/ops/src/call-rules/CallRules.tsx",
  "apps/ops/src/cities/CityRecord.tsx",
  "apps/ops/src/cities/Zones.tsx",
  "apps/ops/src/clients/HairProfile.tsx",
  "apps/ops/src/clients/LostReason.tsx",
  "apps/ops/src/clients/PieceFailure.tsx",
  "apps/ops/src/items/ConsumableRecord.tsx",
  "apps/ops/src/prices/AddOnVisits.tsx",
  "apps/ops/src/prices/PriceRow.tsx",
  "apps/ops/src/settings/Rules.tsx",
  "apps/ops/src/suppliers/SupplierItems.tsx",
  "apps/ops/src/technician-pay/GradeFrom.tsx",
  "apps/ops/src/technician-pay/PayForms.tsx",
  "apps/ops/src/technician-pay/pay-rates.ts",
  "apps/ops/src/technicians/TechnicianHours.tsx",
  "apps/ops/src/words/WordForm.tsx",
];

describe("one Undo at a time", () => {
  it("is offered by what is named here, and put back in a way of its own by those named of the console", () => {
    const offers = FRONTS.filter(({ source }) => offersUndo(source)).map(({ file }) => file);
    // What runs an Undo offers it again where its answer was lost. What a toast adds to its words is Try again or a
    // button of its own: it takes no Undo.
    expect(offers).toEqual([
      "apps/app/src/booking/NoteSheet.tsx",
      "apps/app/src/profile/AddressSection.tsx",
      "apps/app/src/profile/NumberChangeCard.tsx",
      "apps/app/src/profile/UsageLine.tsx",
      "apps/tech/src/camera/remove-frame.ts",
      "apps/tech/src/kit/Requested.tsx",
      "packages/ui/Toast.tsx",
      "packages/ui/one-undo.ts",
    ]);
    expect(filesWith(FRONTS, /\bsayKept\(/)).toEqual([
      "apps/ops/src/care/CareTeam.tsx",
      "apps/ops/src/clients/ClientAlerts.tsx",
      "apps/ops/src/clients/LostReason.tsx",
      "apps/ops/src/clients/StaffNotes.tsx",
      "apps/ops/src/clients/VisitCode.tsx",
      "apps/ops/src/discount-codes/CodeRecord.tsx",
      "apps/ops/src/lib/take-off.tsx",
      "apps/ops/src/supply-plan/DemandEvents.tsx",
      "apps/ops/src/tasks/AssignTask.tsx",
      "apps/ops/src/technicians/TechnicianLeave.tsx",
      "packages/ui/EditableRow.tsx",
      "packages/ui/one-undo.ts",
    ]);
    // Each sends before it waits for anything: test/dom/ops-undo.test.ts holds it to that.
    expect(
      filesWith(
        CONSOLE,
        /\bundo\b[^\n]*\(\) =>|\bundo=\{\s*[a-z][^}]*\(\) =>|\bundo: undo\(|\bPutBack\b|\bdatedBack\(/,
      ).sort(),
    ).toEqual(OWN_UNDO);
    const saying = (said: string) => `import { say } from "@maneman/ui/say";\nsay(${said});`;
    const offered = ['{ words: "Saved", undo: putBack }', "said", "{ ...said }", '{ words: "Saved" }'].map(saying);
    expect(offered.map(offersUndo)).toEqual([true, true, true, false]);
  });

  it("is passed by nothing that acts with no press, but for those named", () => {
    expect(filesWith(CONSOLE, NO_PRESS).sort()).toEqual(Object.keys(ACTS_ALONE).sort());
    expect(filesWith(TECH, NO_PRESS).sort()).toEqual(Object.keys(TECH_ACTS_ALONE).sort());
    expect(filesWith(APP, NO_PRESS).sort()).toEqual(Object.keys(APP_ACTS_ALONE).sort());
    expect(filesWith(APP, /@maneman\/ui\/(?:HoldButton|ScanField)"/)).toEqual([]);
    // Two shared parts do: one held down acts as it is let go, and Enter in a box for a label only looks it up or adds it
    // to its form's own list.
    expect(filesWith(CONSOLE, /@maneman\/ui\/HoldButton"/)).toEqual([]);
    // The technician holds one down for the SOS alone, which waits for nothing.
    expect(filesWith(TECH, /@maneman\/ui\/HoldButton"/)).toEqual(["apps/tech/src/frame/Safety.tsx"]);
    expect(filesWith(TECH, /@maneman\/ui\/ScanField"/)).toEqual([]);
    expect(filesWith(CONSOLE, /@maneman\/ui\/ScanField"/)).toEqual([
      "apps/ops/src/stock/LabelFound.tsx",
      "apps/ops/src/stock/PieceScans.tsx",
    ]);
  });

  it("holds what the console sends, which has one client and nothing beside it", () => {
    expect(filesWith(CONSOLE, /\bcreateClient\b/)).toEqual(["apps/ops/src/api.ts"]);
    expect(filesWith(CONSOLE, /\bfetch\(|\bsendBeacon\(|\bXMLHttpRequest\b/)).toEqual([]);
    expect(filesWith(CONSOLE, /\bputtingBack\(\)/)).toEqual(["apps/ops/src/api.ts"]);
    expect(filesWith(CONSOLE, /<Messages undoes=\{undoes\} \/>/)).toEqual(["apps/ops/src/frame/Said.tsx"]);
    expect(filesWith(CONSOLE, /<UndoOut value=\{useUndoOut\(\)\}>/)).toEqual(["apps/ops/src/main.tsx"]);
  });

  it("holds what the technician app sends the same way", () => {
    expect(filesWith(TECH, /\bcreateClient\b/)).toEqual(["apps/tech/src/api.ts"]);
    expect(filesWith(TECH, /\bfetch\(|\bsendBeacon\(|\bXMLHttpRequest\b/)).toEqual([]);
    expect(filesWith(TECH, /\bputtingBack\(\)/)).toEqual(["apps/tech/src/api.ts"]);
    expect(filesWith(TECH, /\bmessagesWith\(putBack\b/)).toEqual(["apps/tech/src/frame/Said.tsx"]);
    expect(filesWith(TECH, /<UndoOut value=\{useUndoOut\(\)\}>/)).toEqual(["apps/tech/src/main.tsx"]);
  });

  it("holds what the client app sends the same way, which fetches two pictures beside it", () => {
    expect(filesWith(APP, /\bcreateClient\b/)).toEqual(["apps/app/src/api.ts"]);
    expect(filesWith(APP, /\bfetch\(|\bsendBeacon\(|\bXMLHttpRequest\b/)).toEqual([
      "apps/app/src/photos/PhotoSheet.tsx",
      "apps/app/src/refer/share-flow.ts",
    ]);
    expect(filesWith(APP, /\bputtingBack\(\)/)).toEqual(["apps/app/src/api.ts"]);
    expect(filesWith(APP, /<Messages undoes=\{undoes\} \/>/)).toEqual(["apps/app/src/App.tsx"]);
    expect(filesWith(APP, /<UndoOut value=\{useUndoOut\(\)\}>/)).toEqual(["apps/app/src/main.tsx"]);
  });

  it("is followed by what the console and the client app show, none of it read by a hook that is not asked again", () => {
    expect(filesWith([...APP, ...CONSOLE], /@maneman\/ui\/useAsync"/)).toEqual([]);
  });

  it("never holds a way out, which is marked by the parts that draw one and nothing else", () => {
    expect(filesWith(FRONTS, /\bdata-leaves=|"data-leaves": /)).toEqual([...LEAVES_TO_SOS, ...MARKS_LEAVING]);
    const asks = FRONTS.filter(({ source }) => /import \{[^}]*\bConfirmSheet\b/.test(source));
    expect(filesWith(asks, /^ +leaves(?:=\S+)?$/m)).toEqual(ASKS_TO_LEAVE);
  });
});
