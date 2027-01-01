import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { logIn, signIn } from "./signed-in.ts";
import { loggedIn } from "./profile-fixtures.ts";
import * as appCopy from "../../apps/app/src/content.ts";
import { DELETION_DECIDED_WITHIN_DAYS } from "../../src/policy/account-deletion.ts";
import { GRIEVANCE_ANSWERED_WITHIN_DAYS } from "../../src/policy/grievances.ts";
import { INVOICE_KEPT_YEARS } from "../../src/policy/retention.ts";
import { EDITING } from "../../packages/ui/words.ts";

test("offers support on WhatsApp, with the design’s line", async ({ page }) => {
  await loggedIn(page);
  await expect(page.getByRole("link", { name: appCopy.profileMenu.help })).toHaveAttribute(
    "href",
    "https://wa.me/919034572990",
  );
  await expect(page.getByText("We reply within an hour, 9:30 am–7:00 pm daily.")).toBeVisible();
});

test("Your data: a download of everything held, and a concern sent to ops", async ({ page }) => {
  await loggedIn(page, "account");
  // Saved in place, never a new tab, where the app's session may not reach.
  const arrives = page.waitForEvent("download");
  await page.getByRole("button", { name: appCopy.profile.data.download }).click();
  expect((await arrives).suggestedFilename()).toBe("maneman-my-data.html");
  await expect(page.getByRole("heading", { level: 1, name: appCopy.profilePages.account })).toBeVisible();
  const raise = page.getByRole("button", { name: appCopy.profile.data.raise });
  await raise.click();
  await page.getByRole("textbox", { name: appCopy.profile.data.field }).fill("Please explain who sees my photographs.");
  await page.getByRole("button", { name: appCopy.profile.data.send }).click();
  await expect(page.getByText(appCopy.profile.data.sent(GRIEVANCE_ANSWERED_WITHIN_DAYS))).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(raise).toBeFocused();
  const concerns = page.getByRole("list", { name: appCopy.profile.data.concerns });
  await expect(concerns).toContainText("Please explain who sees my photographs.");
  await expect(concerns).toContainText(appCopy.profile.data.waiting);
});

test("shows the concerns the client raised, and our answer", async ({ page }) => {
  await signIn(page);
  await page.route("**/api/profile", async (route) => {
    await route.fulfill({
      json: {
        name: "Rohit Malhotra",
        mobile: "+91 98xxx x4417",
        consents: [],
        number_change: null,
        number_change_decided: null,
        deletion: null,
        deletion_rejected: null,
        address: null,
        care_person: null,
        care_hours: { opens: 9, closes: 21, opens_minute: 540, closes_minute: 1260, first_reply: 60 },
        address_given_to_ops: null,
        address_pinned: true,
        grievances: [
          {
            id: "6f1c2a4e-8b3d-4f5a-9c7e-1d2b3a4c5e6f",
            text: "Who sees my photographs?",
            state: "resolved",
            raised_at: "2026-10-02T06:30:00.000Z",
            response: "Only your technician and our care team.",
            answered_at: "2026-10-03T06:30:00.000Z",
          },
        ],
      },
    });
  });
  await page.getByRole("link", { name: appCopy.titles.profile }).click();
  await page.getByRole("link", { name: appCopy.profileMenu.account }).click();
  const concerns = page.getByRole("list", { name: appCopy.profile.data.concerns });
  await expect(concerns.getByText("Your concern of 2 Oct 2026 · Answered 3 Oct 2026")).toBeVisible();
  await expect(concerns.getByText("Who sees my photographs?")).toBeVisible();
  await expect(concerns.getByText("Our answer: Only your technician and our care team.")).toBeVisible();
});

test("asks before requesting deletion, then says it is requested", async ({ page }) => {
  await loggedIn(page, "account");
  await expect(
    page.getByText(appCopy.profile.deletion.body({ days: DELETION_DECIDED_WITHIN_DAYS, years: INVOICE_KEPT_YEARS })),
  ).toBeVisible();
  await page.getByRole("button", { name: appCopy.profile.deletion.request }).click();
  await expect(page.getByRole("dialog", { name: appCopy.profile.deletion.asks })).toContainText(
    appCopy.profile.deletion.confirm,
  );
  await page.getByRole("button", { name: appCopy.profile.deletion.no }).click();
  await expect(page.getByRole("button", { name: appCopy.profile.deletion.request })).toBeVisible();

  await page.getByRole("button", { name: appCopy.profile.deletion.request }).click();
  await page.getByRole("button", { name: appCopy.profile.deletion.yes }).click();
  await expect(page.getByRole("status").filter({ hasText: "Deletion requested" })).toHaveText(
    /^Deletion requested on \d{1,2}\s[A-Z][a-z]{2}\s\d{4}\. We’ll confirm on WhatsApp\.$/,
  );
  // The button that asked has gone: the keyboard goes to the card's heading.
  await expect(page.getByRole("heading", { name: appCopy.profile.deletion.label })).toBeFocused();
});

test("says when ops kept the account, and why, and still lets the client ask again", async ({ page }) => {
  await signIn(page);
  await page.route("**/api/profile", async (route) => {
    await route.fulfill({
      json: {
        name: "Rohit Malhotra",
        mobile: "+91 98xxx x4417",
        consents: [],
        number_change: null,
        number_change_decided: null,
        deletion: null,
        deletion_rejected: { decided_at: "2026-10-02T06:30:00.000Z", reason: "You still have a demo booked" },
        address: null,
        care_person: null,
        care_hours: { opens: 9, closes: 21, opens_minute: 540, closes_minute: 1260, first_reply: 60 },
        address_given_to_ops: null,
        address_pinned: true,
        grievances: [],
      },
    });
  });
  await page.getByRole("link", { name: appCopy.titles.profile }).click();
  await page.getByRole("link", { name: appCopy.profileMenu.account }).click();
  await expect(page.getByText("On 2 Oct 2026 we didn’t delete your account.")).toBeVisible();
  await expect(page.getByText("Our reason: You still have a demo booked")).toBeVisible();
  await expect(page.getByText(appCopy.profile.deletion.disagree)).toBeVisible();
  await expect(page.getByRole("button", { name: appCopy.profile.deletion.request })).toBeVisible();
});

test("logs out from the foot of the profile", async ({ page }) => {
  await loggedIn(page);
  await page.getByRole("button", { name: appCopy.profile.sessions.signOut }).click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.login.mobile.title })).toBeVisible();
});

// A lost or handed-on phone stayed signed in for 90 days, with no way to end it short of erasure.
test("lists where the client is signed in, and signs another browser out", async ({ page, browser }) => {
  const mobile = await signIn(page);
  const iPhone =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Safari/604.1";
  const phone = await (
    await browser.newContext({ baseURL: test.info().project.use.baseURL, userAgent: iPhone })
  ).newPage();
  await logIn(phone, mobile);
  await expect(phone.getByRole("heading", { name: appCopy.home.consultation.label })).toBeVisible();

  await page.getByRole("link", { name: appCopy.titles.profile }).click();
  await page.getByRole("link", { name: appCopy.profileMenu.account }).click();
  const card = page.getByRole("region", { name: appCopy.profile.sessions.label });
  await expect(card.getByText(appCopy.profile.sessions.thisDevice)).toBeVisible();
  await card.getByRole("button", { name: "Sign out Safari on iOS" }).click();
  await expect(card.getByText("Safari on iOS")).toHaveCount(0);
  // The button pressed has gone with the browser signed out: the keyboard goes to the card's heading.
  await expect(card.getByRole("heading", { name: appCopy.profile.sessions.label })).toBeFocused();

  await phone.reload();
  await expect(phone.getByRole("heading", { level: 1, name: appCopy.login.mobile.title })).toBeVisible();
});

test("meets WCAG 2.2 AA, with the address form and the card’s lines open", async ({ page }) => {
  await loggedIn(page, "address");
  const scan = async () => {
    expect(await axeViolations(page)).toEqual([]);
  };
  await scan();

  // Again with the suggestion list open, which is the app's only combobox.
  await page.getByRole("combobox", { name: appCopy.profile.form.building.label }).fill("Sec");
  await expect(page.getByRole("option")).toHaveCount(3);
  await scan();

  // The page itself, its sheet left.
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").getByRole("button", { name: EDITING.cancel }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await scan();

  // The privacy page, with the card's lines open.
  await page.getByRole("link", { name: appCopy.profile.back }).click();
  await page.getByRole("link", { name: appCopy.profileMenu.privacy }).click();
  await page.getByRole("switch", { name: appCopy.profile.purposes.photos_referral_cards }).click();
  await scan();
});
