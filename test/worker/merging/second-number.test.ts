// The number of a record merged into another goes on being the client's (src/lib/second-numbers.ts;
// docs/decisions/0397-merging-two-clients.md): they write, call, book and stop from it as from the one they sign in
// with, which alone signs them in. Every name and number is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { messageInChat } from "../../../src/domain/care/automatic-messages.ts";
import { personWithMobile } from "../../../src/domain/booking/form-person.ts";
import { recordsToMerge } from "../../../src/domain/merging/merge.ts";
import { removeSecondNumber } from "../../../src/domain/merging/second-number.ts";
import { findEligiblePerson } from "../../../src/domain/sign-in/login.ts";
import { openSession } from "../../../src/domain/sign-in/sessions.ts";
import { aConsent, aChat, aChatMessage, aLead, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { AT, writeRow } from "../fixtures/rows.ts";
import { WRITER, writes } from "../care/whatsapp-writer.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request, withProof } from "../helpers.ts";
import { ADDRESS, pincode, post, site, VISITOR } from "../site/consultations-fixtures.ts";
import { askToChange, confirmChange, FIRST, KEPT, merge, MERGED, rows, SECOND, twoRecords } from "./merged.ts";

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await twoRecords();
});

const people = () => rows("SELECT id FROM people WHERE erased_at IS NULL");
const chats = () => rows("SELECT mobile_e164, person_id FROM conversations ORDER BY mobile_e164");

describe("a message from it", () => {
  it("is theirs, in the chat on that number, and makes nobody new", async () => {
    await writes("Hello", { from: FIRST });
    await writes("Hello, my other phone", { from: SECOND });
    await merge();
    await writes("Is my visit on?", { from: SECOND, name: "AM" });

    expect(await people()).toEqual([{ id: KEPT }]);
    expect(await chats()).toEqual([
      { mobile_e164: FIRST, person_id: KEPT },
      { mobile_e164: SECOND, person_id: KEPT },
    ]);
    expect(await rows("SELECT name, name_unproved FROM people WHERE erased_at IS NULL")).toMatchObject([
      { name: "Arjun Mehta" },
    ]);
  });

  it("is theirs where they had written from neither", async () => {
    await merge();
    await writes("Hello", { from: SECOND });
    expect(await people()).toEqual([{ id: KEPT }]);
    expect(await chats()).toEqual([{ mobile_e164: SECOND, person_id: KEPT }]);
  });

  it("stops our messages to them, where it says STOP", async () => {
    await aConsent(KEPT);
    await merge();
    await writes("STOP", { from: SECOND });
    expect(
      await rows(
        "SELECT person_id, granted FROM consents WHERE purpose = 'whatsapp_visits' ORDER BY created_at, rowid",
      ),
    ).toEqual([
      { person_id: KEPT, granted: 1 },
      { person_id: KEPT, granted: 0 },
    ]);
  });

  it("opens in the console as one client's two chats, each with its own number", async () => {
    const chats = [
      await aChat({ mobile_e164: FIRST, person_id: KEPT }),
      await aChat({ mobile_e164: SECOND, person_id: MERGED }),
    ];
    await merge();
    const ops = appFor("local", fakeDependencies(), {}, "ops");
    for (const [at, { id = "" }] of chats.entries()) {
      const answer = await request(ops, `/api/conversations/${id}`);
      expect(answer.status, id).toBe(200);
      expect(await answer.json(), id).toMatchObject({
        conversation: { person: { id: KEPT }, mobile: at === 0 ? FIRST : SECOND, second_number: at === 1 },
      });
    }
  });
});

describe("a booking on the site with it", () => {
  it("is the client's, who keeps their name and the number they sign in with", async () => {
    await pincode("122018", "Gurgaon South City II", "Gurgaon", true);
    await aTechnician({ city: "Gurgaon", fits_trained: 1 });
    await merge();
    const booking = { pincode: "122018", date: "2026-09-23", window: "morning", consent: true, terms: true };
    const body = await withProof({ ...VISITOR, ...booking, name: "AM", mobile: SECOND, address: ADDRESS });
    expect((await request(site(), "/api/consultation", post(body))).status).toBe(201);

    expect(await rows("SELECT id, name, mobile_e164 FROM people WHERE erased_at IS NULL")).toEqual([
      { id: KEPT, name: "Arjun Mehta", mobile_e164: FIRST },
    ]);
    expect(await rows("SELECT person_id FROM appointments")).toEqual([{ person_id: KEPT }]);
    expect(await rows("SELECT person_id FROM leads")).toEqual([{ person_id: KEPT }]);
    expect(await rows("SELECT DISTINCT person_id FROM consents")).toEqual([{ person_id: KEPT }]);
  });
});

describe("signing in", () => {
  it("is with the number of the record kept alone, and ends on the other", async () => {
    await aVisit({ person_id: MERGED });
    await openSession(env.DB, { kind: "client", subjectId: MERGED, deviceLabel: null, now: NOW });
    expect((await findEligiblePerson(env.DB, SECOND))?.id).toBe(MERGED);
    await merge();
    expect((await findEligiblePerson(env.DB, FIRST))?.id).toBe(KEPT);
    expect(await findEligiblePerson(env.DB, SECOND)).toBeNull();
    expect(await rows("SELECT revoked_at FROM sessions")).toEqual([{ revoked_at: NOW.toISOString() }]);
  });
});

describe("where neither record has a number of its own left", () => {
  it("is what they sign in with, the last of two, as the preview says", async () => {
    const [older, last] = ["+919876533333", "+919876544444"] as const;
    await env.DB.prepare("UPDATE people SET mobile_e164 = 'released:' || id").run();
    await writeRow("second_numbers", { mobile_e164: last, person_id: KEPT, added_at: "2026-09-10T06:00:00.000Z" }, {});
    await writeRow(
      "second_numbers",
      { mobile_e164: older, person_id: MERGED, added_at: "2026-09-01T06:00:00.000Z" },
      {},
    );
    const foretold = (await recordsToMerge(env.DB, [KEPT, MERGED], NOW))?.map((record) => record.after);
    expect(foretold).toMatchObject([
      { mobile: last, secondNumbers: [older] },
      { mobile: last, secondNumbers: [older] },
    ]);
    expect(await merge()).toBe("merged");
    expect(await rows("SELECT mobile_e164 FROM people WHERE erased_at IS NULL")).toEqual([{ mobile_e164: last }]);
    expect(await rows("SELECT mobile_e164 FROM second_numbers")).toEqual([{ mobile_e164: older }]);
  });
});

describe("taken off its client", () => {
  const remove = (mobileE164 = SECOND) =>
    removeSecondNumber(env.DB, {
      personId: KEPT,
      mobileE164,
      actor: { kind: "staff", id: "asha@maneman.test" },
      requestId: "remove",
      now: NOW,
    });
  const thread = () =>
    rows(
      "SELECT person_id, mobile_e164 LIKE 'released:%' AS let_go, state, closed_at FROM conversations ORDER BY let_go",
    );

  it("is nobody's: whoever writes from it next is someone new, in a chat of their own", async () => {
    await writes("Hello", { from: FIRST });
    await writes("Hello, my other phone", { from: SECOND });
    await merge();
    expect(await remove()).toEqual([]);
    expect(await personWithMobile(env.DB, SECOND)).toBeNull();

    await writes("Who is this?", { from: SECOND, name: "Kabir" });
    const others = await rows(`SELECT id, name FROM people WHERE erased_at IS NULL AND id <> '${KEPT}'`);
    expect(others).toMatchObject([{ name: "Kabir" }]);
    expect(await rows(`SELECT person_id FROM conversations WHERE mobile_e164 = '${SECOND}'`)).toEqual([
      { person_id: others[0]?.id },
    ]);
  });

  it("takes the number with it from a task that left the board while the chat was nobody's", async () => {
    await merge();
    const chat = await aChat({ mobile_e164: SECOND, person_id: null });
    const other = await aChat({ mobile_e164: "+919810009911", person_id: null });
    for (const [id, { id: subject = "" }, number] of [
      ["x1", chat, SECOND],
      ["x2", other, "+919810009911"],
    ] as const)
      await writeRow(
        "task_exits",
        { id, task_group: "unanswered_chat", subject_id: subject, episode: "", how: "chat_replied" },
        { subject: number, facts: JSON.stringify({ mobile: number }), closed_at: AT },
      );
    await remove();
    expect(await rows("SELECT id, subject, facts FROM task_exits ORDER BY id")).toEqual([
      { id: "x1", subject: null, facts: null },
      { id: "x2", subject: "+919810009911", facts: '{"mobile":"+919810009911"}' },
    ]);
  });

  it("closes their chat on it, which keeps its words and is theirs still, and leaves their other as it was", async () => {
    await aChat({ mobile_e164: FIRST, person_id: KEPT, state: "waiting" });
    const { id = "" } = await aChat({ mobile_e164: SECOND, person_id: MERGED });
    await aChatMessage({ conversation_id: id, direction: "in", text: "My other phone" });
    await merge();
    await remove();
    expect(await thread()).toEqual([
      { person_id: KEPT, let_go: 0, state: "waiting", closed_at: null },
      { person_id: KEPT, let_go: 1, state: "closed", closed_at: NOW.toISOString() },
    ]);
    const ops = appFor("local", fakeDependencies(), {}, "ops");
    expect(await (await request(ops, `/api/conversations/${id}`)).json()).toMatchObject({
      conversation: { person: { id: KEPT }, state: "closed" },
      items: [{ kind: "in", text: "My other phone" }],
    });
  });

  // A login code had gone to it a moment before.
  it("opens no chat of theirs on it for a message of ours", async () => {
    await merge();
    await remove();
    await env.DB.batch([messageInChat(env.DB, KEPT, AT, SECOND)]);
    expect(await rows("SELECT id FROM conversations")).toEqual([]);
  });

  it("leaves a chat closed before as it was closed", async () => {
    await aChat({ mobile_e164: SECOND, person_id: MERGED, state: "closed", closed_at: AT });
    await merge();
    await remove();
    expect(await thread()).toEqual([{ person_id: KEPT, let_go: 1, state: "closed", closed_at: AT }]);
  });
});

describe("a change of number", () => {
  const ask = (personId: string, to: string) => askToChange("n1", personId, to);
  const confirm = () => confirmChange("n1");

  it("to it makes it the one they sign in with, and theirs once", async () => {
    await merge();
    await ask(KEPT, SECOND);
    expect(await confirm()).toEqual({ personId: KEPT });
    expect(await rows("SELECT mobile_e164 FROM people WHERE erased_at IS NULL")).toEqual([{ mobile_e164: SECOND }]);
    expect(await rows("SELECT mobile_e164 FROM second_numbers")).toEqual([]);
  });

  it("to it is refused someone else, who it is not", async () => {
    await merge();
    const { id: other = "" } = await aPerson({ name: "Kabir" });
    await ask(other, SECOND);
    expect(await confirm()).toBe("number_in_use");
    expect(await personWithMobile(env.DB, SECOND)).toBe(KEPT);
  });

  // What was last said on the number given up came from whoever has it now, as for a record with no second number.
  it("that takes the number a lead signs in with leaves them signing in with it, a lead still, its chat let go", async () => {
    await aLead(KEPT, { source: "whatsapp" });
    await writes("Hello", { from: FIRST });
    await writes("Hello, my other phone", { from: SECOND });
    await merge();
    const { id: other = "" } = await aPerson({ name: "Kabir" });
    await ask(other, FIRST);
    expect(await confirm()).toEqual({ personId: other });
    expect(await rows(`SELECT mobile_e164, not_client_at FROM people WHERE id = '${KEPT}'`)).toEqual([
      { mobile_e164: SECOND, not_client_at: null },
    ]);
    expect(await rows("SELECT mobile_e164 FROM second_numbers")).toEqual([]);
    expect(await rows("SELECT DISTINCT person_id FROM leads")).toEqual([{ person_id: KEPT }]);
    expect(await chats()).toEqual([
      { mobile_e164: FIRST, person_id: other },
      { mobile_e164: SECOND, person_id: KEPT },
    ]);
  });

  it("asked for on the record let go is withdrawn", async () => {
    await ask(MERGED, WRITER);
    await merge();
    expect(await rows("SELECT state FROM number_change_requests")).toEqual([{ state: "withdrawn" }]);
    expect(await confirm()).toBe("not_waiting");
  });
});
