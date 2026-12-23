# The assistant's calls

Part of the [runbook](../runbook.md), whose opening says how its commands are written.

A flow can call a person beside messaging them ([ADR 0441](../decisions/0441-calls-in-the-flows.md)). Our code decides who is called, when, with which words and what the result means. A provider only places the call. The first is Bolna, whose name is nowhere but its own file (`src/providers/calling/bolna.ts`), `CALLING_PROVIDER` and this page.

## Switching it on

It is off (`CALLING_PROVIDER` is `none` in `wrangler.jsonc`) in every environment. While it is off nobody is called: a flow's call step waits its longest and goes on as if nobody answered.

1. **The agent, in Bolna.** Make one agent for each environment. It holds no words of ours. Its prompt is four variables, which each call brings: `{reference}`, `{language}`, `{script}` and `{questions}`. Tell it to follow the script in that language and to ask the questions, one a line.
2. **What it hands back.** Set its extracted data to two fields: `result`, one of the words in `SAID_RESULTS` (`src/policy/calls.ts`), and `answers`, an object with a key for each question, as `{questions}` names them. Turn the call summary on: it is the note on the Timeline. Leave recording off, for we keep none.
3. **Its webhook.** `https://<the environment's API>/api/hooks/calls`, with the header `Authorization: Bearer <CALLING_WEBHOOK_TOKEN>`. Bolna does not sign what it sends, so this token is the only proof, and the webhook only says that there is news: the call is then read back from Bolna.
4. **The secrets**, as [provisioning.md](../provisioning.md) sets any other:

   | Name                    | What it is                                                                                       |
   | ----------------------- | ------------------------------------------------------------------------------------------------ |
   | `CALLING_API_KEY`       | Bolna's API key                                                                                  |
   | `CALLING_AGENT_ID`      | The agent made above                                                                             |
   | `CALLING_WEBHOOK_TOKEN` | Ours, 32 characters or more. Without it the webhook answers 404 and each call is read on a timer |
   | `CALLING_FROM_NUMBER`   | The number calls come from. Optional: without it Bolna's own is used                             |
   | `CALLING_ALLOWLIST`     | The only numbers that may be called. Staging does not start without it                           |

5. **The switch.** `CALLING_PROVIDER` to `bolna`, in `wrangler.jsonc`, by a pull request. Production only with the owner's yes.
6. **One call to a staff phone** before anybody else's, on staging. Look for three things nothing but a real call can prove: the call is on their Timeline with its result, so our reference came back; Workers Logs has no `401` on `/api/hooks/calls`, so the header arrives as set; and a webhook sent twice changed nothing.

7. **Before production, agree with Bolna how long it keeps a call.** It holds the number, the transcript and its summary. Its documentation gives no period and no way to delete one call, and says to ask support@bolna.ai. Agree there too that it deletes the calls an erasure names ([erasure.md](erasure.md)).

Bolna's shared number may call only numbers verified by a code in its dashboard. A number of our own lifts that.

## Switching it off

Set `CALLING_PROVIDER` to `none` and release. Calls under way are not cut short, and their results are not read. Each becomes a **Call not confirmed** task for Care a day later. To stop one flow alone, switch that flow off.

## Calls that are not confirmed

**Call not confirmed** on the Tasks board means that we asked for a call and cannot say what became of it: half an hour with no word that it was placed, or a day with no result. It is never placed again by itself, for the person may have been called. Care calls them, and logging a call that reached them closes the task. Their Timeline has the call as **not confirmed**, with its flow and when it was tried; that line changes by itself if the result comes later.

Several at once point at the provider:

```sql
SELECT state, provider, COUNT(*) AS calls, MIN(placed_at) AS oldest FROM calls WHERE state IN ('placing', 'placed') GROUP BY state, provider;
```

- **All `placing`:** Bolna does not answer when asked to call. Look at its status page, and in Workers Logs at `call_not_known` and at `vendor_call` lines whose vendor is `calling`.
- **All `placed`:** results are not being read. Check the webhook's address and token. The timer reads each call without the webhook, so look at the same log lines too.
- **Each ends as "Couldn’t connect" (`failed`):** the key, the agent or the balance was refused. The `call_refused` line holds the status Bolna answered with.

## Changing the provider

Write its file in `src/providers/calling/`, add its name to the factory in `index.ts`, and add it to `LINES` in `test/worker/calls/two-providers.ts`, so the same tests run on it. The script, the hours, the results and the answers stay as they are. A call still open with the old provider is not read from the new one, and becomes a **Call not confirmed** task. To avoid those, switch once no call is open (the query above finds none).
