# People on a campaign link open the people behind the count

- **Asked:** "What does People mean for campaign links?" (17 December 2026)
- **Area:** console
- **Size:** M

## Means

The People figure on a campaign link should open the list of the actual people attributed to that link, by name,
each opening their record. A person belongs to a link when their first contact with us came through it, and the
count shows the same people as the list.

## Now

- The Campaign links screen shows Visits and chats, and People: the separate people who came through the link and
  left a name or number (`apps/ops/src/campaign-links/CampaignLinksScreen.tsx`, `apps/ops/src/content/campaign-links.ts`).
- People counts anyone who ever touched the link, so one person can show under several links, and the column has no
  total for that reason (`CampaignLinksScreen.tsx`, the comment above the columns).
- The figure opens nothing.

## Change

- People counts only the people whose first contact came through the link.
- Pressing People opens those people in a drawer from the right, by name; each row opens the person's page.

## Not in scope

- Renaming the column or splitting it into leads and clients (offered, not chosen).
- Tagging a person to a link by hand: a separate ask.

## Done when

- On a link whose first-contact people are known, People shows their count and opens exactly those people.
- A person whose first contact came through link A and who later came through link B shows under A only.

## Questions asked

1. Was this only a question, or a change, such as renaming People or splitting it into leads and clients? **Answer:**
   "I want the people to link to actual people that are attributed to a particular campaign link"
2. Which people belong to a link's list? Options: 1. First contact came here; 2. Latest campaign was here; 3. Ever
   came through it; default 1, since it matches the attribution the console already stores. **Answer:** "First
   contact came here"

## Open

- A ticket written today ends Questions asked with the say-back and the owner's answer.
