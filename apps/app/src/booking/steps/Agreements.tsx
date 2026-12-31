// What the review asks the client to tick before Pay: the agreement to the terms.

import { Card } from "@maneman/ui/Card";
import { Checkbox } from "@maneman/ui/Field";
import { TextLink } from "@maneman/ui/TextLink";
import { booking, LEGAL_URLS } from "../../content.ts";
import { Marked } from "../../frame/Marked.tsx";

/** "I agree to the Terms and Conditions and the Privacy Policy.", each a link to the site's page, in a new tab. */
function AgreeLine() {
  const words = booking.pay.agree;
  const urls = LEGAL_URLS[import.meta.env.MM_ENV];
  return (
    <span>
      {words.before}
      <TextLink inline newTab href={urls.terms}>
        {words.terms}
      </TextLink>
      {words.between}
      <TextLink inline newTab href={urls.privacy}>
        {words.privacy}
      </TextLink>
      {words.after}
    </span>
  );
}

/**
 * A new booking's agreement, on a card. Its box is named by its line alone: only the links in it open a new tab, and they
 * say so themselves. `missing`: what a press on Pay found it still wants.
 */
export function Agreement(props: { agreed: boolean; missing: string | null; onAgree: (agreed: boolean) => void }) {
  return (
    <Card>
      <Marked words={props.missing}>
        <Checkbox
          label={<AgreeLine />}
          aria-label={Object.values(booking.pay.agree).join("")}
          checked={props.agreed}
          aria-invalid={props.missing !== null || undefined}
          onChange={(event) => {
            props.onAgree(event.target.checked);
          }}
        />
      </Marked>
    </Card>
  );
}
