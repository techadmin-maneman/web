// The call library over the console's routes (src/routes/ops/library.ts): who may read and change what, a price file
// kept from whoever may not see prices, and what each refusal answers. Every name and word is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { LIBRARY_UPLOADS_DAILY } from "../../../src/policy/storage-share.ts";
import { markDatabase, request } from "../helpers.ts";
import { enforce, holdRole, listStaff, opsAs, person } from "../ops/staff-fixtures.ts";
import { approve } from "./made-up-agents.ts";

const NEHA = "neha.kapoor@maneman.test";
const ARJUN = "arjun.rao@maneman.test";
const MEERA = "meera.iyer@maneman.test";
const TONE = "Speak like a friend. Say one thing, then stop and listen.";
const PRICES = "Essential is eleven coins. Active is twelve coins.";

interface Item {
  readonly id: string;
  readonly name: string;
  readonly role: string;
  readonly own: boolean;
  readonly due: boolean;
  readonly due_at: string | null;
  readonly mine: boolean;
  readonly hidden: boolean;
  readonly revision: string;
  readonly text: string | null;
  readonly checked: { by: string | null; at: string };
  readonly retired: { by: string } | null;
  readonly versions: {
    version: number;
    in_use: boolean;
    role: string;
    set: { by: string };
    file: { name: string } | null;
  }[];
}

const send = (app: App, method: string, path: string, body?: object) =>
  request(app, `/api/library${path}`, {
    method,
    headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const upload = (app: App, bytes: BodyInit, name = "notes.txt") =>
  request(app, "/api/library-files", {
    method: "POST",
    headers: {
      Origin: "https://maneman.test",
      "Content-Type": "application/octet-stream",
      "X-File-Name": encodeURIComponent(name),
    },
    body: bytes,
  });
const uploaded = async (app: App, text: string, name?: string): Promise<string> => {
  const response = await upload(app, text, name);
  expect(response.status).toBe(201);
  return (await response.json<{ id: string }>()).id;
};
const itemIn = async (response: Response, status = 200): Promise<Item> => {
  expect(response.status).toBe(status);
  return (await response.json<{ item: Item }>()).item;
};
const errorOf = async (response: Response) => {
  const { error } = await response.json<{ error: { code: string; fields?: string[] } }>();
  return [response.status, error.code, ...(error.fields ?? [])];
};
const add = async (app: App, given: { name?: string; role?: string; text?: string } = {}) => {
  const { name = "Voice and tone", role = "tone", text = TONE } = given;
  return send(app, "POST", "", { name, role, text, file: await uploaded(app, text, `${name}.txt`) });
};
const read = async (app: App, id: string) => itemIn(await request(app, `/api/library/${id}`));

let growth: App;
let agent: App;
let admin: App;
beforeEach(async () => {
  await markDatabase();
  await listStaff(NEHA, []);
  await holdRole(NEHA, "growth");
  await listStaff(ARJUN, []);
  await holdRole(ARJUN, "care_agent");
  await listStaff(MEERA, []);
  await holdRole(MEERA, "admin");
  await enforce();
  [growth, agent, admin] = [opsAs(person(NEHA)), opsAs(person(ARJUN)), opsAs(person(MEERA))];
});

describe("a file added to the library", () => {
  it("is read back as text, with who added it and the file it came from", async () => {
    const item = await itemIn(await add(growth), 201);
    expect(item).toMatchObject({
      name: "Voice and tone",
      role: "tone",
      text: TONE,
      own: false,
      mine: true,
      due: false,
    });
    expect(item.checked.by).toBe(NEHA);
    expect(item.versions).toEqual([
      expect.objectContaining({ version: 1, in_use: true, file: { name: "Voice and tone.txt", kept: true } }),
    ]);
    const original = await request(growth, `/api/library/${item.id}/versions/1/file`);
    expect(await original.text()).toBe(TONE);
    expect(original.headers.get("Cache-Control")).toBe("private, no-store");
    expect(original.headers.get("Content-Disposition")).toContain("attachment");
  });

  it("is refused with no text to read, or more than an agent can hold, and nothing of it is in the library", async () => {
    expect(await errorOf(await add(growth, { text: " .\n - " }))).toEqual([400, "invalid_request", "text.empty"]);
    const long = "word ".repeat(8_001);
    expect(await errorOf(await add(growth, { text: long }))).toEqual([400, "invalid_request", "text.too_long"]);
    const { items } = await (await request(growth, "/api/library")).json<{ items: Item[] }>();
    expect(items.map((item) => item.name)).toEqual(["Mane Man"]);
  });

  it("is refused where the same words are there already, however spaced, and says under which item", async () => {
    const first = await itemIn(await add(growth), 201);
    const again = await add(growth, { name: "Tone again", text: TONE.replace(". ", ".\r\n\r\n") });
    expect(await errorOf(again)).toEqual([400, "invalid_request", "text.twice", `item.${first.id}`]);
  });

  it("is refused under a name another has, a retired one included", async () => {
    const first = await itemIn(await add(growth), 201);
    const other = { name: "VOICE and tone", text: "Other words." };
    expect(await errorOf(await add(growth, other))).toEqual([400, "invalid_request", "name.taken"]);
    await itemIn(await send(growth, "POST", `/${first.id}/retire`, { revision: first.revision }));
    expect(await errorOf(await add(growth, other))).toEqual([400, "invalid_request", "name.taken"]);
  });

  it("is a text, a Word file or a PDF by its own bytes, whatever it is called", async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]);
    expect(await errorOf(await upload(growth, png, "notes.pdf"))).toEqual([400, "invalid_request", "file"]);
    expect((await upload(growth, "%PDF-1.7 made up", "notes.pdf")).status).toBe(201);
  });

  it("keeps its name on disk in any language, and is refused one that can't be read", async () => {
    const file = await uploaded(growth, TONE, "आवाज़ 100%.txt");
    const item = await itemIn(await send(growth, "POST", "", { name: "Tone", role: "tone", text: TONE, file }), 201);
    expect(item.versions[0]?.file?.name).toBe("आवाज़ 100%.txt");
    const odd = await request(growth, "/api/library-files", {
      method: "POST",
      headers: { Origin: "https://maneman.test", "X-File-Name": "100%.txt" },
      body: TONE,
    });
    expect((await errorOf(odd)).slice(0, 2)).toEqual([400, "invalid_request"]);
  });

  it("is taken only by whoever uploaded it", async () => {
    const file = await uploaded(growth, TONE);
    const taken = await send(admin, "POST", "", { name: "Tone", role: "tone", text: TONE, file });
    expect(await errorOf(taken)).toEqual([400, "invalid_request", "file"]);
  });

  it("is turned away past a day's uploads", async () => {
    await uploaded(growth, TONE);
    await env.DB.prepare("UPDATE counters SET count = ?1 WHERE scope = 'library_upload'")
      .bind(LIBRARY_UPLOADS_DAILY)
      .run();
    expect((await upload(growth, "More words.")).status).toBe(503);
  });
});

describe("a price file", () => {
  it("gives its name and role, and neither its text nor its file, to whoever may not see prices", async () => {
    const { id } = await itemIn(await add(admin, { name: "Patch prices", role: "prices", text: PRICES }), 201);
    const response = await request(growth, `/api/library/${id}`);
    const said = await response.clone().text();
    expect(said).not.toMatch(/coins|\.txt/);
    expect(await itemIn(response)).toMatchObject({ name: "Patch prices", role: "prices", hidden: true, mine: false });
    expect(await (await request(growth, "/api/library")).text()).not.toContain("coins");
    expect(await errorOf(await request(growth, `/api/library/${id}/versions/1/file`))).toEqual([403, "not_permitted"]);
    expect(await read(admin, id)).toMatchObject({ hidden: false, mine: true, text: PRICES });
  });

  it("is added, replaced, renamed, moved out of its role and retired only by whoever may see prices", async () => {
    expect((await add(growth, { role: "prices" })).status).toBe(403);
    const { id, revision } = await itemIn(await add(admin, { role: "prices", text: PRICES }), 201);
    const file = await uploaded(growth, "Other.");
    const tries: [string, string, object][] = [
      ["PATCH", "", { role: "knowledge" }],
      ["PATCH", "", { name: "Mine" }],
      ["POST", "/replace", { file, text: "Other." }],
      ["POST", "/go-back", { version: 1 }],
      ["POST", "/check", {}],
      ["POST", "/retire", {}],
      ["POST", "/restore", {}],
    ];
    for (const [method, act, body] of tries) {
      expect((await send(growth, method, `/${id}${act}`, { ...body, revision })).status, act).toBe(403);
    }
    expect(await read(admin, id)).toMatchObject({ revision, role: "prices", text: PRICES });
  });

  it("keeps the price lists it had to whoever may see prices once it is moved out of its role, all but the one in use", async () => {
    const first = await itemIn(await add(admin, { name: "Rates", role: "prices", text: PRICES }), 201);
    const text = "The technician says the price at the demo.";
    const file = await uploaded(admin, text, "at-the-demo.txt");
    const next = await itemIn(
      await send(admin, "POST", `/${first.id}/replace`, { file, text, revision: first.revision }),
    );
    const moved = await itemIn(
      await send(admin, "PATCH", `/${first.id}`, { role: "knowledge", revision: next.revision }),
    );
    expect(moved.versions.map(({ role, file: from }) => [role, from?.name])).toEqual([
      ["knowledge", "at-the-demo.txt"],
      ["prices", "Rates.txt"],
    ]);

    const seen = await read(growth, first.id);
    expect(seen).toMatchObject({ hidden: false, mine: true, text });
    expect(seen.versions.map(({ file: from }) => from?.name)).toEqual(["at-the-demo.txt", undefined]);
    expect(await errorOf(await request(growth, `/api/library/${first.id}/versions/1/file`))).toEqual([
      403,
      "not_permitted",
    ]);
    const back = { version: 1, revision: moved.revision };
    expect(await errorOf(await send(growth, "POST", `/${first.id}/go-back`, back))).toEqual([403, "not_permitted"]);
    expect((await read(growth, first.id)).text).toBe(text);
    expect((await itemIn(await send(admin, "POST", `/${first.id}/go-back`, back))).text).toBe(PRICES);
  });

  it("is not added a second time as one where it is there already as another, its answer lost", async () => {
    const file = await uploaded(admin, PRICES);
    const given = { name: "Rates", text: PRICES, file };
    const { id } = await itemIn(await send(admin, "POST", "", { ...given, role: "knowledge" }), 201);
    const again = await send(admin, "POST", "", { ...given, role: "prices" });
    expect(await errorOf(again)).toEqual([400, "invalid_request", "text.twice", `item.${id}`]);
  });

  it("can't have its words found out by trying: each try costs one of the day's uploads", async () => {
    await itemIn(await add(admin, { name: "Rates", role: "prices", text: PRICES }), 201);
    const guess = { name: "Mine", role: "tone", text: PRICES, file: await uploaded(growth, "A guess.") };
    expect((await errorOf(await send(growth, "POST", "", guess)))[2]).toBe("text.twice");
    await env.DB.prepare("UPDATE counters SET count = ?1 WHERE scope = 'library_upload'")
      .bind(LIBRARY_UPLOADS_DAILY)
      .run();
    expect(await errorOf(await send(growth, "POST", "", guess))).toEqual([503, "busy"]);
  });

  it("can't be told from another list by a guess stopped on a name that is taken: it costs as much, and ends alike", async () => {
    await itemIn(await add(admin, { name: "Rates", role: "prices", text: PRICES }), 201);
    const right = { name: "Rates", role: "tone", text: PRICES, file: await uploaded(growth, "A guess.") };
    const wrong = { ...right, text: `${PRICES} And more.` };
    const uploads = () =>
      env.DB.prepare("SELECT count FROM counters WHERE scope = 'library_upload'").first<number>("count");
    const before = await uploads();
    expect((await errorOf(await send(growth, "POST", "", wrong)))[2]).toBe("name.taken");
    expect(await uploads()).toBe((before ?? 0) + 1);
    await env.DB.prepare("UPDATE counters SET count = ?1 WHERE scope = 'library_upload'")
      .bind(LIBRARY_UPLOADS_DAILY)
      .run();
    for (const guess of [wrong, right]) {
      expect(await errorOf(await send(growth, "POST", "", guess))).toEqual([503, "busy"]);
    }
  });

  it("is not made of another file by whoever may not see prices", async () => {
    const { id, revision } = await itemIn(await add(growth), 201);
    expect((await send(growth, "PATCH", `/${id}`, { role: "prices", revision })).status).toBe(403);
    expect((await read(growth, id)).role).toBe("tone");
  });
});

describe("an item of the library", () => {
  it("is not open to a Care agent", async () => {
    expect((await request(agent, "/api/library")).status).toBe(403);
    expect((await upload(agent, TONE)).status).toBe(403);
  });

  it("keeps every version as it is replaced, and an older one can be used again", async () => {
    const first = await itemIn(await add(growth), 201);
    const text = "Speak slowly.";
    const file = await uploaded(growth, text, "slow.txt");
    const second = await itemIn(
      await send(growth, "POST", `/${first.id}/replace`, { file, text, revision: first.revision }),
    );
    expect(second).toMatchObject({ text, name: "Voice and tone" });
    const back = await itemIn(
      await send(growth, "POST", `/${first.id}/go-back`, { version: 1, revision: second.revision }),
    );
    expect(back.text).toBe(TONE);
    expect(back.versions.map(({ version, in_use: inUse, file: from }) => [version, inUse, from?.name])).toEqual([
      [3, true, "Voice and tone.txt"],
      [2, false, "slow.txt"],
      [1, false, "Voice and tone.txt"],
    ]);
  });

  it("is back at an older version once, where the answer was lost and it is sent again over the item as it was", async () => {
    const first = await itemIn(await add(growth), 201);
    const file = await uploaded(growth, "Speak slowly.", "slow.txt");
    const second = await itemIn(
      await send(growth, "POST", `/${first.id}/replace`, { file, text: "Speak slowly.", revision: first.revision }),
    );
    const back = { version: 1, revision: second.revision };
    await itemIn(await send(growth, "POST", `/${first.id}/go-back`, back));
    const again = await itemIn(await send(growth, "POST", `/${first.id}/go-back`, back));
    expect(again.versions.map(({ version }) => version)).toEqual([3, 2, 1]);
    // Somebody else's press over the same is told who came first.
    expect((await errorOf(await send(admin, "POST", `/${first.id}/go-back`, back)))[1]).toBe("superseded");
  });

  it("is due a check once the days Settings gives have passed, until someone says it is right", async () => {
    const { id, revision } = await itemIn(await add(growth), 201);
    await env.DB.prepare("UPDATE library_items SET checked_at = '2026-01-05T06:00:00.000Z'").run();
    // Ninety days, unless Settings says another number.
    expect(await read(growth, id)).toMatchObject({ due: true, due_at: "2026-04-05T06:00:00.000Z" });
    expect(await read(growth, "mane_man")).toMatchObject({ due: false, due_at: null });
    const checked = await itemIn(await send(growth, "POST", `/${id}/check`, { revision }));
    expect(checked).toMatchObject({ due: false, revision, checked: { by: NEHA } });
  });

  it("is brought back as it was after it is retired, and changed by nobody meanwhile", async () => {
    const { id, revision } = await itemIn(await add(growth), 201);
    const retired = await itemIn(await send(growth, "POST", `/${id}/retire`, { revision }));
    expect(retired.retired?.by).toBe(NEHA);
    expect(retired.due_at).toBeNull();
    const rename = await send(growth, "PATCH", `/${id}`, { name: "Tone", revision: retired.revision });
    expect(await errorOf(rename)).toEqual([409, "not_changeable"]);
    const back = await itemIn(await send(growth, "POST", `/${id}/restore`, { revision: retired.revision }));
    expect(back).toMatchObject({ retired: null, text: TONE, name: "Voice and tone" });
  });

  it("says which kinds of call use it, drafts included, and is not retired until none does", async () => {
    const tone = await itemIn(await add(growth, { role: "script" }), 201);
    const kind = async (body: object, act = "") =>
      request(growth, `/api/call-kinds/demo_booking${act}`, {
        method: act === "" ? "PATCH" : "POST",
        headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, revision: (await kindNow()).revision }),
      });
    const kindNow = async () =>
      (
        await (
          await request(growth, "/api/call-kinds/demo_booking")
        ).json<{ kind: { revision: string; files: { id: string; own: boolean; retired: boolean }[] } }>()
      ).kind;
    expect((await kind({ library: [tone.id] })).status).toBe(200);
    const demo = { id: "demo_booking", name: "Demo booking" };
    expect(await read(growth, tone.id)).toMatchObject({ used_by: [demo] });
    const list = await (
      await request(growth, "/api/library")
    ).json<{ kinds: { id: string }[]; items: (Item & { used_by: string[] })[] }>();
    const every = list.kinds.map(({ id }) => id);
    expect(every).toEqual(["demo_booking", "visit_reminder", "check_after_fit", "service_due", "calls_to_us"]);
    expect(list.items.map(({ name, used_by: users }) => [name, users])).toEqual([
      ["Mane Man", every],
      ["Voice and tone", ["demo_booking"]],
    ]);
    const retire = async () => send(growth, "POST", `/${tone.id}/retire`, { revision: tone.revision });
    expect(await errorOf(await retire())).toEqual([409, "in_use"]);
    expect((await kind({ library: [] })).status).toBe(200);
    await itemIn(await retire());
    expect((await kindNow()).files).toMatchObject([
      { id: "mane_man", own: true, retired: false },
      { id: tone.id, own: false, retired: true },
    ]);
    expect(await errorOf(await kind({ library: [tone.id] }))).toEqual([400, "invalid_request", "library"]);
  });

  it("says every kind uses the brand tone, and lets it go all the same", async () => {
    const tone = await itemIn(await add(growth), 201);
    const { used_by: users } = (await read(growth, tone.id)) as unknown as { used_by: unknown[] };
    expect(users).toHaveLength(5);
    // Picked by a version from before it was for every kind: its page is not told, and nothing waits for it.
    await env.DB.prepare(
      "UPDATE call_kind_versions SET shape = json_set(shape, '$.library', json_array(?1)) WHERE kind_id = 'demo_booking'",
    )
      .bind(tone.id)
      .run();
    const page = await request(growth, "/api/call-kinds/demo_booking");
    const { kind } = await page.json<{ kind: { draft: { shape: { library: string[] } } } }>();
    expect(kind.draft.shape.library).toEqual([]);
    // The approved version is told of it no more than the draft is.
    await approve("demo_booking", { library: [tone.id] });
    const approved = await request(growth, "/api/call-kinds/demo_booking");
    const { kind: now } = await approved.json<{ kind: { live: { shape: { library: string[] } } } }>();
    expect(now.live.shape.library).toEqual([]);
    const gone = await itemIn(await send(growth, "POST", `/${tone.id}/retire`, { revision: tone.revision }));
    expect(gone).toMatchObject({ used_by: [] });
  });

  it("is ours to read and nobody's to change where it is made by itself", async () => {
    const own = await read(admin, "mane_man");
    expect(own).toMatchObject({ own: true, mine: false });
    for (const act of ["/check", "/retire"]) {
      const response = await send(admin, "POST", `/mane_man${act}`, { revision: own.revision });
      expect(await errorOf(response), act).toEqual([409, "not_changeable"]);
    }
    const rename = await send(admin, "PATCH", "/mane_man", { name: "Us", revision: own.revision });
    expect(await errorOf(rename)).toEqual([409, "not_changeable"]);
  });

  it("says its original is missing, and tells us, while its text still reads", async () => {
    const { id } = await itemIn(await add(growth), 201);
    const { objects } = await env.LIBRARY.list();
    await env.LIBRARY.delete(objects.map(({ key }) => key));
    expect((await request(growth, `/api/library/${id}/versions/1/file`)).status).toBe(404);
    expect((await read(growth, id)).text).toBe(TONE);
    const told = await env.DB.prepare("SELECT key, message FROM alerts").first<{ key: string; message: string }>();
    expect(told?.key).toMatch(/^library_file_missing:/);
    expect(told?.message).toContain("Open “Voice and tone” in the library and replace its file with the same one");

    const { revision } = await read(growth, id);
    const file = await uploaded(growth, TONE);
    await itemIn(await send(growth, "POST", `/${id}/replace`, { file, text: TONE, revision }));
    expect(await (await request(growth, `/api/library/${id}/versions/2/file`)).text()).toBe(TONE);
  });
});
