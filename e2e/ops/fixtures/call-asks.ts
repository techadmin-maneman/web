// Calls that wait for Growth's yes, as Tasks lists them, and what each is decided by. Every name and number is made up;
// all are read at 10:30 am in India on 22 September 2027 (TASKS_READ_ON).

import { fails, json, type Answer, type OpsReply } from "../answer.ts";
import { keptBoard, PLAIN } from "../tasks-fixtures.ts";
import { signedInLocally } from "./whoami.ts";

export const ASK = "GET /api/call-asks/{id}";
export const DECIDE = "POST /api/call-asks/{id}/decision";

type Board = OpsReply<"/api/tasks">;
export type Ask = OpsReply<"/api/call-asks/{id}">;
export type Stands = OpsReply<"/api/call-asks/{id}/decision", "post">;

export const ROHIT = { id: "11000000-0000-4000-8000-000000000471", name: "Rohit Malhotra" };
export const VIKRAM = { id: "11000000-0000-4000-8000-000000000472", name: "Vikram Sethi" };

const waiting = { group: "call_this_number", flow: "new_lead", flow_name: "New lead" } as const;

export const ASKS: Board = {
  ...{ overdue: 0, truncated: false, low_stock_places: 0, stock_to_send: 0, snoozed: [], lapsed: 0 },
  staff: ["karan.bedi@maneman.test", "neha.kapoor@maneman.test", "ops@localhost"],
  groups: [
    {
      ...{ group: "call_this_number", count: 2, ...PLAIN },
      tasks: [
        {
          id: "97000000-0000-4000-8000-000000000471",
          person: ROHIT,
          facts: { ...waiting, step: "first_call", nth: 1, channel: "meta_ads" },
          detail: null,
          since: "2027-09-22T04:35:00.000Z",
          due: "2027-09-22T09:30:00.000Z",
          owner: null,
        },
        {
          id: "97000000-0000-4000-8000-000000000472",
          person: VIKRAM,
          facts: { ...waiting, step: "second_call", nth: 2, channel: "google_ads" },
          detail: null,
          since: "2027-09-22T03:35:00.000Z",
          due: "2027-09-23T06:30:00.000Z",
          owner: "neha.kapoor@maneman.test",
        },
      ],
    },
  ],
};

export const ROHITS: Ask = {
  mobile: "+919000004471",
  channel: "meta_ads",
  campaign: "Gurgaon hair patch",
  left: { at: "2027-09-22T04:05:00.000Z", source: "form" },
  pincode: "122002",
  city: "Gurgaon",
  loss_extent: "crown",
  says: {
    en: "Hello, am I speaking to Rohit?\nThis is the assistant from Mane Man. You left us your number. Is now a good time?\nWould you like a free demo at home?\nWhich day suits you?\nThank you. We’ll send the details on WhatsApp.",
    hi: "नमस्ते, क्या मैं रोहित से बात कर रही हूँ?\nमैं Mane Man की असिस्टेंट हूँ। आपने हमें अपना नंबर दिया था। क्या अभी ठीक समय है?\nक्या आप घर पर मुफ़्त डेमो चाहेंगे?\nकौन सा दिन ठीक रहेगा?\nधन्यवाद। जानकारी WhatsApp पर भेज देंगे।",
  },
};

/**
 * Tasks as the API keeps it: whatever is answered, a task pressed is on the board no longer. Who is signed in is said
 * here, as "You decided" and Take wait for it, and the local API every spec shares can be slow to answer.
 */
export function asking({ ask = ROHITS, board = ASKS }: { ask?: Ask; board?: Board } = {}) {
  const kept = keptBoard(board);
  const sent: unknown[] = [];
  /** Each press is noted, waits for `until`, and is answered with how the ask stands. */
  const stands =
    (reply: Stands | "not_found", until?: Promise<unknown>): Answer =>
    async (route) => {
      sent.push(route.request().postDataJSON());
      await until;
      await kept.gone(reply === "not_found" ? fails(404, "not_found") : json(reply))(route);
    };
  const answers = { "GET /api/whoami": signedInLocally(["Gurgaon"]), "GET /api/tasks": kept.read, [ASK]: json(ask) };
  return { sent, stands, answers };
}
