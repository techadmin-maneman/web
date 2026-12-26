// Settings' Areas, a file of pincodes: its box names the file its rows, its question and its refusal are of, and nothing
// is sent from one it no longer names. The rest of the section is in settings-areas.e2e.ts.

import type { Page } from "@playwright/test";
import * as areasCopy from "../../apps/ops/src/content/areas.ts";
import { WAITING_FOR } from "../../apps/ops/src/content/common.ts";
import { DISMISS, files } from "../../packages/ui/words.ts";
import { expect, test } from "../support.ts";
import { fails, json, keeping, SERVICE_AREA, type OpsReply } from "./fixtures.ts";
import { heldBack } from "./form-drawer.ts";
import { open, posted } from "./settings-fixtures.ts";

test.describe("a file of pincodes", () => {
  const served = areasCopy.areas.served;

  /** One we do not hold yet. */
  const BANDRA: OpsReply<"/api/service-area">["pincodes"][number] = {
    pincode: "400050",
    area: "Bandra West",
    neighbourhoods: [],
    city: "Mumbai",
    served: false,
    launch_on: null,
    waiting: 0,
    to_alert: 0,
    paused_until: null,
    deletable: false,
  };

  const upload = (page: Page, csv: string) =>
    page.getByLabel(served.upload.label).setInputFiles({
      name: "service-area.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv),
    });

  /** The question 110024 waits on: three people are told as it goes live. */
  const launch = (page: Page) => page.getByRole("dialog", { name: "Mark 110024 live" });

  /** Opens a pincode's drawer from its row, to change it and save. */
  async function inDrawer(
    page: Page,
    pincode: string,
    change: (drawer: ReturnType<Page["getByRole"]>) => Promise<void>,
  ) {
    await page.getByRole("button", { name: served.editLabel(pincode) }).click();
    const drawer = page.getByRole("dialog");
    await change(drawer);
    await drawer.getByRole("button", { name: served.save }).click();
  }

  test("holds a file's box while its new pincodes are added, then while its changes are saved", async ({ page }) => {
    const words = areasCopy.areas.served.upload;
    const area = keeping(SERVICE_AREA);
    const withBandra = { ...SERVICE_AREA, pincodes: [...SERVICE_AREA.pincodes, BANDRA] };
    const adding = heldBack(area.to(withBandra, json({ added: [BANDRA], held: [], unlisted: [] }, 201)));
    const saving = heldBack(json({ changed: 1, served: 1, alerted: 0 }));
    await open(page, "/settings/areas", {
      "GET /api/service-area": area.read,
      "POST /api/pincodes/from-directory": adding.reply,
      "POST /api/service-area": saving.reply,
    });
    await upload(page, "pincode,city,area,served,launch_on\n400050,Mumbai,Bandra West,no,\n110017,,,no,\n");
    const panel = page.getByRole("region", { name: words.title, exact: true });
    const cancel = panel.getByRole("button", { name: DISMISS.cancel, exact: true });
    const held = async () => {
      await expect(panel.getByLabel(words.label)).toBeDisabled();
      await expect(panel.getByRole("button", { name: files.remove })).toBeDisabled();
      await expect(cancel).toBeDisabled();
    };
    await panel.getByRole("button", { name: words.add(1) }).click();
    await held();
    adding.release();
    await expect(panel.getByRole("rowheader")).toHaveText(["110017"]);
    await expect(panel.getByLabel(words.label)).toBeFocused();
    const sent = posted(page, "/api/service-area");
    await panel.getByRole("button", { name: words.apply }).click();
    await held();
    await expect(panel.getByRole("button", { name: served.saving })).toHaveAttribute("aria-busy", "true");
    expect((await sent).postDataJSON()).toEqual({ changes: [{ pincode: "110017", served: false, launch_on: null }] });
    saving.release();
    await expect(panel.getByRole("rowheader")).toHaveCount(0);
    // The file is in: its box names none, and takes the next.
    await expect(panel.getByRole("button", { name: files.remove })).toHaveCount(0);
    await expect(panel.getByLabel(words.label)).toBeEnabled();
    await expect(panel.getByLabel(words.label)).toBeFocused();
  });

  test("holds a file's box till its own save is answered, a pincode's answered first", async ({ page }) => {
    const reply = json({ changed: 1, served: 1, alerted: 0 });
    const file = heldBack(reply);
    const answers = [file.reply, reply];
    await open(page, "/settings/areas", { "POST /api/service-area": (route) => (answers.shift() ?? reply)(route) });
    await upload(page, "pincode,served,launch_on\n110017,no,\n");
    const sent = posted(page, "/api/service-area");
    await page.getByRole("button", { name: served.upload.apply }).click();
    await sent;
    await inDrawer(page, "110024", (drawer) => drawer.getByLabel(served.columns[1]).fill("Lajpat"));
    await expect(page.getByRole("status").filter({ hasText: served.saved(1, 0) })).toBeVisible();
    await expect(page.getByLabel(served.upload.label)).toBeDisabled();
    file.release();
    await expect(page.getByLabel(served.upload.label)).toBeEnabled();
  });

  test("keeps a file waiting, never as sent, while a pincode is saved and once it is", async ({ page }) => {
    const area = keeping(SERVICE_AREA);
    const renamed = SERVICE_AREA.pincodes.map((each) =>
      each.pincode === "110017" ? { ...each, served: false } : each,
    );
    const pincode = heldBack(
      area.to({ ...SERVICE_AREA, pincodes: renamed }, json({ changed: 1, served: 0, alerted: 0 })),
    );
    await open(page, "/settings/areas", {
      "GET /api/service-area": area.read,
      "POST /api/service-area": pincode.reply,
    });
    const panel = page.getByRole("region", { name: served.upload.title, exact: true });
    await upload(page, "pincode,served,launch_on\n110017,yes,2026-09-02\n");
    await inDrawer(page, "110017", (drawer) => drawer.getByLabel(served.columns[2]).setChecked(false));
    await expect(panel.getByLabel(served.upload.label)).toBeDisabled();
    const apply = panel.getByRole("button", { name: served.upload.apply });
    await expect(apply).toHaveAttribute("data-settling", "true");
    await expect(apply).not.toHaveAttribute("aria-busy", "true");
    pincode.release();
    await expect(page.getByRole("status").filter({ hasText: served.saved(1, 0) })).toBeVisible();
    await expect(panel.getByRole("button", { name: files.remove })).toBeEnabled();
    await expect(apply).toBeEnabled();
    // What it is now, not what it was as the file was read.
    await expect(panel.getByRole("row").last()).toContainText(served.upload.state(false, "2026-09-01", ""));
  });

  test("names no file in its box once its changes are cancelled", async ({ page }) => {
    await open(page, "/settings/areas");
    const panel = page.getByRole("region", { name: served.upload.title, exact: true });
    await upload(page, "pincode,served,launch_on\n110017,no,\n");
    await expect(panel.getByRole("button", { name: files.remove })).toBeVisible();
    await panel.getByRole("button", { name: DISMISS.cancel, exact: true }).click();
    await expect(panel.getByRole("button", { name: files.remove })).toHaveCount(0);
    await expect(panel.getByLabel(served.upload.label)).toBeFocused();
  });

  // "Launch anyway" sent a file's changes, and messaged people, once another file stood in the box.
  for (const [how, putAside] of [
    ["another file is given", (page: Page) => upload(page, "pincode,served,launch_on\n110017,no,\n")],
    ["it is removed", (page: Page) => page.getByRole("button", { name: files.remove }).click()],
    [
      "its changes are cancelled",
      (page: Page) =>
        page
          .getByRole("region", { name: served.upload.title, exact: true })
          .getByRole("button", { name: DISMISS.cancel, exact: true })
          .click(),
    ],
    [
      "its changes are saved again, and it is removed as that is answered",
      async (page: Page) => {
        await page.getByRole("button", { name: served.upload.apply }).click();
        await launch(page).getByRole("button", { name: DISMISS.cancel, exact: true }).click();
        await expect(launch(page)).toHaveCount(0);
        await page.getByRole("button", { name: files.remove }).click();
      },
    ],
  ] as const)
    test(`puts aside the launch a file was refused once ${how}`, async ({ page }) => {
      await open(page, "/settings/areas", { "POST /api/service-area": fails(409, "not_ready", ["110024"]) });
      await upload(page, "pincode,served,launch_on\n110024,yes,\n");
      await page.getByRole("button", { name: served.upload.apply }).click();
      await page.getByRole("button", { name: "Save and send to 3" }).click();
      const anyway = page.getByRole("button", { name: areasCopy.areas.notReady.launch });
      await expect(anyway).toBeVisible();
      await putAside(page);
      await expect(anyway).toHaveCount(0);
      await expect(page.getByText(served.errors.not_ready)).toHaveCount(0);
    });

  test("says what a refused launch still needs at its box, once pressed", async ({ page }) => {
    await open(page, "/settings/areas", { "POST /api/service-area": fails(409, "not_ready", ["110024"]) });
    await upload(page, "pincode,served,launch_on\n110024,yes,\n");
    await page.getByRole("button", { name: served.upload.apply }).click();
    await page.getByRole("button", { name: "Save and send to 3" }).click();
    await page.getByRole("button", { name: areasCopy.areas.notReady.launch }).click();
    const box = page.getByLabel(areasCopy.areas.notReady.label);
    await expect(box).toBeFocused();
    await expect(box).toHaveAccessibleDescription(WAITING_FOR.reason);
  });

  test("keeps the launch a pincode was refused as a file is given and removed", async ({ page }) => {
    await open(page, "/settings/areas", { "POST /api/service-area": fails(409, "not_ready", ["110024"]) });
    await inDrawer(page, "110024", (drawer) => drawer.getByLabel(served.columns[2]).setChecked(true));
    await page.getByRole("button", { name: "Save and send to 3" }).click();
    await expect(page.getByRole("button", { name: areasCopy.areas.notReady.launch })).toBeVisible();
    await upload(page, "pincode,served,launch_on\n110017,no,\n");
    await page.getByRole("button", { name: files.remove }).click();
    await expect(page.getByRole("button", { name: served.upload.apply })).toHaveCount(0);
    await expect(page.getByRole("button", { name: areasCopy.areas.notReady.launch })).toBeVisible();
  });

  // Its answer would have sent what the pincode's drawer held, over what the file has saved since.
  for (const [pincode, how, left] of [
    ["110024", "closes", 0],
    ["110017", "keeps", 1],
  ] as const)
    test(`${how} the question about a launch of 110024 once a file's ${pincode} is saved`, async ({ page }) => {
      const area = keeping(SERVICE_AREA);
      const dated = SERVICE_AREA.pincodes.map((each) =>
        each.pincode === pincode ? { ...each, served: false, launch_on: "2026-09-20" } : each,
      );
      const file = heldBack(area.to({ ...SERVICE_AREA, pincodes: dated }, json({ changed: 1, served: 0, alerted: 0 })));
      await open(page, "/settings/areas", {
        "GET /api/service-area": area.read,
        "POST /api/service-area": file.reply,
      });
      await upload(page, `pincode,served,launch_on\n${pincode},no,2026-09-20\n`);
      const sent = posted(page, "/api/service-area");
      await page.getByRole("button", { name: served.upload.apply }).click();
      await sent;
      await inDrawer(page, "110024", (drawer) => drawer.getByLabel(served.columns[2]).setChecked(true));
      await expect(launch(page)).toBeVisible();
      file.release();
      await expect(page.getByRole("status").filter({ hasText: served.saved(1, 0) })).toBeVisible();
      await expect(launch(page)).toHaveCount(left);
    });

  test("keeps a file's changes as its question is answered No, and asks nothing of the next file's", async ({
    page,
  }) => {
    await open(page, "/settings/areas", { "POST /api/service-area": json({ changed: 1, served: 0, alerted: 0 }) });
    await upload(page, "pincode,served,launch_on\n110024,yes,\n");
    const apply = page.getByRole("button", { name: served.upload.apply });
    await apply.click();
    await launch(page).getByRole("button", { name: DISMISS.cancel, exact: true }).click();
    await expect(launch(page)).toHaveCount(0);
    await expect(apply).toBeEnabled();
    await upload(page, "pincode,served,launch_on\n110017,no,\n");
    const sent = posted(page, "/api/service-area");
    await apply.click();
    expect((await sent).postDataJSON()).toEqual({ changes: [{ pincode: "110017", served: false, launch_on: null }] });
    await expect(launch(page)).toHaveCount(0);
  });
});
