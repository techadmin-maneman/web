// A fact row and a form's step measured on the library's page, at each width a row of ours is drawn at and three sizes of
// text: nothing is cut or runs past what holds it, and a value goes under its name only where the row has no room for both.

import { expect, test, type Page } from "@playwright/test";
import { STILL } from "../../scripts/lib/still.ts";
import { KIT_LOOKS } from "./looks.ts";

const TEXT = [1, 1.3, 2] as const;
/** A pair in a drawer, a page's panel on a phone, a side column, a drawer on a phone, an app's page, a drawer at a desk. */
const ROWS = [202, 248, 258, 280, 288, 300, 350, 444, 900] as const;
/** Below this many of the row's own letters the value stands beneath (packages/ui/description-list.module.css). */
const ROOM = 18.66;

async function open(page: Page, look: string, asked: Readonly<Record<string, string>>): Promise<void> {
  const theme = KIT_LOOKS.find(({ name }) => name === look)?.theme ?? "";
  await page.goto(`/_kit?${new URLSearchParams({ ...asked, ...(theme === "" ? {} : { theme }) }).toString()}`);
  await page.addStyleTag({ content: STILL });
  await page.locator("[data-library]").waitFor();
}

const textAt = (page: Page, zoom: number) =>
  page.evaluate((size) => {
    document.documentElement.style.fontSize = `${String(size * 100)}%`;
  }, zoom);

test("a fact is whole at every width and size of text", async ({ page }, { project }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, project.name, { group: "facts" });
  const wrong: string[] = [];
  for (const zoom of TEXT) {
    await textAt(page, zoom);
    for (const width of ROWS) {
      const rows = await page.locator('[data-part="DescriptionList"] dl, [data-part="Fact"] dl').evaluateAll(
        (lists: HTMLElement[], px) =>
          lists.flatMap((list) => {
            list.style.width = `${String(px)}px`;
            list.style.maxWidth = "none";
            const isClose = !list.hasAttribute("data-table");
            return [...list.children].map((row) => {
              const [name, value] = [row.querySelector("dt"), row.querySelector("dd")];
              if (name === null || value === null) throw new Error("a fact is a name and a value");
              const its = row.getBoundingClientRect();
              const at = name.getBoundingClientRect();
              const by = value.getBoundingClientRect();
              return {
                isClose,
                words: name.textContent,
                width: its.width,
                height: its.height,
                letter: parseFloat(getComputedStyle(row).fontSize),
                beneath: by.top >= at.bottom - 1,
                share: at.width / its.width,
                past: Math.max(at.right, by.right) > its.right + 0.5,
                cut: [name, value].some((each) => each.scrollWidth > each.clientWidth + 1),
              };
            });
          }),
        width,
      );
      expect(rows.length).toBeGreaterThan(4);
      for (const row of rows) {
        const says = `${row.words} at ${String(width)} px, text ${String(zoom)}`;
        if (row.past || row.cut) wrong.push(`${says}: cut, or past its row`);
        if (row.isClose) continue;
        const beneath = width < ROOM * row.letter;
        if (row.beneath !== beneath) wrong.push(`${says}: its value ${beneath ? "beside" : "beneath"} its name`);
        if (Math.abs(row.width - width) > 1) wrong.push(`${says}: ${String(row.width)} px wide`);
        if (!beneath && row.share < 0.395) wrong.push(`${says}: its name has under two fifths`);
        if (row.height < 39.5) wrong.push(`${says}: ${String(row.height)} px high`);
      }
    }
  }
  expect(wrong).toEqual([]);
});

test("a value on two lines leaves no lone word on the second, nor half a time on each", async ({ page }, {
  project,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, project.name, { group: "facts" });
  const values = [
    "Thu 31 Dec, arrives 9:00–9:30 am",
    "Service visit, dye and scalp care",
    "Rs. 40,000, by link before the fit",
  ];
  const lines = await page
    .locator('[data-part="DescriptionList"] dl[data-table] dd')
    .first()
    .evaluate((value, said) => {
      const list = value.closest("dl");
      if (list !== null) list.style.width = "350px";
      return said.map((words) => {
        value.textContent = words;
        const text = value.firstChild;
        if (text === null) throw new Error("the value has no words");
        const at = document.createRange();
        const drawn = new Map<number, string>();
        for (let letter = 0; letter < words.length; letter += 1) {
          at.setStart(text, letter);
          at.setEnd(text, letter + 1);
          const { top } = at.getBoundingClientRect();
          drawn.set(top, (drawn.get(top) ?? "") + words.charAt(letter));
        }
        return [...drawn.values()].map((line) => line.trim());
      });
    }, values);
  expect(lines).toEqual([
    ["Thu 31 Dec, arrives", "9:00–9:30 am"],
    ["Service visit, dye", "and scalp care"],
    ["Rs. 40,000, by", "link before the fit"],
  ]);
});

test("a step's head, boxes and two buttons are whole at every width and size of text", async ({ page }, {
  project,
}) => {
  test.setTimeout(60_000);
  const wrong: string[] = [];
  for (const asked of ["step", "step-title"]) {
    await open(page, project.name, { open: asked });
    const panel = page.locator("dialog[open]");
    await panel.waitFor();
    for (const width of [320, 360, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      for (const zoom of TEXT) {
        await textAt(page, zoom);
        const found = await panel.evaluate((dialog) => {
          const edge = dialog.getBoundingClientRect();
          const part = [...dialog.querySelectorAll<HTMLElement>("[data-drawer-part]")].filter((each) => !each.hidden);
          const foot = part[0]?.querySelector("[data-panel-foot]");
          const buttons = [...(foot?.querySelectorAll("button") ?? [])].filter((each) => each.offsetWidth > 0);
          const inside = [...(part[0]?.querySelectorAll<HTMLElement>("h2, button, input, label") ?? [])];
          return {
            parts: part.length,
            buttons: buttons.map((each) => each.textContent),
            sizes: buttons.map((each) => [each.offsetWidth, each.offsetHeight] as const),
            lines: new Set(buttons.map((each) => each.offsetTop)).size,
            past: inside
              .filter((each) => {
                const at = each.getBoundingClientRect();
                return (
                  at.right > edge.right + 0.5 || at.left < edge.left - 0.5 || each.scrollWidth > each.clientWidth + 1
                );
              })
              .map((each) => each.textContent || each.tagName),
            low: buttons.filter((each) => each.getBoundingClientRect().bottom > window.innerHeight + 0.5).length,
          };
        });
        const says = `${asked} at ${String(width)} px, text ${String(zoom)}`;
        if (found.parts !== 1) wrong.push(`${says}: ${String(found.parts)} parts in view`);
        if (found.buttons.length !== 2) wrong.push(`${says}: its foot has ${found.buttons.join(", ")}`);
        const [first, second] = found.sizes;
        const isPair = first !== undefined && second !== undefined && Math.abs(first[0] - second[0]) <= 1;
        // On a phone the two share the foot's line, each as tall as a finger wants.
        if (width <= 600 && !(isPair && Math.min(first[1], second[1]) >= 52))
          wrong.push(`${says}: its two buttons are ${found.sizes.map((size) => size.join(" by ")).join(" and ")} px`);
        if (zoom === 1 && found.lines !== 1) wrong.push(`${says}: its two buttons are not on one line`);
        if (found.past.length > 0) wrong.push(`${says}: cut, or past the drawer: ${found.past.join(", ")}`);
        if (found.low > 0) wrong.push(`${says}: a button is out of the window`);
      }
    }
  }
  expect(wrong).toEqual([]);
});
