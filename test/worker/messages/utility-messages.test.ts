// The look, a demo's confirmation, the care of their own hair patch and an address we do not come to, as MSG91 is asked
// for them (docs/decisions/0276-a-message-whatsapp-refuses.md, point 7): the newest version WhatsApp has approved, and no
// value or button more than it has, which WhatsApp refuses. NOW is Monday 21 September 2026, 12 noon in India. All made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { approvedTemplate, versionsOf } from "../../../src/config/approved-templates.ts";
import type { MessageKind } from "../../../src/config/message-kinds.ts";
import type { TemplateName } from "../../../src/config/message-templates.ts";
import type { ChatLanguage } from "../../../src/config/whatsapp-menu.ts";
import { queueMessage } from "../../../src/domain/messages/queued-messages.ts";
import { createMsg91Messaging, SEND_URL } from "../../../src/providers/messaging/msg91.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { captureLogs, fakeDependencies, fakeFetch, json, markDatabase, NOW } from "../basics.ts";
import { aChat, aConsent, aPerson, aTechnician, anAddress, aVisit, markTemplate } from "../fixtures/index.ts";
import { insertJob } from "../tryon-fixtures.ts";
import { config, log, PERSON, THURSDAY_NOON, VISIT } from "./visit-messages-fixtures.ts";

const MOBILE = "+919810000001";
const MSG91 = { authKey: "key", integratedNumber: "919800000000", webhookToken: null };
const GUIDE = "/guides/looking-after-a-hair-patch";

interface Case {
  readonly kind: MessageKind;
  readonly subject: { readonly kind: "tryon_job" | "appointment" | "person"; readonly id: string };
  readonly message: TemplateName;
  readonly goes: TemplateName;
  /** The languages it has; whoever chose another reads its English. */
  readonly languages: readonly ChatLanguage[];
  readonly holds: () => Promise<unknown>;
}

const ON_THE_VISIT = { kind: "appointment", id: VISIT } as const;
const CASES: readonly Case[] = [
  {
    kind: "tryon_result",
    subject: { kind: "tryon_job", id: "job" },
    message: "tryon_result_v1",
    goes: "tryon_result_v3",
    languages: ["en", "hi"],
    holds: () => insertJob({ id: "job", person_id: PERSON, state: "ready", result_key: "results/job.png" }),
  },
  {
    kind: "consultation_confirmation",
    subject: ON_THE_VISIT,
    message: "consultation_booked_v1",
    goes: "consultation_booked_v3",
    languages: ["en", "hi"],
    holds: () => aVisit({ id: VISIT, person_id: PERSON, type: "consultation", window_start: THURSDAY_NOON }),
  },
  {
    kind: "own_patch_care",
    subject: ON_THE_VISIT,
    message: "own_patch_care_v1",
    goes: "own_patch_care_v2",
    languages: ["en"],
    holds: () =>
      aVisit({ id: VISIT, person_id: PERSON, type: "service", status: "completed", window_start: NOW.toISOString() }),
  },
  {
    kind: "address_not_served",
    subject: { kind: "person", id: PERSON },
    message: "address_not_served_v3",
    goes: "address_not_served_v4",
    languages: ["en", "hi"],
    holds: () => anAddress(PERSON, { pincode: "400050" }),
  },
];

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  await aTechnician({ id: "t1" });
  await aPerson({ id: PERSON, mobile_e164: MOBILE });
  await aConsent(PERSON);
});

interface Asked {
  readonly payload: {
    readonly template: {
      readonly name: string;
      readonly language: { readonly code: string };
      readonly to_and_components: readonly { readonly components: Readonly<Record<string, { value: string }>> }[];
    };
  };
}

/** The message queued and sent, and what MSG91 was asked for it. */
async function asked({ kind, subject }: Case) {
  const http = fakeFetch({ [SEND_URL]: () => json({ hasError: false, status: "success", request_id: "req-1" }) });
  const deps = fakeDependencies({ messaging: createMsg91Messaging(MSG91, { fetch: http.fetch, log }) });
  const id = crypto.randomUUID();
  await queueMessage(env.DB, { id, personId: PERSON, kind, subject, at: NOW.toISOString() }).run();
  await sendMessage({ db: env.DB, config: config({ msg91: MSG91 }), deps, log, messageId: id });
  expect(http.calls).toHaveLength(1);
  expect(deps.alerts).toEqual([]);
  const { template } = (JSON.parse(http.calls[0]?.body ?? "{}") as Asked).payload;
  const components = template.to_and_components[0]?.components ?? {};
  const parts = (of: string) => Object.keys(components).filter((name) => name.startsWith(of)).length;
  return {
    name: template.name,
    language: template.language.code,
    counts: { values: parts("body_"), pictures: parts("header_"), buttons: parts("button_") },
    components,
  };
}

/** What a version takes: a button to the app is held whole by the template, so a send names no value for it. */
function takenBy(name: TemplateName) {
  const template = approvedTemplate(name);
  if (template === null) throw new Error(`${name} is not submitted`);
  return {
    values: template.takes.length,
    pictures: template.imageHeader ? 1 : 0,
    buttons: template.buttons.filter(({ kind }) => kind !== "app").length,
  };
}

const chose = (language: ChatLanguage) =>
  aChat({ mobile_e164: MOBILE, language, last_inbound_at: "2026-09-01T06:30:00.000Z" });

describe.each(CASES)("$goes", (one) => {
  it.each(["en", "hi"] as const)(
    "goes to someone who chose %s with as much as it takes, and no more",
    async (chosen) => {
      await one.holds();
      await chose(chosen);
      const { name, language, counts } = await asked(one);
      expect({ name, language }).toEqual({ name: one.goes, language: one.languages.includes(chosen) ? chosen : "en" });
      expect(counts).toEqual(takenBy(one.goes));
    },
  );

  it("gives way to each version before it while WhatsApp has not approved it, which gets all it takes", async () => {
    await one.holds();
    const before = versionsOf(one.message).slice(0, -1);
    expect(before.length).toBeGreaterThan(0);
    let waits = one.goes;
    for (const version of before.toReversed()) {
      await markTemplate("awaiting", waits);
      const { name, counts } = await asked(one);
      expect({ name, counts }).toEqual({ name: version, counts: takenBy(version) });
      waits = version;
      await env.DB.prepare("DELETE FROM outbound_messages").run();
    }
  });

  it("goes in English, never as an older Hindi, while its own Hindi waits", async () => {
    await one.holds();
    await chose("hi");
    if (one.languages.includes("hi")) await markTemplate("awaiting", one.goes, "hi");
    const { name, language } = await asked(one);
    expect({ name, language }).toEqual({ name: one.goes, language: "en" });
  });
});

describe("what they say", () => {
  const of = (goes: TemplateName): Case => {
    const found = CASES.find((one) => one.goes === goes);
    if (found === undefined) throw new Error(`${goes} is not one of them`);
    return found;
  };

  it("is the look with a first name alone: no link to book", async () => {
    await of("tryon_result_v3").holds();
    const { components } = await asked(of("tryon_result_v3"));
    expect(Object.keys(components).sort()).toEqual(["body_1", "header_1"]);
    expect(components.body_1?.value).toBe("Rohit");
    expect(JSON.stringify(components)).not.toContain("/book");
  });

  it("is the care guide's address in the text", async () => {
    await of("own_patch_care_v2").holds();
    expect((await asked(of("own_patch_care_v2"))).components.body_2?.value).toContain(GUIDE);
  });
});
