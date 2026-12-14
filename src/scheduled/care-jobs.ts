// The cron's part in Care's chats. Every minute, the phones ring for the messages waiting on us that are due it
// (docs/decisions/0388-every-message-in-the-chat.md, src/domain/care/message-alerts.ts). And every quarter of an hour,
// whoever wrote and is no lead yet is made one (docs/decisions/0396-whoever-writes-is-a-lead.md,
// src/domain/care/leads-from-chats.ts). And every five, a photograph that could not be copied as it came is asked for
// again (docs/decisions/0410-photos-in-the-chat.md, src/domain/care/chat-photos.ts). And every minute, what came on
// Instagram is filed (docs/decisions/0414-instagram-in-the-inbox.md, src/domain/care/instagram.ts).

import { ALERT_WORDS } from "../config/alert-words.ts";
import { copyDuePhotos, copyPhoto } from "../domain/care/chat-photos.ts";
import { takeInstagram } from "../domain/care/instagram.ts";
import { indiaDate, indiaTime } from "../lib/india-time.ts";
import { INSTAGRAM_UNREAD_READINGS } from "../policy/alerts.ts";
import { leadsFromChats } from "../domain/care/leads-from-chats.ts";
import { ringForMessages } from "../domain/care/message-alerts.ts";
import { stopBeforeKnown } from "../domain/messages/stop-messages.ts";
import type { CronContext, CronJob } from "./cron.ts";

async function messageAlertsJob({ env, deps, inputs, budget, log }: CronContext): Promise<void> {
  const { careHours } = await inputs();
  const sent = await ringForMessages(env.DB, { push: deps.push, budget, now: deps.now(), hours: careHours });
  if (sent > 0) log.info("message_alerts_sent", { sent });
}

async function chatLeadsJob({ env, deps, config, log }: CronContext): Promise<void> {
  const { environment } = config;
  const making = { environment, requestId: "chat-leads", now: deps.now(), log, stopBeforeKnown };
  const made = await leadsFromChats(env.DB, making);
  if (made > 0) log.info("chat_leads_made", { made });
}

async function chatPhotosJob({ env, deps, budget, log }: CronContext): Promise<void> {
  const store = { db: env.DB, bucket: env.CLIENT_PHOTOS };
  const done = await copyDuePhotos(store, deps, { now: deps.now(), budget, log });
  if (done.kept + done.lost + done.put_off > 0) log.info("chat_photos_copied", done);
}

/** How long one run reads Instagram for: half of what the minute's jobs have for outside calls (./cron-runner.ts). */
const READS_FOR_MS = 15_000;

/** What came on Instagram, filed. Ops are told once it has not been read whole for a few runs together. */
async function instagramJob({ env, deps, config, budget, log }: CronContext): Promise<void> {
  const { instagram } = config.settings;
  if (deps.instagram === null || instagram === null) return;
  const now = deps.now();
  const store = { db: env.DB, bucket: env.CLIENT_PHOTOS };
  const taken = await takeInstagram({
    ...{ db: env.DB, instagram: deps.instagram, accounts: instagram.accounts, budget, now, log },
    isLate: () => deps.now().getTime() - now.getTime() >= READS_FOR_MS,
    copyPhoto: (photoId) => copyPhoto(store, deps, photoId, now),
  });
  // Nothing is known of Meta by a run that had no calls left: what ops were told stands, and the count to it.
  if (taken.state === "no_calls") return;
  if (taken.state !== "refused" && taken.filed > 0) log.info("instagram_filed", { filed: taken.filed });
  if (taken.state === "read") return deps.resolveAlert("instagram_unread");
  const detail =
    taken.state === "refused"
      ? taken.detail
      : `still filing what came since ${indiaDate(taken.since)} ${indiaTime(taken.since)}`;
  log.warn("instagram_unread", { detail });
  const message = ALERT_WORDS.instagram_unread({ detail });
  await deps.alertOnce({ key: "instagram_unread", message, after: INSTAGRAM_UNREAD_READINGS });
}

export const CARE_JOBS: readonly CronJob[] = [
  { name: "message_alerts", needs: "nothing", every: 1, at: 0, run: messageAlertsJob },
  { name: "instagram", needs: "nothing", every: 1, at: 0, run: instagramJob },
  { name: "chat_photos", needs: "nothing", every: 5, at: 4, run: chatPhotosJob },
  { name: "chat_leads", needs: "nothing", every: 15, at: 7, run: chatLeadsJob },
];
