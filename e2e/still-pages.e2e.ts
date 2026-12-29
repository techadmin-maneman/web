// A page of the site with nothing that moves loads the few script files every page has, and no more: a shared part drawn
// on it is plain HTML, and one an island elsewhere uses must not split what every page loads into more files.

import type { APIRequestContext } from "@playwright/test";
import { expect, test } from "./support.ts";

/** What every page has: the header's, the consent bar's, the tags' and what they import. */
const EVERY_PAGE = 9;

/** The script files a page names, and those they import; not one fetched later, once the page has settled. */
async function scriptsOf(request: APIRequestContext, html: string): Promise<Set<string>> {
  const found = new Set<string>();
  const read = async (path: string): Promise<void> => {
    if (found.has(path)) return;
    found.add(path);
    const script = await (await request.get(path)).text();
    const imported = [...script.matchAll(/(?:from|import)\s*["'`]\.\/([^"'`]+\.js)/g)];
    for (const [, name = ""] of imported) await read(`/_astro/${name}`);
  };
  for (const [, path = ""] of html.matchAll(/src="(\/_astro\/[^"]+\.js)"/g)) await read(path);
  return found;
}

for (const path of ["/areas", "/guides/what-is-a-hair-patch", "/aftercare", "/privacy", "/pay", "/nothing-here"]) {
  test(`${path} loads the script files every page has`, async ({ request }) => {
    const html = await (await request.get(path)).text();
    expect(html).not.toContain("<astro-island");
    expect([...(await scriptsOf(request, html))]).toHaveLength(EVERY_PAGE);
  });
}
