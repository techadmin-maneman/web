// The looks the page's own stylesheets give a control under a pointer, pressed or reached with the keyboard, that no sample
// marks: read rule by rule in the browser, so a look added to a part already shown is owed a sample too.

import type { Page } from "@playwright/test";

/**
 * Each rule for such a state that reaches a control in a sample at rest, and none in that state: "Breadcrumbs: .link:hover".
 * The page holds every sample, each marked with the state it shows (packages/ui/shown/sample.tsx, Force).
 */
export function undrawn(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const MARKED = {
      ":focus-visible": '[data-force="focus-visible"]',
      ":focus-within": ':is([data-force="focus-visible"], :has([data-force="focus-visible"]))',
      ":focus": '[data-force="focus-visible"]',
      ":hover": ':is([data-force="hover"], [data-force="active"])',
      ":active": '[data-force="active"]',
    } as const;
    const STATE = /:(?:focus-visible|focus-within|focus|hover|active)(?![\w-])/g;
    const marked = (selector: string) => selector.replace(STATE, (state) => MARKED[state as keyof typeof MARKED]);
    const anyState = (selector: string) => selector.replace(STATE, ":not(._)");

    /** The first sample's part with a box on the page that `selector` reaches. */
    const reaches = (selector: string): string | undefined => {
      const held = [...document.querySelectorAll(selector)].find(
        (one) => one.checkVisibility() && one.closest("[data-state]") !== null,
      );
      return held?.closest<HTMLElement>("[data-part]")?.dataset.part;
    };

    /** A rule's selectors, parted at the commas outside its brackets. */
    const parted = (selectors: string): string[] => {
      const found: string[] = [];
      let deep = 0;
      let from = 0;
      for (let at = 0; at <= selectors.length; at += 1) {
        const letter = selectors.charAt(at);
        if (letter === "(" || letter === "[") deep += 1;
        if (letter === ")" || letter === "]") deep -= 1;
        if (letter !== "" && (letter !== "," || deep > 0)) continue;
        found.push(selectors.slice(from, at).trim());
        from = at + 1;
      }
      return found;
    };

    /** Whether a rule only takes the ring away, as from a heading the page moves to: there is nothing to show. */
    const ringless = ({ style }: CSSStyleRule) =>
      style.outlineStyle === "none" &&
      [...style].every((name) => name.startsWith("outline") || name === "--focus-ring");

    const owed = new Set<string>();
    const read = (rules: CSSRuleList) => {
      for (const rule of rules) {
        if (rule instanceof CSSMediaRule && !window.matchMedia(rule.conditionText).matches) continue;
        if (rule instanceof CSSStyleRule && !ringless(rule)) {
          for (const written of parted(rule.selectorText)) {
            // What a rule draws before or after a control is the control's own look.
            const selector = written.replace(/::[\w-]+(?:\([^)]*\))?/g, "");
            if (selector.search(STATE) === -1) continue;
            const part = reaches(anyState(selector));
            if (part === undefined || reaches(marked(selector)) !== undefined) continue;
            // A module's class is built on the site as its name, its file's mark and its line, and in an app as its file's
            // mark and its name (scopedName, scripts/build/app-vite-config.ts).
            const named = written
              .replace(/\._([A-Za-z]\w*?)_[\w-]+_\d+(?![\w-])/g, ".$1")
              .replace(/\.[a-z][a-z0-9]{3}-([A-Za-z]\w*)/g, ".$1");
            owed.add(`${part}: ${named}`);
          }
        }
        if ("cssRules" in rule) read(rule.cssRules as CSSRuleList);
      }
    };
    for (const sheet of document.styleSheets) read(sheet.cssRules);
    return [...owed].sort();
  });
}
