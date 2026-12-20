// A number nobody has shown to be theirs, and the record a mistyped one may have made of someone
// (docs/decisions/0419-a-number-not-checked.md): a badge in the client's head and beside the step on Leads, and a notice
// naming the other record with a link to it. Every name and number is made up.
import * as opsCopy from "../../apps/ops/src/content.ts";
import { leads } from "../../apps/ops/src/content/leads.ts";
import { phoneWords } from "../../apps/ops/src/lib/phone.ts";
import { expect, test } from "../support.ts";
import { openClient, READ_RECORD } from "./clients-fixtures.ts";
import { answer, CLIENT, json, NEW_RECORD, RECORD, signedInLocally } from "./fixtures.ts";
import { holding } from "./fixtures/whoami.ts";
import { KARAN, LEADS_READ_AT, leadsFound, NEW_LEAD, OPEN_LEADS } from "./fixtures/leads.ts";

const head = opsCopy.clients.head;
const OTHER = { id: "22222222-2222-4222-8222-222222222222", name: "Devansh Kohli", mobile: "+919810006537" };
const TYPED = { ...RECORD, name: "devansh", mobile: "+919810006531", number_checked: false, same_as: OTHER };
const A_LEAD = { ...NEW_RECORD, name: TYPED.name, mobile: TYPED.mobile, number_checked: false };

test("names the record a mistyped number may be, with a link to it, and says the number is not checked", async ({
  page,
}) => {
  await openClient(page, `/clients/${CLIENT.id}/visits`, { [READ_RECORD]: json(TYPED) });
  await expect(page.getByText(head.numberUnchecked, { exact: true })).toBeVisible();
  const notice = page.getByText(head.sameAs(OTHER.name, phoneWords(OTHER.mobile)));
  await expect(notice).toBeVisible();
  await expect(page.getByRole("link", { name: head.openSameAs(OTHER.name) })).toHaveAttribute(
    "href",
    `/clients/${OTHER.id}/follow-up`,
  );
});

test("names one with no name by their number, once", async ({ page }) => {
  const nameless = { ...OTHER, name: "" };
  await openClient(page, `/clients/${CLIENT.id}/visits`, { [READ_RECORD]: json({ ...TYPED, same_as: nameless }) });
  await expect(page.getByText(head.sameAsNumber(phoneWords(OTHER.mobile)))).toBeVisible();
  await expect(page.getByRole("link", { name: head.openSameAs(phoneWords(OTHER.mobile)) })).toBeVisible();
});

test("goes on naming the other once a visit booked on the mistyped record checks its number", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/visits`, { [READ_RECORD]: json({ ...TYPED, number_checked: true }) });
  await expect(page.getByText(head.sameAs(OTHER.name, phoneWords(OTHER.mobile)))).toBeVisible();
  await expect(page.getByText(head.numberUnchecked, { exact: true })).toHaveCount(0);
});

test("says only that the other record is a client to staff who see leads only", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/visits`, {
    "GET /api/whoami": holding("growth"),
    [READ_RECORD]: json({ ...A_LEAD, same_as_a_client: true }),
  });
  const notice = page.getByText(head.sameAsAClient);
  await expect(notice).toBeVisible();
  await expect(notice.getByRole("link")).toHaveCount(0);
});

test("wraps a name longer than a phone's line inside the notice", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  const long = { ...OTHER, name: "Venkatanarasimharajuvaripeta Thiruvananthapuramkrishnan" };
  await openClient(page, `/clients/${CLIENT.id}/visits`, { [READ_RECORD]: json({ ...TYPED, same_as: long }) });
  const link = page.getByRole("link", { name: head.openSameAs(long.name) });
  await expect(link).toBeVisible();
  // Its notice's words end where the room for them does.
  const past = await link.evaluate((words) => {
    const notice = words.parentElement?.getBoundingClientRect();
    return Math.max(...[...words.getClientRects()].map((line) => line.right)) - (notice?.right ?? 0);
  });
  expect(past).toBeLessThanOrEqual(0);
});

test("says nothing of either for a checked number with no other record", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}/visits`, { [READ_RECORD]: json(RECORD) });
  await expect(page.getByRole("heading", { level: 1, name: RECORD.name })).toBeVisible();
  await expect(page.getByText(head.numberUnchecked, { exact: true })).toHaveCount(0);
  // The notice's words up to whom it names.
  const sameAs = head.sameAsNumber("").split(" as")[0] ?? "";
  await expect(page.getByText(sameAs)).toHaveCount(0);
});

test("tags both records on Leads", async ({ page }) => {
  await page.clock.setFixedTime(LEADS_READ_AT);
  const typed = { ...NEW_LEAD, name: "devansh", number_checked: false, same_as: true };
  const right = { ...KARAN, same_as: true };
  await answer(page, {
    "GET /api/whoami": signedInLocally(["Gurgaon", "Delhi"]),
    "POST /api/leads/find": json(leadsFound([typed, right, ...OPEN_LEADS.slice(2)])),
  });
  await page.goto("/leads");
  const row = (name: string) => page.getByRole("row").filter({ hasText: name });
  await expect(row("devansh")).toContainText(leads.numberUnchecked);
  await expect(row("devansh")).toContainText(leads.sameAs);
  await expect(row(KARAN.name)).toContainText(leads.sameAs);
  await expect(row(KARAN.name)).not.toContainText(leads.numberUnchecked);
});
