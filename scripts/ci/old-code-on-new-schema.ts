// Runs the Worker tests of the code now deployed (the base branch's) against
// this branch's migrations. Migrations run before code and are never rolled
// back (docs/decisions/0006-deployment-pipeline.md), so the deployed code runs
// on the new schema until the deploy, and again after any rollback. The
// migrations check (scripts/ci/check-migrations.ts) only reads the SQL for DROP,
// RENAME and DELETE; this runs the old code, so a new NOT NULL column its
// inserts leave out, or a constraint its writes break, fails here too.
//
//   node scripts/ci/old-code-on-new-schema.ts --base origin/main [--shard 2/3]
//
// Run it on the pull request's merge with its base, as CI does, so the
// migrations are the base's and the branch's together. CI runs it only when a
// migration changed. It imports nothing from node_modules, so its job installs
// only the base's dependencies. --shard runs one part of the base's Worker tests, as vitest splits them: CI runs three,
// each on a runner of its own.

import { execFileSync, spawnSync, type SpawnSyncReturns } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

const isWindows = process.platform === "win32";

const { values } = parseArgs({ options: { base: { type: "string" }, shard: { type: "string" } } });
const base = values.base ?? "";
const shard = values.shard ?? "";
if (shard !== "" && !/^\d+\/\d+$/.test(shard)) {
  console.error("--shard is <index>/<count>, e.g. 2/3");
  process.exit(2);
}
if (base === "") {
  console.error("usage: node scripts/ci/old-code-on-new-schema.ts --base <git-ref> [--shard <index>/<count>]");
  process.exit(2);
}

const scratch = mkdtempSync(join(tmpdir(), "deployed-"));
const deployed = join(scratch, "code");
const archive = join(scratch, "code.tar");
execFileSync("git", ["archive", "--format=tar", `--output=${archive}`, base]);
mkdirSync(deployed);
// Relative paths: GNU tar reads "C:" in a Windows path as a remote host.
execFileSync("tar", ["-xf", "code.tar", "-C", "code"], { cwd: scratch });

rmSync(join(deployed, "migrations"), { recursive: true });
cpSync("migrations", join(deployed, "migrations"), { recursive: true });
console.log(`${base}'s code, with this branch's migrations, in ${deployed}`);

// Tests a newer schema rightly fails, so the deployed code skips them here; they still run on the branch's own code.
// Two list every table, or every table triggers write to, and the branch adds its new one. One counts the rows a
// visit's change of status wrote, which a newer trigger adds to; the code itself tells only none from some. One gives
// a client a stranger's number by hand, which a newer trigger links the chat to, as it would a real change of number.
// One upserts a visit's outcome by hand, which the view of the outcome table's old name cannot take; the code writes
// it without one. The restore's whole-database tests write a row in every table the deployed code knew, some of which
// a newer schema drops, though the code never reads them. One deletes a change of the window times by hand, which a
// newer trigger allows while nothing is booked from its day; the code deletes none. One seeds hair systems fitted after
// the replacement visit that was to replace them, which a newer trigger rightly counts as not booked, and gives them
// the seed's timestamps for due days, which the code never writes, so Tasks lists them outside its documented reply.
// Those that take a member of staff off the list clear their grant rows, a table a newer schema drops before production
// holds anyone (docs/decisions/0342-grants-dropped-before-launch.md); one sets the switch's column it drops, by hand.
// Seven name every service, price, Books item or use of the kit that a service visit has, and a newer schema sells one
// more (docs/decisions/0406-service-your-own-patch.md): the deployed code lists it for ops, offers it to no client, and
// would sell it only to a client who names it, which no screen of ours does.
// Three count every caller there is to play, and a newer schema brings some of its own
// (docs/decisions/0467-a-change-is-tried-first.md): the deployed code only adds one, and lists none.
// Those from "a message sent through MSG91" on send a demo's confirmation, the look or the care of their own hair patch, or
// hold the rows to the code's texts, and a newer schema holds a version of each the deployed code does not know
// (docs/decisions/0276-a-message-whatsapp-refuses.md, point 7): it sends its own text, as it is to, and tells ops, where
// the test expects no alert, or ops' words or the row it changed. Five are whole suites, about those rows and words alone.
const NEWER_SCHEMA_TESTS = [
  "restoring the whole database",
  "starts from a row in every table",
  "writes last the ones triggers write to",
  "moveVisit .+ from .+ ends ",
  "never saves a number one of our people has",
  "name a partial visit's task on the Tasks board in ops' words",
  "is never changed or deleted once made",
  "reads no more for moves, pieces, invites and partial visits",
  "keeps one Admin when two are taken off the list at once",
  "takes an inactive Admin off the list",
  "takes a member of staff off the list with their roles",
  "is audited with each role they held, by role and place",
  "goes with a member of staff taken off the list",
  "lists a reader the rules of their own areas",
  "corrects no price still to come, taking none back and setting none",
  "are the four the console starts with, each kind's standard, with its name and prices",
  "takes the row out of the book, so the price before it goes on applying",
  "marks the one row that applies today, and leaves the rest past or still to come",
  "is found by its name, whatever its case, and kept, so the invoice pass bills on it",
  "follows a service the console holds, retired or not, and refuses a pair it does not, whatever the book prices",
  "lists every service the price book prices that uses the kit: no consultation, which uses nothing",
  "is its kind's, once however often it is sent, and outlives the call",
  "says nothing of the person: no name, number or place",
  "is not made, as a .+, where .+ meanwhile",
  "a message sent through MSG91",
  "the rows against the code's templates",
  "a message ops gave new words",
  "words WhatsApp says it no longer has as a message is sent",
  "words WhatsApp reports gone once MSG91 took the message",
  "the care guide of their own hair patch goes the next evening unless its words say today",
  "goes as the version before while WhatsApp has not approved the next",
  "goes in English while WhatsApp has not approved its template in Hindi",
  "tells Hindi that waits for WhatsApp from Hindi not written",
  "asks for another of a client whose own STOP it was",
  "asks for no other way to reach one who asked us not to contact them",
  "fails a message the bridge still refuses on its last attempt, though it read as open",
  "fails a permanent refusal at once",
  "keeps a message queued, with no alert, while the bridge is down, for the sweeper to send once it is back",
  "retries a transient failure three times, then fails and alerts",
  "takes a send that throws as a transient failure, so it fails in the end",
  "puts a failed message back on the queue and closes the alert; failing again, it is back on Tasks",
];
const skipNewerSchemaTests = `^(?!.*(${NEWER_SCHEMA_TESTS.join("|")})).*$`;

function mustPass(run: SpawnSyncReturns<Buffer>): void {
  if (run.status !== 0) process.exit(run.status ?? 1);
}

// npm is npm.cmd on Windows, which Node starts only through a shell.
mustPass(spawnSync("npm", ["ci", "--no-audit", "--no-fund"], { cwd: deployed, stdio: "inherit", shell: isWindows }));
mustPass(
  spawnSync(
    process.execPath,
    [
      "node_modules/vitest/vitest.mjs",
      "run",
      "--project",
      "worker",
      "--testNamePattern",
      skipNewerSchemaTests,
      ...(shard === "" ? [] : [`--shard=${shard}`]),
    ],
    {
      cwd: deployed,
      stdio: "inherit",
    },
  ),
);
console.log(`${base}'s Worker tests${shard === "" ? "" : ` (part ${shard})`} pass on this branch's migrations.`);
