// Areas: the areas people wait for, a launch's preview and confirmation, and a pincode added to the service area.

import type { OpsReply } from "../answer.ts";

export const AREAS = {
  areas: [
    {
      pincode: "400050",
      area: "Bandra W",
      city: "Mumbai",
      place: "Mumbai",
      served: false,
      launched_at: null,
      waiting: 117,
      oldest: "2027-02-04T06:00:00.000Z",
      referred: 31,
      alerts: 84,
    },
    {
      pincode: "400026",
      area: "Cumballa",
      city: "Mumbai",
      place: "Mumbai",
      served: false,
      launched_at: null,
      waiting: 64,
      oldest: "2027-03-19T06:00:00.000Z",
      referred: 12,
      alerts: 41,
    },
    {
      pincode: "122018",
      area: "Sector 65",
      city: "Gurgaon",
      place: "Gurgaon",
      served: true,
      launched_at: "2026-11-01T06:00:00.000Z",
      waiting: 4,
      oldest: "2027-05-11T06:00:00.000Z",
      referred: 1,
      alerts: 2,
    },
  ],
  more: false,
  cities: ["Gurgaon", "Delhi", "Mumbai", "Bengaluru"],
} satisfies OpsReply<"/api/waitlist">;

/** A pincode people wait in that the service area does not hold: it has no area and no city of ours until it is added. */
export const UNHELD = {
  pincode: "560001",
  area: null,
  city: null,
  place: "Bengaluru",
  served: false,
  launched_at: null,
  waiting: 3,
  oldest: "2027-04-02T06:00:00.000Z",
  referred: 0,
  alerts: 2,
} satisfies OpsReply<"/api/waitlist">["areas"][number];

/** That pincode, once added. */
export const ADDED = {
  pincode: "560001",
  area: "MG Road",
  neighbourhoods: [],
  city: "Bengaluru",
  served: false,
  launch_on: null,
  waiting: 3,
  to_alert: 2,
  paused_until: null,
  deletable: false,
} satisfies OpsReply<"/api/pincodes", "post", 201>;

/** Those who gave Mumbai and no pincode, as their row counts them, and by name. */
export const IN_MUMBAI = {
  pincode: null,
  area: null,
  city: "Mumbai",
  place: "Mumbai",
  served: false,
  launched_at: null,
  waiting: 3,
  oldest: "2027-05-03T06:00:00.000Z",
  referred: 0,
  alerts: 1,
} satisfies OpsReply<"/api/waitlist">["areas"][number];

export const MUMBAI_PEOPLE = {
  people: [
    {
      id: "a1b2c3d4-0000-4000-8000-000000000001",
      name: "Aditya Rao",
      mobile: "+919810004511",
      is_lead: true,
      added_at: "2027-05-03T06:00:00.000Z",
      hears: true,
    },
    {
      id: "a1b2c3d4-0000-4000-8000-000000000002",
      name: "Manoj Pillai",
      mobile: "+919810004512",
      is_lead: false,
      added_at: "2027-05-09T06:00:00.000Z",
      hears: false,
    },
    {
      id: "a1b2c3d4-0000-4000-8000-000000000003",
      name: "",
      mobile: "+919810004513",
      is_lead: true,
      added_at: "2027-05-12T06:00:00.000Z",
      hears: false,
    },
  ],
} satisfies OpsReply<"/api/waitlist/people">;

export const PREVIEW = {
  pincode: "400050",
  waiting: 117,
  in_city: 0,
  alerts: 84,
  launched: false,
  city_off: false,
} satisfies OpsReply<"/api/pincodes/{pin}/launch", "post">;

export const LAUNCHED = {
  pincode: "400050",
  waiting: 117,
  in_city: 0,
  alerts: 84,
  launched: true,
  city_off: false,
} satisfies OpsReply<"/api/pincodes/{pin}/launch", "post">;
