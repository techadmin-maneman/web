// The terms a page binds the visitor to, and the privacy policy, each a link: "Our Terms and Privacy Policy apply."
// Beneath a form's agreement it sits under the box's words; `alone`, on a flow's screen with no agreement of its own,
// where no footer carries the links, it takes the screen's own place: every screen of /book, the referral landing and
// the try-on links both. Each opens in a new tab, so what is typed or photographed stays. `onInk`: on the booked
// screen's navy.

import { TextLink } from "@maneman/ui/TextLink";
import { referral } from "../content/referral.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./LegalLinks.module.css";

export function LegalLinks(props: { alone?: string | undefined; onInk?: boolean }) {
  const words = referral.form.legal;
  return (
    <p
      class={[
        typeLook("caption", styles.legal),
        props.alone === undefined ? undefined : styles.alone,
        props.alone,
        props.onInk === true ? styles.onInk : undefined,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {words.before}
      <TextLink inline tone={props.onInk === true ? "onNavy" : "plain"} href="/terms" newTab>
        {words.terms}
      </TextLink>
      {words.between}
      <TextLink inline tone={props.onInk === true ? "onNavy" : "plain"} href="/privacy" newTab>
        {words.privacy}
      </TextLink>
      {words.after}
    </p>
  );
}
