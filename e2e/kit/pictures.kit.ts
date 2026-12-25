// Pictures of the library's page (packages/ui/shown/LibraryPage.tsx) in each surface's look, compared with those kept in
// docs/fidelity/kit: one a group, one for each thing that opens, and the page held at larger text.

import { expect, test, type Page } from "@playwright/test";
import { STILL } from "../../scripts/lib/still.ts";
import { holds } from "../holds.ts";
import { KIT_LOOKS } from "./looks.ts";

const GROUPS = ["buttons", "sheets", "boxes", "days", "messages", "lists", "facts", "page", "pictures"] as const;

/** What each marked state turns on in the browser: a pressed control has the pointer over it, too. */
const PSEUDO = {
  hover: ["hover"],
  active: ["active", "hover"],
  "focus-visible": ["focus", "focus-visible"],
} as const;

/** The technician app scrolls in a frame one screen tall, which a picture would cut its page at. */
const WHOLE = "#root { height: auto !important; overflow: visible !important; }";

const lookOf = (name: string) => {
  const look = KIT_LOOKS.find((each) => each.name === name);
  if (look === undefined) throw new Error(`no look is named ${name}`);
  return look;
};

/** Turns on the state each sample marks, through the browser's own tools: a mouse can be over one thing at a time. */
async function force(page: Page): Promise<void> {
  const session = await page.context().newCDPSession(page);
  await session.send("DOM.enable");
  await session.send("CSS.enable");
  const { root } = await session.send("DOM.getDocument");
  for (const [state, forcedPseudoClasses] of Object.entries(PSEUDO)) {
    const { nodeIds } = await session.send("DOM.querySelectorAll", {
      nodeId: root.nodeId,
      selector: `[data-force="${state}"]`,
    });
    for (const nodeId of nodeIds) {
      await session.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: [...forcedPseudoClasses] });
    }
  }
}

/** The page at `asked`, drawn and still. */
async function open(page: Page, look: string, asked: Readonly<Record<string, string>>): Promise<void> {
  const { theme } = lookOf(look);
  await page.clock.setFixedTime(new Date("2026-12-23T10:00:00+05:30"));
  const query = new URLSearchParams({ ...asked, ...(theme === "" ? {} : { theme }) });
  await page.goto(`/_kit?${query.toString()}`);
  await page.addStyleTag({ content: `${STILL} ${WHOLE}` });
  await page.locator("[data-library]").waitFor();
  await page.evaluate(async () => {
    await document.fonts.ready;
    // The page's own pictures alone: one the site's footer loads as it is scrolled to never comes.
    const own = [...document.querySelectorAll<HTMLImageElement>("[data-library] img")];
    await Promise.all(
      own.map((image) => {
        image.loading = "eager";
        return image.decode().catch(() => undefined);
      }),
    );
  });
}

for (const group of GROUPS) {
  test(group, async ({ page }, { project }) => {
    await open(page, project.name, { group });
    await force(page);
    // What opens over the page would cover every sample beneath it: it has a picture of its own.
    await expect(page.locator("dialog:modal, :popover-open")).toHaveCount(0);
    const { height } = (await page.locator(`[data-group="${group}"]`).boundingBox()) ?? { height: 0 };
    expect(height, "the tallest picture Chromium draws whole").toBeLessThan(16_384);
    await expect(page.locator(`[data-group="${group}"]`)).toHaveScreenshot(`${group}.png`);
  });
}

test("what opens", async ({ page }, { project }) => {
  await open(page, project.name, {});
  const names = await page
    .locator("[data-opens]")
    .evaluateAll((links) => links.map((link) => link.getAttribute("data-opens") ?? ""));
  expect(names.length).toBeGreaterThan(0);
  for (const name of names) {
    await open(page, project.name, { open: name });
    await expect.soft(page).toHaveScreenshot(`open-${name}.png`);
  }
});

test("larger text", async ({ page }, { project }) => {
  test.skip(!lookOf(project.name).larger, "a phone's look alone");
  await open(page, project.name, {});
  await holds(page, { width: 320, zoom: 1.3 }, "the library's page at 320 px, text at 130%", "[data-library]");
});
