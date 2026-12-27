// The person a form on the site is from (src/domain/booking/public-booking.ts): found by their number, or made, with the
// consent they gave on the page and the terms they agreed to there.

import type { ConsentSource } from "../../policy/consents.ts";
import { contactableByTyping, nameTyped } from "../clients/people.ts";
import { recordConsent, WITHDRAWAL_NOTICE } from "../privacy/consents.ts";
import { acceptTerms } from "../privacy/terms-acceptances.ts";
import { personOfNumber } from "../../lib/second-numbers.ts";

/** The person a form is from, and the writes that record them, the consent they gave and the terms they agreed to. */
interface FormPerson {
  readonly id: string;
  /** Run in one batch with what the form books, so a refusal leaves nothing behind. */
  readonly statements: D1PreparedStatement[];
}

/** The person who holds this number; null for a number nobody holds yet. */
export const personWithMobile = (db: D1Database, mobile: string): Promise<string | null> => personOfNumber(db, mobile);

/**
 * The person with this number, new or known, the consent they gave, on the page they gave it, and their agreement to
 * the terms and the privacy policy, which every form that books asks for. Its record names three places alone, so one
 * given inside WhatsApp is kept as the site's, whose words it is. A person we know keeps a name given with the
 * number proved (nameTyped, ../clients/people.ts).
 */
export function formPerson(
  db: D1Database,
  input: {
    knownId: string | null;
    mobile: string;
    name: string;
    /** Whether the number is theirs for certain: by its code, or as they wrote to us from it. */
    proved: boolean;
    testRecord: boolean;
    purpose: "whatsapp_visits" | "contact";
    notice: string;
    source: ConsentSource;
    ipHash: string | null;
    /** The form showed the terms beside its button; the waitlist inside WhatsApp, which books nothing, does not. */
    agreesToTerms?: boolean;
    now: Date;
  },
): FormPerson {
  const at = input.now.toISOString();
  const id = input.knownId ?? crypto.randomUUID();
  const person =
    input.knownId === null
      ? [
          db
            .prepare(
              `INSERT INTO people (id, created_at, mobile_e164, name, name_unproved, contactable, test_record)
               VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6)`,
            )
            .bind(id, at, input.mobile, input.name, input.proved ? 0 : 1, input.testRecord ? 1 : 0),
        ]
      : [
          input.proved
            ? db.prepare("UPDATE people SET contactable = 1 WHERE id = ?1").bind(id)
            : contactableByTyping(db, id),
          nameTyped(db, { mobile: input.mobile, name: input.name, proved: input.proved }),
        ];
  const consent = recordConsent(db, {
    person: { id },
    purpose: input.purpose,
    granted: true,
    notice: input.notice,
    source: input.source,
    rule: "always",
    ipHash: input.ipHash,
    givenAt: at,
    isTyped: !input.proved,
  });
  const terms = acceptTerms(db, {
    personId: id,
    source: input.source === "referral_landing" ? "referral_landing" : "site_booking",
    ipHash: input.ipHash,
    at,
  });
  // Typed by anyone: their ask, and the no to our messages it left, stand over it until the number is proved.
  const askStands =
    input.knownId === null || input.proved
      ? []
      : [
          recordConsent(db, {
            person: { id },
            purpose: input.purpose,
            granted: false,
            notice: WITHDRAWAL_NOTICE,
            source: "told_staff",
            rule: "if_asked_not_of_it",
            ipHash: null,
            givenAt: at,
          }).statement,
        ];
  return {
    id,
    statements: [...person, consent.statement, ...askStands, ...(input.agreesToTerms === false ? [] : [terms])],
  };
}
