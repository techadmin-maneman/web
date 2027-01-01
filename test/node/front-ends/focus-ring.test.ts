// The keyboard's ring (packages/ui/base.css) is a shadow, so a rule that takes the outline away or draws it inside has
// to take the shadow away too, or a title rings as a control does and a row is ringed twice.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sheets = execFileSync("git", ["ls-files", "packages/ui/*.css", "apps/*.css"], { encoding: "utf8" })
  .split("\n")
  .filter((path) => path !== "" && !path.startsWith("apps/ops/src/flows/"));

/** Every rule of a stylesheet that says something of an element with the focus on it. */
const focusRules = sheets.flatMap((path) => {
  const css = readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  return [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)]
    .map(([, selector = "", body = ""]) => ({ path, selector: selector.trim(), body }))
    .filter(({ selector }) => selector.includes(":focus"));
});

/** A rule for a box around the control, or for a mark drawn over it: the shared ring is not on either. */
const AROUND = /:has\(|:focus-within|::after/;

describe("the keyboard's ring", () => {
  it("is a line of the card's white, then two pixels of the ground's focus colour, with an outline for forced colours", () => {
    const shared = focusRules.find(
      ({ path, selector }) => path === "packages/ui/base.css" && selector === ":focus-visible",
    );
    const body = shared?.body.replace(/\s+/g, " ");
    expect(body).toContain(
      "0 0 0 var(--focus-offset) var(--focus-gap, var(--ui-raised)), 0 0 0 var(--focus-reach) var(--focus-colour);",
    );
    expect(body).toContain("outline: var(--focus-width) solid transparent;");
    expect(body).toContain("box-shadow: var(--focus-ring);");
  });

  it("is taken away wherever the outline is, or is drawn inside", () => {
    const own = focusRules.filter(
      ({ selector, body }) =>
        !AROUND.test(selector) && /outline: (none|0);|outline-offset: (?!var\(--focus-offset\))/.test(body),
    );
    expect(own.length).toBeGreaterThan(40);
    for (const { path, selector, body } of own)
      expect(body, `${path} ${selector}`).toContain("--focus-ring: var(--no-ring);");
  });

  // A role for the ring that a theme turns with its ground, or that stands on a ground no theme turns.
  it("takes one of these in a shared part, never a paint of its own, which a dark theme could not turn", () => {
    const taken = sheets
      .filter((path) => path.startsWith("packages/ui/"))
      .flatMap((path) =>
        [...readFileSync(path, "utf8").matchAll(/--focus-colour:\s*([^;]+);/g)].map(
          ([, colour = ""]) => `${path} ${colour.trim()}`,
        ),
      );
    expect(taken).toEqual([
      "packages/ui/camera-frame.module.css var(--focus-over-photo)",
      "packages/ui/day-column.module.css var(--ui-on-strong)",
      "packages/ui/sheet.module.css var(--sheet-ring)",
      "packages/ui/visit-block.module.css var(--visit-fit-text)",
    ]);
  });

  it("is an outline too on a plain button, whose caller may give it a shadow at rest", () => {
    const own = focusRules.find(({ path }) => path === "packages/ui/pressable.module.css");
    expect(own?.body).toContain("outline-color: var(--focus-colour);");
  });

  it("is not cut by the part its button is laid over, which rounds its picture rather than cutting all within it", () => {
    const rules = sheets.flatMap((path) => {
      const css = readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      return [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)].map(([, selector = "", body = ""]) => ({
        path,
        selector: selector.trim(),
        body,
      }));
    });
    // An icon button with a ground of its own, placed over what holds it.
    const over = rules.filter(
      ({ body }) => body.includes("--icon-button-ground:") && body.includes("position: absolute"),
    );
    expect(over.map(({ path }) => path)).toContain("packages/ui/photo-tray.module.css");
    const cut = over.filter(({ path, selector }) => {
      const holder = /^(\.[\w-]+) >/.exec(selector)?.[1];
      return rules.some(
        (rule) => rule.path === path && rule.selector === holder && /overflow: (hidden|clip)/.test(rule.body),
      );
    });
    expect(cut).toEqual([]);
  });

  it("is never lost to a shadow at rest: only a plain button wears one that leaves the ring out", () => {
    const shaded = execFileSync("git", ["ls-files", "apps/*.module.css"], { encoding: "utf8" })
      .split("\n")
      .filter((path) => path !== "")
      .flatMap((path) => {
        const css = readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
        return [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)]
          .filter(([, , body = ""]) => /box-shadow: (?!none)/.test(body) && !body.includes("--focus-ring"))
          .flatMap(([, selector = ""]) => /^\.([\w-]+)$/.exec(selector.trim())?.[1] ?? [])
          .map((name) => ({ path, name }));
      });
    const worn = shaded.flatMap(({ path, name }) => {
      const folder = path.slice(0, path.lastIndexOf("/"));
      return execFileSync("git", ["ls-files", `${folder}/*.tsx`], { encoding: "utf8" })
        .split("\n")
        .filter((file) => file !== "" && readFileSync(file, "utf8").includes(path.slice(folder.length + 1)))
        .flatMap((file) =>
          [
            ...readFileSync(file, "utf8").matchAll(
              /<(a|button|input|select|textarea|\w*Link|\w*Button)\b[^<]*?className=\{([^<]*?)\}\s/g,
            ),
          ]
            .filter(([, , className = ""]) => new RegExp(`\\.${name}\\b`).test(className))
            .map(([, tag = ""]) => `${file}: <${tag}> .${name}`),
        );
    });
    expect(shaded.length).toBeGreaterThan(0);
    expect(worn).toEqual([]);
  });
});
