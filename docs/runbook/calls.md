# The assistant's calls

Part of the [runbook](../runbook.md), whose opening says how its commands are written.

A flow can call a person beside messaging them ([ADR 0441](../decisions/0441-calls-in-the-flows.md)). Our code decides who is called, when, with which words and what the result means. A provider only places the call. The first is Bolna, whose name is nowhere but its own file (`src/providers/calling/bolna.ts`), `CALLING_PROVIDER` and this page.

## Switching it on

It is off (`CALLING_PROVIDER` is `none` in `wrangler.jsonc`) in every environment. While it is off nobody is called: a flow's call step waits its longest and goes on as if nobody answered.

1. **The agents, in Bolna, are made by our code** ([The agents](#the-agents)). Make none by hand. Set the key below, then `CALL_AGENTS_PROVIDER` to `bolna` in `wrangler.jsonc`, by a pull request: every approved kind of call has its agent within half an hour, and nobody is called.
2. **Recording:** see in Bolna that it is off for each agent, for we keep none. Its API has no setting for it that is documented.
3. **Its webhook.** None is set. Bolna's API has no documented way to give the header our webhook asks for, so each call is read on a timer, minutes after it ends. One set by hand in its dashboard is taken away by the daily check.
4. **The secrets**, as [provisioning.md](../provisioning.md) sets any other:

   | Name                    | What it is                                                                          |
   | ----------------------- | ----------------------------------------------------------------------------------- |
   | `CALLING_API_KEY`       | Bolna's API key                                                                     |
   | `CALLING_WEBHOOK_TOKEN` | Ours, 32 characters or more: Bolna proves itself with it. Nothing starts without it |
   | `CALLING_FROM_NUMBER`   | The number calls come from. Optional: without it Bolna's own is used                |
   | `CALLING_ALLOWLIST`     | The only numbers that may be called. Staging does not start without it              |

5. **The switch.** First give a stop to whoever asked us to stop while a release from before `call_stops` ran, in a deploy or a rollback. It can be run again at any time:

   ```sql
   INSERT INTO call_stops (id, person_id, source, at)
   SELECT 'stop-0321-' || k.person_id, k.person_id, k.source, MAX(k.created_at)
   FROM consents k JOIN people p ON p.id = k.person_id
   WHERE k.granted = 0 AND k.source IN ('whatsapp_stop', 'told_staff') AND p.erased_at IS NULL
   GROUP BY k.person_id
   ON CONFLICT (id) DO UPDATE SET at = excluded.at, source = excluded.source;
   ```

   That finds a stop by the consent it took back. Someone who had already said no to both kinds of message took none back, so look for their reply too:

   ```sql
   SELECT c.person_id, MAX(m.sent_at) AS at
   FROM chat_messages m JOIN conversations c ON c.id = m.conversation_id JOIN people p ON p.id = c.person_id
   WHERE m.direction = 'in' AND p.erased_at IS NULL
     AND UPPER(TRIM(m.text, ' .!।')) IN ('STOP', 'STOP ALL', 'UNSUBSCRIBE', 'स्टॉप', 'बंद करें', 'बन्द करें', 'बंद करो',
       'बन्द करो', 'मैसेज बंद करें', 'ये मैसेज बंद करें')
     AND NOT EXISTS (SELECT 1 FROM call_stops s WHERE s.person_id = c.person_id)
   GROUP BY c.person_id;
   ```

   Give each a row in `call_stops`, with `whatsapp_stop` as its source and the `at` shown. A chat moved to the archive is not searched.

   Then `CALLING_PROVIDER` to `bolna` too, in `wrangler.jsonc`, by a pull request. Production only with the owner's yes.

6. **Calls to a staff phone** before anybody else's, on staging. Our tests answer in the words of Bolna's documentation, so only a real call proves each of these. Read what came back with `GET https://api.bolna.ai/executions/<id>`:
   - **Send a test,** in the drawer of a call in a flow, rings a member of staff by the Mobile on their record. It is on no Timeline, and what came of it is gone once the drawer is closed, so the reference and the webhook below need a call a flow places.
   - **Our reference comes back:** the call is on their Timeline with its result.
   - **The header arrives as set:** Workers Logs has no `401` on `/api/hooks/calls`.
   - **A webhook sent twice** changes nothing.
   - **The shape of `extracted_data`:** `result`, `answers` and `score`, each with our own keys, as `test/worker/calls/two-providers.ts` has it. Where it differs, each call ends as "Answered, result not known" and is a task for Care.
   - **A rejected call, and voicemail:** which `status` and `termination_reason` each has. Reject one, and let one go to voicemail: each is tried again, and is no task for Care.
   - **Whether a voicemail's greeting is in the transcript as `user`:** if it is not, a person's words on a call that ended as voicemail, busy or no answer can be told from a greeting, and such a call should go to Care. Until that is built it goes to Care only where they spoke and its `result` is a word we do not know; otherwise it is rung again, unless its `result` is `asked_not_to_be_called`.
   - **`conversation_duration`:** it counts the talk in seconds, not the ringing, and is there on every call that was answered.
   - **The transcript's speakers:** lines begin `assistant:` and `user:`. Any other name, and the call has no turns.
   - **Stopping a call that already rings:** whether `POST /call/<id>/stop` ends it, or only one still queued.
   - **"rescheduled":** whether Bolna rings again by itself. If it does, turn its retries off: how often we call is the step's own.
   - **The shared number:** that it refuses to call a number not verified in the dashboard, and with which status.

7. **Before production, agree with Bolna how long it keeps a call.** It holds the number, the first name where the script says it, the transcript and its summary. Its documentation gives no period and no way to delete one call, and says to ask support@bolna.ai. Agree there too that it deletes the calls an erasure names ([erasure.md](erasure.md)). Every company that hears or reads a call is in that agreement, and in the privacy policy: Bolna, ElevenLabs and Sarvam for the voices, Sarvam as what listens, OpenAI for the model, and Plivo for the line.

Bolna's shared number may call only numbers verified by a code in its dashboard. A number of our own lifts that.

## The agents

**Before agents are switched on in an environment** ([ADR 0480](../decisions/0480-every-call-as-the-owners-agent.md)), in this order, as nothing on screen says it was not done:

1. In Settings, Calls, Library, add how we speak, with the role **Brand tone**. Every kind of call has it from then on. Retired, it leaves every agent at its next run, until it is brought back.
2. Add the lines for booking a demo, with the role **Script suggestions**, and tick them on **Demo booking**. Both texts are private, and never in this repository: the owner has them.
3. Read each kind's opening lines again: one written for another voice may still say that voice's name.
4. Choose what each kind **may book**, in its Set up ([ADR 0481](../decisions/0481-an-agent-books-and-moves.md)). "Calls to us" came as **Moves a visit**; with **Books and moves** it books a demo too. Only a kind that may book has the tools for it.
5. Read each kind's scorecard against that. Demo booking's asks whether a day and a time were offered, which one that may book nothing never does.

**From the first agent made**, by `GET https://api.bolna.ai/v2/agent/<id>`:

- `check_user_online_message` under `task_config` has our two sentences. It is in the provider's page on messages, and not in its schema.
- What these are, which its API does not document and we do not send: `optimize_latency` should be on; `use_fillers`, `hinglish_mode`, `expressive_tags`, `user_online_message_in_llm_history` and `discard_pre_welcome_utterance` off; `interruption_backoff_period` 0. Where one is not, tell whoever keeps the code: set in the dashboard, it would be gone with the next version we save.
- The voice's `temperature` comes back as 0.3. If it comes back as another number the daily check takes it for somebody's change each morning.

**On the first test calls:**

- Say yes to a call back and add "tomorrow at 5": its `result` is `asked_for_person`, and never `call_later`. Do the same on a call to our own line.
- On a kind that may book, ask for a time. A test call is no client's, so each tool answers `call_care`: it books nothing and offers no day or time, and a line of its scorecard that wants one is No.
- See what the documents do not say of a tool: that its sentence is said in the language of the call, and in Workers Logs that no `call_times_unreadable` or `call_booking_unreadable` comes of a pincode or a name left out.
- By `GET https://api.bolna.ai/v2/agent/<id>`, `api_tools` has each tool. The next morning's check finds none of them changed.

**On the first calls to our own line,** made by one of the team:

- Book a demo, move it, and hang up while another is being booked. Each is on Dispatch once, with its WhatsApp, and the last may be a task of Care's too.
- Have a call passed to Care, and talk past five minutes: an agent ends its own calls at five, and nothing says whether a call passed on ends too.

Each approved kind of call has one agent, named `maneman/<environment>/<kind>` ([ADR 0457](../decisions/0457-an-agent-for-each-kind-of-call.md)). Any other agent on the account is left alone. A job brings one a run in step with its kind and the library, every five minutes, and a daily one, before six in the morning, looks for what was changed there. How each stands:

```sql
SELECT kind_id, kind_version, synced_at, fault, fault_detail, fault_since, try_at, not_heard_since FROM call_agents;
```

- **`refused`:** `fault_detail` is the status Bolna answered with. Nothing is sent again until the kind or its files change. A model or a voice it no longer offers is changed in `src/providers/calling/bolna-agents.ts`, by a release, and every agent then follows. To try the same words again:

  ```sql
  UPDATE call_agents SET fault = NULL, fault_detail = NULL, fault_since = NULL WHERE kind_id = '<the kind>';
  ```

- **`unreachable`:** Bolna did not answer, was busy, or no longer takes our key (the alert says which). It is tried every 15 minutes. For the key, make a new one in Bolna's dashboard and set `CALLING_API_KEY` as [provisioning.md](../provisioning.md) says.
- **`live_version` empty, with an `agent_id`:** a call found the agent, or its version, gone. The kind's calls wait, their tries unspent, until the daily check has it put right.
- **`not_heard_since`:** a wish not to be called would not be heard on its calls, as that question was taken out or changed in Bolna, or another by its name was added. `call_stop_not_heard` is in the log with `no`. The kind's calls wait, their tries unspent, and Bolna is asked again each minute one is due; the daily check puts the question back. The same line with `not_known` is a provider that did not say: where `call_agent_settings_not_given` is beside it, Bolna left out the parts it names, and calls wait until our reading of its answer is changed.
- **`asks_old` 1:** it still has the questions of the words before, for calls that went on them. They are taken out once those calls are over, or after three days.
- **`call_agent_look_refused`:** Bolna refused to give back an agent, to have it put right or to clear its webhook. The kind is not asked of again that day. What was changed there may still be in use: hold the agent in its dashboard against the kind.
- **One not updated is looked at too**, against the words its calls go by. Where a file it used can't be found as it was, only its questions are put back, and its words are not looked at until it is updated.
- **A daily check that could not be finished** logs `call_agents_check_unfinished` with why, and runs again each hour until it is.
- **One renamed there** is ours no more: it is told of as deleted, left as it is, and another is made. Delete the old one by hand if nobody needs it.
- **What somebody changed there**, now put back. Where an edit names a host that is not ours, a tool sent our token there: make a new `CALLING_WEBHOOK_TOKEN`. Of a tool or an address, the names of its settings and the host alone are kept:

  ```sql
  SELECT kind_id, found_at, put_back_at, edits FROM call_agent_edits ORDER BY found_at DESC LIMIT 5;
  ```

## A test call of a kind

One of the team is rung by a kind's newest words before calls go by them ([ADR 0467](../decisions/0467-a-change-is-tried-first.md)). It is "Test call" on the kind's page, and "Ring next" on the page of its callers. The drawer reads the call it rang every 3 seconds, and the job `call_tries` reads each minute all that are open:

```sql
SELECT id, kind_id, state, placed_at, ended_at, agent_id, provider_call_id FROM call_tries ORDER BY placed_at DESC LIMIT 10;
```

- **`placing`:** Bolna did not answer the ring. It is looked for under `try:<id>` for 10 minutes, then `not_known`. It is never placed again, so ring again by hand.
- **`calling` long after they hung up:** Bolna has not said it ended. It is read for a day. The phone is free after 15 minutes all the same.
- **`not_placed`:** nobody was rung. `call_try_not_ready` or `call_try_not_placed` in the log has why; `call_try_held` is a kind whose agent was being brought up to date, or had another test call too long: ring again in a minute, or in 10 where a request ended before it let the kind go. One that waited is not rung either where the calling hours ended meanwhile, or the phone changed hands.
- **`call_try_not_ours` in the log:** the call Bolna gave back carries another reference, so nothing of it is written down.
- **`call_try_failed` in the log:** reading one failed. The others were read, and it is read again the next minute, for a day at most.

## Switching it off

Where the assistant answers a number, let that go first, in this order. Switched off before that, the assistant goes on answering, and what a caller asks for reaches nobody:

1. Have the phone company end the main line's forward.
2. Empty the assistant's number in **Settings, Calls, Call rules** ([Setting a rule](#setting-a-rule-for-calls-to-us)).
3. Wait until Bolna shows the number with no agent. Then wait until `heard_to` is later than that and than the end of the last call, and until no call is left unsettled ([both queries](#calls-made-to-us)).
4. Only then switch off, as below. The same order comes before `CALL_AGENTS_PROVIDER` is set to `none`, and before a rollback past migration 0340: the release before it knows of no number, and sends the agent again without what it needs to answer one.

Set `CALLING_PROVIDER` to `none` and release. Calls under way are not cut short, and their results are not read. Each becomes a **Call not confirmed** task for Care a day later. To stop one flow alone, switch that flow off.

## Rolling back past the scripts that say a name

A release from before migration 0326 places a call that is already waiting and says "{{1}}" where the first name belongs ([ADR 0443](../decisions/0443-messages-and-calls-ops-write.md)). `CALLING_PROVIDER` does not stop it: it is part of a release, so the older one brings its own. Before the rollback, switch off each flow this names, and on again only once the newer release is back:

```sql
SELECT DISTINCT v.flow_id
FROM flow_versions v JOIN json_each(v.definition, '$.steps') s
WHERE v.engine >= 3 AND s.value ->> '$.kind' = 'call' AND instr(s.value ->> '$.script', '{{1}}') > 0;
```

```sql
UPDATE flows SET is_on = 0 WHERE id = '<the flow>';
```

A flow that is off sends its messages no more either. Where production went back by itself, do this at once.

## Rolling back past the calls

Once `calls` has a row, do not go back to a release from before that table (migration 0321). That release deletes a flow's runs and does not know that a call names one, so the database refuses. The night's clearing of old rows then fails whole, and so does the erasure of anyone who was called: they stay as they are, not erased. `SELECT COUNT(*) FROM calls;` says whether there is a row; there is none until a provider is switched on.

Switch the provider off instead. If that release must come back all the same, let the calls go of their runs right after:

```sql
UPDATE calls SET flow_run_id = NULL;
```

Clearing and erasures then work, but an erasure leaves the calls and what was said on them, and the row of anyone who asked not to be called. That row is left even where nobody was ever called, so after any erasure made by that release, and once more when the newer release is back, do all of what follows, in this order.

First move what is on a record merged meanwhile to the one kept. The record let go is marked erased too, so without this the client's stop would be deleted and they would be called again:

```sql
UPDATE calls SET person_id = (SELECT p.merged_into FROM people p WHERE p.id = calls.person_id)
WHERE person_id IN (SELECT id FROM people WHERE merged_into IS NOT NULL);
UPDATE call_stops SET person_id = (SELECT p.merged_into FROM people p WHERE p.id = call_stops.person_id)
WHERE person_id IN (SELECT id FROM people WHERE merged_into IS NOT NULL);
```

Then list every try of whoever was erased. Bolna is to delete its copy of each ([erasure.md](erasure.md)). A name that ends in a dot and a number is our own reference, for a try whose ID we no longer hold:

```sql
SELECT c.provider, COALESCE(CASE WHEN t.value = c.tries THEN c.provider_call_id END, c.id || '.' || t.value) AS call
FROM calls c JOIN json_each('[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]') t ON t.value <= c.tries
WHERE c.provider IS NOT NULL AND c.person_id IN (SELECT id FROM people WHERE erased_at IS NOT NULL);
```

Then delete them:

```sql
DELETE FROM calls WHERE person_id IN (SELECT id FROM people WHERE erased_at IS NOT NULL AND merged_into IS NULL);
DELETE FROM call_stops WHERE person_id IN (SELECT id FROM people WHERE erased_at IS NOT NULL AND merged_into IS NULL);
```

## Rolling back past the number the assistant answers

Do the first three steps of [Switching it off](#switching-it-off), then roll back.

## Rolling back past the reviews

A release from before migration 0335 reads the kinds and places calls as it always did: the answer that says a call worked is in a column it does not look at (`call_kind_versions.worked`), and a draft it starts has none until somebody chooses one again. A call it reads back has no score, and nobody can review it.

It does not know of `call_reviews`, and nothing has to be done for them: the database takes a call's reviews out with the call and moves them with it, whichever release erases or merges (the two triggers of migration 0335).

The weeks lose the calls of whoever that release erased, as it leaves no count of them (`call_tallies`). Nothing brings that back.

## Calls that are not confirmed

**Call not confirmed** on the Tasks board means one of two things. They answered and nobody can tell what they said, which may have been not to be called again: no other call of ours goes to them, and no message but one about a visit booked, their money or safety, or what they asked for, until Care have reached them. Or we asked for a call and cannot say what became of it: half an hour with no word that it was placed, or a day with no result. It is never placed again by itself, for the person may have been called, and until it is read or Care have reached them the same messages wait. In Workers Logs, `message_waits_for_call` is a message put off for this until the hours for promotions next open. The sweeper sends it sooner, within minutes of the call being read or Care reaching them, while those hours are open. One with no word is looked for among that agent's calls in Bolna for three days, every two minutes at first and then each hour, and read once it is found. Care calls them, and logging a call that reached them closes the task. Their Timeline has the first as **answered, result not known**, and the second as **not confirmed**, with its flow and when it was tried; that line changes by itself if the result comes later.

Several at once point at the provider:

```sql
SELECT state, provider, COUNT(*) AS calls, MIN(placed_at) AS oldest FROM calls WHERE state IN ('placing', 'placed') GROUP BY state, provider;
```

- **All `placing`:** Bolna does not answer when asked to call. Look at its status page, and in Workers Logs at `call_not_known` and at `vendor_call` lines whose vendor is `calling`. Those whose step is `find` look for these calls.
- **All `placed`:** results are not being read. Check the webhook's address and token. The timer reads each call without the webhook, so look at the same log lines too.
- **`call_status_not_known` in Workers Logs:** Bolna gave a call a status we have no word for, and `status` holds it. The call is taken as still under way, is asked after again, and is never tried again meanwhile. Look the status up in Bolna's documentation, then add it to `UNDER_WAY` or `ENDED` in `src/providers/calling/bolna.ts`.
- **Each ends as "Couldn’t connect" (`failed`):** the key, the agent or the balance was refused. The `call_refused` line holds the status Bolna answered with.

## Calls made to us

A call to the agent of "Calls to us" ([ADR 0470](../decisions/0470-calls-to-us.md), [ADR 0471](../decisions/0471-what-a-call-to-us-comes-to.md)) has a row in `calls_to_us` until it is over and read, then one in `calls` where its person is known or became a lead. The first row stays two weeks with no number in it, so no call is kept twice.

- **Bolna's own list is gone through** every 15 minutes, a day of it at most. `heard_to` says up to when, and `not_listed_since` from when it could not be, empty while it can:

  ```sql
  SELECT heard_to, not_listed_since FROM call_agents WHERE kind_id = 'calls_to_us';
  ```

  A look reads 250 calls; where a stretch has more, it takes half of it, then a quarter. `calls_to_us_listed_unread` in the log counts those listed that could not be read; the rest are kept.

- **`calls_to_us_not_listed`:** the list was not gone through for an hour. Look at Bolna's status page. Where Bolna answers, more than 250 calls came within a quarter of a day. The next look begins where the last ended, seven days back at most: one from before that is in Bolna's dashboard alone, under the agent's calls.
- **Not settled yet**, oldest first. One still here after an hour is one Bolna does not say is over; after a day it is kept as **Call not confirmed** for Care, with `call_to_us_not_read` in the log:

  ```sql
  SELECT id, provider_call_id, began_at, heard_at, ask_at FROM calls_to_us WHERE settled_at IS NULL ORDER BY heard_at LIMIT 20;
  ```

A **Call not confirmed with no client** is one that may be an erased person's, or one with no number that nobody could read, or that could not be written for days, so nothing of it is kept. The provider still has what was said on it: ask them to delete that call, by its `provider_call_id`, then close the task with **Mark done**:

```sql
SELECT provider_call_id, settled_at FROM calls_to_us h WHERE maybe_erased = 1 AND settled_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM task_closures t WHERE t.task_group = 'call_not_known' AND t.subject_id = h.id)
ORDER BY settled_at;
```

- **`call_line`:** the number set for the assistant is not answered, and the alert says why. One missing has to be on Bolna's account. One taken has another agent on it, which is never taken off by us: do it in Bolna. One refused is in the log with Bolna's status. The number set before is answered meanwhile, and the next look, within five minutes, tries again. `call_line_not_kept` in the log is a look that could not be finished: Bolna refused its list of numbers or could not be read, or did not answer.
- **`call_line_held`:** the assistant still answers a number it should not, one changed or emptied, or any while calls are off, as Bolna would not let it go. Bolna's status is in the log. Take the agent off that number in Bolna. It is asked again every five minutes.
- **Bolna allows one number an agent, and refuses the second:** a change of the number links the new one before the old one is let go. Then have the forward ended, empty the number, wait for the next look, set the new one, and have the main line forwarded to it.
- **`call_from_our_number`:** a call showed a number of ours. Have the phone company look at how the main line is forwarded. It opens again with the next such call, so close it once the forward is right.
- **Who a caller is passed to** is Care's number, in **Settings, Calls, Call rules**. A change of it, or of what is said while Care are away, is with the agent in five minutes or so, and nobody is passed on until it is.
- **`call_lookup_address`:** Bolna asks us about each call as it comes in, at `/api/hooks/calls/caller`, and during it by the agents' tools. Somebody asked with our token from an address that is not one of `ITS_ADDRESSES` (`src/providers/calling/bolna-heard.ts`). The address is in Workers Logs, `asked_from` of `callers_hook_other_address`. Hold it against [the ones Bolna lists](https://www.bolna.ai/docs/tool-calling/custom-function-calls.md). Where Bolna has new ones, add them, by a release. Where it has not, somebody else has the token: make a new one.
- **A new `CALLING_WEBHOOK_TOKEN`** is with each agent by itself, in half an hour at most. Until then each question is refused, callers are answered all the same, nobody is passed to Care, nothing is booked or moved on a call, and the alert for refused webhooks may open.
- **In Workers Logs:** `callers_hook_unauthorized`, `callers_hook_other_address`, `callers_hook_unreadable` and `callers_hook_too_often` are questions that were told nothing, and `caller_not_looked_up` is a read of ours that failed.
- **Free times asked for during a call** (`POST /api/hooks/calls/times`, [0473](../decisions/0473-free-times-on-a-call.md)) are proved the same way, and open the same alerts. In Workers Logs, `call_times_late` is an answer that took over six seconds, so the assistant was told "not yet"; `call_times_failed` is a read of ours that failed, `call_times_unreadable` a question with no reference, and `call_times_of_no_call` one whose reference is of no call going on: each was told to pass the person to Care. `callers_hook_too_often` says which `limit` was passed: `call_booking:call` is 20 on one call in an hour, and `call_booking` 300 on all. Past either the person is passed to Care. If the questions are not Bolna's, make a new token.
- **A demo booked during a call** (`POST /api/hooks/calls/demo`, [0475](../decisions/0475-a-demo-booked-on-a-call.md)) is proved the same way, and counts to the same limits. In Workers Logs, `call_booking_late` is one answered "not yet", with what it came to in `came_to`: anything but `booked` and `has_visit` is somebody who said yes to a time and has no visit. `call_booking_failed` is a failure of ours, `call_booking_of_no_call` a call that is over or not ours, and `call_booking_unreadable` a request we could not read.
- **A visit moved during a call** (`POST /api/hooks/calls/move`, [0476](../decisions/0476-a-visit-moved-on-a-call.md)) is proved and counted the same way. `late` is one with a charge and `no_visit` somebody with none to come, both left to Care. In Workers Logs, `call_move_late` is one answered "not yet", with what it came to in `came_to`, and `call_move_failed` a failure of ours.
- **What somebody was told late** is a row of `late_yeses`: the time they said yes to on a call, where our answer was "not yet". One with nothing booked or moved is a task of Care's five minutes on, or an hour on where the call is not settled. One that cannot be kept, or whose call is on nobody's record, raises `call_yes_not_kept`.

### Setting a rule for calls to us

**Settings, Calls, Call rules** has the four: Care's number (`care_number`, whom a caller is passed to), the assistant's number (`line_number`, the one it answers), and what is said while Care are away, in English and in Hindi (`away_en`, `away_hi`). Whoever manages the team that has "Calls to us" changes them, and each change is in the console's Activity.

A number that we answer already, or that leads back to the assistant, is refused. **Undo** puts the old one back, unless somebody has changed it since. To empty a number, clear its box and save.

### Having it answer the main line

On staging first, with a number of its own there, and calls on ([Switching it on](#switching-it-on)). `CALLING_WEBHOOK_TOKEN` is set, and "Calls to us" has an approved version in **Settings, Calls, Kinds of call**.

1. Buy a number in Bolna, and set it as the assistant's number ([Setting a rule](#setting-a-rule-for-calls-to-us)). It is linked within five minutes, or `call_line` says why not.
2. Set Care's number there too: a phone Care pick up, with its voicemail off, and never the main line, which would lead back to the assistant.
3. Ask for a person, and let Care's number ring out. Care have an **Asked for a person** task within 20 minutes. If voicemail took the call, Bolna counts it as a talk with Care and there is no task: do not go on until that phone has none.
4. Call from more than one phone, and once with the number hidden. Each call is on record within 20 minutes of its end. Bolna's documentation does not say these, so see each:
   - a hidden number comes with `from_number` empty, or with no "+";
   - `call_lookup_address` and `callers_hook_unauthorized` stay quiet;
   - a call forwarded from another line opens no `call_from_our_number`;
   - with the token changed on staging for one call, the assistant says no bracket, and no word like `space_name`. Put the token back;
   - with a second number set, whether both may be linked for a moment;
   - the next morning's check of the agents finds nothing changed outside the console.
5. In production, with the owner's yes: the same two numbers, a missed pass proved once more, and the forward of the main line last.

## Changing the provider

Write its file in `src/providers/calling/`, add its name to the factory in `index.ts`, and add it to `LINES` in `test/worker/calls/two-providers.ts`, so the same tests run on it. The script, the hours, the results and the answers stay as they are. A call still open with the old provider is not read from the new one, and becomes a **Call not confirmed** task. To avoid those, switch once no call is open (the query above finds none).
