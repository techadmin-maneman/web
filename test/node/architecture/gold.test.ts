// Where gold may stand in the technician app and the ops console. The prompts'
// rule, chosen over the designs (ADR 0025, item 59): "gold on the one primary action only" in the technician app, and
// in the console "Gold marks the selection and the one primary action, nothing
// else". The mark is the brand's, drawn gilt on ink, and not an action.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { rolesIn } from "../contrast.ts";

function stylesheets(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name).replace(/\\/g, "/");
    if (statSync(path).isDirectory()) return stylesheets(path);
    return path.endsWith(".css") ? [path] : [];
  });
}

/** Every rule that draws in gold, as "file selector". */
function gilded(files: readonly string[]): string[] {
  return files.flatMap((file) => {
    const css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, , body = ""]) => body.includes("var(--gilt)"))
      .map(([, selector = ""]) => `${file} ${selector.split(";").at(-1)?.trim() ?? ""}`);
  });
}

describe("gold", () => {
  // The sign-in's mark is navy in the light look it now takes (docs/decisions/0251-hindi-and-the-sign-in.md).
  it("marks only the technician app's one primary action", () => {
    expect(gilded([...stylesheets("apps/tech/src"), "packages/ui/button.module.css"])).toEqual([
      "packages/ui/button.module.css .gold",
    ]);
  });

  // The navigation's mark and its chosen entry are gilt through the shared side navigation's own role. The dark theme
  // draws on the ink, where what to look at is gilt, as on every ink ground (tokens-apps.css); it says so twice, once
  // for a choice of dark and once for the computer's.
  it("marks only the console's selection, beside the mark; its one primary action is on ink", () => {
    expect(gilded(stylesheets("apps/ops/src"))).toEqual([
      'apps/ops/src/styles/theme.css :root[data-theme="dark"]',
      'apps/ops/src/styles/theme.css :root:not([data-theme="light"])',
    ]);
    expect(readFileSync("packages/ui/base.css", "utf8")).toContain("--nav-mark: var(--gilt);");
    const nav = readFileSync("packages/ui/side-nav.module.css", "utf8");
    expect(nav).toMatch(/\.item\[aria-current\] \{[^}]*var\(--nav-mark\)/);
  });

  // The strong role is gold in the console's dark theme, so a word, a tooltip or a mark that is neither pressed nor
  // chosen takes the title's role, which is the same navy in the light.
  it("never colours words, a count, a tooltip or a mark in the role of the main button", () => {
    const words = [...stylesheets("packages/ui"), ...stylesheets("apps/ops/src")].filter((file) =>
      /[^-]color: var\(--ui-strong\)/.test(readFileSync(file, "utf8")),
    );
    expect(words).toEqual([]);
    const marks = [
      "action-tips",
      "icon-button",
      "progress",
      "section-head",
      "spinner",
      "step-mark",
      "timeline",
      "timeline-days",
    ];
    const strong = marks.filter((part) =>
      readFileSync(`packages/ui/${part}.module.css`, "utf8").includes("var(--ui-strong)"),
    );
    expect(strong).toEqual([]);
  });

  // Waiting, low and to look at are amber wherever they stand: a row's rule says the same as the badge beside it.
  // --ui-strong is gilt on the ink, where a box pointed at is white. The rest never stand there, or say so themselves.
  it("never edges a box under a pointer on the ink", () => {
    const elsewhere = ["packages/ui/popover.module.css .field:hover, .box:hover", ".choiceCard:hover"];
    const gilded = stylesheets("packages/ui").flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/([^{};]*:hover[^{};]*)\{([^{}]*)\}/g)]
        .filter(([, , body = ""]) => body.includes("border-color: var(--ui-strong)"))
        .map(([, selector = ""]) => `${file.replaceAll("\\", "/")} ${selector.trim().replaceAll(/\s+/g, " ")}`)
        .filter((rule) => !elsewhere.some((each) => rule.endsWith(each))),
    );
    expect(gilded).toEqual([]);
    const ink = rolesIn("packages/brand/tokens.css", '[data-ground="ink"]');
    expect([ink.get("--box-over"), ink.get("--ui-box-off")]).toEqual(["--white", "--ink-raised"]);
  });

  it("never draws a state's rule or mark", () => {
    const states = stylesheets("packages/ui").flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/(\.[\w.: -]+)\{([^{}]*)\}/g)]
        .filter(([, selector = ""]) => /attention|warning|error|waiting|late|low/i.test(selector))
        .filter(([, , body = ""]) => /var\(--(ui-accent|gilt|brass)\)/.test(body))
        .map(([, selector = ""]) => `${file} ${selector.trim()}`),
    );
    expect(states).toEqual([]);
    expect(readFileSync("apps/ops/src/styles/tokens.css", "utf8")).toContain("--meter-accent: var(--status-warning);");
  });
});
