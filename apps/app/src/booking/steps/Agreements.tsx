// What the review asks the client to tick before Pay: the agreement to the terms.

import { Checkbox } from "@maneman/ui/Field";
import { TextLink } from "@maneman/ui/TextLink";
import { booking, LEGAL_URLS } from "../../content.ts";
import styles from "../booking.module.css";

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

/** A new booking's agreement. Its box is named by its line alone: only the links in it open a new tab, and they say so themselves. */
export function Agreement(props: { agreed: boolean; missed: boolean; onAgree: (agreed: boolean) => void }) {
  return (
    <Checkbox
      className={styles.agree}
      label={<AgreeLine />}
      aria-label={Object.values(booking.pay.agree).join("")}
      checked={props.agreed}
      aria-invalid={props.missed || undefined}
      onChange={(event) => {
        props.onAgree(event.target.checked);
      }}
    />
  );
}
