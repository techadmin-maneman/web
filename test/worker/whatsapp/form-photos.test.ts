// A photograph sent in our form inside WhatsApp: fetched from WhatsApp's servers and made a JPEG
// (src/providers/form-photos.ts), and the lock it comes under (src/lib/form-photo.ts). The pictures are of nobody.

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { CARD_OVERLAY_PNG } from "../../../src/config/card-overlay.ts";
import { MAX_FORM_PHOTO_BYTES } from "../../../src/config/look-form.ts";
import { openPhoto, type PhotoLock } from "../../../src/lib/form-photo.ts";
import { inspectImage } from "../../../src/lib/image-bytes.ts";
import { createLogger } from "../../../src/log.ts";
import { createFormPhotos } from "../../../src/providers/form-photos.ts";
import { captureLogs } from "../helpers.ts";
import { syntheticJpeg } from "../tryon-fixtures.ts";
import { photoSent } from "./form-fixtures.ts";

const PHOTO = syntheticJpeg(768, 1024, "theirs");
const URL_SENT = "https://mmg.whatsapp.net/v/t62/a-photo.enc?oh=a-secret";

describe("the lock a photograph comes under", () => {
  it("opens with what the form said of it", async () => {
    const { file, lock } = await photoSent(PHOTO);
    expect(await openPhoto(file, lock)).toEqual(PHOTO);
  });

  it.each([[1], [15], [16], [10_000]])("opens one of %i bytes", async (length) => {
    const photo = new Uint8Array(length).fill(7);
    const { file, lock } = await photoSent(photo);
    expect(await openPhoto(file, lock)).toEqual(photo);
  });

  it.each([["its first byte", 0], ["its last"], ["its signature's first", -10]] as [string, number?][])(
    "stays shut on a file changed at %s",
    async (_where, at = -1) => {
      const { file, lock } = await photoSent(PHOTO);
      const changed = Uint8Array.from(file);
      const index = at < 0 ? changed.length + at : at;
      changed[index] = (changed[index] ?? 0) ^ 1;
      expect(await openPhoto(changed, lock)).toBeNull();
      // Its hash made to match it: the signature alone tells.
      const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", changed));
      expect(await openPhoto(changed, { ...lock, encrypted_hash: btoa(String.fromCharCode(...hash)) })).toBeNull();
    },
  );

  it("stays shut where any part is another photograph's, or is not base64", async () => {
    const { file, lock } = await photoSent(PHOTO);
    const { lock: other } = await photoSent(syntheticJpeg(768, 1024, "another's"));
    for (const part of Object.keys(lock) as (keyof PhotoLock)[]) {
      expect(await openPhoto(file, { ...lock, [part]: other[part] })).toBeNull();
      expect(await openPhoto(file, { ...lock, [part]: "not*base64" })).toBeNull();
    }
  });

  it("stays shut on a file too short to be one", async () => {
    const { lock } = await photoSent(PHOTO);
    for (const length of [0, 5, 10]) expect(await openPhoto(new Uint8Array(length), lock)).toBeNull();
  });
});

describe("fetching one", () => {
  /** The file at an address, what was asked for, and what was logged, where WhatsApp answers as given. */
  async function fetched(url: string, answers: () => Response | Promise<Response>) {
    const logs = captureLogs();
    const asked: { url: string; redirect: RequestInit["redirect"] }[] = [];
    const deps = {
      log: createLogger(),
      fetch: (input: RequestInfo | URL, init?: RequestInit) => {
        asked.push({ url: input as string, redirect: init?.redirect });
        return Promise.resolve().then(answers);
      },
    };
    const file = await createFormPhotos(env.IMAGES, deps).fetch(url);
    const unfetched = logs.lines().filter((line) => line.event === "whatsapp_photo_unfetched");
    expect(JSON.stringify(logs.lines())).not.toContain("a-secret");
    return { file, asked, reasons: unfetched.map((line) => line.reason) };
  }

  it("brings the file, as it is", async () => {
    const { file, asked, reasons } = await fetched(URL_SENT, () => new Response(PHOTO));
    expect(file).toEqual(PHOTO);
    expect(asked).toEqual([{ url: URL_SENT, redirect: "manual" }]);
    expect(reasons).toEqual([]);
  });

  it.each([
    ["http://mmg.whatsapp.net/a-photo"],
    ["https://whatsapp.net.example.com/a-photo"],
    ["https://notwhatsapp.net/a-photo"],
    ["https://example.com/?.whatsapp.net"],
    ["https://mmg.whatsapp.net@example.com/a-photo"],
    ["file:///mmg.whatsapp.net"],
    ["not an address"],
    [""],
  ])("asks nothing of %j, which is not WhatsApp's", async (url) => {
    const { file, asked, reasons } = await fetched(url, () => new Response(PHOTO));
    expect({ file, asked, reasons }).toEqual({ file: null, asked: [], reasons: ["not WhatsApp's"] });
  });

  it.each([
    ["it is gone", () => new Response(null, { status: 410 }), "HTTP 410"],
    ["it is elsewhere", () => Response.redirect("https://example.com/", 302), "HTTP 302"],
    ["no answer comes", () => Promise.reject(new DOMException("late", "TimeoutError")), "TimeoutError"],
    ["it says it is too large", () => tooLarge(true), "too large"],
    ["it is too large", () => tooLarge(false), "too large"],
    ["it stops halfway", () => new Response(halfway()), "TypeError"],
  ])("brings none where %s", async (_why, answers, reason) => {
    const { file, reasons } = await fetched(URL_SENT, answers);
    expect({ file, reasons }).toEqual({ file: null, reasons: [reason] });
  });

  it("brings one as large as the form takes", async () => {
    const largest = new Uint8Array(MAX_FORM_PHOTO_BYTES);
    expect((await fetched(URL_SENT, () => new Response(largest))).file?.byteLength).toBe(MAX_FORM_PHOTO_BYTES);
  });

  const tooLarge = (said: boolean): Response => {
    const bytes = new Uint8Array(MAX_FORM_PHOTO_BYTES + 65);
    return new Response(bytes, { headers: said ? { "Content-Length": String(bytes.byteLength) } : {} });
  };
  const halfway = () =>
    new ReadableStream({
      start(stream) {
        stream.error(new TypeError("the connection was lost"));
      },
    });
});

describe("making it a JPEG", () => {
  const jpegOf = (photo: Uint8Array, longSide = 1024) =>
    createFormPhotos(env.IMAGES, { fetch, log: createLogger() }).jpeg(photo, { longSide, quality: 90 });

  it("makes it no longer than asked, its shape kept", async () => {
    const picture = Uint8Array.from(atob(CARD_OVERLAY_PNG), (char) => char.charCodeAt(0));
    const before = inspectImage(picture);
    const after = inspectImage((await jpegOf(picture, 300)) ?? new Uint8Array(0));
    expect(after?.type).toBe("image/jpeg");
    expect(Math.max(after?.width ?? 0, after?.height ?? 0)).toBe(300);
    const shape = (size: typeof after) => (size?.width ?? 0) / (size?.height ?? 1);
    expect(shape(after)).toBeCloseTo(shape(before), 1);
  });

  it("makes none of what is no picture", async () => {
    const logs = captureLogs();
    expect(await jpegOf(new TextEncoder().encode("not a picture"))).toBeNull();
    expect(logs.lines()).toContainEqual(expect.objectContaining({ event: "whatsapp_photo_unread" }));
  });
});
