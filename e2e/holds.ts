// A screen held at a size (./app/text-sizes.ts for the client app's, ./site-sizes.e2e.ts for the site's): nothing
// spills out of its box, as a name running into the next, and nothing scrolls sideways, the page itself included, but a
// row made to, which hides its bar. Larger text is drawn as the browser's zoom draws it, which grows the page's type and
// its boxes alike: the stricter of the two ways a phone enlarges text. The other way, a browser's own text size, grows
// the words and leaves the boxes (`growsWith`).

import { expect, type Locator, type Page } from "@playwright/test";

/** A width, and how much the text is enlarged: 1 for none, 1.3 for 130%. */
export interface Size {
  readonly width: number;
  readonly zoom: number;
}

/** How many lines a text's last two words are drawn on: 1 where neither stands alone beneath the other. */
export const linesOfLastTwo = (text: Locator): Promise<number> =>
  text.evaluate((box) => {
    const node = document.createTreeWalker(box, NodeFilter.SHOW_TEXT).nextNode();
    const from = /\S+\s\S+$/.exec(node?.textContent ?? "")?.index;
    if (node === null || from === undefined) throw new Error("no two words to measure");
    const words = document.createRange();
    words.setStart(node, from);
    words.setEnd(node, (node.textContent ?? "").length);
    return new Set([...words.getClientRects()].map((line) => Math.round(line.top))).size;
  });

/** The phones' widths a pair of buttons is held at. */
const PHONES = [390, 375, 360];
/** The least room a label keeps, in px, so the few by which one machine draws its letters wider do not break it. */
const LABEL_ROOM = 8;

/** Each button's label stands on one line on every phone, with room to spare, and the buttons stand side by side at the
 *  widths named, one above the other at the rest. The page is left at the narrowest. */
export async function labelsKeepTheirLine(
  page: Page,
  buttons: readonly Locator[],
  beside: readonly number[] = PHONES,
): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  for (const width of PHONES) {
    await page.setViewportSize({ width, height: 800 });
    const tops = await Promise.all(buttons.map(async (button) => (await button.boundingBox())?.y));
    expect(new Set(tops).size, `rows of buttons at ${String(width)} px`).toBe(
      beside.includes(width) ? 1 : buttons.length,
    );
    for (const button of buttons) {
      const room = await button.evaluate((box: HTMLElement) => {
        const drawn = box.getBoundingClientRect().width;
        const kept = box.style.cssText;
        box.style.cssText += "; width: max-content; min-width: 0; max-width: none; justify-self: start; flex: none";
        const asked = box.getBoundingClientRect().width;
        box.style.cssText = kept;
        return drawn - asked;
      });
      expect(room, `${(await button.textContent()) ?? ""} at ${String(width)} px`).toBeGreaterThanOrEqual(LABEL_ROOM);
    }
  }
}

export const named = (size: Size) => `${String(size.width)} px, text at ${String(size.zoom * 100)}%`;

/**
 * What spills, or scrolls sideways, anywhere on the page: its header, the offline bar beneath it, its body, its footer,
 * its tabs and any sheet open on it. Words spill when they run out of the box they are in, as a name into the next, and
 * a box when it runs past its parent's edge; a count set over an icon's corner on purpose is no spill, being placed
 * so. A box scrolls sideways when it is a scroller whose bar shows, as the page's main or a sheet's body; a row made to
 * scroll sideways hides its bar, as the photographs' angles and the booking's days. Words kept for a screen reader
 * alone (packages/ui/VisuallyHidden.tsx) are out of sight. `within` names the parts looked into, the whole page unless
 * a test is of one screen in a frame others hold.
 */
function spills(page: Page, within: string) {
  return page.evaluate((parts) => {
    const unseen = (node: Element | null): boolean =>
      node !== null && (getComputedStyle(node).clipPath === "inset(50%)" || unseen(node.parentElement));
    const shown = [...document.querySelectorAll<HTMLElement>(`:is(${parts}) *`)].filter(
      (box) => box.closest("svg") === null && !unseen(box),
    );
    const spilled = shown.flatMap((box) => {
      // A field's words are its value, drawn inside it and scrolled there, never laid out as the page's own; its box is
      // still held to its parent's edge below.
      if (["TEXTAREA", "SELECT"].includes(box.tagName)) return [];
      // A file's name is cut at its middle on purpose, its end drawn whole beside it (packages/ui/FilePick.tsx).
      // So is the small copy of a screen's title, at its end, the title whole above it (packages/ui/ScreenHead.tsx).
      // So is a very long name on a visit's block, whole in the block's own name (packages/ui/VisitBlock.tsx).
      if (box.matches("[data-cut-middle], [data-cut-end]")) return [];
      const own = [...box.childNodes].filter(
        (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== "",
      );
      if (own.length === 0) return [];
      // Its own words, one run at a time: a link between them is held to this box's edge below, and words kept for a
      // screen reader inside it are not measured.
      const edge = box.getBoundingClientRect();
      const out = own.some((run) => {
        const words = document.createRange();
        words.selectNodeContents(run);
        const text = words.getBoundingClientRect();
        return text.right > edge.right + 1 || text.left < edge.left - 1;
      });
      return out ? [`${box.tagName.toLowerCase()} "${box.textContent.trim().slice(0, 40)}"`] : [];
    });
    // A box running past its parent's edge, as a row of buttons wider than its card, though each keeps its words. A box
    // set absolutely, as a count over an icon's corner, is placed so on purpose, as is one its own negative margin pulls
    // out as far as the margin, as a bar drawn to the screen's edges; the children of a box that clips or scrolls are
    // its own to hold, measured as it scrolls. A parent that draws no box of its own (display: contents) is passed
    // through to the one that does. A margin is read unzoomed and a box measured zoomed, so the margin is zoomed too.
    const boxed = (node: HTMLElement | null): HTMLElement | null =>
      node !== null && getComputedStyle(node).display === "contents" ? boxed(node.parentElement) : node;
    const overrun = shown.flatMap((box) => {
      const parent = boxed(box.parentElement);
      const style = getComputedStyle(box);
      if (parent === null || ["absolute", "fixed"].includes(style.position)) return [];
      if (["hidden", "clip", "auto", "scroll"].includes(getComputedStyle(parent).overflowX)) return [];
      const [own, edge] = [box.getBoundingClientRect(), parent.getBoundingClientRect()];
      const zoom = box.currentCSSZoom;
      const pulledRight = Math.max(0, -parseFloat(style.marginRight)) * zoom;
      const pulledLeft = Math.max(0, -parseFloat(style.marginLeft)) * zoom;
      const pastRight = own.right > edge.right + pulledRight + 1;
      const pastLeft = own.left < edge.left - pulledLeft - 1;
      const out = own.width > 0 && (pastRight || pastLeft);
      return out ? [`${box.tagName.toLowerCase()} "${box.textContent.trim().slice(0, 40)}" past its box`] : [];
    });
    const scrolling = shown
      .filter((box) => {
        const style = getComputedStyle(box);
        const scroller = style.overflowX === "auto" || style.overflowX === "scroll";
        return scroller && style.scrollbarWidth !== "none" && box.scrollWidth > box.clientWidth + 1;
      })
      .map((box) => `${box.tagName.toLowerCase()} scrolls sideways`);
    return {
      spilled: [...spilled, ...overrun, ...scrolling],
      sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  }, within);
}

/**
 * The screen measured at `size`, then its text set back to its own size, so the test can tap: a page zoomed is drawn
 * where Playwright does not aim. Only what is measured is zoomed, through the page's own style, which a policy that
 * refuses an added stylesheet, as the site's does, still lets a script set.
 */
export async function holds(page: Page, size: Size, what: string, within = "body") {
  await page.setViewportSize({ width: size.width, height: 760 });
  const zoom = (by: number) =>
    page.evaluate((value) => {
      document.documentElement.style.zoom = value === 1 ? "" : String(value);
    }, by);
  await zoom(size.zoom);
  expect(await spills(page, within), what).toEqual({ spilled: [], sideways: false });
  await zoom(1);
}

/** A width, and a browser's own text size: 1.3 for 130%. */
export interface TextSize {
  readonly width: number;
  readonly text: number;
}

/** Both text sizes a first page is held at, on an ordinary phone and on the narrowest. */
export const LARGER_TEXT: readonly TextSize[] = [390, 320].flatMap((width) =>
  [1.3, 2].map((text) => ({ width, text })),
);

/** The boxes that hide words, or that words run out of the foot of, each by its place and what it says. */
const short = (page: Page) =>
  page.evaluate(() => {
    const unseen = (node: Element | null): boolean =>
      node !== null && (getComputedStyle(node).clipPath === "inset(50%)" || unseen(node.parentElement));
    const place = (node: Element): string =>
      node.parentElement === null
        ? ""
        : `${place(node.parentElement)}/${String([...node.parentElement.children].indexOf(node))}`;
    return [...document.querySelectorAll<HTMLElement>("body *")].flatMap((box) => {
      const words = box.textContent.trim();
      if (words === "" || box.clientHeight === 0 || box.closest("svg, select, textarea") !== null || unseen(box))
        return [];
      const style = getComputedStyle(box);
      const scrolls = (way: string) => way === "auto" || way === "scroll";
      // A tight line's letters stand a little past it at any size.
      const slack = Math.max(2, parseFloat(style.fontSize) * 0.3);
      const down = !scrolls(style.overflowY) && box.scrollHeight > box.clientHeight + slack;
      const hides = ["hidden", "clip"].includes(style.overflowX);
      const across = hides && box.scrollWidth > box.clientWidth + 1;
      return down || across ? [{ at: place(box), says: `${box.tagName.toLowerCase()} "${words.slice(0, 40)}"` }] : [];
    });
  });

/**
 * Each box with words of its own, by its place: its size in px, whether that is a role's most, a share of the screen, and
 * whether it is a console page's title as large as its line lets it be: its longest word takes three quarters of it.
 */
const sized = (page: Page) =>
  page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement("i"));
    const most = ["title", "tab", "weekday", "day", "drive"].map((role) => {
      probe.style.fontSize = `var(--type-${role}-max)`;
      return parseFloat(getComputedStyle(probe).fontSize);
    });
    probe.remove();
    /** The head every console page shares, which its container names. */
    const headOf = (node: Element | null): Element | null =>
      node === null || getComputedStyle(node).containerName === "page-heading" ? node : headOf(node.parentElement);
    const longest = (box: Element): number =>
      Math.max(
        0,
        ...[...box.childNodes].flatMap((node) =>
          [...(node.nodeType === Node.TEXT_NODE ? (node.nodeValue ?? "") : "").matchAll(/\S+/g)].map((word) => {
            const range = document.createRange();
            range.setStart(node, word.index);
            range.setEnd(node, word.index + word[0].length);
            return range.getBoundingClientRect().width;
          }),
        ),
      );
    const fillsLine = (box: Element): boolean => {
      const title = box.closest("h1");
      const head = title === null ? null : headOf(title);
      if (title === null || head === null) return false;
      // Where the title is laid out on the row's own grid its head has no box, and the title's is its line.
      return longest(box) >= 0.75 * (head.getBoundingClientRect().width || title.getBoundingClientRect().width);
    };
    const place = (node: Element): string =>
      node.parentElement === null
        ? ""
        : `${place(node.parentElement)}/${String([...node.parentElement.children].indexOf(node))}`;
    return [...document.querySelectorAll<HTMLElement>("body *")].flatMap((box) => {
      const words = [...box.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.nodeValue);
      if (words.join("").trim() === "" || box.clientHeight === 0 || box.closest("svg, script, style") !== null)
        return [];
      const px = parseFloat(getComputedStyle(box).fontSize);
      const says = `${box.tagName.toLowerCase()} "${words.join("").trim().slice(0, 40)}"`;
      const full = most.some((each) => Math.abs(each - px) < 0.1);
      return [{ at: place(box), says, px, full, fills: fillsLine(box) }];
    });
  });

/**
 * The screen with a browser's text size set to `size.text`: every word is bigger, but one already at its role's most, and
 * a console page's title whose longest word fills its line, which is shorter beside bigger buttons
 * (packages/ui/page-header.module.css); nothing spills, nothing scrolls sideways, and no box cuts or lets fall words it
 * holds at the ordinary size. A line cut short on purpose is cut at both.
 */
export async function growsWith(page: Page, size: TextSize, what: string) {
  // Two frames, so what the page draws again for its new size is what is measured.
  const text = (by: number) =>
    page.evaluate(async (value) => {
      document.documentElement.style.fontSize = value === 1 ? "" : `${String(value * 100)}%`;
      const frame = () => new Promise((drawn) => requestAnimationFrame(drawn));
      await frame();
      await frame();
    }, by);
  await page.setViewportSize({ width: size.width, height: 760 });
  await text(1);
  const before = new Set((await short(page)).map(({ at }) => at));
  const was = new Map((await sized(page)).map(({ at, px }) => [at, px]));
  await text(size.text);
  const still = (await sized(page))
    .filter(({ at, px, full, fills }) => !full && !fills && px <= (was.get(at) ?? 0))
    .map(({ says }) => says);
  const cut = (await short(page)).filter(({ at }) => !before.has(at)).map(({ says }) => says);
  expect({ ...(await spills(page, "body")), cut, still }, what).toEqual({
    spilled: [],
    sideways: false,
    cut: [],
    still: [],
  });
  await text(1);
}

/** Everything a card holds stands inside its edges, its price or its dot too: a card cuts what goes past them. */
export async function keepsInside(card: Locator): Promise<void> {
  const past = await card.evaluate((edge) => {
    const { left, right } = edge.getBoundingClientRect();
    return [...edge.querySelectorAll("span")]
      .filter((each) => {
        const box = each.getBoundingClientRect();
        return box.width > 0 && (box.left < left || box.right > right);
      })
      .map((each) => (each.textContent === "" ? "its mark" : each.textContent));
  });
  expect(past, `past the edge of "${await card.innerText()}"`).toEqual([]);
}
