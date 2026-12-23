// What an entry in the log touched, by the name a sentence or its details give it: the one the log's read found, or
// where a record is known by what it is rather than a name, as a closed day or a target is, the words for that.

import { plainRange } from "@maneman/web-kit/plain-date";
import { apiNow } from "@maneman/web-kit/clock";
import { listMonth, yearInIndia } from "@maneman/web-kit/dates";
import type { components } from "../api-schema.ts";
import { activity } from "../content/activity.ts";
import { clients } from "../content/clients.ts";
import { MESSAGES } from "../content/flows.ts";
import { settings } from "../content/settings.ts";
import { spend } from "../content/spend.ts";
import { targets } from "../content/targets.ts";
import { tasks } from "../content/tasks.ts";
import { alertTitle } from "../lib/alert-title.ts";
import { staffName } from "../lib/who.ts";

type Entry = components["schemas"]["ActivityEntry"];
type Touched = Pick<Entry, "action" | "subject" | "detail">;

const copy = activity;

/** A person or a record a sentence names, and the page the name opens: a client's, a visit's, a technician's. */
export interface Named {
  readonly words: string;
  readonly opens: { readonly kind: "client" | "visit" | "technician"; readonly id: string } | null;
}

/** Kinds of record whose own ID says nothing to a reader: a random one. */
const RANDOM = /^[0-9a-f]{8}-[0-9a-f]{4}-/i;

/** A client's records with no page of their own, each named by the client. */
const CLIENTS_OWN = new Set([
  "conversation",
  "deletion",
  "dispatch_move",
  "grievance",
  "hold",
  "move_proposal",
  "no_show_case",
  "no_show_dispute",
  "number_change",
  "referral",
  "remedy",
  "slot_hold",
]);

const textOf = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

/** A choice's words by its code, where the list still has it. */
const wordsFor = (named: Readonly<Partial<Record<string, string>>>, code: unknown): string | null =>
  typeof code === "string" && Object.hasOwn(named, code) ? (named[code] ?? null) : null;

/** The days closed or reopened: "14 to 16 Jan, Gurgaon"; one day of every city's, "1 Jan". */
function daysClosed({ subject, detail }: Touched): string | null {
  const from = textOf(detail?.from) ?? subject?.id;
  if (from === undefined) return null;
  const days = settings.blackouts.period(...plainRange(from, textOf(detail?.to) ?? from));
  const city = textOf(detail?.city);
  return city === null ? days : settings.blackouts.named(days, city);
}

/** A target by what it counts, its unit left out, and whose: "New clients in Gurgaon, Dec". */
function targetNamed({ subject }: Touched): string | null {
  const [month = "", city = "", measure = ""] = subject?.id.split("/") ?? [];
  const counts = wordsFor(targets.measures, measure)?.split(",")[0];
  return counts === undefined ? null : copy.target(counts, city, listMonth(month, yearInIndia(apiNow())));
}

/** The records known by what they are, by the action's group: the log has their IDs, and codes for the rest. */
const KNOWN_BY: Readonly<Partial<Record<string, (touched: Touched) => string | null>>> = {
  alert: ({ detail }) => {
    const kind = textOf(detail?.kind);
    return kind === null ? null : alertTitle(kind, detail?.unanswered === true);
  },
  blackout: daysClosed,
  consent: ({ detail }) => wordsFor(clients.consents.purposes, detail?.purpose),
  message_words: ({ subject, detail }) =>
    wordsFor(MESSAGES, `${textOf(detail?.flow) ?? ""}.${textOf(detail?.step) ?? ""}`) ?? subject?.label ?? null,
  spend: ({ subject, detail }) => wordsFor(spend.import.platforms, detail?.platform) ?? subject?.label ?? null,
  target: targetNamed,
  task: ({ detail }) => wordsFor(tasks.groups, detail?.group),
};

/** A record as a sentence or a row's details name it; none where it has no name a reader would know. */
export function recordNamed(touched: Touched): Named | null {
  const known = KNOWN_BY[touched.action.split(".")[0] ?? ""];
  if (known !== undefined) {
    const words = known(touched);
    return words === null ? null : { words, opens: null };
  }
  const { subject } = touched;
  if (subject === null) return null;
  const { kind, id, label } = subject;
  if (kind === "person" || kind === "client") return { words: label ?? copy.someClient, opens: { kind: "client", id } };
  if (kind === "appointment" || kind === "visit") {
    return { words: label ?? copy.someClient, opens: { kind: "visit", id } };
  }
  if (kind === "technician") return { words: label ?? copy.someTechnician, opens: { kind: "technician", id } };
  if (CLIENTS_OWN.has(kind)) return { words: label ?? copy.someClient, opens: null };
  if (kind === "leave_request") return { words: label ?? copy.someTechnician, opens: null };
  if (kind === "staff") return { words: label ?? staffName(id), opens: null };
  const words = label ?? (RANDOM.test(id) ? null : id);
  return words === null ? null : { words, opens: null };
}
