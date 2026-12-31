// Buttons that stand in one row are one height. Each takes its size from the call that draws it (packages/ui/Button.tsx),
// so a row that sizes one by hand and leaves the next at the usual size stands uneven. ./button-rows.ts reads the rows.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { describe, expect, it } from "vitest";
import { Screens, type Row } from "./button-rows.ts";

const FILES = execFileSync(
  "git",
  ["ls-files", "--", "packages/ui/*.tsx", "apps/*.tsx", "apps/*/index.ts", "site/src/*.tsx"],
  {
    encoding: "utf8",
  },
)
  .split("\n")
  .filter((path) => path !== "" && !path.includes("/shown/"));

const { rows, heads } = new Screens(new Map(FILES.map((path) => [path, readFileSync(path, "utf8")]))).read();

/** A row's buttons, each once: "TagToLink.tsx Button control". */
const said = ({ buttons }: Row): string =>
  [...new Set(buttons.map(({ file, name, size }) => `${basename(file)} ${name} ${size}`))].join(", ");

const isUneven = ({ buttons }: Row): boolean => new Set(buttons.flatMap(({ size }) => size.split(" or "))).size > 1;

/** Drawn by a part with a size of its own, which its caller does not see. */
const SIZED_ITSELF: ReadonlySet<string> = new Set(["CancelButton", "BackButton", "DrawerButton", "DeleteAction"]);

/**
 * The rows held to it: every one of the console's and the library's. In the phones' apps and on the site a main button
 * stands over smaller ones by design, so there only those with a part that sizes itself.
 */
const isHeld = ({ file, buttons }: Row): boolean =>
  /^(apps\/ops|packages\/ui)\//.test(file) || buttons.some(({ name }) => SIZED_ITSELF.has(name));

const unevenIn = (all: readonly Row[]): string[] => [
  ...new Set(all.filter((row) => isHeld(row) && isUneven(row)).map(said)),
];

/** Held by one element and drawn on lines of their own, or sized apart on purpose; the reason beside each. */
const APART: Readonly<Record<string, string>> = {
  "PincodeDrawer.tsx CancelButton control, PincodeDrawer.tsx Button control, PincodeDrawer.tsx DeleteAction small":
    "Delete is under the foot, on the record's own line",
  "LabelTable.tsx Button control, SelectionBar.tsx Button small":
    "Clear is quieter than what is done with those chosen",
  "ToSend.tsx Button control, SelectionBar.tsx Button small": "the same bar",
  "ScreenHead.tsx IconButton page, Safety.tsx IconButton control":
    "the head's size is its title's: its arrow and the shield at its end are both 48 px",
  "BulkActions.tsx Button control, SelectionBar.tsx Button small": "the same bar",
  "Arriving.tsx Button action, Arriving.tsx Button control":
    "Receive all, or the rest to come, is on a line of its own beneath Scan and Report missing",
  "TellClient.tsx ButtonLink action, TellClient.tsx Button action, Reschedule.tsx Button control":
    "Ask ops to reschedule is on a line of its own beneath the three tiles",
  "PayLink.tsx ButtonLink control, AddOnCards.tsx Button action":
    "never together: an add-on is agreed to, then paid for in its place",
  "Tools.tsx Button action, Tools.tsx Button control": "Missing is on its tool's row, above the check's two buttons",
};

describe("the buttons of one row", () => {
  it("are one height, whatever draws them", () => {
    expect(unevenIn(rows).sort()).toEqual(Object.keys(APART).sort());
  });

  it("are small in a panel's head", () => {
    const larger = new Set(heads.filter(({ buttons }) => buttons.some(({ size }) => size !== "small")).map(said));
    // As tall as the month's box beside it.
    expect([...larger]).toEqual(["PartnerCommission.tsx Button control"]);
  });

  const uneven = (files: Readonly<Record<string, string>>) =>
    unevenIn(new Screens(new Map(Object.entries(files))).read().rows);

  it.each([
    ["given no size", `<><Button size="small">Publish</Button><CancelButton onClick={close} /></>`],
    ["drawn only sometimes", `<div>{isReady && (<Button size="small">Publish</Button>)}<CancelButton /></div>`],
    ["Back", `<div><BackButton onClick={back} /><Button size="small">Next</Button></div>`],
    ["one that opens a drawer", `<div><DrawerButton label="Change" /><DeleteAction beside /></div>`],
    ["a link", `<div><ButtonLink href="/a">Open</ButtonLink><RowButton>Print</RowButton></div>`],
    ["in an element of its own", `<div><span><Button size="small">Add</Button></span><Button>Save</Button></div>`],
    ["one of two sizes", `<div><Button size={isMain ? "control" : "small"}>Add</Button><Button>Save</Button></div>`],
    [
      "beside a toast",
      `<div><span><Button size="small">Add</Button><Toast>Added</Toast></span><Button>Save</Button></div>`,
    ],
    [
      "a link drawn as one",
      `<div><a className={buttonLook({ size: "small" })} href="/a">Open</a><Button>Save</Button></div>`,
    ],
    [
      "a photo's",
      `<div><PhotoPick look="button" onPick={pick}>Add</PhotoPick><Button size="small">Send</Button></div>`,
    ],
  ])("are caught uneven: %s", (_, drawn) => {
    expect(uneven({ "apps/ops/src/a.tsx": `export const A = () => ${drawn};` })).toHaveLength(1);
  });

  it("are caught uneven through a constant, a helper, a component of another file and what a component is given", () => {
    const small = `import { Button } from "@maneman/ui/Button";
      export function Print({ size = "small" }) { return <Button size={size}>Print</Button>; }`;
    const constant = `export function A() { const out = <CancelButton />;
      return <div>{out}<Button size="small">Add</Button></div>; }`;
    const component = `import { Print } from "./print.tsx"; export const B = () => <div><Print /><CancelButton /></div>;`;
    const given = `function Foot(props) { return <div><CancelButton />{props.children}</div>; }
      export const C = () => <Foot><Button size="small">Add</Button></Foot>;`;
    const helper = `const save = () => <Button size="small">Save</Button>;
      export const D = () => <div><CancelButton />{save()}</div>;`;
    const unsaid = `import { Print } from "./print.tsx";
      export const E = () => <div><Print size={undefined} /><CancelButton /></div>;`;
    const passedOn = `import { Print } from "../print/index.ts"; export const F = () => <div><Print /><CancelButton /></div>;`;
    const end = `function Bar({ end }) { return <div><CancelButton />{end}</div>; }
      export const G = () => <Bar end={<Button size="small">Add</Button>} />;`;
    const files = {
      "apps/ops/src/print.tsx": small,
      "apps/ops/src/print/index.ts": `export { Print } from "../print.tsx";`,
    };
    expect(uneven({ "apps/ops/src/a.tsx": constant })).toHaveLength(1);
    expect(uneven({ ...files, "apps/ops/src/b.tsx": component })).toHaveLength(1);
    expect(uneven({ "apps/ops/src/c.tsx": given })).toHaveLength(1);
    expect(uneven({ "apps/ops/src/d.tsx": helper })).toHaveLength(1);
    expect(uneven({ ...files, "apps/ops/src/e.tsx": unsaid })).toHaveLength(1);
    expect(uneven({ ...files, "apps/ops/src/x/f.tsx": passedOn })).toHaveLength(1);
    expect(uneven({ "apps/ops/src/g.tsx": end })).toHaveLength(1);
  });

  it("may all be small, or be in a drawer that one of them opens", () => {
    const drawn = `<div><CancelButton size="small" /><Button size="small">Save</Button>
      {isOpen && <FormDrawer><CancelButton /></FormDrawer>}</div>`;
    expect(uneven({ "apps/ops/src/a.tsx": `export const A = () => ${drawn};` })).toEqual([]);
  });
});
