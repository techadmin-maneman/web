// Each Converted clients list's request as it leaves (ADR 0355): Google's audienceMembers:ingest and :remove for our
// Customer Match list, validate-only in test mode, and Meta's users edge of our customer list; each platform's answers
// read as done, tried again, held or refused; and a list switched off or not set is none. Every number here is made up.

import { describe, expect, it } from "vitest";
import type { ConversionSettings, GoogleSettings } from "../../../src/config/conversions.ts";
import { createLogger } from "../../../src/log.ts";
import { createGoogleAudience } from "../../../src/providers/audiences/google.ts";
import { createAudienceLists } from "../../../src/providers/audiences/index.ts";
import { createMetaAudience } from "../../../src/providers/audiences/meta.ts";
import { NOW, fakeFetch, json } from "../helpers.ts";

const log = createLogger();
const HASH = "a".repeat(64);

/** A key made for the test, as the service account's JSON key gives it, without its PEM lines. */
async function throwawayKey() {
  const pair = (await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const der = new Uint8Array((await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer);
  return btoa(String.fromCharCode(...der));
}

async function google(listId = "9514232390"): Promise<GoogleSettings & { listId: string }> {
  return {
    customerId: "1234567890",
    loginCustomerId: null,
    actions: { consult_booked: "11", consult_done: "12", first_fit_paid: "13", service_paid: "14" },
    serviceAccount: { clientEmail: "conversions@test.iam.gserviceaccount.com", privateKey: await throwawayKey() },
    audienceListId: listId,
    listId,
  };
}

const TOKEN = "https://oauth2.googleapis.com/token";
const DATA_MANAGER = "https://datamanager.googleapis.com/";

describe("Google's list", () => {
  it("adds a client by their number's hash, validate-only in test mode, and takes them off the same way", async () => {
    const { fetch, calls } = fakeFetch({
      [TOKEN]: () => json({ access_token: "token-1", expires_in: 3600 }),
      [DATA_MANAGER]: () => json({ requestId: "v-1" }),
    });
    const list = createGoogleAudience(await google(), true, { fetch, log, now: () => NOW });

    expect(await list.add(HASH)).toEqual({ kind: "done" });
    expect(await list.remove(HASH)).toEqual({ kind: "done" });
    const [ingest, remove] = calls.filter((call) => call.url.startsWith(DATA_MANAGER));
    expect(ingest?.url).toBe("https://datamanager.googleapis.com/v1/audienceMembers:ingest");
    expect(ingest?.headers.get("Authorization")).toBe("Bearer token-1");
    const destination = {
      operatingAccount: { accountType: "GOOGLE_ADS", accountId: "1234567890" },
      productDestinationId: "9514232390",
    };
    expect(JSON.parse(ingest?.body ?? "{}")).toEqual({
      destinations: [destination],
      audienceMembers: [{ userData: { userIdentifiers: [{ phoneNumber: HASH }] } }],
      encoding: "HEX",
      consent: { adUserData: "CONSENT_GRANTED", adPersonalization: "CONSENT_GRANTED" },
      termsOfService: { customerMatchTermsOfServiceStatus: "ACCEPTED" },
      validateOnly: true,
    });
    expect(remove?.url).toBe("https://datamanager.googleapis.com/v1/audienceMembers:remove");
    expect(JSON.parse(remove?.body ?? "{}")).toEqual({
      destinations: [destination],
      audienceMembers: [{ userData: { userIdentifiers: [{ phoneNumber: HASH }] } }],
      encoding: "HEX",
      validateOnly: true,
    });
  });

  it("is held for a list our account does not hold, which Google answers 400, and for no access", async () => {
    const unknownList = {
      error: {
        code: 400,
        status: "INVALID_ARGUMENT",
        message: "There was a problem with the request.",
        details: [
          {
            "@type": "type.googleapis.com/google.rpc.BadRequest",
            fieldViolations: [{ field: "audience_members[0]", reason: "INVALID_USER_LIST_ID" }],
          },
        ],
      },
    };
    const answers = [
      json(unknownList, 400),
      json({ error: { status: "PERMISSION_DENIED", message: "No access" } }, 403),
      json({ error: { status: "INVALID_ARGUMENT", message: "Bad hash" } }, 400),
      json({ error: { status: "UNAVAILABLE", message: "Try later" } }, 503),
    ];
    const { fetch } = fakeFetch({
      [TOKEN]: () => json({ access_token: "token-1", expires_in: 3600 }),
      [DATA_MANAGER]: () => answers.shift() ?? json({}),
    });
    const list = createGoogleAudience(await google(), false, { fetch, log, now: () => NOW });

    expect((await list.add(HASH)).kind).toBe("held");
    expect((await list.add(HASH)).kind).toBe("held");
    expect(await list.add(HASH)).toEqual({ kind: "refused", error: "400 INVALID_ARGUMENT Bad hash" });
    expect((await list.add(HASH)).kind).toBe("retry");
  });
});

describe("Meta's list", () => {
  const audience = { id: "120262129444580370", token: "meta-audience-token" };

  it("adds a client to its users, and takes one off with DELETE, under the list's own token", async () => {
    const { fetch, calls } = fakeFetch({
      "https://graph.facebook.com/": () => json({ audience_id: audience.id, num_received: 1 }),
    });
    const list = createMetaAudience(audience, { fetch, log });

    expect(await list.add(HASH)).toEqual({ kind: "done" });
    expect(await list.remove(HASH)).toEqual({ kind: "done" });
    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      "POST https://graph.facebook.com/v26.0/120262129444580370/users",
      "DELETE https://graph.facebook.com/v26.0/120262129444580370/users",
    ]);
    const body = JSON.parse(calls[0]?.body ?? "{}") as Record<string, unknown>;
    expect(body).toEqual({
      payload: { schema: "PHONE_SHA256", data: [HASH] },
      session: {
        session_id: expect.any(Number) as number,
        batch_seq: 1,
        last_batch_flag: true,
        estimated_num_total: 1,
      },
      access_token: "meta-audience-token",
    });
  });

  it("is held for a token Meta refuses, tried again for its own trouble or too many calls, refused for the rest", async () => {
    const answers = [
      json({ error: { code: 190, message: "Error validating access token: meta-audience-token" } }, 400),
      json({ error: { code: 2, message: "Service temporarily unavailable", is_transient: true } }, 500),
      json({ error: { code: 80003, message: "There have been too many calls to this ad-account." } }, 400),
      json({ error: { code: 100, message: "Invalid parameter" } }, 400),
    ];
    const { fetch } = fakeFetch({ "https://graph.facebook.com/": () => answers.shift() ?? json({}) });
    const list = createMetaAudience(audience, { fetch, log });

    const held = await list.add(HASH);
    expect(held.kind).toBe("held");
    expect(JSON.stringify(held)).not.toContain("meta-audience-token");
    expect((await list.add(HASH)).kind).toBe("retry");
    expect((await list.add(HASH)).kind).toBe("retry");
    expect(await list.add(HASH)).toEqual({ kind: "refused", error: "400 100 Invalid parameter" });
  });
});

describe("the lists", () => {
  const settings = async (lists: boolean): Promise<ConversionSettings> => ({
    testMode: true,
    sendsFrom: null,
    ga4: null,
    meta: {
      datasetId: "1234567890",
      token: "meta-test-token",
      testEventCode: "TEST123",
      chats: null,
      audience: lists ? { id: "120262129444580370", token: "meta-audience-token" } : null,
    },
    google: { ...(await google()), audienceListId: lists ? "9514232390" : null },
  });
  const deps = { fetch: fakeFetch({}).fetch, log, now: () => NOW };
  const ON = { META_CAPI_PROVIDER: "meta", GOOGLE_ADS_PROVIDER: "google" };

  it("are each platform's where its list is set, and none where it is not or the platform is off", async () => {
    const on = createAudienceLists(ON, await settings(true), deps);
    expect([on.google === null, on.meta === null]).toEqual([false, false]);
    const unset = createAudienceLists(ON, await settings(false), deps);
    expect([unset.google, unset.meta]).toEqual([null, null]);
    const off = createAudienceLists(
      { META_CAPI_PROVIDER: "none", GOOGLE_ADS_PROVIDER: "none" },
      await settings(true),
      deps,
    );
    expect([off.google, off.meta]).toEqual([null, null]);
  });
});
