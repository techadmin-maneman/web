// The agreement every form that books asks for, a box the visitor ticks themselves: kept with the versions of the terms
// and the privacy policy the site publishes (src/domain/privacy/terms-acceptances.ts).

import { z } from "@hono/zod-openapi";
import { LANDING_LINE } from "../../config/notices.ts";

export const TermsSchema = z.literal(true).openapi({
  description:
    '"I agree to the Terms and Conditions and the Privacy Policy." Required, and recorded with their versions.',
});

/** The line the agreement was given under where it was not /book's own boxes: a city page's hero form's one line. */
export const LandingLineSchema = z
  .literal(LANDING_LINE.version)
  .optional()
  .openapi({
    description:
      "The line the visitor agreed under where it was not the form's own boxes: a city page's hero form's one line, " +
      '"By booking, you agree to our Terms and Privacy Policy, and to WhatsApp updates." Without it, the boxes.',
  });
