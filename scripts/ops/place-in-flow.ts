// Puts people into a timed WhatsApp flow at the wait their status calls for (src/domain/flows/placing.ts): those part-way
// when the engine took the flows over, whom it enters in none (docs/decisions/0439-the-flow-engine.md). It says what it
// would do, and writes only with --apply. Safe to run again. docs/runbook/tryon-and-whatsapp.md finds the people.
//
//   node scripts/ops/place-in-flow.ts --env staging --flow after --wait week --people <id>,<id> [--apply]
//
// Needs wrangler signed in, but for --env local. It prints people's IDs, never a name or a number.

import { parseArgs } from "node:util";
import { isEnvironmentName } from "../../src/config/environments.ts";
import { placePeople } from "../../src/domain/flows/placing.ts";
import { backupBindings } from "../lib/backup-bindings.ts";
import { LOCAL_STATE, withLocalDatabase } from "../lib/local-database.ts";

const { values } = parseArgs({
  options: {
    env: { type: "string" },
    flow: { type: "string" },
    wait: { type: "string" },
    people: { type: "string" },
    apply: { type: "boolean", default: false },
  },
});
const { env, flow, wait, apply } = values;
const people = (values.people ?? "").split(",").filter((id) => id !== "");
if (!isEnvironmentName(env) || flow === undefined || wait === undefined || people.length === 0) {
  console.error(
    "usage: place-in-flow.ts --env <local|staging|production> --flow <id> --wait <id> --people <id,id> [--apply]",
  );
  process.exit(2);
}

const STATES = {
  none: "nothing of theirs starts this flow",
  in_it: "in it already, and left as they are (but for a fit, a visit before their last is never placed)",
  to_place: "would be placed",
  placed: "placed",
  changed: "not placed: something of theirs changed meanwhile, so look again",
};
const WHEN = {
  to_come: "to come",
  now: "due, goes at the next pass that sends it",
  too_late: "past its time, does not go now",
};
const inIndia = (at: string) =>
  new Date(at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });

const dayInIndia = (at: string) =>
  new Date(at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" });

async function run(db: D1Database): Promise<void> {
  const answers = await placePeople(db, { flow: flow ?? "", wait: wait ?? "", people, apply }, new Date());
  for (const { person, state, about, coming } of answers) {
    const what = about === null ? "" : ` (${about.kind} ${about.id}, ${inIndia(about.moment)})`;
    console.log(`${person}: ${STATES[state]}${what}`);
    for (const each of coming)
      console.log(
        `    ${each.wait}, ${each.byDay ? dayInIndia(each.at) : inIndia(each.at)}: ${each.messages.join(" or ")}. ${WHEN[each.when]}`,
      );
  }
  console.log("A message already sent, or whose conditions do not hold as it falls due, does not go.");
  if (!apply) console.log("Nothing is written. Run it again with --apply to place them.");
}

if (env === "local") {
  await withLocalDatabase(LOCAL_STATE, run);
} else {
  const { db, close } = await backupBindings(env);
  try {
    await run(db);
  } finally {
    await close();
  }
}
