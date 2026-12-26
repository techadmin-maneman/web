import type { Page } from "@playwright/test";

/**
 * The colour of the ring the element the keyboard is on draws, or none; null where the keyboard is on nothing. A ring is
 * an outline, or a shadow all round with a see-through outline beneath it, which a browser in its own high-contrast
 * colours draws instead (packages/ui/base.css).
 */
export const focusRing = (page: Page): Promise<string | null> =>
  page.evaluate(() => {
    const focused = document.activeElement;
    if (focused === null || focused === document.body) return null;
    const { boxShadow } = getComputedStyle(focused);
    // A list's row draws its own round the ground behind it (packages/ui/list-row.module.css).
    for (const drawn of [getComputedStyle(focused), getComputedStyle(focused, "::before")]) {
      const { outlineStyle, outlineWidth, outlineColor } = drawn;
      if (outlineStyle !== "none" && parseFloat(outlineWidth) > 0 && !outlineColor.endsWith(", 0)"))
        return outlineColor;
    }
    const around = [...boxShadow.matchAll(/(rgba?\([^)]*\)) 0px 0px 0px (\d+)px(?! inset)/g)];
    return around.toSorted((one, other) => Number(other[2]) - Number(one[2]))[0]?.[1] ?? "none";
  });
