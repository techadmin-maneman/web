// A control's edge shows that it is there, so WCAG 1.4.11 holds it to 3:1 against its ground: the grey page, a white
// card and the navy. The technician app's edges are test/node/apps/tech/tech-contrast.test.ts's; this holds the client app's, the console's and the shared fields'.
//
// A control is read from its selector: a field, an input, a select, a box, a tile or a choice. A disabled control
// needs no contrast (WCAG's own exception), and the console's check panel is a panel, not a control.

import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { hexOf, ratio, rolesIn, rulesOf, tokenRatio } from "../contrast.ts";

/** Each edge a control may be drawn in, and the grounds it is drawn on. */
const EDGES: Readonly<Record<string, readonly string[]>> = {
  "--ink-line-strong": ["--ink", "--ink-deep"],
  // A control chosen, or refused.
  "--ink": ["--cool-100", "--white"],
  // A choice card chosen: navy on white (packages/ui/base.css), as above; the console's light ink in its dark theme.
  "--choice-on": ["--ink", "--ink-deep", "--ink-night"],
  "--error-on-ink": ["--ink", "--ink-deep"],
  // The roles a part reads, on whichever ground it stands (packages/brand/tokens.css).
  "--border-control": ["--cool-100", "--white", "--ink", "--ink-deep"],
  "--status-error": ["--cool-100", "--white", "--ink", "--ink-deep"],
  // The page's roles, on the page and a card, and on the ink in the console's dark theme, its boxes on the night's ink.
  "--ui-line-control": ["--cool-100", "--white", "--ink", "--ink-deep", "--ink-night"],
  "--ui-strong": ["--cool-100", "--white", "--ink", "--ink-deep", "--ink-night"],
  "--ui-error": ["--cool-100", "--white", "--ink", "--ink-deep", "--ink-night"],
  // Drawn light on the ink, and a choice card's edge, whatever the theme (the site sets its own: white and stone).
  "--on-ink": ["--ink", "--ink-deep"],
  "--choice-edge": ["--cool-100", "--white"],
  // A day or a time to pick, and the one picked.
  "--pick-edge": ["--cool-100", "--white"],
  "--pick-on": ["--cool-100", "--white"],
};

const CONTROL =
  /input|field|select|\.box\b|\.date\b|\.number\b|\.text\b|\.day\b|\.window\b|radio|switch|choice|picker|\.cell/i;
const NOT_A_CONTROL = /:disabled|^\.check$/;

function stylesheets(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return stylesheets(path);
    return path.endsWith(".css") ? [path] : [];
  });
}

/** Each control rule's edge token, by file and selector; a property of the rule's own, such as the code boxes', is left out. */
function controlEdges(): { where: string; edge: string }[] {
  return ["apps/app/src", "apps/ops/src", "packages/ui"].flatMap((dir) =>
    stylesheets(dir).flatMap((file) =>
      rulesOf(file).flatMap(([selector, body]) => {
        const plain = selector.replace(/\s+/g, " ").trim();
        if (!CONTROL.test(plain) || NOT_A_CONTROL.test(plain)) return [];
        const edge = /border(?:-color)?\s*:[^;]*var\((--[\w-]+)\)/.exec(body)?.[1];
        if (edge === undefined || edge.startsWith("--code-box-")) return [];
        return [{ where: `${file.replace(/\\/g, "/")} ${plain}`, edge }];
      }),
    ),
  );
}

describe("the controls' edges, in the client app, the console and the shared fields", () => {
  const edges = controlEdges();

  // Most controls are drawn by the shared package now, so most edges are packages/ui's.
  it("reads every stylesheet's controls, so the check below checks something", () => {
    expect(edges.length).toBeGreaterThanOrEqual(15);
  });

  it("draws each control's edge in a colour that clears 3:1", () => {
    expect(edges.filter(({ edge }) => !(edge in EDGES))).toEqual([]);
  });

  it.each(Object.entries(EDGES).flatMap(([edge, grounds]) => grounds.map((ground) => [edge, ground] as const)))(
    "%s on %s clears 3:1",
    (edge, ground) => {
      expect(tokenRatio(edge, ground)).toBeGreaterThanOrEqual(3);
    },
  );

  // A role named for another takes its value at the page's root, and keeps it on the ink unless it is named again there.
  it("names again on the ink every role whose own role the ink changes", () => {
    const page = rolesIn("packages/brand/tokens.css", ":root");
    const ink = rolesIn("packages/brand/tokens.css", '[data-ground="ink"]');
    expect([...page].filter(([role, named]) => ink.has(named) && !ink.has(role)).map(([role]) => role)).toEqual([]);
  });

  it.each(["error", "warning", "done", "note"])("reads a badge that says %s on the ink", (state) => {
    const ink = rolesIn("packages/brand/tokens.css", '[data-ground="ink"]');
    const [words, wash] = [`--status-${state}`, `--status-${state}-wash`].map((role) => hexOf(ink.get(role) ?? role));
    expect(ratio(words ?? "", wash ?? "")).toBeGreaterThanOrEqual(4.5);
  });

  it("does not draw an edge in a hairline's grey or --ink-line, which fall short", () => {
    expect(tokenRatio("--line-200", "--white")).toBeLessThan(3);
    expect(tokenRatio("--ink-line", "--ink")).toBeLessThan(3);
  });
});
