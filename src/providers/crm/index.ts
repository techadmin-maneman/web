// The CRM, behind an interface. Callers use CrmProvider; only this file knows
// which implementation runs, and only src/providers/crm/zoho.ts knows Zoho.

import type { LossExtent, VisitWindow } from "../../config/booking.ts";
import type { BookingWindow } from "../../config/scheduling.ts";
import type { ZohoSettings } from "../../config/settings.ts";
import type { Plan } from "../../policy/one-visit.ts";
import { createZohoCrm } from "./zoho.ts";
import type { ZohoRequesterDependencies } from "../zoho-http.ts";
import { createStubCrm } from "./stub.ts";

export type LeadSource = "form" | "waitlist" | "tryon" | "whatsapp" | "phone" | "instagram";

/**
 * Statuses the sync sets. Ops move leads on from these by hand.
 * The last two are someone who wrote to us on WhatsApp (ADR 0396) and a caller ops took on the phone (ADR 0288), written
 * only once CRM_ORG_HAS_CARE_FIELDS is on.
 */
export const LEAD_STATUSES = [
  "New",
  "Waitlist",
  "Try-on — delivery only",
  "WhatsApp — answer in chat",
  "Phone — answer on the call",
] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

/** Everything a CRM record is built from; read from D1 at sync time. */
export interface CrmLead {
  readonly personId: string;
  readonly leadId: string;
  /** Their name, or what stands for it: the CRM takes no record without one. */
  readonly name: string;
  /** Null where their number is now another client's. */
  readonly mobileE164: string | null;
  readonly email: string | null;
  readonly source: LeadSource;
  readonly city: string | null;
  readonly firstChoiceWindow: VisitWindow | null;
  /** Null for a booking made on today's forms, which do not ask (migration 0025). */
  readonly lossExtent: LossExtent | null;
  readonly proposedVisitDate: string | null;
  /** The person has a contact consent: ops may call and message them. */
  readonly contactable: boolean;
  readonly tryOn: boolean;
  readonly utmSource: string | null;
  readonly utmCampaign: string | null;
  /** The code of the friend's invite the person came through; null for one who came on their own. */
  readonly inviteCode: string | null;
  /** The window a booking asked for, where the lead carries no choice of its own from the first form. */
  readonly askedWindow: BookingWindow | null;
  /** The start that booking held, an instant; null where it held none, as a request for ops does not. */
  readonly askedStart: string | null;
  /** What a booking asked for: the consultation alone, or with the fit in one visit; null where none did. */
  readonly plan: Plan | null;
  /** The discount code given for a consultation and fit in one visit; null for none. */
  readonly discountCode: string | null;
}

export interface CrmSyncResult {
  readonly crmLeadId: string;
  readonly created: boolean;
}

/** A person's details as they are now, after a change of name, number or address, or an invite ops attached. */
export interface CrmContact {
  readonly personId: string;
  /** Null where their number is now another client's: the record's is blanked. */
  readonly mobileE164: string | null;
  /** Their name, or what stands for it, so a number that stood for one goes with the number. */
  readonly name: string;
  /** The city of their current address; null where they have given none. */
  readonly city: string | null;
  /** The code of the invite they came through; null for none. */
  readonly inviteCode: string | null;
  /** Ops have just attached that invite, which the record is told of in a note, as a new lead's invite is. */
  readonly inviteAttached: boolean;
  /** Their last chat with Care, closed: India's date, and what it was about by LAST_CONTACT_REASONS; null for none. */
  readonly lastContact: { readonly date: string; readonly reason: string | null } | null;
  /** They asked us not to contact them, and it stands: the record's consent to it is taken back. */
  readonly askedNot: boolean;
}

export interface CrmProvider {
  /** Creates the person's CRM record, or updates it and adds a note. */
  syncLead(lead: CrmLead, knownCrmLeadId: string | null): Promise<CrmSyncResult>;
  /**
   * Blanks the record of a person erased, or merged into another record of
   * theirs: name, number and e-mail, and the consent to contact them, with a
   * note that says which. `found` is false when the CRM never had them.
   */
  erasePerson(personId: string, knownCrmLeadId: string | null, why?: "erased" | "merged"): Promise<{ found: boolean }>;
  /**
   * Blanks an erased client's Contact, the one Books' CRM integration made of their Books customer, and deletes it.
   * `found` is false when the CRM no longer has it.
   */
  eraseContact(contactId: string): Promise<{ found: boolean }>;
  /**
   * Writes a person's name and number, their address's city and the invite they
   * came through onto their record, with workflows off: nothing chases a client for
   * a change of number. An invite ops have just attached is noted as well. The
   * record's ID, or null when the CRM never had them.
   */
  updateContact(contact: CrmContact, knownCrmLeadId: string | null): Promise<{ crmLeadId: string | null }>;
}

export function createCrmProvider(zoho: ZohoSettings | null, deps: ZohoRequesterDependencies): CrmProvider {
  return zoho === null ? createStubCrm(deps.log) : createZohoCrm(zoho, deps);
}
