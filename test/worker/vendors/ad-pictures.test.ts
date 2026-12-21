// Our copy of an ad's small picture (src/providers/ad-spend/pictures.ts): fetched from Meta, never past its 40 KB cap,
// and never from a host Meta redirected it to that is not Meta's own.

import { describe, expect, it } from "vitest";
import { createLogger } from "../../../src/log.ts";
import { copyPictureWith } from "../../../src/providers/ad-spend/pictures.ts";

const ADDRESS = "https://scontent.xx.fbcdn.net/v/t45/an-ad.jpg";
const PICTURE = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

const aPicture = (bytes: Uint8Array = PICTURE, headers: HeadersInit = { "Content-Type": "image/jpeg" }) =>
  new Response(bytes, { headers });

const elsewhere = (location: string) => new Response(null, { status: 302, headers: { Location: location } });

/** What the copier keeps, and each address it asked, where Meta answers in turn as given. */
/** Addresses that are not Meta's, which nothing is asked of. */
const NOT_METAS = [
  ["another site", "https://example.com/an-ad.jpg"],
  ["a name ending like Meta's", "https://notfbcdn.net/an-ad.jpg"],
  ["Meta's name inside another", "https://fbcdn.net.example.com/an-ad.jpg"],
  ["plain http", "http://scontent.xx.fbcdn.net/an-ad.jpg"],
  ["the inside of our own network", "https://169.254.169.254/latest/meta-data"],
] as const;

async function copied(...answers: (() => Response)[]) {
  const asked: { url: string; redirect: RequestInit["redirect"] }[] = [];
  const deps = {
    log: createLogger(),
    fetch: (input: RequestInfo | URL, init?: RequestInit) => {
      asked.push({ url: input as string, redirect: init?.redirect });
      const answer = answers[asked.length - 1];
      return answer ? Promise.resolve(answer()) : Promise.reject(new TypeError("asked once too often"));
    },
  };
  const kept = await copyPictureWith(deps)(ADDRESS);
  return { kept, asked: asked.map((call) => call.url), redirects: asked.map((call) => call.redirect) };
}

/** A body sent with no length, longer than the cap, counting how much of it was read. */
function endless(): { body: ReadableStream<Uint8Array>; read: () => number } {
  let read = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      read += 16_000;
      controller.enqueue(new Uint8Array(16_000));
    },
  });
  return { body, read: () => read };
}

describe("copying an ad's picture", () => {
  it("keeps it as a data: address, following no redirect by itself", async () => {
    const { kept, redirects } = await copied(() => aPicture());
    expect(kept).toBe(`data:image/jpeg;base64,${btoa(String.fromCharCode(...PICTURE))}`);
    expect(redirects).toEqual(["manual"]);
  });

  it("follows a redirect to another of Meta's hosts", async () => {
    const there = "https://external.xx.fbcdn.net/emg1/an-ad.jpg";
    const { kept, asked } = await copied(
      () => elsewhere(there),
      () => aPicture(),
    );
    expect(kept).toMatch(/^data:image\/jpeg;base64,/);
    expect(asked).toEqual([ADDRESS, there]);
  });

  it.each(NOT_METAS)("asks nothing of %s it is redirected to", async (_where, there) => {
    const { kept, asked } = await copied(
      () => elsewhere(there),
      () => aPicture(),
    );
    expect({ kept, asked }).toEqual({ kept: null, asked: [ADDRESS] });
  });

  it.each(NOT_METAS)("asks nothing of %s given as the picture's own address", async (_where, first) => {
    const asked: unknown[] = [];
    const deps = {
      log: createLogger(),
      fetch: (input: RequestInfo | URL) => {
        asked.push(input);
        return Promise.resolve(aPicture());
      },
    };
    expect(await copyPictureWith(deps)(first)).toBeNull();
    expect(asked).toEqual([]);
  });

  it("stops after three redirects", async () => {
    const hop = () => elsewhere("https://scontent.xx.fbcdn.net/again.jpg");
    const { kept, asked } = await copied(hop, hop, hop, hop, () => aPicture());
    expect(kept).toBeNull();
    expect(asked).toHaveLength(4);
  });

  it("reads no further than its cap where the body runs on with no length", async () => {
    const { body, read } = endless();
    const { kept } = await copied(() => new Response(body, { headers: { "Content-Type": "image/jpeg" } }));
    expect(kept).toBeNull();
    expect(read()).toBeLessThanOrEqual(64_000);
  });

  it.each([
    ["it says it is too large", () => aPicture(PICTURE, { "Content-Type": "image/jpeg", "Content-Length": "40001" })],
    ["it is not a picture we keep", () => aPicture(PICTURE, { "Content-Type": "image/svg+xml" })],
    ["it is empty", () => aPicture(new Uint8Array(0))],
    ["it is gone", () => new Response(null, { status: 410 })],
  ])("keeps none where %s", async (_why, answer) => {
    expect((await copied(answer)).kept).toBeNull();
  });
});
