// The cron's part in the timed flows (docs/decisions/0439-the-flow-engine.md): each job serves the waits it always has,
// at its own minute, and queues what they wrote; one the queue refuses, the sweeper sends minutes later. And each minute
// the clients something changed about are moved, and once a day everyone is looked at
// (docs/decisions/0440-flows-move-by-events.md). The new words ops give a message go to WhatsApp, and its answers are
// read (docs/decisions/0442-new-wording-goes-to-whatsapp.md).

import { ALERT_WORDS } from "../config/alert-words.ts";
import type { CrmSyncMessage, MessagingMessage } from "../config/pipeline.ts";
import type { ReminderHours } from "../domain/cities/city-rules.ts";
import { callRules } from "../domain/calls/call-rules.ts";
import { letGoOfCalls, lookForCalls, notLooked } from "../domain/calls/calls-heard.ts";
import { tellOfNobodys } from "../domain/calls/late-yeses.ts";
import { ourNumbers } from "../domain/calls/our-numbers.ts";
import { serveCalls } from "../domain/calls/placing-calls.ts";
import { settleCalls } from "../domain/calls/settling-calls.ts";
import { madeSources, serveMadeFlows } from "../domain/flows/made-flows.ts";
import { moveAll, moveTold } from "../domain/flows/moving.ts";
import type { Pass, Source } from "../domain/flows/pass.ts";
import { TIMED_SOURCES } from "../domain/flows/sources.ts";
import { callStep } from "../domain/flows/step-kinds.ts";
import { passOf, serveTimed, type TimedDone } from "../domain/flows/timed.ts";
import { readAnswers, submitApproved } from "../domain/messages/wordings-at-whatsapp.ts";
import { enqueueBatch } from "../domain/platform/enqueue.ts";
import { testRecordAtCreation } from "../policy/staging-test-records.ts";
import { hoursOf } from "./allotment-jobs.ts";
import type { CronContext, CronJob } from "./cron.ts";

/** Serves the sources, queues what they wrote and says how many; ops are told once of a flow that cannot be walked. */
export async function sendDue(
  { env, deps, log, inputs }: Pick<CronContext, "env" | "deps" | "log" | "inputs">,
  sources: readonly Source[],
  { hours, requestId }: { readonly hours: ReminderHours; readonly requestId: string },
): Promise<number> {
  const given = { db: env.DB, now: deps.now(), log, hours, figures: await inputs() };
  return finish({ env, deps, log }, await serveTimed(given, sources), requestId);
}

/**
 * Queues what a pass wrote, and tells ops once of each flow that cannot be walked. The alerts of those that are well are
 * closed in one write with `closes`, however many flows there are. How many messages it wrote.
 */
async function finish(
  { env, deps, log }: Pick<CronContext, "env" | "deps" | "log">,
  { messages, flows }: TimedDone,
  requestId: string,
  closes: readonly string[] = [],
): Promise<number> {
  const requests = messages.map((id) => ({
    body: { message_id: id, request_id: requestId } satisfies MessagingMessage,
  }));
  await enqueueBatch(env.MESSAGE_QUEUE, requests, { log, ifLost: "sweeper" });
  const well = [
    ...closes,
    ...flows.flatMap(({ id, problems }) => (problems.length === 0 ? [`flow_stopped:${id}`] : [])),
  ];
  if (well.length > 0) await deps.resolveAlert(...well);
  // Told by its ID: its name is what staff typed, and an alert goes outside.
  for (const { id, problems } of flows) {
    const key = `flow_stopped:${id}`;
    const [problem] = problems;
    if (problem === undefined) continue;
    log.error("flow_stopped", { flow: id, problems });
    await deps.alertOnce({ key, message: ALERT_WORDS.flow_stopped({ flow: id, problem }) });
  }
  return messages.length;
}

async function flowChangesJob({ env, deps, log, inputs }: CronContext): Promise<void> {
  const people = await moveTold({ db: env.DB, now: deps.now(), log }, inputs);
  if (people > 0) log.info("flow_changes_looked_at", { people });
}

const flowPlacesJob = async ({ env, deps, log, inputs }: CronContext): Promise<void> =>
  moveAll({ db: env.DB, now: deps.now(), log }, await inputs());

/** Sends nothing where the answers could not be read: MSG91's answer to it would likely be lost too. */
async function messageWordsJob({ env, deps, config, log, budget }: CronContext): Promise<void> {
  const { msg91 } = config.settings.messaging;
  if (msg91 === null) return;
  const { environment } = config;
  const context = { db: env.DB, msg91, environment, fetch: deps.fetch, now: deps.now, log, budget };
  if ((await readAnswers(context)) !== null) await submitApproved(context);
}

/** What a minute's pass is made with. While messages are off, one that is due waits, as every message of a flow does. */
const passOfMinute =
  ({ env, deps, config, log, inputs }: CronContext) =>
  async (): Promise<Pass> => {
    const figures = await inputs();
    const hours = await hoursOf(env.DB, figures.reminderHour);
    const pass = passOf({ db: env.DB, now: deps.now(), log, hours, figures });
    return config.settings.messaging.enabled ? pass : { ...pass, kinds: { call: callStep } };
  };

async function takeMadeOn(context: CronContext, made: readonly Source[]): Promise<void> {
  const requestId = "made-flows";
  const done = await serveMadeFlows(context.env.DB, passOfMinute(context), made);
  const count = await finish(context, done, requestId);
  if (count > 0) context.log.info("messages_of_made_flows_queued", { count });
  for (const { flow, error } of done.failed) context.log.error("made_flow_failed", { flow, error });
  // The job is told as failed all the same, once the others' messages are on their way.
  const [first] = done.failed;
  if (first !== undefined) throw first.error;
}

async function placeCalls(context: CronContext, made: readonly Source[]): Promise<void> {
  const { env, deps, config, log, budget, inputs } = context;
  const { calling: settings } = config.settings;
  const limits = async () => {
    const { callTimes, personLimits } = await inputs();
    return { ...callTimes, talks: personLimits.talks, unanswered: personLimits.unanswered };
  };
  const calling = { provider: deps.calling, settings, budget, requestId: "flow-calls", limits };
  const done = await serveCalls(env.DB, passOfMinute(context), [...TIMED_SOURCES, ...made], calling);
  const keyOf = (id: string) => `flow_hours:${id}`;
  for (const { id, never, waiting } of done.hours) {
    if (never) await deps.alertOnce({ key: keyOf(id), message: ALERT_WORDS.flow_hours({ flow: id, waiting }) });
  }
  // The alert the agents' own jobs give (./call-agent-jobs.ts), so that one dead key is told of once.
  if (done.isKeyTaken === false)
    await deps.alertOnce({ key: "call_agents_key", message: ALERT_WORDS.call_agents_key() });
  const met = done.hours.flatMap(({ id, never }) => (never ? [] : [keyOf(id)]));
  const count = await finish({ env, deps, log }, done, calling.requestId, [
    ...met,
    ...(done.isKeyTaken === true ? ["call_agents_key"] : []),
  ]);
  if (count > 0) log.info("messages_after_calls_queued", { count });
}

/** Does each in turn, going on where one before it fails, and then fails as the first that did. */
async function inTurn(steps: readonly (() => Promise<void>)[]): Promise<void> {
  const failed: unknown[] = [];
  for (const step of steps) await step().catch((error: unknown) => failed.push(error));
  if (failed.length > 0) throw failed[0];
}

/** How often the provider's own list is looked through for the calls made to us. */
const LOOKED_THROUGH_EVERY = 15;

/** Finds the calls made to us, and settles those that are over (docs/decisions/0471-what-a-call-to-us-comes-to.md). */
async function takeCallsToUs({ env, deps, config, log, budget, inputs }: CronContext): Promise<void> {
  const { calling: provider } = deps;
  const now = deps.now();
  const isLook = now.getUTCMinutes() % LOOKED_THROUGH_EVERY === 0;
  // With calls off nothing is asked of anybody, and what was heard before is still let go of in its time.
  if (provider === null && !isLook) return;
  const { careHours } = await inputs();
  const common = { db: env.DB, budget, now, log, isOurs: ourNumbers(config.settings, await callRules(env.DB)) };
  const look = async () => {
    const looked = provider === null ? null : await lookForCalls({ ...common, provider });
    if (looked === null) await notLooked(env.DB);
    if (looked === "looked" || looked === null) await deps.resolveAlert("calls_to_us_not_listed");
    if (looked === "failing")
      await deps.alertOnce({ key: "calls_to_us_not_listed", message: ALERT_WORDS.calls_to_us_not_listed() });
  };
  const settle = async () => {
    const requestId = "calls-to-us";
    const settled = await settleCalls({
      ...{ ...common, provider, requestId, opens: careHours.opens },
      isTest: (name) => testRecordAtCreation(config.environment, name),
    });
    const leads = settled.flatMap(({ leadId }) => (leadId === null ? [] : [leadId]));
    const toCrm = leads.map((id) => ({ body: { lead_id: id, request_id: requestId } satisfies CrmSyncMessage }));
    await enqueueBatch(env.CRM_QUEUE, toCrm, { log, ifLost: "sweeper" });
    if (settled.some(({ isOurNumber }) => isOurNumber))
      await deps.alertOnce({ key: "call_from_our_number", message: ALERT_WORDS.call_from_our_number() });
    if (settled.length > 0) log.info("calls_to_us_looked_at", { count: settled.length, leads: leads.length });
  };
  const tell = () => tellOfNobodys(env.DB, deps.alertOnce, now);
  await inTurn(isLook ? [look, settle, tell, () => letGoOfCalls(env.DB, now)] : [settle, tell]);
}

/**
 * The flows ops made, then every flow's calls, then the calls made to us, each of which goes on where one before fails. One
 * job, as the record each job keeps is two of the statements a minute may send (scripts/lib/usage-budget.ts).
 */
async function flowCallsJob(context: CronContext): Promise<void> {
  const made = await madeSources(context.env.DB);
  await inTurn([() => takeMadeOn(context, made), () => placeCalls(context, made), () => takeCallsToUs(context)]);
}

export const FLOW_JOBS: readonly CronJob[] = [
  { name: "flow_changes", needs: "nothing", every: 1, at: 0, run: flowChangesJob },
  // It runs while nobody calls too: a step that waits for a call goes on by its longest.
  { name: "flow_calls", needs: "nothing", every: 1, at: 0, run: flowCallsJob },
  // Before the day's first message, so what nobody told of is right by then.
  { name: "flow_places", needs: "nothing", every: 60, at: 51, slot: { hour: 4 }, run: flowPlacesJob },
  { name: "message_words", needs: "nothing", every: 15, at: 9, run: messageWordsJob },
];
