// Photographs in Care's chats (docs/decisions/0410-photos-in-the-chat.md): one a client sent, shown in its message and
// opened whole; one on its way, or lost, said so; and one sent with a reply. Every name and number here is made up.

import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, changedBy, fails, jpeg, json, type Answers } from "./answer.ts";
import { ARJUN, chats, threadOf, wrote, type ThreadItem } from "./fixtures/chats.ts";
import { care as copy } from "../../apps/ops/src/content/care.ts";

const PICTURE = readFileSync("design/assets/ba-after.jpg");
const FILE = { name: "front.jpg", mimeType: "image/jpeg", buffer: PICTURE };
const PHOTO = "7a6b5c4d-3e2f-4a1b-8c9d-0e1f2a3b4c5d";
const kept = { id: PHOTO, state: "kept", width: 960, height: 1280 } as const;
const AT = "2026-09-21T05:12:00.000Z";

const sentPhoto = (
  text: string,
  photo: NonNullable<Extract<ThreadItem, { kind: "in" | "out" | "note" }>["photo"]>,
): ThreadItem => ({
  ...wrote(AT, text),
  photo,
});
const replied = (text: string): ThreadItem => ({
  ...wrote("2026-09-21T05:20:00.000Z", text),
  kind: "out",
  author: "ops@localhost",
  delivery: "sent",
  photo: { ...kept, width: 1280, height: 960 },
});

const thread = (page: Page) => page.getByRole("region", { name: copy.thread.title("Arjun Mehta") });
const pictureIn = (page: Page) => thread(page).getByRole("button", { name: copy.thread.openPhoto });

/** The chat before a reply with a photo and after it: read again at any moment, it holds what was sent. */
const replying = (text: string) => {
  const asked = wrote(AT, "Can you show me?");
  return changedBy(threadOf(ARJUN, [asked]), threadOf(ARJUN, [asked, replied(text)]));
};

async function openChat(page: Page, items: readonly ThreadItem[], more: Answers = {}): Promise<void> {
  await answer(page, {
    "GET /api/conversations": json(chats([ARJUN])),
    "GET /api/conversations/{id}": json(threadOf(ARJUN, items)),
    "GET /api/conversations/{id}/photos/{photo_id}": jpeg(PICTURE),
    ...more,
  });
  await page.goto(`/messages#chat-${ARJUN.id}`);
  await expect(thread(page)).toBeVisible();
}

test("shows a client's photo in its message, its words beneath, and opens it whole in a tab", async ({ page }) => {
  await openChat(page, [sentPhoto("It lifts here", kept)]);
  await expect(pictureIn(page).getByRole("presentation")).toBeVisible();
  await expect(thread(page)).toContainText("It lifts here");
  // Its room is its own shape from before it comes, so nothing beneath it moves.
  const box = await pictureIn(page).boundingBox();
  expect((box?.width ?? 0) / (box?.height ?? 1)).toBeCloseTo(960 / 1280, 1);
  expect(await axeViolations(page)).toEqual([]);
  const tab = page.waitForEvent("popup");
  await pictureIn(page).click();
  await expect.poll(async () => (await tab).url()).toMatch(/^blob:/);
});

test("offers a photo that did not open again, and says of one on its way, or lost, that it is", async ({ page }) => {
  let up = false;
  await openChat(
    page,
    [
      sentPhoto("Sent a photo", { ...kept, id: PHOTO.replace("7a", "7b"), state: "coming", width: null, height: null }),
      sentPhoto("Sent a photo: The back", {
        ...kept,
        id: PHOTO.replace("7a", "7c"),
        state: "lost",
        width: null,
        height: null,
      }),
      sentPhoto("", kept),
    ],
    {
      "GET /api/conversations/{id}/photos/{photo_id}": (route) =>
        (up ? jpeg(PICTURE) : fails(503, "unavailable"))(route),
    },
  );
  await expect(thread(page)).toContainText(copy.thread.photo.coming);
  await expect(thread(page)).toContainText(copy.thread.photo.lost);
  const again = thread(page).getByRole("button", { name: copy.thread.photoFailed });
  await expect(again).toHaveCount(1);
  up = true;
  await again.click();
  await expect(pictureIn(page)).toBeVisible();
});

test("sends a photo with a reply, made small first, and shows it in the chat", async ({ page }) => {
  const uploads: (Buffer | null)[] = [];
  const replies: unknown[] = [];
  const chat = replying("Like this");
  await openChat(page, [wrote(AT, "Can you show me?")], {
    "POST /api/conversations/{id}/photos": (route) => {
      uploads.push(route.request().postDataBuffer());
      return json({ id: PHOTO }, 201)(route);
    },
    "POST /api/conversations/{id}/replies": (route) => {
      replies.push(route.request().postDataJSON());
      return chat.write(route);
    },
    "GET /api/conversations/{id}": chat.read,
  });
  const send = page.getByRole("button", { name: copy.compose.send, exact: true });
  await expect(send).toHaveAttribute("aria-disabled", "true");
  await page.getByLabel(copy.compose.addPhoto).setInputFiles(FILE);
  const remove = page.getByRole("button", { name: copy.compose.removePhoto });
  await expect(remove).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  // A note is the team's alone, and takes no photo: it waits for the reply.
  await page.getByRole("radio", { name: copy.compose.noteMode }).click();
  await expect(remove).toHaveCount(0);
  await expect(page.getByLabel(copy.compose.addPhoto)).toHaveCount(0);
  await page.getByRole("radio", { name: copy.compose.label }).click();

  await page.getByRole("textbox", { name: copy.compose.label }).fill("Like this");
  await send.click();
  await expect(page.getByText(copy.compose.sent)).toBeVisible();
  await expect(pictureIn(page)).toBeVisible();
  await expect(remove).toHaveCount(0);
  expect(replies).toEqual([{ text: "Like this", photo_id: PHOTO }]);
  // A JPEG, under the size the API takes.
  expect(uploads[0]?.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
  expect(uploads[0]?.length).toBeLessThan(2 * 1024 * 1024);
});

test("takes a picked photo out again, the keyboard in the reply, and refuses a file that is no photo", async ({
  page,
}) => {
  await openChat(page, [wrote(AT, "Can you show me?")]);
  const pick = page.getByLabel(copy.compose.addPhoto);
  // Safari draws the chooser's own button past its box, over Send: a press there would open the chooser.
  await expect(pick).toHaveCSS("pointer-events", "none");
  const chooser = page.waitForEvent("filechooser");
  await page.getByText(copy.compose.addPhoto).first().locator("..").click();
  await chooser;
  await pick.setInputFiles(FILE);
  await page.getByRole("button", { name: copy.compose.removePhoto }).click();
  await expect(page.getByRole("textbox", { name: copy.compose.label })).toBeFocused();
  await pick.setInputFiles({ name: "notes.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not a photo") });
  await expect(page.getByText(copy.compose.photoUnread)).toBeVisible();
  await expect(page.getByRole("button", { name: copy.compose.removePhoto })).toHaveCount(0);
});

test("sends the same upload again where the reply did not go, and holds a caption longer than WhatsApp takes", async ({
  page,
}) => {
  let uploads = 0;
  let replies = 0;
  const chat = replying("");
  await openChat(page, [wrote(AT, "Can you show me?")], {
    "POST /api/conversations/{id}/photos": (route) => {
      uploads += 1;
      return json({ id: PHOTO }, 201)(route);
    },
    "POST /api/conversations/{id}/replies": (route) => {
      replies += 1;
      return (replies === 1 ? fails(409, "window_closed") : chat.write)(route);
    },
    "GET /api/conversations/{id}": chat.read,
  });
  await page.getByLabel(copy.compose.addPhoto).setInputFiles(FILE);
  const box = page.getByRole("textbox", { name: copy.compose.label });
  const send = page.getByRole("button", { name: copy.compose.send, exact: true });
  await box.fill("a".repeat(1025));
  await expect(page.getByText(copy.compose.captionLong("1,024"))).toBeVisible();
  await expect(send).toHaveAttribute("aria-disabled", "true");
  await box.fill("");
  await send.click();
  await expect(page.getByText(copy.errors.window_closed)).toBeVisible();
  await send.click();
  await expect(pictureIn(page)).toBeVisible();
  expect([uploads, replies]).toEqual([1, 2]);
});

/** The picture's decoding held until told, as a large one's takes a moment. */
async function decodingHeld(page: Page): Promise<() => Promise<void>> {
  await page.addInitScript(() => {
    const decode = window.createImageBitmap.bind(window);
    const held = new Promise<void>((resolve) => {
      Object.assign(window, { letDecode: resolve });
    });
    window.createImageBitmap = async (source: ImageBitmapSource) => {
      await held;
      return decode(source);
    };
  });
  return () =>
    page.evaluate(() => {
      (window as unknown as { letDecode: () => void }).letDecode();
    });
}

test("holds Send while a picked photo is made ready, so its words never go without it", async ({ page }) => {
  const replies: unknown[] = [];
  const chat = replying("Like this");
  const decode = await decodingHeld(page);
  await openChat(page, [wrote(AT, "Can you show me?")], {
    "POST /api/conversations/{id}/photos": json({ id: PHOTO }, 201),
    "POST /api/conversations/{id}/replies": (route) => {
      replies.push(route.request().postDataJSON());
      return chat.write(route);
    },
    "GET /api/conversations/{id}": chat.read,
  });
  await page.getByRole("textbox", { name: copy.compose.label }).fill("Like this");
  const pick = page.getByLabel(copy.compose.addPhoto);
  const send = page.getByRole("button", { name: copy.compose.send, exact: true });
  // As the file chooser leaves it: the keyboard on the picker, which keeps it from the pick to the photo in its place.
  await pick.focus();
  await pick.setInputFiles(FILE);
  await expect(page.getByText(copy.compose.photoComing)).toBeVisible();
  await expect(pick).toBeFocused();
  await expect(send).toHaveAttribute("aria-disabled", "true");
  await send.click({ force: true });
  expect(replies).toEqual([]);
  await pick.focus();
  await decode();
  await expect(page.getByRole("button", { name: copy.compose.removePhoto })).toBeVisible();
  await expect(pick).toBeFocused();
  await send.click();
  await expect(page.getByText(copy.compose.sent)).toBeVisible();
  expect(replies).toEqual([{ text: "Like this", photo_id: PHOTO }]);
});

test("takes the last photo picked, and keeps the keyboard on the picker where one is no photo", async ({ page }) => {
  const decode = await decodingHeld(page);
  await openChat(page, [wrote(AT, "Can you show me?")]);
  const pick = page.getByLabel(copy.compose.addPhoto);
  const BAD = { ...FILE, buffer: Buffer.from("not a photo") };
  await pick.focus();
  await pick.setInputFiles(BAD);
  await pick.setInputFiles(FILE);
  await decode();
  await expect(page.getByRole("button", { name: copy.compose.removePhoto })).toBeVisible();
  await expect(page.getByText(copy.compose.photoUnread)).toHaveCount(0);
  await pick.setInputFiles(BAD);
  await expect(page.getByText(copy.compose.photoUnread)).toBeVisible();
  await expect(pick).toBeFocused();
});

test("says of a photo that could not be read while a note was written, once the reply is turned back to", async ({
  page,
}) => {
  const decode = await decodingHeld(page);
  await openChat(page, [wrote(AT, "Can you show me?")]);
  await page.getByLabel(copy.compose.addPhoto).setInputFiles({ ...FILE, buffer: Buffer.from("not a photo") });
  await page.getByRole("radio", { name: copy.compose.noteMode }).click();
  await decode();
  await expect(page.getByText(copy.compose.photoUnread)).toHaveCount(0);
  await page.getByRole("radio", { name: copy.compose.label }).click();
  await expect(page.getByText(copy.compose.photoUnread)).toBeVisible();
});

test("keeps the photo and its words where the day's uploads are past", async ({ page }) => {
  await openChat(page, [wrote(AT, "Can you show me?")], {
    "POST /api/conversations/{id}/photos": fails(503, "busy"),
  });
  const box = page.getByRole("textbox", { name: copy.compose.label });
  await box.fill("Like this");
  await page.getByLabel(copy.compose.addPhoto).setInputFiles(FILE);
  await page.getByRole("button", { name: copy.compose.send, exact: true }).click();
  await expect(page.getByText(copy.errors.busy)).toBeVisible();
  await expect(box).toHaveValue("Like this");
  await expect(page.getByRole("button", { name: copy.compose.removePhoto })).toBeVisible();
});

test("keeps the chat open and its words where the photo was sent already, and takes the photo out", async ({
  page,
}) => {
  await openChat(page, [wrote(AT, "Can you show me?")], {
    "POST /api/conversations/{id}/photos": json({ id: PHOTO }, 201),
    "POST /api/conversations/{id}/replies": fails(400, "invalid_request", ["photo_id"]),
  });
  const box = page.getByRole("textbox", { name: copy.compose.label });
  await box.fill("Like this");
  await page.getByLabel(copy.compose.addPhoto).setInputFiles(FILE);
  await page.getByRole("button", { name: copy.compose.send, exact: true }).click();
  await expect(page.getByText(copy.errors.photo_id)).toBeVisible();
  await expect(box).toHaveValue("Like this");
  await expect(page.getByRole("button", { name: copy.compose.removePhoto })).toHaveCount(0);
  await expect(thread(page)).toBeVisible();
  // What was wrong goes as the reply changes: another photo picked, or a note written instead.
  await page.getByLabel(copy.compose.addPhoto).setInputFiles(FILE);
  await expect(page.getByText(copy.errors.photo_id)).toHaveCount(0);
  await page.getByLabel(copy.compose.addPhoto).setInputFiles({ ...FILE, buffer: Buffer.from("not a photo") });
  await expect(page.getByText(copy.compose.photoUnread)).toBeVisible();
  await page.getByRole("radio", { name: copy.compose.noteMode }).click();
  await expect(page.getByText(copy.compose.photoUnread)).toHaveCount(0);
});

test("says a photo did not load or open, keeping what it shows, and leaves the keyboard on it", async ({ page }) => {
  let answers: "down" | "up" = "down";
  await openChat(page, [sentPhoto("", kept)], {
    "GET /api/conversations/{id}/photos/{photo_id}": (route) =>
      (answers === "up" ? jpeg(PICTURE) : fails(503, "unavailable"))(route),
  });
  const again = thread(page).getByRole("button", { name: copy.thread.photoFailed });
  await expect(thread(page)).toContainText(copy.thread.photoFailed);
  // Refused again, the button stays where the keyboard is.
  await again.focus();
  await again.press("Enter");
  await expect(thread(page)).toContainText(copy.thread.photoFailed);
  await expect(again).toBeFocused();
  answers = "up";
  await again.press("Enter");
  await expect(pictureIn(page)).toBeFocused();
  answers = "down";
  const popup = page.waitForEvent("popup");
  await pictureIn(page).click();
  await popup;
  await expect(thread(page)).toContainText(copy.thread.photoUnopened);
  await expect(pictureIn(page)).toBeVisible();
});
