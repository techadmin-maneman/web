// /book's first step against a mocked API (docs/decisions/0363-the-number-proved-and-the-area-first.md): Continue
// keeps the name and number as a lead, the WhatsApp code proves the number and opens the pincode, and Book, for a
// pincode we serve, is the one Lead the ads hear of. The rest of the page is ./book.e2e.ts.

import { axeViolations } from "./a11y.ts";
import { fillAddress } from "./address-form.ts";
import * as siteCopy from "../site/src/content/site.ts";
import * as referralCopy from "../site/src/content/referral.ts";
import { bookWithCode, enterNumberCode, expect, NUMBER_CODE, NUMBER_CODE_ID, test, visit } from "./support.ts";
import {
  SERVED,
  UNSERVED,
  BOOKED,
  PERSON_KEY,
  mockApi,
  keepAndProve,
  checkPincode,
  bookServed,
  openAtPincode,
  openForm,
  openInvite,
  timesShown,
  toAddress,
  leadCalls,
  LEAD_PINCODE,
  pincodesTold,
  servedCalls,
  AGREE_TERMS,
  leadsCounted,
  fillFirstStep,
  COUNTED,
  leaveDetails,
} from "./book-fixtures.ts";

/** A phone's width, where /book draws the client app's frame (ADR 0265). */
const narrow = (width: number | undefined) => (width ?? 0) <= 760;

// Only a pincode we serve is a Lead the ads should hear of; one we do not goes to the list, as it always has.
test("Book shows only for a served pincode; one we do not serve goes to the list", async ({ page }) => {
  await mockApi(page);
  const served = await servedCalls(page);
  await openAtPincode(page);
  await checkPincode(page, UNSERVED.pincode);

  await expect(page.getByText("Step 2 · The list")).toBeVisible();
  await expect(page.getByText("We’re not in Bandra yet")).toBeVisible();
  await expect(page.getByRole("button", { name: siteCopy.booking.start })).toHaveCount(0);
  expect(served).toHaveLength(0);
  expect(await leadsCounted(page)).toEqual([{ page: "book", event_id: expect.any(String) }]);

  // Back to the first step, the pincode is asked again, and a served one offers Book.
  await page.goBack();
  await expect(page.getByLabel(referralCopy.referral.pincode.label)).toBeVisible();
  await checkPincode(page, SERVED.pincode);
  await expect(page.getByRole("button", { name: siteCopy.booking.start })).toBeVisible();
});

// A code proves one number: another number typed after it needs its own, and the area waits for it.
test("changing the number after the code closes the pincode, and sends a code to the new one", async ({ page }) => {
  await mockApi(page);
  const leads = await leadCalls(page);
  const asked: unknown[] = [];
  await page.route("**/api/number-code", (route) => {
    asked.push(route.request().postDataJSON());
    return route.fulfill({ status: 202, json: { code_id: NUMBER_CODE_ID } });
  });
  await openAtPincode(page);
  await checkPincode(page, SERVED.pincode);

  await page.getByRole("button", { name: siteCopy.booking.changeYouLabel }).click();
  await expect(page.getByLabel(siteCopy.tryOn.gate.mobile)).toBeFocused();
  await expect(page.getByLabel(siteCopy.tryOn.gate.name)).toHaveValue("Test Visitor");
  await expect(page.getByRole("checkbox", { name: AGREE_TERMS })).toBeChecked();
  await expect(page.getByLabel(referralCopy.referral.pincode.label)).toHaveCount(0);
  await expect(page.getByRole("button", { name: siteCopy.booking.start })).toHaveCount(0);

  await page.getByLabel(siteCopy.tryOn.gate.mobile).fill("9810000001");
  await keepAndProve(page);
  await expect(page.getByText("+91 98100 00001")).toBeVisible();
  expect(leads.map((call) => (call.postDataJSON() as { mobile: string }).mobile)).toEqual(["9810000000", "9810000001"]);
  expect(asked).toMatchObject([{ mobile: "9810000000" }, { mobile: "9810000001" }]);
});

// A code entered more than 30 minutes before Book no longer proves the number (ADR 0363).
test("an expired proof asks for a new code at Book, and keeps the area", async ({ page }) => {
  await mockApi(page);
  const notProved = { status: 403, body: { error: { code: "number_not_proved", request_id: "r" } } };
  const served = await servedCalls(page, [notProved, COUNTED]);
  await openAtPincode(page);
  await checkPincode(page, SERVED.pincode);
  await page.getByRole("button", { name: siteCopy.booking.start }).click();

  const code = page.getByLabel(siteCopy.numberCode.label);
  await expect(code).toBeFocused();
  await expect(code).toHaveAccessibleDescription(siteCopy.booking.codeRenewed);
  expect(await leadsCounted(page)).toEqual([{ page: "book", event_id: expect.any(String) }]);

  // Another number instead: its code says nothing of the one that ran out.
  await page.getByLabel(siteCopy.tryOn.gate.mobile).fill("9810000001");
  await page.getByRole("button", { name: siteCopy.booking.next }).click();
  await expect(code).toBeFocused();
  await expect(page.getByText(siteCopy.booking.codeRenewed)).toHaveCount(0);
  await enterNumberCode(page, siteCopy.booking.confirmNumber);
  await expect(page.getByRole("heading", { level: 2, name: new RegExp(SERVED.area) })).toBeFocused();
  await bookServed(page);
  expect(served).toHaveLength(2);
  await expect.poll(async () => (await leadsCounted(page)).length).toBe(3);
});

// The new code could not be sent: the form is open again, and says both why and what went wrong.
test("an expired proof whose new code is refused says the code expired, and why no new one came", async ({ page }) => {
  await mockApi(page);
  await servedCalls(page, [{ status: 403, body: { error: { code: "number_not_proved", request_id: "r" } } }]);
  let asked = 0;
  await page.route("**/api/number-code", (route) =>
    ++asked === 1
      ? route.fulfill({ status: 202, json: { code_id: NUMBER_CODE_ID } })
      : route.fulfill({ status: 429, json: { error: { code: "rate_limited", request_id: "r" } } }),
  );
  await visit(page, "/book");
  // Pressed once with nothing typed, so from then on the form marks what is wrong as it is typed.
  await page.getByRole("button", { name: siteCopy.booking.next }).click();
  await leaveDetails(page);
  await checkPincode(page, SERVED.pincode);
  await page.getByRole("button", { name: siteCopy.booking.start }).click();

  await expect(
    page.getByText(`${siteCopy.booking.codeExpired} ${referralCopy.referral.errors.rateLimited}`),
  ).toBeVisible();
  // The ways to book without a code stay beside it.
  await expect(page.getByRole("link", { name: referralCopy.referral.errors.reachUsChat })).toBeVisible();
  await expect(page.getByLabel(siteCopy.numberCode.label)).toHaveCount(0);
  await expect(page.getByLabel(siteCopy.tryOn.gate.mobile)).toBeFocused();
  expect(asked).toBe(2);
  expect(await leadsCounted(page)).toEqual([{ page: "book", event_id: expect.any(String) }]);

  // Three fields emptied: the button counts them, and says nothing more of the code.
  await page.getByLabel(siteCopy.tryOn.gate.name).fill("");
  await page.getByLabel(siteCopy.tryOn.gate.mobile).fill("");
  await page.getByRole("checkbox", { name: AGREE_TERMS }).uncheck();
  await expect(
    page.getByText(referralCopy.referral.form.marked.replace("{count}", "3"), { exact: true }),
  ).toBeVisible();
});

// The eleventh Book in a day for one number is refused, and the step stays (ADR 0363).
test("a refused Book says why, keeps the step, and tells the ads nothing", async ({ page }) => {
  await mockApi(page);
  await servedCalls(page, [{ status: 429, body: { error: { code: "rate_limited", request_id: "r" } } }]);
  await openAtPincode(page);
  await checkPincode(page, SERVED.pincode);
  await page.getByRole("button", { name: siteCopy.booking.start }).click();

  await expect(page.getByText(referralCopy.referral.errors.rateLimited)).toBeVisible();
  await expect(page.getByText("Step 2 · Your visit")).toHaveCount(0);
  await expect(page.getByRole("button", { name: siteCopy.booking.start })).toBeVisible();
  expect(await leadsCounted(page)).toEqual([{ page: "book", event_id: expect.any(String) }]);
});

// Back from the visit and Book again with nothing changed counted the same lead twice.
test("back to the first step and Book again sends no second lead", async ({ page }) => {
  await mockApi(page);
  const leads = await leadCalls(page);
  const served = await servedCalls(page);
  await openForm(page);
  await expect.poll(async () => (await leadsCounted(page)).length).toBe(2);

  await page.goBack();
  await expect(page.getByText("Step 1 · About you")).toBeFocused();
  await expect(page.getByText("+91 98100 00000")).toBeVisible();
  await bookServed(page);
  expect(leads).toHaveLength(1);
  expect(served).toHaveLength(1);
  expect(await leadsCounted(page)).toHaveLength(2);
});

// Book took focus nowhere as it went on, so a keyboard or a screen reader was left at the top of the page.
test("Book takes focus to the area the visit is for", async ({ page }) => {
  await mockApi(page);
  await openForm(page);
  await expect(page.getByRole("heading", { level: 2, name: new RegExp(SERVED.area) })).toBeFocused();
});

// A reload forgot the pincode Book went on with, so Back and Book again counted the lead twice (ADR 0363). The API
// says which press counted it; the page tells the ads of that one alone.
test("a Book the API had counted already tells the ads nothing", async ({ page }) => {
  await mockApi(page);
  const served = await servedCalls(page, [COUNTED, { status: 201, body: { counted: false, person_key: PERSON_KEY } }]);
  await openForm(page);
  await expect.poll(async () => (await leadsCounted(page)).length).toBe(2);

  await page.reload();
  await expect(page.getByText("Step 2 · Your visit")).toBeVisible();
  await page.goBack();
  await bookServed(page);
  expect(served).toHaveLength(2);
  expect(await leadsCounted(page)).toEqual([]);
});

// Any change to the name or a box took the code's field away, and the next press sent a second code; the field coming
// back took focus from where the visitor was typing.
test("the code waits through a changed name, which goes on with it and leaves no second lead", async ({ page }) => {
  await mockApi(page);
  const leads = await leadCalls(page);
  const asked: unknown[] = [];
  await page.route("**/api/number-code", (route) => {
    asked.push(route.request().postDataJSON());
    return route.fulfill({ status: 202, json: { code_id: NUMBER_CODE_ID } });
  });
  await visit(page, "/book");
  await fillFirstStep(page);
  await page.getByRole("button", { name: siteCopy.booking.next }).click();
  const code = page.getByLabel(siteCopy.numberCode.label);
  await expect(code).toBeFocused();

  await page.getByLabel(siteCopy.tryOn.gate.name).fill("Test Visitor Two");
  await expect(code).toBeVisible();
  const mobile = page.getByLabel(siteCopy.tryOn.gate.mobile);
  await mobile.fill("981000000");
  await expect(code).toHaveCount(0);
  await mobile.pressSequentially("0");
  await expect(code).toBeVisible();
  await expect(mobile).toBeFocused();

  await enterNumberCode(page, siteCopy.booking.confirmNumber);
  await expect(page.getByLabel(referralCopy.referral.pincode.label)).toBeFocused();
  await expect(page.getByText("Test Visitor Two")).toBeVisible();
  expect(asked).toHaveLength(1);
  expect(leads).toHaveLength(1);
  // The tab keeps the number with the name as it now stands, for a reload and the try-on.
  const kept = await page.evaluate(() => sessionStorage.getItem("mm_visitor"));
  expect(JSON.parse(kept ?? "{}")).toMatchObject({ name: "Test Visitor Two", mobile: "9810000000" });
});

// Growth see where someone stopped (docs/decisions/0391-cohorts-before-a-booking.md): each pincode goes with the proof.
test("each pincode given is kept with the lead, and the page waits on none of them", async ({ page }) => {
  await mockApi(page);
  const told = await pincodesTold(page);
  await openAtPincode(page);
  expect(told).toEqual([]);

  await checkPincode(page, UNSERVED.pincode);
  await expect(page.getByText("Step 2 · The list")).toBeVisible();
  await page.goBack();
  await checkPincode(page, SERVED.pincode);
  await bookServed(page);

  const proved = { mobile: "9810000000", number_code_id: NUMBER_CODE_ID };
  expect(told).toEqual([
    { ...proved, pincode: UNSERVED.pincode },
    { ...proved, pincode: SERVED.pincode },
  ]);
});

test("a pincode that could not be kept stops nothing, and says nothing", async ({ page }) => {
  await mockApi(page);
  await page.route(LEAD_PINCODE, (route) => route.abort());
  await openAtPincode(page);
  await checkPincode(page, SERVED.pincode);

  await expect(page.getByRole("button", { name: siteCopy.booking.start })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toHaveCount(0);
  await bookServed(page);
});

// The code waits for its number alone, so Confirm checks the boxes as Continue does: one unticked stops it there.
test("an agreement unticked while the code waits stops Confirm at the box", async ({ page }) => {
  await mockApi(page);
  const checked: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/number-code/verify")) checked.push(request.url());
  });
  await visit(page, "/book");
  await fillFirstStep(page);
  await page.getByRole("button", { name: siteCopy.booking.next }).click();
  await expect(page.getByLabel(siteCopy.numberCode.label)).toBeFocused();

  const terms = page.getByRole("checkbox", { name: AGREE_TERMS });
  await terms.uncheck();
  await enterNumberCode(page, siteCopy.booking.confirmNumber);

  await expect(terms).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText(referralCopy.referral.form.agreeError)).toBeVisible();
  await expect(page.getByLabel(siteCopy.numberCode.label)).toBeVisible();
  await expect(page.getByLabel(referralCopy.referral.pincode.label)).toHaveCount(0);
  expect(checked).toEqual([]);
});

// The lead is ours once Continue is pressed, whether or not the code can be sent.
test("a refused code still leaves the lead, and says why", async ({ page }) => {
  await mockApi(page);
  const leads = await leadCalls(page);
  await page.route("**/api/number-code", (route) =>
    route.fulfill({ status: 429, json: { error: { code: "rate_limited", request_id: "r" } } }),
  );
  await visit(page, "/book");
  await fillFirstStep(page);
  await page.getByRole("button", { name: siteCopy.booking.next }).click();

  await expect(page.getByText(referralCopy.referral.errors.rateLimited)).toBeVisible();
  expect(leads).toHaveLength(1);
  await expect(page.getByLabel(siteCopy.numberCode.label)).toHaveCount(0);
  await expect(page.getByLabel(referralCopy.referral.pincode.label)).toHaveCount(0);
});

test("Change returns to the name and number as typed, and the same again is not kept twice", async ({ page }) => {
  await mockApi(page);
  const leads = await leadCalls(page);
  // A laptop's visit step names who it is for; a phone's opens on its banner, so it changes them on the first step.
  if (narrow(page.viewportSize()?.width)) await openAtPincode(page);
  else {
    await openForm(page);
    await page.getByRole("button", { name: siteCopy.booking.changeYouLabel }).click();
    await expect(page.getByText("Step 1 · About you")).toBeFocused();
  }

  await page.getByRole("button", { name: siteCopy.booking.changeYouLabel }).click();
  await expect(page.getByLabel(siteCopy.tryOn.gate.name)).toHaveValue("Test Visitor");
  await expect(page.getByLabel(siteCopy.tryOn.gate.mobile)).toHaveValue("98100 00000");
  await keepAndProve(page);
  expect(leads).toHaveLength(1);

  await page.getByRole("button", { name: siteCopy.booking.changeYouLabel }).click();
  await page.getByLabel(siteCopy.tryOn.gate.mobile).fill("9810000001");
  await keepAndProve(page);
  await expect(page.getByText("+91 98100 00001")).toBeVisible();
  expect(leads).toHaveLength(2);
});

test("opens the pincode only with the right WhatsApp code", async ({ page }) => {
  await mockApi(page);
  const verified: unknown[] = [];
  await page.route("**/api/number-code/verify", (route) => {
    verified.push(route.request().postDataJSON());
    const right = verified.length > 1;
    return route.fulfill({ json: right ? { verified: true } : { verified: false, attempts_left: 4 } });
  });
  await visit(page, "/book");
  await page.getByRole("button", { name: siteCopy.booking.next }).click();
  const nameError = page.getByText(referralCopy.referral.form.nameError);
  const errorColour = await nameError.evaluate((line) => getComputedStyle(line).color);
  await fillFirstStep(page);
  await page.getByRole("button", { name: siteCopy.booking.next }).click();

  await page.getByLabel(siteCopy.numberCode.label).fill("111111");
  await page.getByRole("button", { name: siteCopy.booking.confirmNumber }).click();
  await expect(page.getByText("That code didn’t match. 4 tries left.")).toBeVisible();
  // It looks like every other error in the form.
  await expect(page.getByText("That code didn’t match. 4 tries left.")).toHaveCSS("color", errorColour);
  await expect(page.getByLabel(referralCopy.referral.pincode.label)).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);

  await page.getByLabel(siteCopy.numberCode.label).fill(NUMBER_CODE);
  await page.getByRole("button", { name: siteCopy.booking.confirmNumber }).click();
  await expect(page.getByLabel(referralCopy.referral.pincode.label)).toBeFocused();
  const left = { mobile: "9810000000", measured: false };
  expect(verified).toEqual([
    { code_id: NUMBER_CODE_ID, code: "111111", ...left },
    { code_id: NUMBER_CODE_ID, code: NUMBER_CODE, ...left },
  ]);
});

// Preact leaves in a box what its form did not keep: a seventh digit stood unseen in it, and the next edit went wrong.
test("keeps six digits of a WhatsApp code, and begins the next one over a code refused", async ({ page }) => {
  await mockApi(page);
  const sent: string[] = [];
  await page.route("**/api/number-code/verify", (route) => {
    sent.push((route.request().postDataJSON() as { code: string }).code);
    return route.fulfill({ json: { verified: false, attempts_left: 5 - sent.length } });
  });
  await visit(page, "/book");
  await fillFirstStep(page);
  await page.getByRole("button", { name: siteCopy.booking.next }).click();

  const code = page.getByLabel(siteCopy.numberCode.label);
  const confirm = page.getByRole("button", { name: siteCopy.booking.confirmNumber });
  await code.click();
  await page.keyboard.type("1234567");
  await expect(code).toHaveValue("123456");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("9");
  await expect(code).toHaveValue("123459");
  await confirm.click();
  await expect(page.getByText("That code didn’t match. 4 tries left.")).toBeVisible();

  await code.click({ position: { x: 5, y: 20 } });
  await page.keyboard.type("654321");
  await expect(code).toHaveValue("654321");
  await confirm.click();
  await expect(page.getByText("That code didn’t match. 3 tries left.")).toBeVisible();
  expect(sent).toEqual(["123459", "654321"]);
});

test("a wrong WhatsApp code on a friend's invite is said in the look of the form's other errors", async ({ page }) => {
  await mockApi(page);
  await page.route("**/api/number-code/verify", (route) =>
    route.fulfill({ json: { verified: false, attempts_left: 4 } }),
  );
  await openInvite(page);
  await checkPincode(page, SERVED.pincode);
  await timesShown(page);
  const { submit, confirm } = referralCopy.referral.consultation;
  await page.getByRole("button", { name: submit }).click();
  const nameError = page.getByText(referralCopy.referral.form.nameError);
  const errorColour = await nameError.evaluate((line) => getComputedStyle(line).color);
  await fillAddress(page);
  await fillFirstStep(page);
  await page.getByRole("button", { name: submit }).click();

  await page.getByLabel(siteCopy.numberCode.label).fill("111111");
  await page.getByRole("button", { name: confirm }).click();
  await expect(page.getByText("That code didn’t match. 4 tries left.")).toHaveCSS("color", errorColour);
  expect(await axeViolations(page)).toEqual([]);
});

// Someone who gave their name and number at the try-on was asked for them again, and a booking left them to sign in
// to the app with another code (ADR 0214).
test("starts from the try-on's name and number, and a booking for the number it proved goes on into the app signed in", async ({
  page,
}) => {
  const challenge = "3f2b8c1e-9a4d-4e7b-8c2a-1d5e6f7a8b9c";
  await page.addInitScript(() => {
    const visitor = { name: "Test Visitor", mobile: "9810000000", proof: "5a1e0000-0000-4000-8000-00000000c0de" };
    sessionStorage.setItem("mm_visitor", JSON.stringify(visitor));
  });
  await mockApi(page);
  const handedOver: unknown[] = [];
  await page.route("**/api/number-code/sign-in", (route) => {
    handedOver.push(route.request().postDataJSON());
    return route.fulfill({ status: 201, json: { challenge_id: challenge, code: "123456" } });
  });
  await visit(page, "/book");
  await expect(page.getByLabel(siteCopy.tryOn.gate.name)).toHaveValue("Test Visitor");
  await expect(page.getByLabel(siteCopy.tryOn.gate.mobile)).toHaveValue("98100 00000");
  await page.getByRole("checkbox", { name: AGREE_TERMS }).check();
  const asked: unknown[] = [];
  await page.route("**/api/number-code", (route) => {
    asked.push(route.request().postDataJSON());
    return route.fulfill({ status: 202, json: { code_id: NUMBER_CODE_ID } });
  });

  // The number the try-on proved is sent no code, and its proof goes with Book.
  const served = await servedCalls(page);
  await keepAndProve(page);
  expect(asked).toEqual([]);
  await checkPincode(page, SERVED.pincode);
  await bookServed(page);
  expect(served[0]?.postDataJSON()).toMatchObject({ number_code_id: "5a1e0000-0000-4000-8000-00000000c0de" });
  const leaving = page.waitForRequest((request) => request.isNavigationRequest() && request.url().includes("app."));
  await toAddress(page);
  await fillAddress(page);
  // The number the try-on proved is not asked for again.
  await page.getByRole("button", { name: referralCopy.referral.consultation.submit }).click();
  expect(new URL((await leaving).url()).origin).toMatch(/^http:\/\/app\.localhost:\d+$/);
  expect(handedOver).toEqual([{ code_id: "5a1e0000-0000-4000-8000-00000000c0de", mobile: "9810000000" }]);
});

// A proof the tab kept that the API no longer takes is forgotten, so the next press asks a new code (ADR 0285). The
// try-on's proof is refused at Book (ADR 0363); one that runs out on the way to the address, at the booking.
test("a kept proof that has run out is refused once, then a new code is asked and books", async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem("seeded") !== null) return;
    sessionStorage.setItem("seeded", "1");
    const visitor = { name: "Test Visitor", mobile: "9810000000", proof: "5a1e0000-0000-4000-8000-00000000c0de" };
    sessionStorage.setItem("mm_visitor", JSON.stringify(visitor));
  });
  await mockApi(page);
  const refused = { error: { code: "number_not_proved", request_id: "r" } };
  const served = await servedCalls(page, [{ status: 403, body: refused }, COUNTED]);
  const sent: { number_code_id?: string }[] = [];
  await page.route("**/api/consultation", (route) => {
    sent.push(route.request().postDataJSON() as { number_code_id?: string });
    if (sent.length > 1) return route.fulfill({ status: 201, json: BOOKED });
    return route.fulfill({ status: 403, json: refused });
  });
  await visit(page, "/book");
  await page.getByRole("checkbox", { name: AGREE_TERMS }).check();
  await keepAndProve(page);
  await checkPincode(page, SERVED.pincode);
  await page.getByRole("button", { name: siteCopy.booking.start }).click();
  await enterNumberCode(page, siteCopy.booking.confirmNumber);
  await bookServed(page);
  expect(served.map((call) => (call.postDataJSON() as { number_code_id: string }).number_code_id)).toEqual([
    "5a1e0000-0000-4000-8000-00000000c0de",
    NUMBER_CODE_ID,
  ]);

  await toAddress(page);
  await fillAddress(page);
  await page.getByRole("button", { name: referralCopy.referral.consultation.submit }).click();
  await expect(page.getByText(referralCopy.referral.errors.notProved)).toBeVisible();
  await bookWithCode(page);
  await expect(page.getByText(referralCopy.referral.booked.label, { exact: true })).toBeVisible();
  expect(sent.map((body) => body.number_code_id)).toEqual([NUMBER_CODE_ID, NUMBER_CODE_ID]);
});

// On staging the fields stayed empty: hydrating keeps the server's empty fields, and only the referral reward's answer
// drawing the form again put the remembered name in them here. Held, it draws nothing.
test("shows the try-on's name and number in its fields as soon as the page is drawn", async ({ page }) => {
  await page.route("**/api/referral-reward", () => undefined);
  await page.addInitScript(() => {
    const visitor = { name: "Test Visitor", mobile: "9810000000", proof: "5a1e0000-0000-4000-8000-00000000c0de" };
    sessionStorage.setItem("mm_visitor", JSON.stringify(visitor));
  });
  await visit(page, "/book");
  await expect(page.getByLabel(siteCopy.tryOn.gate.name)).toHaveValue("Test Visitor");
  await expect(page.getByLabel(siteCopy.tryOn.gate.mobile)).toHaveValue("98100 00000");
});

// The browser sent the form itself, and the page loaded again at its first step: a press as they came back from
// Razorpay's page, before ours had woken, lost them the step they had left.
test("loads nothing again for a press before the page has woken", async ({ page }) => {
  let wake: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    wake = resolve;
  });
  await page.route("**/_astro/Book.*.js", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/book");
  const loads: string[] = [];
  page.on("request", (request) => {
    if (request.isNavigationRequest()) loads.push(request.url());
  });
  const name = page.getByLabel(siteCopy.tryOn.gate.name);
  await name.fill("Rohan Mehta");
  await page.getByRole("button", { name: siteCopy.booking.next }).click();
  await expect(name).toHaveValue("Rohan Mehta");
  wake();
  await page.waitForFunction(() => document.querySelectorAll("astro-island[ssr]").length === 0);
  await page.getByRole("button", { name: siteCopy.booking.next }).click();
  await expect(page.getByText(siteCopy.tryOn.gate.mobileError)).toBeVisible();
  expect(loads).toEqual([]);
});

test("a proved name and number stand beneath their names, where they were typed", async ({ page }) => {
  await mockApi(page);
  await openAtPincode(page);
  const facts = page.locator("dl").filter({ hasText: "+91 98100 00000" });
  await expect(facts).toBeVisible();
  const pairs = await facts.locator("dt").evaluateAll((names) =>
    names.map((name) => {
      const value = name.nextElementSibling;
      const words = value?.firstElementChild;
      if (value === null || words === null || words === undefined) throw new Error("a name has its value beside it");
      const [over, box, under] = [name, value, words].map((part) => part.getBoundingClientRect());
      return {
        beneath: (box?.top ?? 0) >= (over?.bottom ?? 0),
        atTheLeft: Math.abs((under?.left ?? 0) - (over?.left ?? 0)) <= 1,
      };
    }),
  );
  expect(pairs).toEqual([
    { beneath: true, atTheLeft: true },
    { beneath: true, atTheLeft: true },
  ]);
});
