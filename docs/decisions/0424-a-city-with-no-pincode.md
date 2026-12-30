# 0424. A person's city, and a place on the waitlist with no pincode

- Status: accepted, on the owner's approval of the drawn screens, 20 December 2026. Amended 29 December 2026 by [0479](0479-told-of-their-own-visit.md): points 3, 4 and 6: they hear of a launch unless they have said no.
- Date: 2026-12-20
- Topic: The ops console
- Amends [0413](0413-leads-for-growth.md): the city staff set is any city in India, and is set on the person's page alone
- Amends [0048](0048-referrals.md): someone may wait for a city, and not only for a pincode
- Amends [0220](0220-opening-a-city-from-india-posts-pincodes.md): the directory also says which city a pincode is in

## Context

Staff could set a lead's city only to one of ours or to "Somewhere else", so someone in Jaipur who wanted us was
nowhere anybody looked, and was never told when we came. The waitlist was kept by pincode alone, and its list named no
city for a pincode we do not hold.

## Decision

1. **A city is one people say, found by India Post's district** (`src/policy/india-cities.ts`): Gurugram's is Gurgaon,
   Gautam Buddha Nagar's is Noida, and most districts' is their own name. Staff find any of them, or any active city of
   ours, by typing it on "About them". Where we hold a pincode, its city in the service area wins.
2. **A city we do not serve puts the person on its waitlist** (`src/domain/booking/city-waitlist.ts`): an entry with a
   city and no pincode, one a person. There is none for someone with an address, nor for someone who already waits by a
   pincode in that city. Their place moves with their city, and ends once it is one we serve or they have an address.
   An address ends it by a trigger, so every way of writing one does. Whoever staff had already said is in such a city
   has a place from the day they said so (migration 0292), and switching a city off gives one to those said to be in it.
3. **They hear of a launch only where they have agreed to hear from us** (`launchConsentAtSql`): their latest word on
   news of launches is yes; or they never said, and agreed to be contacted on the site or to WhatsApp about their
   visits. Never those who left the launch box empty on the waitlist's form, turned our messages off, sent STOP, or
   told us not to contact them. The rule is read as the list is drawn, as a pincode is launched and as each message
   leaves, so a no since then stops it and a yes since then counts. Everyone else stays on the list as "Won't be told".
   A stop link on such a message records a no even from someone who had never given a yes, and the app's own switch for
   news of launches reads on for them, as does the console's record, so one tap stops it (`standingConsentsOf`).
4. **They hear once,** at the first pincode launched in their city, whose area the message names, and of one where two
   are launched at the same moment. Told, they wait no more; nor, once the city is served, does anyone who has not agreed
   to hear (`stillWaitsSql`). Their place is kept, so agreeing later puts them back, for the next pincode there.
5. **Joining by a pincode keeps the city it is in** on the entry, which the person's page shows where nothing says
   better: after an address, the city staff set, and any pincode of theirs in a city of ours.
6. **The expiry of records holds only for those who agreed to wait.** A place staff gave someone who never agreed to be
   contacted does not keep their record past its time. An entry by pincode keeps the record until a year after its area
   is launched, whatever its launch box said, so one at a pincode we never launch keeps it as long as the entry is there
   (`dormantPeople`). A year after the launch the entry goes, but where its launch box was left empty and they have not
   answered since: that no holds for any city set for them later, so the entry stays as long as their record does, and
   no longer keeps it (`dropLaunchedWaitlist`).

## Consequences

- `waitlist_entries.pincode` and `contact_consent_at` may be null (migration 0292, which makes the table again). While
  the release before is still serving it groups those with no pincode together on its list.
- Staff kept to a city no longer reach a lead they say is elsewhere, as before for "Somewhere else". A matter from a chat
  is not sent to a city we are not in, where no team would see it.
- Entries from before have their city from migration 0292, which says for itself what each district is called, held to
  `cityOfDistrict` by a test. One joined in the minutes before the new release serves has none until they join again: the
  list still names its district, and the person's page does not.
