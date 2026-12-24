// A change of a call library item met by somebody else's, and a file sent again after its answer was lost, as the
// console sends them (apps/ops/src/library/changing.ts, chosen-file.ts). Every person, word and date is made up.

import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { saysFirst, sendOver } from "../../apps/ops/src/library/changing.ts";
import { useChosenFile, type ChosenFile } from "../../apps/ops/src/library/chosen-file.ts";
import { libraryApi, type Item } from "../../apps/ops/src/library/library-api.ts";
import { contractChecked } from "./contract-fetch.ts";
import { answered, renderHook, type Rendered } from "./render-hook.ts";

const ARJUN = "arjun.rao@maneman.test";
const AT = "2027-12-19T06:00:00.000Z";
const revision = (at: number) => `11111111-1111-4111-8111-${String(at).padStart(12, "0")}`;
const uploadId = (at: number) => `33333333-3333-4333-8333-${String(at).padStart(12, "0")}`;

const READ: Item = {
  id: "library_tone",
  name: "Voice and tone",
  role: "tone",
  own: false,
  checked: { by: ARJUN, at: AT },
  due: false,
  due_at: null,
  retired: null,
  revision: revision(1),
  used_by: [],
  mine: true,
  hidden: false,
  text: "Say one thing, then listen.",
  versions: [
    { version: 1, in_use: true, role: "tone", set: { by: ARJUN, at: AT }, file: { name: "tone.txt", kept: true } },
  ],
};

/** The item as the API holds it now, and each write it was sent. */
let held: Item;
let writes: { readonly path: string; readonly key: string; readonly body: Record<string, unknown> }[];
/** What the next writes meet before they are answered as they should be. */
let next: ((path: string) => Response | Promise<Response> | null)[];

const refusal = (status: number, code: string, fields?: string[]) =>
  Response.json({ error: { code, request_id: "test", ...(fields && { fields }) } }, { status });
const lost = () => Promise.reject<Response>(new TypeError("the line went"));

/** Somebody else's change, made while this one was being written. */
const meanwhile = (change: Partial<Item>) => {
  held = { ...held, ...change, revision: revision(2) };
};

beforeEach(() => {
  held = READ;
  writes = [];
  next = [];
  let uploads = 0;
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url, { method = "GET", headers, body }) => {
      const { pathname } = new URL(url, location.href);
      if (method === "GET") return Response.json({ item: held });
      const given = typeof body === "string" ? (JSON.parse(body) as Record<string, unknown>) : {};
      writes.push({ path: pathname, key: new Headers(headers).get("Idempotency-Key") ?? "", body: given });
      const met = next.shift()?.(pathname) ?? null;
      if (met !== null) return met;
      if (pathname === "/api/library-files") {
        uploads += 1;
        return Response.json({ id: uploadId(uploads) }, { status: 201 });
      }
      if (given.revision !== held.revision) return refusal(409, "superseded");
      held = { ...held, revision: revision(3), ...(typeof given.name === "string" && { name: given.name }) };
      return Response.json({ item: held });
    }),
  );
});

const rename = (name: string) =>
  sendOver(READ, {
    write: (over) => libraryApi.set(READ.id, { revision: over, name }),
    isIn: (now) => now.name === name,
    sets: "name",
  });
const replace = () =>
  sendOver(READ, {
    write: (over) => libraryApi.replace(READ.id, { file: uploadId(1), text: "Ask, then wait.", revision: over }),
  });

describe("a change of an item that moved on since it was read", () => {
  it("is refused where a name meets another name, and the other's stands", async () => {
    meanwhile({ name: "How we speak" });
    expect(await rename("Our voice")).toMatchObject({ ok: false, first: { what: "changed" }, now: held });
    expect(held.name).toBe("How we speak");
    expect(writes).toHaveLength(1);
  });

  it("is told with the time of it on one line", () => {
    expect(saysFirst({ what: "replaced", by: ARJUN, at: AT }, "2027-12-19")).toContain("11:30\u00a0am.");
  });

  it("is done where somebody gave the same name first", async () => {
    meanwhile({ name: "Our voice" });
    expect(await rename("Our voice")).toMatchObject({ ok: true, item: held });
    expect(writes).toHaveLength(1);
  });

  it("goes again by itself where only the name moved under a new file", async () => {
    meanwhile({ name: "How we speak" });
    expect(await replace()).toMatchObject({ ok: true });
    expect(writes.map(({ body }) => body.revision)).toEqual([revision(1), revision(2)]);
  });

  it("goes again once only, however often the item moves", async () => {
    meanwhile({ name: "How we speak" });
    next = [
      () => null,
      () => {
        held = { ...held, revision: revision(4) };
        return null;
      },
    ];
    expect(await replace()).toMatchObject({ ok: false, failure: { code: "superseded" }, first: null });
    expect(writes).toHaveLength(2);
  });

  it("is not sent over a file its reader has not seen", async () => {
    const set = { by: ARJUN, at: "2027-12-20T06:00:00.000Z" };
    const theirs = { version: 2, in_use: true, role: "tone", set, file: { name: "ask.txt", kept: true } } as const;
    meanwhile({ versions: [theirs, ...READ.versions.map((version) => ({ ...version, in_use: false }))] });
    expect(await replace()).toMatchObject({ ok: false, first: { what: "replaced", ...set } });
    expect(writes).toHaveLength(1);
  });

  it.each(["put in", "gone back to"])("is not sent where a price list is %s as the item leaves Prices", async (act) => {
    const read: Item = { ...READ, role: "prices" };
    held = read;
    meanwhile({ role: "knowledge" });
    const write = (over: string) =>
      act === "put in"
        ? libraryApi.replace(READ.id, { file: uploadId(1), text: "Twelve coins.", revision: over })
        : libraryApi.goBack(READ.id, over, 1);
    expect(await sendOver(read, { write })).toMatchObject({ ok: false, first: { what: "opened" }, now: held });
    expect(writes).toHaveLength(1);
  });

  it("says it is a price file now to whoever may not see prices, and shows none of it", async () => {
    meanwhile({ role: "prices", hidden: true, mine: false, text: null, versions: [] });
    next = [() => refusal(403, "not_permitted")];
    expect(await replace()).toMatchObject({ ok: false, first: { what: "prices" }, now: { text: null } });
    expect(writes).toHaveLength(1);
  });

  it.each([
    ["failed", () => refusal(500, "internal_error")],
    ["had no code of ours", () => new Response("", { status: 502 })],
  ])("may have been made where its answer %s, so it is not said to have failed", async (_, answer) => {
    vi.stubGlobal("fetch", () => Promise.resolve(answer()));
    expect(await replace()).toMatchObject({ ok: false, failure: { code: "unconfirmed" }, now: null, first: null });
  });
});

/** The file read, as the drawer holds it once it is. */
async function chosen(file: Rendered<ChosenFile>, ...files: File[]) {
  act(() => {
    for (const each of files) file.current().choose(each);
  });
  await vi.waitFor(async () => {
    await answered();
    expect(file.current().chosen.state).not.toBe("reading");
  });
  const read = file.current().chosen;
  if (read.state !== "read") throw new Error(`the file is ${read.state}`);
  return read;
}
const text = (name: string, words: string) => new File([words], name, { type: "text/plain" });
const send = (file: Rendered<ChosenFile>) => {
  const read = file.current().chosen;
  if (read.state !== "read") throw new Error(`the file is ${read.state}`);
  return act(() =>
    file.current().send(read, (filed) => libraryApi.replace(READ.id, { ...filed, revision: held.revision })),
  );
};
const sentTo = (path: string) => writes.filter((write) => write.path === path);
const REPLACE = `/api/library/${READ.id}/replace`;

describe("a file chosen for the library", () => {
  it("is the last one chosen, though the one before is read after it", async () => {
    const slow = text("first.txt", "The first.");
    let finish = (): void => undefined;
    vi.spyOn(slow, "arrayBuffer").mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => {
            resolve(new TextEncoder().encode("The first.").buffer);
          };
        }),
    );
    const file = renderHook(useChosenFile);
    expect((await chosen(file, slow, text("second.txt", "The second."))).text).toBe("The second.");
    finish();
    await answered();
    expect(file.current().chosen).toMatchObject({ state: "read", text: "The second." });
  });

  it("is kept once where its upload's answer was lost: the next press sends it under the same key", async () => {
    const file = renderHook(useChosenFile);
    await chosen(file, text("tone.txt", "Ask, then wait."));
    next = [lost];
    expect(await send(file)).toMatchObject({ ok: false, code: "unconfirmed" });
    expect(await send(file)).toMatchObject({ ok: true });
    const [first, second] = sentTo("/api/library-files");
    expect(second?.key).toBe(first?.key);
    expect(sentTo(REPLACE)).toHaveLength(1);
  });

  it("is put in once where that answer was lost: not uploaded again, and sent under the same key", async () => {
    const file = renderHook(useChosenFile);
    await chosen(file, text("tone.txt", "Ask, then wait."));
    next = [() => null, lost];
    expect(await send(file)).toMatchObject({ ok: false, code: "unconfirmed" });
    expect(await send(file)).toMatchObject({ ok: true });
    expect(sentTo("/api/library-files")).toHaveLength(1);
    const [first, second] = sentTo(REPLACE);
    expect(second?.key).toBe(first?.key);
  });

  it("is uploaded again where its upload is gone by the time it is put in", async () => {
    const file = renderHook(useChosenFile);
    await chosen(file, text("tone.txt", "Ask, then wait."));
    next = [() => null, () => refusal(400, "invalid_request", ["file"])];
    expect(await send(file)).toMatchObject({ ok: false, fields: ["file"] });
    expect(file.current().chosen).toMatchObject({ state: "read", text: "Ask, then wait." });
    expect(await send(file)).toMatchObject({ ok: true });
    const [first, second] = sentTo("/api/library-files");
    expect(second?.key).not.toBe(first?.key);
    expect(sentTo(REPLACE).map(({ body }) => body.file)).toEqual([uploadId(1), uploadId(2)]);
  });
});
