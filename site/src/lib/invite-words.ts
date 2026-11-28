// What the invite landing says of its invite before anyone types: who it is from, the card beside it and what it
// earns. The site's Worker writes these into the page (site/src/worker.ts) and the island draws the same as it wakes
// (site/src/islands/invite/Landing.tsx), so the first paint is already the invite's.

import { inviteReward, referral } from "../content/referral.ts";
import type { Invite, ReferralReward } from "./api.ts";
import { cardPath, HOUSE_CARD, HOUSE_CARD_PAGE } from "./invite.ts";
import { fill } from "./text.ts";

export interface ArrivalWords {
  /** Who it is from; null for a code we do not know. */
  readonly from: string | null;
  readonly heading: string;
  /** What the invite earns each side, and its discount; null where it gives none. */
  readonly offer: string | null;
  readonly discount: string | null;
  /** The referrer's own card where they have one, else the house card's lighter file. */
  readonly card: { readonly src: string; readonly alt: string };
}

/** Who the invite is from: a partner, a client who agreed to be named, or no one named. */
function fromLine(name: string | null, partner: string | null): string {
  if (partner !== null) return fill(referral.arrival.partner, { partner });
  return name === null ? referral.arrival.unnamed : fill(referral.arrival.invited, { name });
}

export function arrivalWords(invite: Invite | null, pageReward: ReferralReward | null, code: string): ArrivalWords {
  const name = invite?.referrer_first_name ?? null;
  const reward = inviteReward(invite, pageReward);
  const unknown = invite?.state === "unknown";
  // Only a valid invite carries its visits; the API books any other without them.
  const credits = invite?.state === "valid";
  const card = invite === null ? HOUSE_CARD : cardPath(invite, code);
  const src = card === HOUSE_CARD ? HOUSE_CARD_PAGE : card;
  const { personal, house } = referral.arrival.card;
  const discount = unknown ? null : (invite?.discount ?? null);
  return {
    from: unknown ? null : fromLine(name, invite?.partner ?? null),
    // A code we do not know promises nothing the invite would have.
    heading: unknown ? referral.arrival.unknown.title : referral.arrival.title,
    offer: credits && reward !== null ? referral.arrival.offer(reward) : null,
    discount: discount === null ? null : referral.arrival.discount(discount),
    card: { src, alt: src === HOUSE_CARD_PAGE || name === null ? house : fill(personal, { name }) },
  };
}

/** Whether the Worker writes an invite's words in: all but a code we do not know, whose page the island lays out. */
export const drawnOnServer = (invite: Invite | null): invite is Invite => invite !== null && invite.state !== "unknown";
