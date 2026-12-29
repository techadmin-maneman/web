// The technician app's Hindi as its build writes it (scripts/build/hindi-columns.ts) is the two files' own: every line,
// the app's where both have one, and every pattern in its order.

import { describe, expect, it } from "vitest";
import app from "../../../apps/tech/src/lang/app-hi.json" with { type: "json" };
import catalog from "../../../apps/tech/src/lang/catalog-hi.json" with { type: "json" };
import { written, type Hindi } from "../../../scripts/build/hindi-columns.ts";

const built = async (...given: Parameters<typeof written>): Promise<Hindi> => {
  const module = (await import(`data:text/javascript,${encodeURIComponent(written(...given))}`)) as { default: Hindi };
  return module.default;
};

describe("the Hindi the build writes", () => {
  it("is what the two files hold", async () => {
    const both = { "catalog-hi": catalog, "app-hi": app };
    expect(await built("app-hi", both)).toEqual({ ...app, strings: { ...catalog.strings, ...app.strings } });
    expect(await built("catalog-hi", both)).toEqual({ ...catalog, strings: {} });
  });

  it("takes the app's line where both word one, keeps two lines of one Hindi apart, and stops at a line break", async () => {
    const patterns = [{ match: "^a$", hi: "अ" }];
    const catalogs = { strings: { Cancel: "रद्द", "Call off": "रद्द करें" }, patterns };
    const both = { "catalog-hi": catalogs, "app-hi": { strings: { Cancel: "रद्द करें" }, patterns } };
    expect((await built("app-hi", both)).strings).toEqual({ Cancel: "रद्द करें", "Call off": "रद्द करें" });
    const broken = { ...both, "app-hi": { strings: { "One\ntwo": "एक" }, patterns } };
    expect(() => written("app-hi", broken)).toThrow("line break");
  });
});
