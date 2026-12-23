// A template as MSG91's API takes it for WhatsApp's approval (docs/decisions/0114-whatsapp-business-platform-through-msg91.md):
// one the code holds, submitted by scripts/ops/whatsapp-templates.ts, and the new words ops give a message
// (docs/decisions/0442-new-wording-goes-to-whatsapp.md).

import { approvedParams, type ApprovedButton, type TemplateForm } from "../../config/approved-templates.ts";
import { CLIENT_ORIGIN } from "../../config/environments.ts";
import { GOOGLE_REVIEW_LINK } from "../../config/reviews.ts";

/** How long a login code lasts, which its template says (login_code_v1). */
const CODE_MINUTES = 10;

export interface TemplateSubmission {
  /** The number it is approved for, as MSG91 has it. */
  readonly integratedNumber: string;
  /** Our site's address, which a button's address starts with. */
  readonly origin: string;
  /** What each of the message's params might say, for WhatsApp's reviewers, in our order. */
  readonly samples: readonly string[];
  /** The category WhatsApp files it under already for its other language, since the two must match. */
  readonly filedUnder?: string | undefined;
}

/** A button as MSG91's API takes it, with an address its reviewers can open. */
function buttonOf(button: ApprovedButton, { origin, samples }: TemplateSubmission): object {
  if (button.kind === "copy_code") return { type: "OTP", otp_type: "COPY_CODE", text: "Copy code" };
  if (button.kind === "reply") return { type: "QUICK_REPLY", text: button.label };
  if (button.kind === "app") return { type: "URL", text: button.label, url: CLIENT_ORIGIN.production };
  if (button.kind === "review") return { type: "URL", text: button.label, url: GOOGLE_REVIEW_LINK ?? origin };
  const sample = button.kind === "stop" ? `${origin}/stop` : (samples[button.param - 1] ?? origin);
  return { type: "URL", text: button.label, url: `${origin}/{{1}}`, example: [sample] };
}

/** The template as MSG91's API takes it: WhatsApp's own words for a login code, else our body and its samples. */
export function templatePayload(template: TemplateForm, submission: TemplateSubmission): object {
  const { integratedNumber, origin, samples, filedUnder = template.category.toUpperCase() } = submission;
  const head = { integrated_number: integratedNumber, template_name: template.name, language: template.language };
  const buttons = template.buttons.map((button) => buttonOf(button, submission));
  if (template.category === "authentication") {
    return {
      ...head,
      category: "AUTHENTICATION",
      components: [
        { type: "BODY", add_security_recommendation: true },
        { type: "FOOTER", code_expiration_minutes: CODE_MINUTES },
        { type: "BUTTONS", buttons },
      ],
    };
  }
  const ordered = approvedParams(template, samples) ?? [];
  const components: object[] = [];
  if (template.imageHeader) {
    // The image WhatsApp's reviewers see in the try-on's look's place.
    const look = `${origin}/images/invite-house.jpg`;
    components.push({ type: "HEADER", format: "IMAGE", example: { header_handle: [look] } });
  }
  components.push({
    type: "BODY",
    text: template.body,
    ...(ordered.length > 0 ? { example: { body_text: [ordered] } } : {}),
  });
  if (buttons.length > 0) components.push({ type: "BUTTONS", buttons });
  return { ...head, category: filedUnder, button_url: false, components };
}
