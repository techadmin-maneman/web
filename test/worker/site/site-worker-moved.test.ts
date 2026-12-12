// The hair patches' pages and guides at the addresses they had as hair systems (docs/decisions/0387-hair-patch.md): the
// mm-site Worker sends each on for good, so a search result, an ad or a message sent before still lands.

import { describe, expect, it } from "vitest";
import { createSiteWorker } from "../../../site/src/worker.ts";
import { siteEnv } from "./site-worker-fixtures.ts";

const open = async (path: string) => {
  const { env, asked, files } = siteEnv(() => Response.json({}));
  const response = await createSiteWorker().fetch(new Request(`https://maneman.in${path}`), env);
  return { status: response.status, to: response.headers.get("Location"), asked, files };
};

describe("an address from before hair patch", () => {
  it.each([
    ["/hair-systems", "/hair-patches"],
    ["/hair-systems/", "/hair-patches"],
    ["/hair-systems/active", "/hair-patches/active"],
    ["/hair-systems/active/", "/hair-patches/active"],
    ["/hair-systems?utm_source=google&gclid=abc", "/hair-patches?utm_source=google&gclid=abc"],
    ["/guides/hair-system-or-transplant", "/guides/hair-patch-or-transplant"],
    ["/guides/what-is-a-hair-system", "/guides/what-is-a-hair-patch"],
    ["/guides/hair-system-materials", "/guides/hair-patch-materials"],
    ["/guides/how-a-hair-system-is-fitted", "/guides/how-a-hair-patch-is-fitted"],
    ["/guides/looking-after-a-hair-system", "/guides/looking-after-a-hair-patch"],
    ["/guides/how-long-a-hair-system-lasts", "/guides/how-long-a-hair-patch-lasts"],
    ["/guides/what-a-hair-system-costs", "/guides/what-a-hair-patch-costs"],
  ])("%s is sent on to %s for good", async (from, to) => {
    const { status, to: sentTo, asked, files } = await open(from);
    expect([status, sentTo]).toEqual([301, `https://maneman.in${to}`]);
    expect([asked, files]).toEqual([[], []]);
  });

  it.each(["/hair-patches", "/hair-patches/active", "/guides/what-is-a-hair-patch", "/hair-systemsx"])(
    "%s is answered where it is",
    async (path) => {
      expect((await open(path)).to).toBeNull();
    },
  );
});
