// The client of ./clients.ts and the second record they were given, as a search finds it and as a merge reads the two.
// Every name and number is made up.

import type { OpsReply } from "../answer.ts";
import { CLIENT, RECORD } from "./clients.ts";

/** They wrote from their other number, and were kept as a lead. */
export const OTHER = { id: "22000000-0000-4000-8000-000000000021", name: "Rohit M", mobile: "+919810005521" };

const FOUND_AS = {
  next_visit: null,
  under_way: false,
  not_a_client: false,
  in_clients: false,
  second_number: null,
  city: null,
  same_address: false,
};

/** Their other record, another client of nearly their name, and someone who has given none. */
export const OTHERS = {
  clients: [
    { ...FOUND_AS, ...OTHER, stage: "lead", city: "Gurgaon", same_address: true },
    {
      ...FOUND_AS,
      ...{ id: "22000000-0000-4000-8000-000000000022", name: "Rohit Malik", mobile: "+919810006622" },
      ...{ stage: "fitted", in_clients: true, city: "Delhi" },
    },
    {
      ...FOUND_AS,
      ...{ id: "22000000-0000-4000-8000-000000000023", name: "", mobile: "+919810007723", stage: "lead" },
    },
  ],
  more: false,
} satisfies OpsReply<"/api/clients/find", "post">;

/** Whichever record is kept, their visits go to the client's address: the visit to come is there. */
const TOGETHER = { visits: 3, paid: 5_590_000, address: RECORD.address };

/** The two beside each other: the client they are, and the lead they were taken for. */
export const TO_MERGE = {
  records: [
    {
      ...CLIENT,
      second_numbers: [],
      visits: 3,
      paid: 5_590_000,
      client_since: "2026-11-03T06:00:00.000Z",
      lead_since: null,
      messages: 12,
      after: { name: CLIENT.name, mobile: CLIENT.mobile, second_numbers: [OTHER.mobile], ...TOGETHER },
    },
    {
      ...OTHER,
      second_numbers: [],
      visits: 0,
      paid: 0,
      client_since: null,
      lead_since: "2026-10-28T06:00:00.000Z",
      messages: 1,
      after: { name: OTHER.name, mobile: OTHER.mobile, second_numbers: [CLIENT.mobile], ...TOGETHER },
    },
  ],
} satisfies OpsReply<"/api/clients/{id}/merge/{other}">;

/** The client once the other record is merged into them, and the other once they are merged into it. */
export const MERGED = { ...RECORD, second_numbers: [OTHER.mobile] };
export const MERGED_INTO_OTHER = { ...RECORD, ...OTHER, second_numbers: [CLIENT.mobile] };
