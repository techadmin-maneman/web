// The settings of booking by start time (docs/decisions/0210-booking-by-start-time.md), in the Rules table of
// ./ops-settings.ts: the starts, the arrival window and the day's limits; which visits may be booked for today; a
// city's working hours; the drive estimate; and who of the technicians takes a visit.

import { HOUR_OF_DAY } from "../config/setting-units.ts";
import { DRIVE_ESTIMATE, DRIVE_ESTIMATE_KEYS, driveEstimateConflicts } from "./drive-estimate.ts";
import { TECHNICIAN_RADIUS_KM } from "./reach.ts";
import { ONE_VISIT_MINUTES } from "./one-visit.ts";
import { ALLOTMENT, ALLOTMENT_KEYS } from "./allotment.ts";
import { STEERING, STEERING_KEYS } from "./steering.ts";
import {
  DRIVE_LEARNING,
  DRIVE_LEARNING_KEYS,
  DRIVE_TIMES,
  DRIVE_TIMES_CHOICES,
  DRIVE_TIMES_KEYS,
} from "./learned-drives.ts";
import type { OpsSetting } from "./ops-settings.ts";
import {
  BOOKING_RULE_KEYS,
  BOOKING_RULES,
  bookingRuleConflicts,
  SAME_DAY_BOOKING,
  SAME_DAY_CHOICES,
  SAME_DAY_KEYS,
  WORKING_HOURS,
  WORKING_HOURS_KEYS,
  workingHoursConflicts,
} from "./start-times.ts";

export const BOOKING_SETTINGS = [
  {
    name: "booking_rules",
    title: "Start times",
    note: "How far apart the starts clients pick from are, how long after one a technician may arrive, and what each day holds.",
    unit: "minutes",
    min: 0,
    max: 120,
    keys: BOOKING_RULE_KEYS,
    bounds: {
      step: { min: 15, max: 60 },
      arrival: { min: 0, max: 120 },
      wrap_up: { min: 0, max: 60 },
      lead: { min: 1, max: 24, unit: "hours" },
      break: { min: 0, max: 90 },
      break_from: { min: 10, max: 16, unit: HOUR_OF_DAY },
      break_to: { min: 11, max: 18, unit: HOUR_OF_DAY },
      visits: { min: 1, max: 12, unit: "visits" },
      fits: { min: 0, max: 6, unit: "fits" },
    },
    fallback: BOOKING_RULES,
    conflicts: (value) => bookingRuleConflicts(value),
  },
  {
    name: "same_day_booking",
    title: "Booking for today",
    note: "Which visits a client may book for today, from the lead time on.",
    keys: SAME_DAY_KEYS,
    choices: Object.fromEntries(SAME_DAY_KEYS.map((type) => [type, SAME_DAY_CHOICES])),
    fallback: SAME_DAY_BOOKING,
  },
  {
    name: "working_hours",
    title: "Working hours",
    note: "The day a technician works when they have no week of their own.",
    unit: HOUR_OF_DAY,
    min: 5,
    max: 23,
    keys: WORKING_HOURS_KEYS,
    bounds: { opens: { min: 5, max: 12 }, closes: { min: 12, max: 23 } },
    fallback: WORKING_HOURS,
    conflicts: (value) => workingHoursConflicts(value),
  },
  {
    name: "drive_estimate",
    title: "Drive estimate",
    note: "How drives between visits are estimated: the road against the straight line, the speeds in and out of the rush, and the time to park.",
    unit: "minutes",
    min: 0,
    max: 300,
    keys: DRIVE_ESTIMATE_KEYS,
    bounds: {
      road_factor: { min: 100, max: 300, unit: "% of the straight line" },
      peak_kmh: { min: 5, max: 60, unit: "km/h" },
      offpeak_kmh: { min: 5, max: 80, unit: "km/h" },
      parking: { min: 0, max: 30 },
      least: { min: 0, max: 60 },
      morning_from: { min: 5, max: 12, unit: HOUR_OF_DAY },
      morning_to: { min: 6, max: 13, unit: HOUR_OF_DAY },
      evening_from: { min: 13, max: 22, unit: HOUR_OF_DAY },
      evening_to: { min: 14, max: 23, unit: HOUR_OF_DAY },
    },
    fallback: DRIVE_ESTIMATE,
    conflicts: (value) => driveEstimateConflicts(value),
  },
  {
    // docs/decisions/0105-a-consultation-and-fit-in-one-visit.md; the site's words follow it (ADR 0346).
    name: "one_visit_minutes",
    title: "Consultation and fit",
    note: "How long a consultation and fit in one visit is booked for. The site says this length.",
    unit: "minutes",
    min: 60,
    max: 300,
    keys: null,
    fallback: ONE_VISIT_MINUTES,
  },
  {
    // A technician's own radius, set on their page, comes first (docs/decisions/0289-who-takes-a-visit.md).
    name: "technician_radius_km",
    title: "Technician radius",
    note: "How far from home, in a straight line, a technician takes visits, unless their own is set.",
    unit: "km",
    min: 1,
    max: 60,
    keys: null,
    fallback: TECHNICIAN_RADIUS_KM,
  },
  {
    name: "allotment",
    title: "Who takes a visit",
    note: "The technician a visit costs least goes. Each of these counts as minutes of driving.",
    unit: "minutes",
    min: 0,
    max: 480,
    keys: ALLOTMENT_KEYS,
    bounds: {
      overflow: { min: 100, max: 300, unit: "% of the radius" },
      overflow_cost: { min: 0, max: 240, unit: "minutes of driving" },
      stockroom_cost: { min: 0, max: 240, unit: "minutes of driving" },
      no_piece_cost: { min: 0, max: 480, unit: "minutes of driving" },
      share_cost: { min: 0, max: 60, unit: "minutes of driving" },
    },
    fallback: ALLOTMENT,
  },
  {
    name: "steering",
    title: "Times offered to clients",
    note: "The times that cost least, as Who takes a visit counts them, are marked Recommended in the app; a time adding more driving than the day’s best, by more than this, is not offered to clients, unless it is the day’s last. Ops see every time.",
    unit: "minutes",
    min: 0,
    max: 240,
    keys: STEERING_KEYS,
    bounds: {
      recommended: { min: 0, max: 10, unit: "times a day" },
      drive_cap: { min: 5, max: 240, unit: "minutes beyond the day’s best" },
    },
    fallback: STEERING,
  },
  {
    name: "drive_times",
    title: "Drive times",
    note: "Whether booking and the evening’s plan use the drive times learned from our own drives, each city’s hour by hour where enough drives stand behind them, or the estimate only.",
    keys: DRIVE_TIMES_KEYS,
    choices: { use: DRIVE_TIMES_CHOICES },
    fallback: DRIVE_TIMES,
  },
  {
    name: "drive_learning",
    title: "Learning drive times",
    note: "How many of a city’s drives an hour needs before its learned time is used, how many weeks back drives are learned from, each night, and how far from its estimate a drive may be and still be learned from, as many times it or that fraction of it.",
    unit: "drives",
    min: 2,
    max: 200,
    keys: DRIVE_LEARNING_KEYS,
    bounds: {
      min_drives: { min: 5, max: 200, unit: "drives" },
      weeks: { min: 2, max: 26, unit: "weeks" },
      spread: { min: 2, max: 6, unit: "times the estimate" },
    },
    fallback: DRIVE_LEARNING,
  },
] as const satisfies readonly OpsSetting[];
