// What the review asks the client to tick before Pay: the reminder and the agreement to the terms.

import { Checkbox } from "@maneman/ui/Field";
import { ConsentLine } from "@maneman/ui/ConsentLine";
import { TextLink } from "@maneman/ui/TextLink";
import { CLIENT_WORDS } from "@maneman/web-kit/client-words";
import { booking, LEGAL_URLS } from "../../content.ts";
import { noticeUrl } from "../../lib/notices.ts";
import styles from "../booking.module.css";

/** The reminder box's words: a yes to WhatsApp about the visit, with its link to the notice. */
function RemindLine() {
  return (
    <ConsentLine
      line={{ says: booking.pay.remind, link: null }}
      href={noticeUrl("whatsapp")}
      more={CLIENT_WORDS.noticeMore}
    />
  );
}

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
 * The review's ticks: the day-before reminder, where it is not on already, and a new booking's agreement. The agreement's
 * box is named by its line alone: only the links in it open a new tab, and they say so themselves.
 */
export function Agreements(props: {
  askToRemind: boolean;
  remind: boolean;
  onRemind: (remind: boolean) => void;
  asksAgreement: boolean;
  agreed: boolean;
  onAgree: (agreed: boolean) => void;
}) {
  return (
    <>
      {props.askToRemind && (
        <Checkbox
          className={styles.remind}
          label={<RemindLine />}
          checked={props.remind}
          onChange={(event) => {
            props.onRemind(event.target.checked);
          }}
        />
      )}
      {props.asksAgreement && (
        <Checkbox
          className={styles.remind}
          label={<AgreeLine />}
          aria-label={Object.values(booking.pay.agree).join("")}
          checked={props.agreed}
          onChange={(event) => {
            props.onAgree(event.target.checked);
          }}
        />
      )}
    </>
  );
}
