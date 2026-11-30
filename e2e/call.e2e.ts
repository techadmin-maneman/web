// A call beside WhatsApp wherever the site asks a visitor to message us (docs/decisions/0344-call-beside-whatsapp-and-careers.md).
// The sticky bar, the footer, /stop and the booking's dead ends are checked with their own pages' tests.
import { expect, test, visit } from "./support.ts";
import * as siteCopy from "../site/src/content/site.ts";

test("the FAQ’s intro offers a call beside WhatsApp", async ({ page }) => {
  await page.goto("/");
  const intro = page.locator('[data-section="faq"]');
  await expect(intro.getByRole("link", { name: siteCopy.faq.intro.call, exact: true })).toHaveAttribute(
    "href",
    siteCopy.call.href,
  );
});

// /stop, with no link to stop by: reply STOP, or message us, or call us.
test("/stop offers a call beside the chat", async ({ page }) => {
  await visit(page, "/stop");
  await expect(page.getByRole("heading", { name: siteCopy.stopMessages.expired.title })).toBeVisible();
  await expect(page.getByRole("link", { name: siteCopy.stopMessages.call, exact: true })).toHaveAttribute(
    "href",
    siteCopy.call.href,
  );
});

// Where a payment link's WhatsApp button lands (docs/decisions/0300-payment-links-on-whatsapp.md).
for (const path of ["/pay", "/pay-again"]) {
  test(`${path} offers a call beside the chat`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("link", { name: siteCopy.call.action, exact: true })).toHaveAttribute(
      "href",
      siteCopy.call.href,
    );
  });
}
