// docs/settings.md answers "what decides X in production?" from one page, so it is held to where each setting lives.

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DATED_TABLE_NAMES, settingsDoc } from "../../../scripts/lib/settings-doc.ts";

describe("the settings page", () => {
  it("is as npm run settings writes it from where each setting lives", () => {
    expect(readFileSync("docs/settings.md", "utf8")).toBe(settingsDoc());
  });

  it("names only tables the migrations make", () => {
    const sql = readdirSync("migrations")
      .filter((name) => name.endsWith(".sql"))
      .map((name) => readFileSync(`migrations/${name}`, "utf8"))
      .join("\n");
    for (const table of DATED_TABLE_NAMES) expect(sql, table).toContain(`CREATE TABLE ${table} `);
  });

  it("names every secret, and none of their values", () => {
    const page = settingsDoc();
    expect(page).toContain("- `RAZORPAY_KEY_SECRET`");
    expect(page).toContain("- `YOUCAM_API_KEY`");
    // No secret has a row among the vars, where its value would show; Razorpay's live key ID, which Checkout hands
    // every browser, is the one live value the page carries, on its own row.
    const secrets = page.slice(page.indexOf("## Secrets"), page.indexOf("## Fixed limits"));
    const names = [...secrets.matchAll(/^- `([A-Z0-9_]+)`/gm)].map(([, name]) => name ?? "");
    expect(names).toContain("RAZORPAY_WEBHOOK_SECRET");
    for (const name of names) expect(page, name).not.toContain(`| \`${name}\` |`);
    const live = page.split("\n").filter((line) => line.includes("rzp_live_"));
    expect(live.every((line) => line.startsWith("| `RAZORPAY_KEY_ID` |"))).toBe(true);
  });
});
