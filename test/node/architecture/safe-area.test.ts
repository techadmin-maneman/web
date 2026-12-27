// Installed on a Face ID iPhone, the technician and client apps run to the bottom edge (viewport-fit=cover), so
// whatever sits at the foot of a screen must clear the home indicator. No browser in CI has one to measure, so
// the stylesheets are read instead.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** The declarations of every rule written for exactly this selector, a phone's among them, comments taken out. */
function ruleFor(file: string, selector: string): string {
  const css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  const own = rules.filter(([, head = ""]) => head.replace(/\s+/g, " ").trim() === selector);
  if (own.length === 0) throw new Error(`${file} has no rule for ${selector}`);
  return own.map(([, , body = ""]) => body).join("");
}

const BOTTOMS = [
  [
    "apps/tech/src/frame/frame.module.css",
    ".foot",
    "Next, Capture and Retake, the close-out's Next job, I have arrived and Start job",
  ],
  [
    "packages/ui/action-bar.module.css",
    ".bar",
    "an action bar's actions, the sign-in's Get code and Sign in among them",
  ],
  ["packages/ui/sheet.module.css", ".own", "a question's two answers, in a sheet that draws its own head"],
  ["apps/tech/src/app.module.css", ".tabbed", "the last of a tabbed screen, Today's tomorrow and Me's ops"],
  ["apps/tech/src/waiting/waiting.module.css", ".list", "the last thing waiting to send"],
  ["packages/ui/tab-bar.module.css", ".bar", "the console's tabs on a phone"],
  ["packages/ui/drawer.module.css", ".foot", "a drawer's actions"],
  ["packages/ui/sheet.module.css", ".foot", "a sheet's actions"],
  ["packages/ui/sheet.module.css", ".body", "the last of a sheet with no actions at its foot"],
  ["packages/ui/sheet.module.css", ".own", "Close under a photograph, and the invite's last step"],
] as const;

describe("the foot of every phone screen", () => {
  it.each(BOTTOMS)("%s %s keeps %s clear of the home indicator", (file, selector) => {
    expect(ruleFor(file, selector)).toMatch(/padding(?:-bottom)?\s*:[^;]*env\(safe-area-inset-bottom\)/);
  });
});
