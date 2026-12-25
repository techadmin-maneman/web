// Somebody whose name we do not have is called all the same, asked for it, and known by it from then on
// (docs/decisions/0461-what-a-call-is-told.md). Everyone here is made up.

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { nameSaidOnCall, renameClient } from "../../../src/domain/clients/client-names.ts";
import { erasePerson } from "../../../src/domain/privacy/erasure.ts";
import { createLogger } from "../../../src/log.ts";
import type { CallKindShape } from "../../../src/policy/call-kinds.ts";
import { CALL_RESULTS, type CallResult } from "../../../src/policy/calls.ts";
import { aPerson } from "../fixtures/index.ts";
import { merge } from "../merging/merged.ts";
import { aCallOfAKind } from "./a-kind-to-call-by.ts";
import { after, idOfCall, NOW, PERSON, run } from "./someone-to-call.ts";

/** What a call comes to only where they themselves talked. */
const OF_THEIRS: readonly CallResult[] = ["done", "asked_for_person", "asked_not_to_be_called", "call_later"];
const OPENINGS = { opening_en: "Hi {{1}}, this is Asha.", opening_hi: "नमस्ते {{1}}, मैं आशा।" };
const SCRIPT = { en: "Hello {{1}}, about your demo", hi: "" };
const named = (name: string) => run("UPDATE people SET name = ?2 WHERE id = ?1", PERSON, name);
const nameOf = (id = PERSON) => env.DB.prepare("SELECT name FROM people WHERE id = ?1").bind(id).first("name");
const entries = async () =>
  (
    await env.DB.prepare("SELECT subject_id, detail FROM audit_log WHERE action = 'client.name_said'").all<{
      subject_id: string;
      detail: string;
    }>()
  ).results;
const answers = () => env.DB.prepare("SELECT answers FROM calls").first("answers");

/** A call to somebody of this name, asked for in the first minute. */
async function rung(name: string, changes: Partial<CallKindShape> = {}) {
  const line = await aCallOfAKind({ ...OPENINGS, told: ["first_name"], ...changes }, { script: SCRIPT });
  await named(name);
  await line.minute(0);
  return line;
}
/** They were asked for their name, and said this. */
const talk = (said: string) =>
  [
    { who: "assistant", said: "May I know your name?" },
    { who: "person", said },
  ] as const;
/** The same, over by now, with the name they gave as it was heard. */
async function gave(saidName: string | null, name = "") {
  const line = await rung(name);
  line.ends({ saidName, transcript: talk(saidName ?? "No") });
  return line;
}

describe("a call to somebody whose name we do not have", () => {
  it("is placed with no name, and asks for it once", async () => {
    const [call] = (await rung("")).asked;
    expect(call).toMatchObject({ firstName: null, script: "Hello, about your demo" });
    expect(call?.about).toMatch(/^- First name: not known\nWe do not have their name\. Ask for it once/);
    expect(call?.about).toContain("do not ask again");
  });

  it("asks nobody whose name we have", async () => {
    const [call] = (await rung("Karan Bhatia")).asked;
    expect(call).toMatchObject({ firstName: "Karan", about: '- First name: "Karan"' });
  });

  it("neither says nor asks for a name its kind is not told", async () => {
    const [call] = (await rung("Karan Bhatia", { told: ["last_payment"] })).asked;
    expect(call).toMatchObject({ firstName: null, script: "Hello, about your demo" });
    expect(JSON.stringify(call)).not.toMatch(/Karan|Ask for it/);
  });

  it("is not placed on an opening that cannot be read without one", async () => {
    expect((await rung("", { opening_en: "Am I speaking with {{1}}?" })).asked).toEqual([]);
  });
});

describe("the name they gave", () => {
  it.each([
    ["Kabir", "Kabir"],
    ["कबीर", "कबीर"],
  ])("%s is theirs from then on, with the call it came from", async (said, name) => {
    const line = await gave(said);
    await line.minute(5);
    expect(await nameOf()).toBe(name);
    expect(await entries()).toEqual([{ subject_id: PERSON, detail: JSON.stringify({ call: await idOfCall() }) }]);
    expect(await env.DB.prepare("SELECT person_id FROM crm_contact_updates").first("person_id")).toBe(PERSON);
  });

  it.each(["No", "K", "98100 00062", "Sparrow Enterprises", "I would rather not say it", null])(
    "%s is none, and nothing is recorded",
    async (said) => {
      const line = await gave(said);
      await line.minute(5);
      expect(await nameOf()).toBe("");
      expect(await entries()).toEqual([]);
      expect(await env.DB.prepare("SELECT state FROM calls").first("state")).toBe("ended");
    },
  );

  it.each(
    CALL_RESULTS.flatMap((result) =>
      (["them", "somebody_else", null] as const).map(
        (spoke) => [result, spoke, spoke === "them" && OF_THEIRS.includes(result)] as const,
      ),
    ),
  )(
    "is kept, with what else they said, where it came to %s and who spoke was %s: %s",
    async (result, spoke, isKept) => {
      const kabir = isKept ? "Kabir" : "";
      const line = await rung("", { finds: [{ key: "bald", name: "Bald", type: "yes_no" }] });
      const said = { saidName: "Kabir", answers: { bald: true }, note: "They wear a patch", transcript: talk("Kabir") };
      line.ends({ result, spoke, ...said, seconds: 9 });
      await line.minute(5);
      expect(await nameOf()).toBe(kabir);
      expect(await entries()).toHaveLength(isKept ? 1 : 0);
      expect(JSON.parse(String(await answers()))).toEqual(isKept ? { bald: true, "their name": "Kabir" } : null);
      const isElse = spoke === "somebody_else" && OF_THEIRS.includes(result);
      expect(await env.DB.prepare("SELECT note, transcript IS NULL AS untold FROM calls").first()).toEqual({
        note: isElse ? "Somebody else answered." : "They wear a patch",
        untold: isElse ? 1 : 0,
      });
      // A wish to stop is kept whoever said it: it may have been them.
      const stops = await env.DB.prepare("SELECT COUNT(*) AS n FROM call_stops").first("n");
      expect(stops).toBe(result === "asked_not_to_be_called" ? 1 : 0);
    },
  );

  it("never takes the place of one we have, and stays with the call", async () => {
    const line = await gave("Kabir", "Karan Bhatia");
    await line.minute(5);
    expect(await nameOf()).toBe("Karan Bhatia");
    expect(await entries()).toEqual([]);
    expect(await answers()).toBe('{"their name":"Kabir"}');
  });

  it("is recorded once where it is written twice, and can be changed after", async () => {
    await gave(null);
    const write = (name: string) =>
      env.DB.batch(nameSaidOnCall(env.DB, { personId: PERSON, name, callId: "a-call", now: NOW }));
    await write("Kabir");
    await write("Kabira");
    expect(await nameOf()).toBe("Kabir");
    expect(await entries()).toHaveLength(1);
    const staff = { actor: { kind: "staff", id: "neha@example.com" }, requestId: "r", now: NOW } as const;
    await renameClient(env.DB, { ...staff, personId: PERSON, name: "Kabeer" });
    expect(await nameOf()).toBe("Kabeer");
  });

  it("goes to the record that stays where they were merged while it rang", async () => {
    const line = await gave("Kabir");
    const { id: kept = "" } = await aPerson({ name: "" });
    await merge(kept, PERSON, after(1));
    await line.minute(5);
    expect(await nameOf(kept)).toBe("Kabir");
    expect(await nameOf()).toBe("");
  });

  it("is kept nowhere where they were erased while it rang", async () => {
    const line = await gave("Kabir");
    const files = {} as R2Bucket;
    const stores = { UPLOADS: files, RESULTS: files, CLIENT_PHOTOS: files, REFERRAL_CARDS: files, BACKUPS: files };
    await erasePerson({ env: { ...env, ...stores }, personId: PERSON, now: after(1), log: createLogger() });
    await env.DB.batch(nameSaidOnCall(env.DB, { personId: PERSON, name: "Kabir", callId: "a-call", now: after(2) }));
    await line.minute(5);
    expect(await nameOf()).toBe("Erased");
    expect(await entries()).toEqual([]);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM crm_contact_updates").first("n")).toBe(0);
  });
});
