// The Cohorts page's answers as the API gives them (src/routes/schemas/cohorts.ts): all seven cohorts of those who
// reached us, in the page's order, an empty one too; someone in a cohort of either kind; those of them to call; and what
// a message to them would do, and does. Every name and number is made up.

import type { OpsReply } from "../answer.ts";
import { isOneOf } from "../../../src/lib/one-of.ts";
import { LEAD_GROUP_IDS, REACHED_STATUSES, type LeadGroupId } from "../../../src/policy/lead-groups.ts";

type LeadGroupList = OpsReply<"/api/lead-groups">;
type Lead = OpsReply<"/api/lead-groups/{id}">["leads"][number];
type CohortMember = OpsReply<"/api/cohorts/{id}">["members"][number];
type CohortSendResult = OpsReply<"/api/cohorts/{id}/sends", "post">;

const NOBODY = { booked: 0, contacted: 0, not_contacted: 0, dont_contact: 0, lost: 0 };

/** Each cohort with the figures given for it, the rest with no one in them. */
export const leadGroups = (
  given: Readonly<Partial<Record<LeadGroupId, Partial<LeadGroupList["groups"][number]>>>> = {},
  before: LeadGroupList["before"] = null,
): LeadGroupList => ({
  groups: LEAD_GROUP_IDS.map((id) => ({ ...NOBODY, before: null, ...given[id], id })),
  before,
});

/** What any list shows of someone nobody has contacted, of whom we know only what is given. */
const PERSON = {
  name: "",
  mobile: null,
  status: "not_contacted",
  channel: "direct",
  campaign: null,
  joined_at: "2026-12-03T08:00:00.000Z",
  last: null,
  reach: "none",
} as const;

export const lead = (given: Partial<Lead> & Pick<Lead, "id">): Lead => ({
  ...PERSON,
  lead_group: "times",
  step: "new",
  visit_type: null,
  lost: null,
  place: null,
  ...given,
});

export const member = (given: Partial<CohortMember> & Pick<CohortMember, "id">): CohortMember => ({
  ...PERSON,
  city: null,
  stage: "lead",
  ...given,
});

type Person = Pick<Lead, "id" | "name" | "mobile" | "status" | "reach" | "last">;

/** How many of them stand each way, as a cohort's row counts them. */
export function standingOf(people: readonly Pick<Person, "status">[]) {
  const standing = { ...NOBODY };
  for (const { status } of people) standing[status] += 1;
  return standing;
}

/** Those of them to call, each where `cityOf` has them. */
export const callsOf = <Each extends Person>(people: readonly Each[], cityOf: (each: Each) => string | null) => ({
  calls: people
    .filter(({ status, reach }) => isOneOf(REACHED_STATUSES, status) && reach === "call")
    .map((each) => ({
      id: each.id,
      name: each.name,
      status: each.status,
      city: cityOf(each),
      mobile: each.mobile ?? "",
    })),
});

/** What a message is asked to do, as the console sends it. */
export interface SendAsked {
  readonly template: string;
  readonly confirm: boolean;
  readonly whom: string;
  readonly among?: readonly string[];
  readonly joined_from?: string;
  readonly joined_to?: string;
}

/** What it would do for these people, or of them for those named alone; `had` it already. */
function sendAnswer(
  people: readonly Person[],
  { among, confirm }: SendAsked,
  had: readonly string[] = [],
): CohortSendResult {
  const partOf = (status: Person["status"]) => {
    const these = people.filter((each) => each.status === status && (among?.includes(each.id) ?? true));
    const onWhatsApp = these.filter(({ reach }) => reach === "whatsapp");
    const held = onWhatsApp.filter(({ id }) => had.includes(id)).length;
    return {
      members: these.length,
      sending: onWhatsApp.length - held,
      to_call: these.filter(({ reach }) => reach === "call").length,
      had_it: held,
    };
  };
  return { not_contacted: partOf("not_contacted"), contacted: partOf("contacted"), sent: confirm };
}

const gets = (asked: SendAsked, { id, status, reach }: Person) =>
  reach === "whatsapp" &&
  isOneOf(REACHED_STATUSES, status) &&
  (asked.whom === "both" || asked.whom === status) &&
  (asked.among?.includes(id) ?? true);

/** The people as a confirmed send leaves them: those it went to are contacted, by it. */
function afterSend<Each extends Person>(people: readonly Each[], asked: SendAsked, at: string): Each[] {
  return people.map((each) =>
    gets(asked, each)
      ? { ...each, status: "contacted", last: { kind: "messaged", at, way: null, outcome: null } }
      : each,
  );
}

/**
 * A send or its count: what it is answered, and the people as it leaves them. `had` holds who had each template lately,
 * and is given those it goes to, so a count after it has them as sent it already.
 */
export function sendTo<Each extends Person>(
  people: readonly Each[],
  asked: SendAsked,
  had: Map<string, readonly string[]>,
  at: string,
): { readonly reply: CohortSendResult; readonly after: readonly Each[] } {
  const before = had.get(asked.template) ?? [];
  const reply = sendAnswer(people, asked, before);
  if (!asked.confirm) return { reply, after: people };
  had.set(asked.template, [...before, ...people.filter((each) => gets(asked, each)).map(({ id }) => id)]);
  return { reply, after: afterSend(people, asked, at) };
}
