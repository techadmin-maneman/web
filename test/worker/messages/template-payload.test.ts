// What MSG91 is given for a template WhatsApp is to approve: the text, samples for its reviewers in the text's own order,
// and each button's address.

import { describe, expect, it } from "vitest";
import { approvedTemplate, SUBMITTED_TEMPLATES, type TemplateForm } from "../../../src/config/approved-templates.ts";
import type { TemplateName } from "../../../src/config/message-templates.ts";
import { samplesOf } from "../../../src/domain/messages/template-samples.ts";
import { templatePayload } from "../../../src/providers/messaging/template-payload.ts";

const NUMBER = "919800000000";
const ORIGIN = "https://site.test";

function payloadOf(name: TemplateName, changes: Partial<TemplateForm> = {}, filedUnder?: string): object {
  const template = approvedTemplate(name, changes.language ?? "en");
  if (template === null) throw new Error(`${name} is not submitted`);
  const samples = samplesOf(name, template.language);
  return templatePayload(
    { ...template, ...changes },
    { integratedNumber: NUMBER, origin: ORIGIN, samples, filedUnder },
  );
}

describe("a template as MSG91 takes it", () => {
  it("has its text, its samples in the text's order, and an address its reviewers can open for each button", () => {
    const words: Partial<TemplateForm> = {
      name: "launch_alert_v1_w2_ab12",
      body: "{{1}} is ours now, {{2}}.",
      takes: [2, 1],
    };
    expect(payloadOf("launch_alert_v1", words)).toEqual({
      integrated_number: NUMBER,
      template_name: "launch_alert_v1_w2_ab12",
      language: "en",
      category: "UTILITY",
      button_url: false,
      components: [
        {
          type: "BODY",
          text: "{{1}} is ours now, {{2}}.",
          example: { body_text: [["Bandra, Mumbai", "Rohit"]] },
        },
        {
          type: "BUTTONS",
          buttons: [
            {
              type: "URL",
              text: "Book a consultation",
              url: `${ORIGIN}/{{1}}`,
              example: ["https://maneman.in/book"],
            },
            { type: "URL", text: "Stop these messages", url: `${ORIGIN}/{{1}}`, example: [`${ORIGIN}/stop`] },
          ],
        },
      ],
    });
  });

  it("shows a picture where the message has one, and a reply as a reply", () => {
    expect(payloadOf("tryon_result_v2")).toMatchObject({
      components: [
        { type: "HEADER", format: "IMAGE", example: { header_handle: [`${ORIGIN}/images/invite-house.jpg`] } },
        { type: "BODY" },
        { type: "BUTTONS" },
      ],
    });
    expect(payloadOf("hair_questions_v1")).toMatchObject({
      components: [{ type: "BODY" }, { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY" }, { type: "URL" }] }],
    });
  });

  it("is filed as asked, or as WhatsApp files its other language already", () => {
    expect(payloadOf("fit_nudge_v1")).toMatchObject({ category: "MARKETING" });
    expect(payloadOf("visit_reminder_v1", {}, "MARKETING")).toMatchObject({ category: "MARKETING" });
  });

  it("leaves a login code's words to WhatsApp", () => {
    expect(payloadOf("login_code_v1")).toMatchObject({
      category: "AUTHENTICATION",
      components: [{ type: "BODY", add_security_recommendation: true }, { type: "FOOTER" }, { type: "BUTTONS" }],
    });
  });

  it.each([...SUBMITTED_TEMPLATES.en, ...SUBMITTED_TEMPLATES.hi].filter((each) => each.takes.length > 0))(
    "gives WhatsApp's reviewers a sample of every detail in $name, $language",
    (template) => {
      const samples = samplesOf(template.name, template.language);
      expect(template.takes.filter((position) => samples[position - 1] === undefined)).toEqual([]);
    },
  );
});
