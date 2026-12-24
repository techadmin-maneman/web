# Try-on and WhatsApp

Part of the [runbook](../runbook.md), whose opening says how its commands are written.

The render consumer is the only caller of YouCam and the messaging consumer the only caller of WhatsApp (`docs/decisions/0015-render-pipeline.md`), but for login codes: those go straight to the provider once the response has gone (ADR 0030), and only the Worker's log records them, as `login_code_sent`, `login_code_not_sent` with its reason, or `login_code_failed`. D1 records where every job and message stands:

```sql
SELECT state, failure_code, COUNT(*) AS jobs FROM tryon_jobs GROUP BY state, failure_code;
SELECT id, state, endpoint, latency_ms, provider_error_detail FROM tryon_jobs ORDER BY created_at DESC LIMIT 10;
SELECT state, COUNT(*) AS messages FROM outbound_messages GROUP BY state;
SELECT id, attempts, last_error FROM outbound_messages WHERE state = 'failed' ORDER BY created_at DESC LIMIT 10;
```

`provider_error_detail` holds YouCam's status and its own code, verbatim, with the key scrubbed out; `failure_reason` is what the visitor was told (ADR 0201). `last_error` holds the WhatsApp provider's status and code, never the number.

## YouCam is down, or refuses the key

Symptoms: jobs fail as `render_failed`. A refused key or an empty balance pages the urgent space (`tryon_paused:key`, `tryon_paused:credits`), and visitors see the try-on as paused; the page closes itself once a render is made.

- **Down (5xx, 429, timeouts).** Nothing to do. Each submit is tried three times, backing off, and a refused call bills nothing; a render YouCam's model fails, or one past 2 minutes, is made once more. Visitors see "failed" and can try again.
- **Refused key.** Put a working key in place with `W secret put YOUCAM_API_KEY --env <env>`. New jobs use it at once.
- **A head YouCam would not style** (`error_hair_too_short`, `error_bald_image`) alerts loudly: it never came in testing, and would turn away the clients the try-on is for. Tell engineering with the job's ID.
- **A photograph our preparation should not have sent** (`exceed_max_filesize`, `error_decode_image` and the like) alerts too: a fault in the browser's preparation, for engineering.

## Units are low

The sweeper reads YouCam's balance once an hour and alerts once when it is below `YOUCAM_UNIT_FLOOR` (100, `src/config/tryon.ts`), not every hour; a top-up that lifts it over the floor closes the alert. Top up in the YouCam API console. A render takes 2 units; at zero, every render fails and the try-on shows as paused.

`node --env-file=<secrets> scripts/staging/youcam-probe.ts units` reads the balance by hand.

## WhatsApp's try-on cannot read photos

`look_photos_failing`: Cloudflare Images failed on three photographs in a row sent in WhatsApp's try-on form, so the form says to try again and nobody gets a look there. The try-on on the site does not use Images and goes on.

- **The month's free transformations are spent** (5,000; two go on each photograph). See the count in Cloudflare's dashboard, Images. They come back on the 1st; until then see a look on the site, or have Images' paid plan turned on, which the owner decides.
- **Cloudflare is down.** Check https://www.cloudflarestatus.com. Nothing to do: the first photograph read closes the alert.

## A ceiling was reached

The alert names the ceiling: the try-on's (`upload`, `render`, `result_read`), the codes' (`login_code`, `tech_code`, `form_code`), the address search's (`geocode`) or the dispatch board's (`route`, `route_map`). What it covers answers `503 busy` until midnight IST, and the alert fires at most once a day per ceiling, with one at 80% before it. The result-read ceiling also counts a client opening their try-on's photograph or look in the app (ADR 0082), so past it the app's Photos tab shows those two as blank blocks until midnight.

- If the traffic is real, raise the ceiling in the console, Settings · Rules · Daily limits: it holds from the next request, with no release. Each goes only so far (`src/policy/ops-settings-ceilings.ts`), the try-on's within R2's monthly budget, which a test holds it to; past that is a release.
- If the traffic is abuse, leave the ceiling: it is doing its job.

## A billed image was lost

Alert: "its result was billed but never downloaded, and its URL has expired". The download was retried for 24 hours. The customer's job is `failed`, and nothing can recover the image. Check whether YouCam's result links are reachable at all.

## WhatsApp (Evolution) is down

Symptoms: every login code goes through the bridge, so clients and technicians cannot sign in. Two alerts say so: the cron reads the bridge's connection state every five minutes and alerts when two readings in a row find it closed, naming what to check, and login codes alert when three fail to send in an hour. Both close once it works again.

Messages wait out the bridge. While it has no instance by our name (`HTTP 404`), refuses our key (`HTTP 401` or `403`) or has lost its WhatsApp session (`Connection Closed`), a message stays `queued` with the reason in `last_error`, and the sweeper sends it within five minutes of the bridge reading open again. One still unsent a day after it was queued is failed, and one alert a day counts them. A day-before reminder whose visit day has come, or an arrival notice more than ten minutes old, is skipped rather than sent late. An unreachable bridge or an `HTTP 5xx` is tried four times, then the message fails and an alert names it. A message that failed with `delivery unconfirmed` is different: the bridge did not answer in time (20 s for a text, 60 s for an image), and the message may have arrived. It is never retried automatically.

Whoever is signed in stays signed in: a client's or a technician's session lasts 90 days from its last use, and only a new sign-in needs a code. There is no other way in. SMS is off until a DLT-registered provider exists (open point 37), and the fixed code `dev:all` uses is refused anywhere but a laptop. So ask technicians not to sign out while it lasts.

1. Check the bridge. `GET {EVOLUTION_API_URL}/instance/connectionState/{EVOLUTION_INSTANCE_NAME}` with the `apikey` header should say `"state": "open"`.
2. **`HTTP 404`: the bridge has no instance by that name.** List the ones it has: `GET {EVOLUTION_API_URL}/instance/fetchInstances` with the same header. If ours is there under another name, set `EVOLUTION_INSTANCE_NAME` to it. If the list is another app's, `EVOLUTION_API_URL` reaches the wrong bridge: check its host and port (staging's ends in `:8443`). Set either with `W secret put … --env <env>`; a secret change is live at once. **Never create an instance on the shared bridge** to clear the alert: the bridge serves another app too, and an instance made through the wrong URL lands among that app's. If ours is really gone, the owner, who runs the bridge, restores it.
3. **`HTTP 401` or `403`: the bridge refuses the key.** Set `EVOLUTION_API_KEY` to the bridge's key for our instance.
4. **`state close` or `connecting`: the WhatsApp session dropped.** Reconnect it in the bridge (scan the QR code again). If WhatsApp will not take the number back, see the next section.
5. Messages that waited go by themselves once it is open. Replay only those that failed (below).

**`MESSAGING_ENABLED`.** Set to `"false"` in `wrangler.jsonc` and deployed, it stops every message except login codes:

- the try-on's WhatsApp copy, which the gate then stops promising;
- every message about a visit: the booking confirmation, the payment receipt, the reminder the day before, a move, a cancel, the technician's arrival and a no-show ruling. The cron stops queuing reminders at all;
- the referral messages, the waitlist's confirmation and a pincode's launch.

A message queued while it is off is marked `skipped` rather than held, so switching it back on sends none of them. The technician's arrival message is a no-show's evidence (ADR 0047): with messaging off, a no-show has no delivery receipt to show. Login codes still go, as nobody could sign in otherwise; only stopping the bridge stops them. Production has messaging off today.

## The WhatsApp number is banned

The bridge drives an ordinary WhatsApp account, and WhatsApp can ban a number for sending automatically (ADR 0016). The bridge's connection then closes and will not open again with that number: the alerts are the ones above, and scanning the QR code fails, or WhatsApp on that phone says the number is banned.

1. Nobody who is signed out can sign in (above). Tell ops, and ask technicians to stay signed in.
2. Connect the bridge's instance to another WhatsApp number, by its QR code. The instance keeps its name and key, so the Worker's secrets stay as they are. If a new instance is made instead, set `EVOLUTION_INSTANCE_NAME`, and `EVOLUTION_API_KEY` if it has its own, with `W secret put` (a secret change is live at once), and point its receipts' webhook at us (step 12).
3. Clients now hear from another number. The number the site and the apps ask clients to write to is `WHATSAPP_NUMBER` in `packages/web-kit/whatsapp.ts`; if that number is the banned one, change it and release the site and the apps.
4. Replay the messages that failed (below).

The lasting answers are a number of Mane Man's own (open point 38) and SMS (open point 37).

## Replaying a failed message

One message: **Send again** on its alert, under Tasks' Alerts. Many, after an outage:

```sql
UPDATE outbound_messages
SET state = 'queued', attempts = 0, sending_at = NULL,
  queued_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-10 minutes')
WHERE state = 'failed' AND created_at > '<since, e.g. 2026-09-21>'
  AND last_error NOT LIKE '%delivery unconfirmed%';
```

The sweeper sends them within five minutes, once the bridge reads open. `queued_at` is set ten minutes back so the next run takes them; set it further back than a day and the sweeper fails them again unsent. Every attempt mints a fresh link, so an old failure is not a problem, as long as the result has not been deleted. A reminder whose visit day has come, or an arrival notice past its ten minutes, is skipped rather than sent. Replay a `delivery unconfirmed` message only once you know it did not arrive; otherwise the person gets it twice.

## Placing people in a timed flow

A flow starts only for what is recorded after it began (`flows.begins_at`, ADR 0439). This finds who has something from
before it and no run in that flow, so ask it for each flow: visits to come (`day`), and visits done in the last 150 days, by
type (`after` a consultation, `fit` a first fit or replacement, `service` and `next` a service or a fit):

```sql
SELECT a.person_id, a.type, a.status, a.window_start FROM appointments a
WHERE a.deleted_at IS NULL AND a.status IN ('scheduled', 'dispatched', 'completed')
  AND a.window_start > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-150 days')
  AND NOT EXISTS (SELECT 1 FROM flow_runs r WHERE r.flow_id = '<flow>' AND r.subject_id = a.id)
ORDER BY a.window_start DESC;
```

For `credits`, and then for `own`:

```sql
SELECT DISTINCT g.person_id, g.expires_at FROM credit_ledger g
WHERE g.kind = 'grant' AND g.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  AND NOT EXISTS (SELECT 1 FROM flow_runs r JOIN credit_ledger had ON had.id = r.subject_id
    WHERE r.flow_id = 'credits' AND had.person_id = g.person_id AND had.expires_at = g.expires_at);

SELECT DISTINCT w.person_id, w.created_at FROM outbound_messages w
WHERE w.kind = 'own_patch_welcome' AND w.created_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 month')
  AND NOT EXISTS (SELECT 1 FROM flow_runs r WHERE r.flow_id = 'own' AND r.subject_id = w.subject_id);
```

Then `node scripts/ops/place-in-flow.ts --env <env> --flow <flow> --wait <wait> --people <id>,<id>` says where each would
stand and what comes next, and writes with `--apply`. A wrong wait's error lists the right ones. Again does nothing; a message
before the wait, or already sent, does not go. It takes the visit nearest to now of each person that has no run, or the credits
first to end, so run it again for someone with two, until it says they are in it already. An earlier fit is placed so too, for
the check-in still to come. In any other flow a visit before the last one done is not placed, and the answer says so.

A wait is called what the error lists, in every version of the flow. The waits of a path (such as `week_booked`) are not
listed: place them at the one beside it (`week`), and what is true of them moves them to their path within the day.

Search again, for each flow, and place who should be:

- Weekly after the release, until every visit booked before it has passed or been cancelled. A client already due a service,
  or with a free visit running out, is not reminded where they cancel such a visit, and can be placed only then.
- After a change of the reminder days for services or credits, of a package's days between services, or of a client's own. One
  such a change makes due as of a day before the release is not reminded.

## Rolling back a release of the flows

- **From the release where ops make flows (ADR 0445) to the one before it.** Nothing is to be done, but tell ops what holds
  until it is released again:
  - A flow ops made takes nobody and moves nobody, and a message of one still queued is skipped. Once the release is back it
    takes whoever started it in the last 48 hours.
  - Each flow a release brought goes by the last version that release can run: one published since with this one is passed
    over.
- **From the release where ops change the flows (ADR 0444) to the one before it.** Nothing is to be done, but tell ops what
  holds until it is released again:
  - Each flow they published goes by the last version a release brought, with its old waits, steps and words. Whoever is
    part-way loses no place and gets nothing twice.
  - A flow that is off sends nothing timed. A message that goes at once, such as a booking's or the technician's on the way,
    goes again even where ops switched it or its flow off: that release never asks. Nothing there switches one off.
  - The waits are in Settings again. One changed there also moves, once the release is back, each wait still linked to it, and
    none ops have set in its flow. So ask ops to leave them, and to look at the flows' waits afterwards if they did not.
  - Rolled back for a day or more, a message whose wait ops moved can be lost: its new day came while the old waits were in
    force, and it is late once the release is back. Afterwards find who was part-way on a version ops published and has been
    written nothing by that flow since, with the times the rollback began and ended, and have Care look at each:

  ```sql
  SELECT part_way.person_id, f.name FROM flow_runs part_way JOIN flows f ON f.id = part_way.flow_id
    JOIN flow_versions v ON v.flow_id = part_way.flow_id
      AND v.version = COALESCE(part_way.on_version, part_way.walked_version, part_way.version)
  WHERE v.published_by IS NOT NULL AND part_way.started_at < '2026-01-03T00:00:00.000Z'
    AND COALESCE(part_way.ended_at, '9999') > '2026-01-01T00:00:00.000Z'
    AND NOT EXISTS (SELECT 1 FROM outbound_messages m
      WHERE m.flow_run_id = part_way.id AND m.created_at >= '2026-01-01T00:00:00.000Z');
  ```

- **From the release with messages ops write (ADR 0443) to the one before it.** First switch off each flow whose call says a
  first name ([Rolling back past the scripts that say a name](calls.md#rolling-back-past-the-scripts-that-say-a-name)).
  A flow with one of ops' messages goes on in the newest version that has none, by the steps' IDs. So where that message's
  step has an ID of its own, a client who had it can be sent the app's message it took the place of too. Once the newer
  release is back, a message the older one queued and had not sent is skipped where its step now sends one of ops', and
  that step counts as sent. Nothing is to be cleared by hand.
- **From the release where flows can call (ADR 0441) to the one before it.** Not once anyone has been called: that release
  could then erase nobody who was ([Rolling back past the calls](calls.md#rolling-back-past-the-calls)). Before that, nothing
  is to be done.
- **From the release where clients move as things change (ADR 0440) to the one before it.** Messages need nothing done: that
  one goes on with every run by the version before, and nothing goes twice. While it is rolled back, an erasure leaves
  what the flows were told of that client. After each one:

  ```sql
  DELETE FROM flow_events WHERE person_id IN (SELECT id FROM people WHERE erased_at IS NOT NULL);
  ```

- **From the engine (ADR 0439) to the senders before it.** They know of no run, so a client merged meanwhile leaves theirs
  on the record let go. Before releasing the engine again, move those to the record kept:

  ```sql
  UPDATE flow_runs SET person_id = (SELECT p.merged_into FROM people p WHERE p.id = flow_runs.person_id)
  WHERE person_id IN (SELECT id FROM people WHERE merged_into IS NOT NULL);
  ```

  A client erased meanwhile keeps their runs too, from which nothing is sent. Delete what was told of them, as above, then
  their runs, in this order:

  ```sql
  UPDATE outbound_messages SET flow_run_id = NULL, flow_step = NULL WHERE flow_run_id IN (SELECT r.id FROM flow_runs r
    JOIN people p ON p.id = r.person_id WHERE p.erased_at IS NOT NULL AND p.merged_into IS NULL);
  DELETE FROM flow_steps_done WHERE run_id IN (SELECT r.id FROM flow_runs r
    JOIN people p ON p.id = r.person_id WHERE p.erased_at IS NOT NULL AND p.merged_into IS NULL);
  DELETE FROM flow_runs WHERE person_id IN (SELECT id FROM people WHERE erased_at IS NOT NULL AND merged_into IS NULL);
  ```

  Then search again for each flow, as above: what came about meanwhile is entered by itself, and what was part-way is not.

## Stuck jobs

The sweeper re-enqueues renders whose queue message was lost, and fails a submit that died part-way after 10 minutes, because submitting again could bill twice. Nothing to do by hand.

---

## A WhatsApp template's rows are wrong

Each WhatsApp template but the login code's is rows of `message_template_versions` and `message_template_texts`
(docs/decisions/0435-whatsapp-templates-in-the-database.md). `template_rows` says the rows of the one it names are missing
or broken, or, as `template_rows:all`, that there are none or none could be read. No message waits on it: each uses the code's own text,
which says the same, and one WhatsApp has not approved is skipped, as it would be anyway. The one exception is step 3's
missing tables.

1. See what is there, with the message the alert names:
   `W d1 execute maneman-<env> --env <env> --remote --command "SELECT t.* FROM message_template_texts t JOIN message_template_versions v ON v.name = t.name WHERE v.message = '<message>'"`.
2. A row missing or changed by hand: put it back as the migration that wrote it has it (`grep -rl "'<template>'" migrations`),
   with a new migration, never by hand in production.
3. `template_rows:all`: if step 1 answers with rows, the read failed only then. If it answers with none, for any message,
   the tables are empty: put the rows back as in step 2. If it says there is no such table, the release's
   migrations did not run, and `outbound_messages.template_version` is missing too: a message goes, cannot be marked
   sent, and goes again. Roll mm-api back at once ([Rolling back](rolling-back.md)), then see the deploy's log for why
   the migrations did not run.
4. Close the alert on Tasks. It does not close by itself, and is raised again if a send meets the fault again.

Where the alert names a message's new words, the fault is in `message_wordings` and `message_wording_texts` instead
(docs/decisions/0442-new-wording-goes-to-whatsapp.md). See them as in step 1:
`W d1 execute maneman-<env> --env <env> --remote --command "SELECT w.version, w.name, t.* FROM message_wording_texts t JOIN message_wordings w ON w.id = t.wording_id WHERE w.message = '<message>' ORDER BY w.version DESC"`.

## New words stay with WhatsApp

New words ops have approved go out once WhatsApp has passed both languages. Once sent, they can't be changed until it
answers, but ops can give them up at any time and begin again (docs/decisions/0442-new-wording-goes-to-whatsapp.md).
Clients get the words before meanwhile, so nothing is urgent. Both are in the message's drawer, on its flow's page:
"Discard words" gives the new ones up, and the tick beside the words before, in its History, goes back to them. Going
back also gives up newer words approved or with WhatsApp: the old ones then stay until ops approve others.

1. See where each language stands, with the query above. `approved` is not sent yet: the `message_words` job sends it
   within 15 minutes, unless `MESSAGE_WORDS_SUBMITTED` is `"false"` there, MSG91 refuses our key, or it gives no list the
   job can read. `asked` is sent with no
   answer heard: the job finds it by its name, or after an hour marks it `refused`, its reason `NOT_RECEIVED`. Ops approve
   the words again, which sends them under a new name.
2. `with_whatsapp` for more than two days: find the template by its `name` in MSG91 (WhatsApp → Templates). Where it is
   still pending, ask MSG91's support, or give the words up. One never in MSG91's list is marked `NOT_RECEIVED` after a
   day, and one that was in it and has been gone for a day `refused`, its reason `DELETED`.
3. Workers Logs shows each step: `message_words_submitted`, `message_words_answered`, `message_words_broken` for a row
   that can't be read, `message_words_gone` where WhatsApp refused a message as it no longer has its words, and
   `message_words_unclear` for an answer the code can't place: a state it does not know, or a pass that does not say how
   WhatsApp files the text. The words stay as they stood until it is clear: tell whoever looks after the code. So too
   `message_words_list_unread`, where MSG91 answered with no list we can read: nothing is sent to WhatsApp until it does.
4. Words whose row can't be read are told as `unreadable`, and clients get the ones before. Give them up: the message can
   then have new ones.

## Instagram's messages are not read

The cron reads maneman.official's messages each minute (docs/decisions/0414-instagram-in-the-inbox.md). When ten reads in
a row fall short, ops are told (`instagram_unread`), with Meta's words where it refused them, or with since when there is
more to file. Until it closes, answer people in Instagram's own app: those answers reach Chats too. What came meanwhile is
filed once reads go well, the oldest first, fifty messages a minute. One thing is not: Meta gives the latest 20 messages
of a chat, so of a longer one look in Instagram itself.

1. "still filing what came since …": a long gap is being caught up with, and the alert closes by itself, at fifty messages a
   minute. Where the alert stays open and `filed` in the log's `instagram_filed` has dropped far below fifty, more chats moved in the gap than a run
   can read in its fifteen seconds (the `vendor_call` lines for `read_chats` say how long Meta takes a page): answer the
   older ones in Instagram's own app, then have the reads start from now:
   `W d1 execute maneman-<env> --env <env> --remote --command "UPDATE instagram_reads SET read_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"`.
2. `190`, "Error validating access token": the token was revoked, as when the system user's password or the Page's admins
   change. Make another: the system user's token from Meta Business Suite (Settings → Users → System users), then the
   Page's own from `GET /me/accounts` with it, piped in, never typed: `W secret put INSTAGRAM_PAGE_TOKEN --env <env>`.
3. `10` or `200`, a permission missing: the system user needs `instagram_basic`, `instagram_manage_messages` and
   `pages_messaging` on the Page, and the account's own setting "Allow access to messages" on (Instagram's app → Settings →
   Messages → Connected tools).
4. `4`, `32` or `613`, too many calls, or a `5xx`: Meta's own trouble. Wait; it closes by itself.

To stop reading at once: `W secret delete INSTAGRAM_PAGE_TOKEN --env <env>`.
