// The forms' endpoint (src/routes/hooks/whatsapp-forms.ts), as Meta's docs give it ("Implementing endpoints for Flows"):
// the lock, the signature, the health check, and a form that is over. NOW is Monday 21 September 2026, noon in India.

import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Settings } from "../../../src/config/settings.ts";
import { FORM_EXPIRED } from "../../../src/config/whatsapp-forms.ts";
import { signToken } from "../../../src/lib/signed-token.ts";
import { captureLogs, LOCAL_SETTINGS, markDatabase, NOW } from "../helpers.ts";
import { formsOn, locked, MOBILE, newLock, posted, says, signed, tokenFor, type Lock } from "./form-fixtures.ts";

let lock: Lock;
let logs: ReturnType<typeof captureLogs>;

beforeAll(async () => {
  lock = await newLock();
});

beforeEach(async () => {
  logs = captureLogs();
  await markDatabase();
});

const logged = (event: string) => logs.lines().filter((line) => line.event === event);
const withMsg91 = (msg91: Settings["messaging"]["msg91"]) => ({
  settings: { messaging: { ...LOCAL_SETTINGS.messaging, msg91 } },
});

describe("the forms' endpoint", () => {
  it("answers WhatsApp's health check", async () => {
    expect(await says(lock, { action: "ping" })).toEqual({ status: 200, said: { data: { status: "active" } } });
  });

  it("answers in plain text that WhatsApp's key alone opens", async () => {
    const { envelope } = await locked(lock, { version: "3.0", action: "ping" });
    const body = JSON.stringify(envelope);
    const answer = await posted(lock, body, { "X-Hub-Signature-256": await signed(body) });
    expect(answer.headers.get("Content-Type")).toBe("text/plain");
    expect(await answer.text()).toMatch(/^[A-Za-z0-9+/]+=*$/);
  });

  it.each([
    ["no signature", () => Promise.resolve({})],
    ["another secret's", async (body: string) => ({ "X-Hub-Signature-256": await signed(body, "another-secret") })],
    ["another body's", async () => ({ "X-Hub-Signature-256": await signed("{}") })],
  ])("refuses a request with %s", async (_case, headers) => {
    const { envelope } = await locked(lock, { action: "ping" });
    const body = JSON.stringify(envelope);
    const answer = await posted(lock, body, await headers(body));
    expect(answer.status).toBe(432);
    expect(logged("whatsapp_form_unsigned")).toHaveLength(1);
  });

  it("has WhatsApp fetch the key again where ours does not open the request, or it is no envelope", async () => {
    const { envelope } = await locked(await newLock(), { action: "ping" });
    for (const body of [JSON.stringify(envelope), "{}", "not json"]) {
      expect((await posted(lock, body, { "X-Hub-Signature-256": await signed(body) })).status).toBe(421);
    }
    expect(logged("whatsapp_form_key_unreadable")).toHaveLength(0);
  });

  it.each([["not a key"], ["not*base64*at*all"], [""]])(
    "says in the log that its own key cannot be read (%j)",
    async (privateKey) => {
      const { envelope } = await locked(lock, { action: "ping" });
      const body = JSON.stringify(envelope);
      const on = formsOn(lock);
      if (on.forms === null || on.forms === undefined) throw new Error("the forms are on");
      const unreadable = withMsg91({ ...on, forms: { ...on.forms, privateKey } });
      const answer = await posted(lock, body, { "X-Hub-Signature-256": await signed(body) }, unreadable);
      expect(answer.status).toBe(421);
      expect(logged("whatsapp_form_key_unreadable")).toHaveLength(1);
    },
  );

  it("refuses a request too long to be a form's", async () => {
    const body = JSON.stringify({ encrypted_flow_data: "a".repeat(70_000) });
    expect((await posted(lock, body, { "X-Hub-Signature-256": await signed(body) })).status).toBe(432);
  });

  it("is not there where MSG91 is not our provider, or the forms have no secrets", async () => {
    for (const msg91 of [null, { ...formsOn(lock), forms: null }]) {
      expect((await posted(lock, "{}", {}, withMsg91(msg91))).status).toBe(404);
    }
  });

  it("notes an answer of ours WhatsApp could not draw", async () => {
    const data = { error: "invalid_screen", error_message: "the words are never logged" };
    const answer = await says(lock, { action: "data_exchange", flow_token: await tokenFor(), data });
    expect(answer).toEqual({ status: 200, said: { data: { acknowledged: true } } });
    expect(logged("whatsapp_form_answer_refused")).toMatchObject([{ error: "invalid_screen" }]);
    expect(JSON.stringify(logs.lines())).not.toContain("never logged");
  });

  it("opens the form again where WhatsApp asks for its first screen", async () => {
    for (const action of ["INIT", "BACK"]) {
      const answer = await says(lock, { action, flow_token: await tokenFor() });
      expect(answer).toEqual({ status: 200, said: { screen: "AREA", data: { name: "" } } });
    }
  });

  it("opens the try-on's again the same way, asking for a name", async () => {
    for (const action of ["INIT", "BACK"]) {
      const answer = await says(lock, { action, flow_token: await tokenFor({ form: "look" }) });
      expect(answer).toEqual({ status: 200, said: { screen: "PHOTO", data: { name: "", ask_name: true } } });
    }
  });

  it("keeps the number and what is filled in out of the log", async () => {
    const data = { step: "area", pincode: "110001", name: "Karan Bhatia" };
    await says(lock, { action: "data_exchange", flow_token: await tokenFor(), data });
    expect(logged("whatsapp_form_answered")).toMatchObject([{ screen: "OFF", error: false }]);
    for (const said of [MOBILE.slice(1), "Karan", "110001"]) expect(JSON.stringify(logs.lines())).not.toContain(said);
  });
});

describe("a form that is over", () => {
  const over = { status: 427, said: { error_msg: FORM_EXPIRED } };
  const opens = (token: string, now = NOW) => says(lock, { action: "INIT", flow_token: token }, { now });

  it("says so a day after it was sent, in both languages", async () => {
    const token = await tokenFor();
    expect((await opens(token, new Date(NOW.getTime() + 24 * 60 * 60_000 - 1000))).status).toBe(200);
    expect(await opens(token, new Date(NOW.getTime() + 24 * 60 * 60_000 + 1000))).toEqual(over);
  });

  const keys = LOCAL_SETTINGS.tryon.linkSigningKey;
  const later = new Date("2027-01-01");
  it.each([
    ["no token", () => Promise.resolve("")],
    ["a token changed on the way", async () => (await tokenFor()).replace("91981", "91982").replace(/^./, "x")],
    ["a token of ours for something else", () => signToken(keys, "stop_messages", `book:en:${MOBILE}`, later)],
    ["a token that names no number", () => signToken(keys, "whatsapp_form", "book:en:", later)],
  ])("is what %s opens", async (_case, token) => {
    expect(await opens(await token())).toEqual(over);
  });
});
