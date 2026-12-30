import { describe, expect, it } from "vitest";
import {
  APPROVED_TEMPLATES,
  approvedParams,
  approvedTemplate,
  AWAITING_APPROVAL,
  inForce,
  NEXT_VERSION,
  SUBMITTED_TEMPLATES,
  versionsOf,
} from "../../../src/config/approved-templates.ts";
import { HINDI_APPROVED, HINDI_TEXTS } from "../../../src/config/hindi-templates.ts";
import { COHORT_TEMPLATES, isKnownTemplate, sendsToApp, TEMPLATES } from "../../../src/config/message-templates.ts";
import { samplesOf } from "../../../src/domain/messages/template-samples.ts";

const VARIABLES = /\{\{(\d+)\}\}/g;
/** Every template submitted, in both languages, but the login code: WhatsApp writes its words. */
const WRITTEN = [...SUBMITTED_TEMPLATES.en, ...SUBMITTED_TEMPLATES.hi].filter(
  (each) => each.category !== "authentication",
);

describe("the templates submitted to WhatsApp", () => {
  it("number their variables from 1 in the order the text uses them, each once", () => {
    for (const template of WRITTEN) {
      const order = [...template.body.matchAll(VARIABLES)].map((match) => Number(match[1]));
      const firsts = order.filter((value, index) => order.indexOf(value) === index);
      expect(firsts, template.name).toEqual(firsts.map((_value, index) => index + 1));
      expect(template.takes, template.name).toHaveLength(firsts.length);
    }
  });

  it("neither start nor end on a variable, a last full stop after it included, nor have two side by side, which WhatsApp refuses", () => {
    for (const template of WRITTEN) {
      expect(template.body, template.name).not.toMatch(/^\{\{\d+\}\}/);
      expect(template.body, template.name).not.toMatch(/\{\{\d+\}\}[\s.!?।]*$/);
      expect(template.body, template.name).not.toMatch(/\}\}\s*\{\{/);
    }
  });

  it("carry no link in the text: a link is a button", () => {
    for (const template of WRITTEN) expect(template.body, template.name).not.toMatch(/https?:\/\//);
  });

  it("put our params where the renumbered text takes them", () => {
    const arrived = approvedTemplate("technician_arrived_v1");
    if (arrived === null) throw new Error("technician_arrived_v1 is submitted");
    expect(arrived.body).toBe("Hi {{1}}, {{2}} is at your door for your visit.");
    expect(approvedParams(arrived, ["Arjun", "service visit", "Thu", "12–4 pm", "Imran"])).toEqual(["Arjun", "Imran"]);
    expect(approvedParams(arrived, ["Arjun"])).toBeNull();
  });

  it("read with their samples as they would when sent: money where money goes, an order's number for an order", () => {
    for (const template of WRITTEN) {
      const params = approvedParams(template, samplesOf(template.name, template.language)) ?? [];
      const said = template.body.replace(VARIABLES, (_whole, position: string) => params[Number(position) - 1] ?? "{{");
      expect(said, template.name).not.toContain("{{");
      expect(said, template.name).not.toMatch(/(?:refunded|received\.|link\.)\s+(?!Rs\. \d)/);
      expect(said, template.name).not.toMatch(/(?:\border|ऑर्डर) (?!CU-\d)/);
      expect(said, template.name).not.toMatch(/Pay by (?!\w{3} \d{1,2} \w{3}, \d)/);
    }
  });

  it("name the same sums with their samples in Hindi as in English", () => {
    const sums = (template: (typeof WRITTEN)[number]): string[] => {
      const params = approvedParams(template, samplesOf(template.name, template.language)) ?? [];
      return params.filter((param) => param.startsWith("Rs. ")).sort();
    };
    for (const hindi of SUBMITTED_TEMPLATES.hi) {
      const english = SUBMITTED_TEMPLATES.en.find(({ name }) => name === hindi.name);
      if (english !== undefined) expect(sums(hindi), hindi.name).toEqual(sums(english));
    }
  });

  it("send a login code as an authentication template, and leave out the stop line and the replies in an open chat", () => {
    expect(approvedTemplate("login_code_v1")).toMatchObject({
      category: "authentication",
      buttons: [{ kind: "copy_code" }],
    });
    expect(approvedTemplate("stop_link_v1")).toBeNull();
    expect(approvedTemplate("messages_stopped_v1")).toBeNull();
    expect(approvedTemplate("care_after_hours_v1")).toBeNull();
    expect(approvedTemplate("app_link_v1")).toBeNull();
    expect(APPROVED_TEMPLATES).toHaveLength(Object.keys(TEMPLATES).length - 4);
  });

  // A text that sends the client to the app names it with no address; WhatsApp takes no more than two address buttons a template.
  it("give every message that sends the client to the app a button to it, and none more than two address buttons", () => {
    for (const template of APPROVED_TEMPLATES) {
      const toApp = template.buttons.some((button) => button.kind === "app");
      expect(toApp, template.name).toBe(sendsToApp(template.name));
      const addresses = template.buttons.filter(({ kind }) => kind !== "copy_code" && kind !== "reply");
      expect(addresses.length, template.name).toBeLessThanOrEqual(2);
    }
  });

  it("give every reminder and nudge sent with a stop link a button to stop it", () => {
    const stopped = [
      "visit_reminder_v1",
      "visit_reminder_questions_v1",
      "next_visit_due_v1",
      "credits_expiring_v2",
      "launch_alert_v1",
      "consultation_soon_v1",
      "fit_nudge_v1",
      "fit_last_nudge_v1",
      "review_request_v1",
      "referral_nudge_v1",
    ] as const;
    for (const name of stopped) {
      expect(
        approvedTemplate(name)?.buttons.some((button) => button.kind === "stop"),
        name,
      ).toBe(true);
    }
  });

  it("submit the nudges as marketing, the review's link as its button, and send each once WhatsApp approved it", () => {
    for (const name of ["fit_nudge_v1", "fit_last_nudge_v1", "review_request_v1", "referral_nudge_v1"] as const) {
      expect(approvedTemplate(name)?.category, name).toBe("marketing");
      expect(AWAITING_APPROVAL.has(name), name).toBe(false);
    }
    expect(approvedTemplate("consultation_soon_v1")?.category).toBe("utility");
    expect(approvedTemplate("review_request_v1")).toMatchObject({
      takes: [1],
      buttons: [{ kind: "review", label: "Leave a review" }, { kind: "stop" }],
    });
    expect(approvedTemplate("fit_nudge_v1")?.buttons.map((button) => button.kind)).toEqual(["app", "stop"]);
    expect(approvedTemplate("consultation_soon_v1")?.buttons.map((button) => button.kind)).toEqual(["stop"]);
  });

  it("submit the questions before a visit with a reply to answer here and the app, and send it once WhatsApp approved it", () => {
    expect(approvedTemplate("hair_questions_v1")).toMatchObject({
      category: "utility",
      body: "Hi {{1}}, a few questions before tomorrow.\nYour answers help your technician prepare.",
      takes: [1],
      buttons: [{ kind: "reply", label: "Answer here" }, { kind: "app" }],
    });
    expect(AWAITING_APPROVAL.has("hair_questions_v1")).toBe(false);
  });

  it("submit the reminder that asks them with the reply first, as WhatsApp groups them, and send it in both languages now it is approved", () => {
    expect(approvedTemplate("visit_reminder_questions_v1")).toMatchObject({
      category: "utility",
      body: "Hi {{1}}, see you tomorrow.\nYour {{2}} is {{3}}, {{4}}, with {{5}}. A few questions help your technician prepare.\nNeed to move it? Open the Mane Man app.",
      buttons: [{ kind: "reply", label: "Answer here" }, { kind: "app" }, { kind: "stop" }],
    });
    expect(AWAITING_APPROVAL.has("visit_reminder_questions_v1")).toBe(false);
    expect(HINDI_APPROVED.has("visit_reminder_questions_v1")).toBe(true);
  });

  it("submit the cohort templates as marketing, each with a button to stop it, and send each once WhatsApp approved it", () => {
    expect(approvedTemplate("cohort_consultation_v1")).toMatchObject({
      category: "marketing",
      body: "Hi {{1}}, still thinking it over?\nA free consultation at home answers every question. Book a time that suits you below.",
      takes: [1],
      buttons: [{ kind: "link", label: "Book a consultation", param: 2 }, { kind: "stop" }],
    });
    expect(approvedTemplate("cohort_app_v1")).toMatchObject({ category: "marketing", takes: [1] });
    expect(approvedTemplate("cohort_app_v1")?.buttons.map((button) => button.kind)).toEqual(["app", "stop"]);
    for (const name of COHORT_TEMPLATES) expect(AWAITING_APPROVAL.has(name), name).toBe(false);
  });
});

describe("a text's next version", () => {
  const pairs = Object.entries(NEXT_VERSION).flatMap(([name, next]) =>
    isKnownTemplate(name) && isKnownTemplate(next) ? [{ name, next }] : [],
  );
  const numbers = (text: string) => [...new Set([...text.matchAll(VARIABLES)].map((match) => Number(match[1])))].sort();

  it("is sent once WhatsApp has approved it, and until then the one before it is", () => {
    for (const { name, next } of pairs) {
      const newer = versionsOf(next);
      expect(inForce(name, new Set(newer)), name).toBe(name);
      expect(inForce(name, new Set(newer.slice(1))), name).toBe(next);
      expect(inForce(name, new Set()), name).toBe(newer.at(-1));
    }
    expect(versionsOf("tryon_result_v1")).toEqual(["tryon_result_v1", "tryon_result_v2", "tryon_result_v3"]);
    expect(inForce("tryon_result_v1", new Set(["tryon_result_v2"]))).toBe("tryon_result_v3");
    expect(inForce("visit_booked_v1")).toBe("visit_booked_v1");
  });

  it("takes no param the one before it lacks, in the same category, with the same picture and buttons, but for the look's link", () => {
    for (const { name, next } of pairs) {
      const [before, after] = [approvedTemplate(name), approvedTemplate(next)];
      if (before === null || after === null) throw new Error(`${next} is not submitted`);
      const had = numbers(TEMPLATES[name]);
      expect(had, next).toEqual(expect.arrayContaining(numbers(TEMPLATES[next])));
      expect(after.category, next).toBe(before.category);
      expect(after.imageHeader, next).toBe(before.imageHeader);
      const kinds = [before, after].map(({ buttons }) => buttons.map((button) => button.kind));
      expect(kinds[1], next).toEqual(next === "tryon_result_v3" ? [] : kinds[0]);
    }
  });

  // Out of the list before its Hindi is approved, it would go in English to someone who reads Hindi.
  it("has Hindi words where the one before it does, and waits for those to be approved too", () => {
    for (const { name, next } of pairs) {
      expect(HINDI_TEXTS[next] === undefined, next).toBe(HINDI_TEXTS[name] === undefined);
      if (HINDI_APPROVED.has(name) && !AWAITING_APPROVAL.has(next)) expect(HINDI_APPROVED.has(next), next).toBe(true);
    }
  });
});

describe("the templates about a service of someone's own hair patch", () => {
  const OWN = (Object.keys(TEMPLATES) as (keyof typeof TEMPLATES)[]).filter((name) => name.startsWith("own_patch_"));

  it("say no price and are approved, the two that ask for a booking as marketing with a link to make one", () => {
    expect(OWN).toHaveLength(6);
    for (const name of OWN) {
      expect(TEMPLATES[name], name).not.toMatch(/Rs\.|\{\{6\}\}/);
      expect(AWAITING_APPROVAL.has(name), name).toBe(false);
      const asks = name === "own_patch_welcome_v1" || name === "own_patch_nudge_v1";
      expect(approvedTemplate(name)?.category, name).toBe(asks ? "marketing" : "utility");
      const buttons = approvedTemplate(name)?.buttons.map((button) => button.kind);
      if (asks) expect(buttons, name).toEqual(["link", "stop"]);
    }
  });
});

describe("the templates submitted in Hindi", () => {
  const pairs = SUBMITTED_TEMPLATES.hi.map((hindi) => ({ hindi, english: approvedTemplate(hindi.name) }));

  it("are every text that has Hindi words, and each one sent in Hindi is among them", () => {
    expect(pairs.map(({ hindi }) => hindi.name).sort()).toEqual(Object.keys(HINDI_TEXTS).sort());
    for (const name of HINDI_APPROVED) expect(approvedTemplate(name, "hi"), name).not.toBeNull();
  });

  it("take the params their English takes, in the same category, with the same buttons", () => {
    const kinds = (template: (typeof pairs)[number]["english"]) => template?.buttons.map((button) => button.kind);
    for (const { hindi, english } of pairs) {
      expect([...hindi.takes].sort(), hindi.name).toEqual([...(english?.takes ?? [])].sort());
      expect(hindi.category, hindi.name).toBe(english?.category);
      expect(hindi.imageHeader, hindi.name).toBe(english?.imageHeader);
      expect(kinds(hindi), hindi.name).toEqual(kinds(english));
    }
  });

  it("have their words and buttons in Hindi, each button within WhatsApp's 25 characters", () => {
    for (const { hindi } of pairs) {
      expect(hindi.body, hindi.name).toMatch(/^नमस्ते \{\{1\}\}, /);
      for (const button of hindi.buttons) {
        if (!("label" in button)) continue;
        expect(button.label, hindi.name).toMatch(/[ऀ-ॿ]/);
        expect(button.label.length, hindi.name).toBeLessThanOrEqual(25);
      }
    }
  });
});
