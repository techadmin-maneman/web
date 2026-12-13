// The number of a record merged into another goes on being the client's (src/lib/second-numbers.ts;
// docs/decisions/0397-merging-two-clients.md): they write, call, book and stop from it as from the one they sign in
// with, which alone signs them in. Every name and number is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { personWithMobile } from "../../../src/domain/booking/form-person.ts";
import { decideNumberChange } from "../../../src/domain/clients/number-change.ts";
import { findEligiblePerson } from "../../../src/domain/sign-in/login.ts";
import { openSession } from "../../../src/domain/sign-in/sessions.ts";
import { aConsent, aChat, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { WRITER, writes } from "../care/whatsapp-writer.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request, withProof } from "../helpers.ts";
import { ADDRESS, pincode, post, site, VISITOR } from "../site/consultations-fixtures.ts";
import { FIRST, KEPT, merge, MERGED, rows, SECOND, twoRecords } from "./merged.ts";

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

describe("a change of number", () => {
  const ask = (personId: string, to: string) =>
    writeRow(
      "number_change_requests",
      {
        id: "n1",
        person_id: personId,
        new_mobile_e164: to,
        state: "awaiting_ops",
        created_at: NOW.toISOString(),
      },
      {},
    );
  const confirm = () =>
    decideNumberChange(env.DB, {
      id: "n1",
      decision: "confirm",
      staff: "asha@maneman.test",
      reason: null,
      audit: {
        surface: "ops",
        actor: { kind: "staff", id: "asha@maneman.test" },
        action: "number_change.decide",
        requestId: null,
      },
      alongside: () => [],
      now: NOW,
    });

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

  it("asked for on the record let go is withdrawn", async () => {
    await ask(MERGED, WRITER);
    await merge();
    expect(await rows("SELECT state FROM number_change_requests")).toEqual([{ state: "withdrawn" }]);
    expect(await confirm()).toBe("not_waiting");
  });
});
