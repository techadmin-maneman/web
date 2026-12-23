// What MSG91's answers about a template mean, with MSG91 faked: only a clear yes or no is taken as one.

import { describe, expect, it } from "vitest";
import { createMsg91Templates, listUrl, SUBMIT_URL } from "../../../src/providers/messaging/msg91-templates.ts";
import { captureLogs, fakeFetch, json } from "../basics.ts";
import { log } from "./visit-messages-fixtures.ts";

const SETTINGS = { authKey: "key", integratedNumber: "919800000000", webhookToken: null };
const LIST_URL = listUrl(SETTINGS.integratedNumber);
const answering = (url: string, answer: () => Response) =>
  createMsg91Templates(SETTINGS, { fetch: fakeFetch({ [url]: answer }).fetch, log });

describe("a template submitted", () => {
  it.each([
    ["taken", () => json({ hasError: false, status: "success", data: { message: "sent" } })],
    ["not_now", () => json({ hasError: true }, 401)],
    ["not_now", () => json({ hasError: true }, 429)],
    ["unknown", () => json({ hasError: true }, 502)],
    ["unknown", () => new Response("<html>")],
    ["unknown", () => json({})],
    ["unknown", () => json({ type: "error" })],
    [
      "unknown",
      () => {
        throw new DOMException("late", "TimeoutError");
      },
    ],
  ] as const)("is %s", async (outcome, answer) => {
    expect(await answering(SUBMIT_URL, answer).submit({})).toEqual({ outcome });
  });

  it("is refused with the reason given", async () => {
    const refused = answering(SUBMIT_URL, () => json({ hasError: true, errors: "Body is too long" }));
    const said = JSON.stringify({ errors: "Body is too long" });
    expect(await refused.submit({})).toEqual({ outcome: "refused", reason: "Body is too long", said });
  });
});

describe("the templates held", () => {
  it("are given by language, a row of another shape left out", async () => {
    const languages = [
      { language: "en", status: "approved" },
      { language: "hi", status: "REJECTED", reason: "PROMOTIONAL" },
    ];
    const held = answering(LIST_URL, () =>
      json({ hasError: false, data: [{ name: "a", category: "utility", languages }, 7] }),
    );
    expect(await held.list()).toEqual([
      { name: "a", language: "en", status: "APPROVED", category: "UTILITY", reason: null },
      { name: "a", language: "hi", status: "REJECTED", category: "UTILITY", reason: "PROMOTIONAL" },
    ]);
  });

  it("are not known from a refusal, or an answer that is no list", async () => {
    expect(await answering(LIST_URL, () => json({ hasError: true, data: [] })).list()).toBeNull();
    expect(await answering(LIST_URL, () => json({}, 500)).list()).toBeNull();
  });

  it.each([
    ["no list", { hasError: false, templates: [] }],
    ["a refusal", { hasError: true, data: [] }],
    ["rows of another shape alone", { hasError: false, data: [{ title: "a" }, { name: "a", langs: [] }, 7] }],
  ])("are not known from an answer that holds %s, and the log says so", async (_what, answer) => {
    const logs = captureLogs();
    expect(await answering(LIST_URL, () => json(answer)).list()).toBeNull();
    const told = logs.lines().filter(({ event }) => event === "message_words_list_unread");
    expect(told).toEqual([expect.objectContaining({ level: "warn" })]);
  });

  it("are none where the list is empty, or its templates have no language", async () => {
    for (const data of [[], [{ name: "a", languages: [] }]])
      expect(await answering(LIST_URL, () => json({ hasError: false, data })).list()).toEqual([]);
  });
});
