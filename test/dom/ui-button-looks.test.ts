// The apps' one button (packages/ui/Button.tsx): every look it has answers a
// press, a pointer resting on it, being unusable and being busy, which no
// button of the three apps did before. A busy button says so to a
// screen reader; that a second tap does nothing is test/dom/ui-button.test.ts.
// A screen's own class places a button and never colours it, since a class of
// the app's own wins over every look here and would erase them.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { Button, ButtonLink, BUTTON_VARIANTS, type ButtonVariant } from "../../packages/ui/Button.tsx";
import { hexOf, ratio } from "../node/contrast.ts";

const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

interface Rule {
  readonly selectors: string[];
  readonly declarations: string[];
}

/** Each rule of a stylesheet; a rule inside a layer or a query counts too. */
function rulesOf(css: string): Rule[] {
  return [...withoutComments(css).matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map(([, selectors = "", body = ""]) => ({
    selectors: selectors.split(/,(?![^(]*\))/).map((selector) => selector.trim()),
    declarations: body
      .split(";")
      .map((declaration) => declaration.trim())
      .filter((declaration) => declaration !== ""),
  }));
}

const css = withoutComments(readFileSync("packages/ui/button.module.css", "utf8"));
const buttonRules = rulesOf(css);

/** The selectors of every rule in the stylesheet, one string each. */
const selectors = buttonRules.map((rule) => rule.selectors.join(", "));

/** The declarations of the rule for exactly this selector. */
function declarationsOf(selector: string): string[] {
  return buttonRules.find((rule) => rule.selectors.includes(selector))?.declarations ?? [];
}

/** A look's own fill and pressed fill, and its words' colour. */
const LOOKS: Readonly<Record<ButtonVariant, readonly [fill: string | undefined, pressed: string, words: string]>> = {
  primary: ["var(--ui-strong)", "var(--ui-strong-pressed)", "var(--ui-on-strong)"],
  secondary: ["var(--ui-quiet)", "var(--ui-pressed)", "var(--ui-text)"],
  gold: ["var(--gilt)", "var(--gilt-pressed)", "var(--ink)"],
  onNavy: [undefined, "var(--white-016)", "var(--white)"],
  destructive: ["var(--red-700)", "var(--sos-900)", "var(--white)"],
};

const valueIn = (selector: string, property: string) =>
  declarationsOf(selector)
    .find((declaration) => declaration.startsWith(`${property}:`))
    ?.slice(property.length + 1)
    .trim();

const USABLE = ':not(:disabled, [aria-disabled="true"], [aria-busy="true"])';

describe.each(BUTTON_VARIANTS)("the %s button", (variant) => {
  it("has a fill, a pressed fill and its words' colour", () => {
    const own = ["--button-fill", "--button-pressed", "color"].map((name) => valueIn(`.${variant}`, name));
    expect(own).toEqual(LOOKS[variant]);
  });

  it("looks unusable when it is", () => {
    expect(selectors.some((selector) => selector.includes(`.${variant}:disabled`))).toBe(true);
    expect(selectors.some((selector) => selector.includes(`.${variant}[aria-disabled="true"]`))).toBe(true);
  });

  it.each(["action", "control", "small"] as const)(
    "is drawn %s in every state by classes the stylesheet has",
    (size) => {
      for (const state of [{}, { disabled: true }, { busy: true }, { settling: true }]) {
        const markup = renderToStaticMarkup(createElement(Button, { variant, size, ...state }, "Save"));
        const own = /class="([^"]*)"/.exec(markup)?.[1]?.split(" ") ?? [];
        expect(own).toHaveLength(3);
        expect(markup).toContain("Save");
      }
    },
  );
});

/** The custom properties one selector sets in a stylesheet, as written. */
function propertiesIn(file: string, selector: string): [string, string][] {
  return rulesOf(readFileSync(file, "utf8"))
    .filter((rule) => rule.selectors.includes(selector))
    .flatMap((rule) => rule.declarations)
    .filter((declaration) => declaration.startsWith("--"))
    .map((declaration) => {
      const colon = declaration.indexOf(":");
      return [declaration.slice(0, colon), declaration.slice(colon + 1).trim()];
    });
}

const SHARED = [
  ...propertiesIn("packages/brand/tokens.css", ":root"),
  ...propertiesIn("packages/ui/base.css", ":root"),
];
const NAVY = propertiesIn("packages/brand/tokens.css", '[data-ground="ink"]');
const LIGHT = propertiesIn("apps/tech/src/styles/look.css", '[data-look="light"]');

/** Every ground a button stands on, as the roles that hold there: each surface's own over the shared ones. */
const GROUNDS: Readonly<Record<string, ReadonlyMap<string, string>>> = {
  "the client app": new Map([...SHARED, ...propertiesIn("apps/app/src/styles/look.css", ":root")]),
  "the site": new Map([...SHARED, ...propertiesIn("site/src/styles/tokens-site.css", ":root")]),
  "the console": new Map(SHARED),
  "the console in the dark": new Map([
    ...SHARED,
    ...propertiesIn("apps/ops/src/styles/theme.css", ':root[data-theme="dark"]'),
  ]),
  "the technician app": new Map([...SHARED, ...LIGHT]),
  "the technician app's camera": new Map([
    ...SHARED,
    ...LIGHT,
    ...propertiesIn("apps/tech/src/styles/look.css", '[data-look="light"] [data-chrome="camera"]'),
  ]),
  "a navy card": new Map([...SHARED, ...NAVY]),
};

/** The colour a value comes to on a ground, a clear one showing the ground beneath it. */
function colourOn(ground: ReadonlyMap<string, string>, value: string): string {
  if (value === "transparent") return colourOn(ground, "var(--ui-ground)");
  const [, name = "", fallback] = /^var\((--[\w-]+)(?:, (.+))?\)$/.exec(value) ?? [];
  const set = ground.get(name);
  if ((set === undefined || set === "initial") && fallback !== undefined) return colourOn(ground, fallback);
  return set?.startsWith("var(") === true || set === "transparent" ? colourOn(ground, set) : hexOf(name);
}

/** What a look's rule for a button that cannot be used sets, over the button's own. */
function offLook(variant: ButtonVariant, property: string): string | undefined {
  return valueIn(`.${variant}:disabled`, property);
}

describe.each(Object.entries(GROUNDS))("a button on %s", (name, ground) => {
  const readable = (words: string, fill: string) => ratio(colourOn(ground, words), colourOn(ground, fill));

  it.each(["primary", "destructive"] as const)("is filled in the shade when a %s one cannot be used", (variant) => {
    expect(offLook(variant, "background")).toBe("var(--ui-shade)");
    expect(offLook(variant, "color")).toBe("var(--ui-text-muted)");
    expect(offLook(variant, "border-color")).toBeUndefined();
    expect(colourOn(ground, "var(--ui-shade)")).not.toBe(colourOn(ground, "var(--ui-ground)"));
    expect(readable("var(--ui-text-muted)", "var(--ui-shade)")).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps a second one's words readable when it cannot be used", () => {
    const [words = "", fill = ""] = [offLook("secondary", "color"), offLook("secondary", "background")];
    expect(readable(words, fill)).toBeGreaterThanOrEqual(4.5);
  });

  const onNavy = name === "a navy card";
  it.each(BUTTON_VARIANTS.filter((variant) => variant !== "onNavy" || onNavy))(
    "reads at 4.5:1 or more in %s, at rest and pressed",
    (variant) => {
      const [fill = "transparent", pressed, words] = LOOKS[variant];
      // The clear one's press is a faint white over the navy.
      for (const under of [fill, pressed]) expect(readable(words, under)).toBeGreaterThanOrEqual(4.5);
    },
  );
});

describe("a second button that takes something away", () => {
  // The camera has none.
  it.each(Object.entries(GROUNDS).filter(([name]) => !name.endsWith("camera")))(
    "reads its red words at 4.5:1 or more on %s, at rest and pressed",
    (_name, ground) => {
      const [fill = "transparent", pressed] = LOOKS.secondary;
      const words = colourOn(ground, valueIn(".secondary.danger", "color") ?? "");
      expect(ratio(words, colourOn(ground, fill))).toBeGreaterThanOrEqual(4.5);
      // Held down, its red is the one that reads there (packages/ui/pressed.module.css).
      expect(valueIn(".secondary", "composes")).toBe('held from "./pressed.module.css"');
      const wordsHeld = colourOn(ground, "var(--status-error-pressed)");
      expect(ratio(wordsHeld, colourOn(ground, pressed))).toBeGreaterThanOrEqual(4.5);
    },
  );
});

describe("a button on navy that cannot be used", () => {
  it.each(["gold", "onNavy"] as const)("is %s at half its strength", (variant) => {
    expect(offLook(variant, "opacity")).toBe("var(--off-half)");
  });
});

describe("a press", () => {
  it("fills the button at once, with nothing eased but the way back", () => {
    expect(css).toContain(`.button:active${USABLE}`);
    const at = css.indexOf(`.button:active${USABLE}`);
    const rule = css.slice(at, css.indexOf("}", at));
    expect(rule).toContain("background: var(--button-pressed)");
    expect(rule).toContain("transition: none");
  });

  it("is half shown by a pointer resting on it, where there is a pointer to rest", () => {
    expect(css).toMatch(/@media \(hover: hover\)/);
    expect(css).toContain("color-mix(in srgb, var(--button-pressed), var(--button-fill))");
  });
});

describe("a busy button", () => {
  it("says it is busy", () => {
    const markup = renderToStaticMarkup(
      createElement(Button, { variant: "primary", size: "action", busy: true }, "Pay"),
    );
    expect(markup).toContain('aria-busy="true"');
  });

  it("says nothing of it when it is not", () => {
    const markup = renderToStaticMarkup(createElement(Button, { variant: "primary", size: "action" }, "Pay"));
    expect(markup).not.toContain("aria-busy");
  });
});

describe("a button", () => {
  it("submits nothing unless asked to", () => {
    const markup = renderToStaticMarkup(createElement(Button, { variant: "secondary", size: "small" }, "Try again"));
    expect(markup).toContain('type="button"');
  });

  it("can be a link drawn as a button, with the same look", () => {
    const button = renderToStaticMarkup(createElement(Button, { variant: "secondary", size: "small" }, "x"));
    const link = renderToStaticMarkup(
      createElement(ButtonLink, { variant: "secondary", size: "small", href: "/" }, "x"),
    );
    const classOf = (markup: string) => /class="([^"]*)"/.exec(markup)?.[1];
    expect(classOf(link)).toBe(classOf(button));
    expect(link).toContain('href="/"');
  });
});

/** The components that hand the class they are given to a button: the shared two, and the client app's own. */
const HANDS_ITS_CLASS_TO_A_BUTTON = new Set([
  "ActionWithMissing",
  "Agree",
  "BookButton",
  "BookNext",
  "Button",
  "ButtonLink",
  "DrawerButton",
  "LogOut",
  "RowButton",
]);

/** What a class handed to a button may not set: each draws one of its looks. */
const LOOK_PROPERTIES = new Set(["background", "background-color", "color", "border", "border-color"]);

/**
 * The classes that do, each for a look its board draws. None: every look a board draws is a variant of the button.
 */
const DRAWN_BY_A_BOARD = new Set<string>([]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name).replace(/\\/g, "/");
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return path.endsWith(".tsx") ? [path] : [];
  });
}

function parse(path: string): ts.SourceFile {
  return ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

const COMPONENTS = ["apps/app/src", "apps/ops/src", "apps/tech/src", "packages/ui"].flatMap(sourceFiles).map(parse);

/** Each stylesheet a component imports, by the name it imports it as: `styles` for "./home.module.css". */
function stylesheetsOf(source: ts.SourceFile): Map<string, string> {
  const stylesheets = new Map<string, string>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const from = statement.moduleSpecifier.text;
    const name = statement.importClause?.name?.text;
    if (from.endsWith(".module.css") && name !== undefined) {
      stylesheets.set(name, join(dirname(source.fileName), from).replace(/\\/g, "/"));
    }
  }
  return stylesheets;
}

/** The value an element gives its className. */
function classNameGiven(element: ts.JsxOpeningElement | ts.JsxSelfClosingElement): ts.Expression | undefined {
  const attributes = element.attributes.properties.filter(ts.isJsxAttribute);
  const className = attributes.find((attribute) => attribute.name.getText() === "className")?.initializer;
  return className !== undefined && ts.isJsxExpression(className) ? className.expression : undefined;
}

/** What a button is handed as its class: a JSX button's className, or buttonLook()'s for a link drawn as one. */
function classesHanded(node: ts.Node): ts.Expression | undefined {
  if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
    return HANDS_ITS_CLASS_TO_A_BUTTON.has(node.tagName.getText()) ? classNameGiven(node) : undefined;
  }
  if (ts.isCallExpression(node) && node.expression.getText() === "buttonLook") {
    const [look] = node.arguments;
    if (look === undefined || !ts.isObjectLiteralExpression(look)) return undefined;
    const properties = look.properties.filter(ts.isPropertyAssignment);
    return properties.find((property) => property.name.getText() === "className")?.initializer;
  }
  return undefined;
}

/** Each node beneath this one, and it. */
function everyNode(node: ts.Node): ts.Node[] {
  const beneath: ts.Node[] = [];
  node.forEachChild((child) => {
    beneath.push(...everyNode(child));
  });
  return [node, ...beneath];
}

/** Every class a component hands a button, as "stylesheet .class", from `styles.book` and the like. */
function classesHandedToButtons(source: ts.SourceFile): string[] {
  const stylesheets = stylesheetsOf(source);
  return everyNode(source).flatMap((node) => {
    const handed = classesHanded(node);
    if (handed === undefined) return [];
    return everyNode(handed).flatMap((part) => {
      if (!ts.isPropertyAccessExpression(part) || !ts.isIdentifier(part.expression)) return [];
      const stylesheet = stylesheets.get(part.expression.text);
      return stylesheet === undefined ? [] : [`${stylesheet} .${part.name.text}`];
    });
  });
}

/** Whether the selector picks out the element with the class itself, rather than something inside it. */
function picksOut(selector: string, name: string): boolean {
  const compounds = selector.split(/[\s>+~]+/);
  const subject = compounds[compounds.length - 1] ?? "";
  return new RegExp(`\\.${name}(?![\\w-])`).test(subject);
}

/** What the class sets of a button's look, in any rule that picks out the button by it. */
function looksSet(handed: string): string[] {
  const [stylesheet = "", name = ""] = handed.split(" .");
  return rulesOf(readFileSync(stylesheet, "utf8"))
    .filter((rule) => rule.selectors.some((selector) => picksOut(selector, name)))
    .flatMap((rule) => rule.declarations)
    .filter((declaration) => LOOK_PROPERTIES.has(declaration.split(":")[0]?.trim() ?? ""));
}

/** The components that pass on the className they were given to a button, by name. */
function componentsPassingTheirClassOn(source: ts.SourceFile): string[] {
  return everyNode(source).flatMap((node) => {
    const handed = classesHanded(node);
    if (handed === undefined || !ts.isIdentifier(handed) || handed.text !== "className") return [];
    const owner = ts.findAncestor(node, ts.isFunctionDeclaration);
    return [owner?.name?.text ?? "an unnamed component"];
  });
}

describe("a class an app hands a button", () => {
  const handed = [...new Set(COMPONENTS.flatMap(classesHandedToButtons))];

  it("is found wherever an app hands one", () => {
    expect(handed).toContain("apps/app/src/home/home.module.css .book");
    expect(handed).toContain("apps/app/src/home/home.module.css .action");
  });

  it.each(handed.filter((each) => !DRAWN_BY_A_BOARD.has(each)))("%s places it and never colours it", (each) => {
    expect(looksSet(each)).toEqual([]);
  });

  // An icon button may stand on a ground of a screen's own, as over a photograph. A screen's rule wins over the shared
  // part's, its press included, so the screen names the ground (--icon-button-ground) and never paints it.
  it("never paints the ground of an icon button, whose press would not show", () => {
    const painted = COMPONENTS.filter(({ fileName }) => fileName.startsWith("apps/")).flatMap((source) => {
      const stylesheets = stylesheetsOf(source);
      return everyNode(source).flatMap((node) => {
        const isDrawn = ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node);
        const given = isDrawn && node.tagName.getText() === "IconButton" ? classNameGiven(node) : undefined;
        return (given === undefined ? [] : everyNode(given))
          .filter(ts.isPropertyAccessExpression)
          .map((part) => `${stylesheets.get(part.expression.getText()) ?? ""} .${part.name.text}`)
          .filter((each) => stylesheets.size > 0 && !each.startsWith(" "));
      });
    });
    expect(painted).toContain("apps/app/src/issues/raise.module.css .remove");
    expect(painted.filter((each) => looksSet(each).some((said) => said.startsWith("background")))).toEqual([]);
  });

  it("is read through every component that passes its class on to a button", () => {
    const passing = COMPONENTS.flatMap(componentsPassingTheirClassOn);
    expect(passing.filter((name) => !HANDS_ITS_CLASS_TO_A_BUTTON.has(name))).toEqual([]);
  });
});
