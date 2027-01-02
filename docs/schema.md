# The database schema

What each table in D1 holds, as the migrations leave it. This file is written by `npm run schema`, which applies `migrations/` in order to an empty database and reads every table back; `test/node/database/schema-doc.test.ts` fails until it is run after a migration changes a table. How to write a migration is `docs/migrations.md`.

## Times and dates

A column ending `_at` holds an instant, as ISO 8601 in UTC (`2026-09-27T06:30:00.000Z`). One ending `_date` holds a calendar day in India, `YYYY-MM-DD`, and a day is never cut from an instant's UTC string: it is read as India's date (`src/lib/india-time.ts`). Two `_at` columns hold a day, from before the rule was written (`docs/migrations.md`, rule 7):

- `pieces.fitted_at`: The day FSM's asset says the piece was installed (`Installation_Date`), or the day the technician's app fitted it (`src/domain/inventory/pieces.ts`).
- `pieces.replacement_due_at`: The fitted day plus the base's cycle; the Tasks board reads it as midnight in India on that day (`instantOf`, `src/domain/ops/tasks.ts`).

## What a restore undoes

What each group of tables means if it is left as it was at `<T>`, and how it is put back (`docs/runbook.md`, "Restoring D1"). A table may be in more than one group. Every table is in one: the test fails on a table that is not, until it is added to `RESTORE_GROUPS` (`scripts/lib/restore-groups.ts`).

| What | Tables | Left at `<T>` | Put back by |
| --- | --- | --- | --- |
| Consents given and withdrawn | `consents` | Someone who said stop is messaged again | Adding the rows since `<T>`: they are only ever added |
| Usage measurement turned off or on | `usage_choices` | Someone who turned it off since `<T>` is measured again | Adding the rows since `<T>`: they are only ever added |
| The keys PostHog measures people under | `usage_keys` | A key made since `<T>` is made again, the same, when next asked for | Adding the rows since `<T>` from the copy |
| The PostHog cohorts the console shows, and who is in each | `usage_cohorts`, `usage_cohort_members` | A cohort's members are as they stood at `<T>` until PostHog next calculates it | Nothing: the hourly sync reads each cohort again once PostHog has calculated it again |
| The milestones PostHog hears of | `usage_events` | A visit booked or done, a payment, a refund, a visit missed, an issue raised or a cohort message sent since is never sent | Adding the rows since `<T>` from the copy |
| Terms agreed to | `terms_acceptances` | A booking made since `<T>` has no record of the terms its client agreed to | Adding the rows since `<T>`: they are only ever added |
| That we cannot guarantee a patch we did not supply | `own_patch_acceptances` | A client who accepted it since `<T>` is asked again on their Home, and at the visit | Adding the rows accepted since `<T>`: the first acceptance stands |
| Erasures still to finish in the CRM | `erasure_follow_ups` | An erasure made since `<T>` is not on Tasks for Care to finish in Zoho, and one finished since is again | Adding a row for each erasure since `<T>` from `people.erased_at`; close again any finished since |
| Revoked sessions and phones | `sessions`, `technician_devices` | A lost phone, or a session that was ended, works again | Revoking again: a phone in the console, a client's session with `sessions.revoked_at` |
| Erasures | `people`, `addresses`, `waitlist_entries`, `number_change_requests`, `photos`, `photo_sets`, `hair_profiles`, `grievances`, `no_show_disputes`, `task_closures`, `staff_notes`, `client_alerts`, `current_patches`, `lead_contacts`, `handoff_notes`, `step_send_backs` | Erased people come back in D1, with their own words. Their files stay gone, since R2 is not restored | Erasing again (runbook, "Erasure within the day"). List them before restoring: `SELECT id FROM people WHERE erased_at >= '<T>';` |
| A technician's position and their SOS | `visit_positions`, `sos_alerts` | A position the close or the sweep had deleted comes back; an SOS raised since is lost, and one handled since is open again with where the technician was | The hourly housekeeping deletes old positions again; mark handled once more what was handled since `<T>`, and ask ops of any SOS raised since |
| A fit's sign-off | `fit_sign_offs` | A sign-off asked, flagged or signed since is lost, and a fit closed since reads as closed without one; one declined since is gone from the Tasks board | Nothing to redo for a fit already closed: its job's outcome stands. Ask ops to note on the visit any sign-off since `<T>` the client remembers |
| A client's ask for a hair system made to order | `made_to_order_asks` | An ask made since is gone from the Tasks board, and one closed since is open on it again | The client's next look at the made-to-order step asks again; close again any ask ordered since `<T>`, and ask Care to message any client who asked since |
| A client's rating of a visit | `visit_ratings` | A rating given since is lost: the visit asks for one again, and a low one since is gone from the Tasks board | Nothing to redo: a client who rated since may rate again; ask Care to call any client whose low rating they saw since `<T>` |
| A technician's asks of ops: items, and a visit to move | `kit_requests`, `reschedule_requests` | An ask made since is lost, and one ops settled since is open again on the Tasks board | Closing again on the Tasks board what was settled since `<T>`; the technician asks again for anything lost |
| Kit templates | `kit_templates`, `kit_template_lines` | A template added since is gone, and one changed or deleted since is as it was | Making the changes again on the console's Kit templates page |
| A client's alerts in their app, and the browsers that take theirs and Care's | `client_app_alerts`, `client_push_subscriptions`, `staff_push_subscriptions`, `lead_alert_pushes` | An alert written since is gone from the inbox, and one read since is new again; a browser that allowed pushes since takes none | Nothing: the messages since stay in WhatsApp, and each app or console subscribes on opening |
| A technician's alerts, the kinds they turned off, and the phones that take their pushes | `tech_alerts`, `tech_alert_kinds_off`, `push_subscriptions` | An alert written since is gone from the inbox, and one read since is new again; a kind turned off since is on, and a phone that allowed pushes since takes none | Nothing: the cron writes the day's alerts again as they fall due, a kind is turned off again in Alerts, and the phone subscribes again when the app next opens |
| Number changes, deletion requests, grievances | `number_change_requests`, `people`, `deletion_requests`, `grievances` | A client's new number stops working; a request, or its answer, is lost | Deciding each again in the console |
| Two records of one client merged | `second_numbers`, `people` | A second number added since is nobody's, and one taken off since signs its client in again. Where two records were merged since `<T>`, `people` cannot be left: the file fails, and changes nothing | The number from the client's page in the console. After a merge, carry `people` too, and put right what was damaged in it by hand |
| Payments and refunds | `payments`, `refunds`, `refund_asks`, `refunds_owed`, `dropped_orders`, `razorpay_events`, `payment_links`, `advance_links`, `fit_approvals`, `changed_demos`, `appointment_add_ons`, `razorpay_settlements` | Money Razorpay took or gave back is unrecorded, and Razorpay does not send it again. A settlement since is read again from Razorpay within the week; one older is not. A payment link sent since has no row, though a payment on it still finds its visit; a hair system sent to a client to approve since is asked again by the technician, and one paid since is paid on the Payments tab though its fit waits; a demo changed into a service since has lost the price its client agreed to, and an add-on booked or added since is gone from its visit; an advance link sent since has no row, so a payment on it is not netted off the fit; a refund the system came to owe since, and had not sent, is forgotten, as is an order a discount code let go since | Adding the rows since `<T>`, checked against Razorpay's dashboard |
| Discount codes | `discount_codes`, `discount_code_uses` | A code made or switched off since goes back, and a use since is forgotten, so a single-use code works again | Making or switching off the code again in the console. `discount_code_uses` is only ever added to |
| Bookings and moves | `appointments`, `slot_holds`, `slot_hold_add_ons`, `slot_claims`, `dispatch_moves`, `move_proposals`, `visit_changes`, `consultation_requests`, `first_fit_requests` | A visit booked, moved or cancelled since is lost, and its time can be booked again | The rows since `<T>`, before the switch is turned off |
| Messages | `outbound_messages`, `flow_events`, `flow_runs`, `flow_steps_done`, `calls`, `call_stops`, `call_asks`, `call_reviews`, `pay_links`, `cohort_sends`, `message_template_versions`, `message_template_texts` | The sweeper sends again what was sent since; a reminder or follow-up written since is written again; a payment link sent since opens the closed page until it is sent again; a cohort's member sent a template since may be sent it again; a template approved since waits again | The rows since `<T>`, before the switch is turned off |
| The Care inbox | `conversations`, `chat_messages`, `chat_photos`, `instagram_reads`, `client_reports`, `client_report_photos`, `care_owners`, `lead_owners`, `lead_follow_ups`, `care_weekly_off`, `care_leave`, `care_names`, `city_matters`, `quick_replies`, `remedies`, `technician_updates` | A message written since, the client's or ours, is gone from its thread | The rows since `<T>`; WhatsApp's own copy shows what was said |
| Technicians' steps, pieces and photographs | `job_events`, `checkins`, `visit_outcomes`, `consumables_used`, `consumable_shortfalls`, `no_show_cases`, `no_show_disputes`, `no_show_refunds`, `pieces`, `photos`, `photo_sets` | Steps, check-ins, outcomes, pieces fitted, no-shows, disputes and the refunds they owe since are lost; a photograph's file is kept with no row | The rows since `<T>` |
| Hair profiles | `hair_profiles` | A profile recorded since is lost, and one an erasure blanked since is whole again | Adding the rows since `<T>`: they are only ever added. Erasing again blanks the rest |
| Purchase orders | `purchase_orders`, `po_lines`, `receipts`, `receipt_lines`, `supplier_claims`, `custom_orders` | An order drafted since is gone, one approved, sent, received or cancelled since goes back to where it stood, a receipt since is lost with the stock it brought, and a claim or custom order since is gone or back at its earlier step | Adding the rows since `<T>`, and each order's, claim's and custom order's state from the audit log and Razorpay |
| Stock | `stock_movements`, `stock_places`, `stock_lots`, `stock_lot_moves`, `kit_deliveries`, `stock_transfers`, `stock_units`, `stock_unit_events`, `piece_returns` | A delivery, transfer, count or loss recorded since, or a job's use, is lost, so what each place holds is wrong; a hub or stockroom added or changed since goes back, and each piece is where it was | Adding the rows since `<T>`, and setting each unit where its latest line of history puts it |
| Where clients came from, and what Google and Meta were told | `visitors`, `touches`, `person_attribution`, `conversions`, `retarget_signals`, `audience_members` | A visit, chat or call since is not put down to its channel, what a client told ops is gone, a conversion or a look shared since is never sent, and a client fitted since joins no list of our clients | Adding the touches, conversions, looks shared and list members since `<T>` from the copy, then bringing each person's attribution up to date from their touches |
| Referrals and credits | `referral_codes`, `referral_attributions`, `credit_ledger`, `waitlist_entries`, `referral_channels`, `channel_attributions`, `partner_payouts`, `spend_entries`, `campaign_links`, `ad_days`, `ads`, `ad_weeks`, `ad_places`, `search_share_days`, `site_session_days` | A credit, a grant, a partner, a partner's payment, an entry of spend, a campaign link or a place on a waitlist disappears; an ad's or the site's figures for a day come back at the next read | The rows since `<T>`. `credit_ledger` is only ever added to |
| Ops' settings and what we sell | `ops_settings`, `price_book`, `po_letterhead`, `standard_costs`, `targets`, `services`, `add_ons`, `add_on_visits`, `add_on_minutes`, `packages`, `slot_times`, `serviceable_pincodes`, `technician_leave`, `leave_requests`, `technician_hours`, `visit_blackouts`, `city_blackouts`, `cities`, `city_prices`, `city_settings`, `gst_registrations`, `zones`, `consumables`, `hair_systems`, `consumable_usage`, `suppliers`, `supplier_items`, `qc_points`, `checklist_items`, `partial_reasons`, `lost_reasons`, `not_fitted_reasons`, `failure_reasons`, `pay_grades`, `visit_pay_rates`, `word_versions`, `flows`, `flow_versions`, `site_word_publishes` | A price, package, service, rule, area, day's times, day off, consumable, supplier, job-sheet list, pay rate, wording or flow set since goes back | Setting it again in the console, which audits it |
| Staff and access | `staff`, `staff_service_tokens`, `staff_access_mode`, `roles`, `role_levels`, `staff_roles` | Someone taken off the Staff list since, or a role taken back, is let in again | Setting it again on the Staff page, before anything else |
| Tasks | `task_owners`, `task_closures`, `task_spans`, `task_exits`, `stock_risks`, `staff_tasks`, `task_snoozes` | A task closed since opens again, one given to someone since is nobody's, a task's span closed since closes again the next night, dated then, a fit's stock risk is found or cleared again within the hour, a task written by hand since is gone, one marked done since open again, and one snoozed since is back on the board | Closing or giving it again on the Tasks board |
| The audit log | `audit_log` | Who did what since `<T>` | Adding the rows since `<T>`: they are only ever added |
| New people, leads, addresses and try-ons | `people`, `leads`, `addresses`, `tryon_jobs`, `crm_contact_updates` | Bookings and leads made since are lost here; the CRM has the leads | The rows since `<T>` |
| Technicians, and the old catalogue table | `technicians`, `technician_grades`, `fsm_items` | A technician added or changed since, or a grade given them, goes back | The rows since `<T>`; ops can add one again on the Technicians page |
| Recalls | `recalls`, `recall_pieces` | A recall raised since is gone though its lot stays blocked and its pieces stay due; one closed since is open again | Raising the recall again on the Quality page names the same lot, already blocked, so it is refused: ask the engineer |
| Cycle counts | `count_tasks`, `count_lines` | A count since is open again, though the ledger keeps what it took; a task raised since is raised again the next morning | Counting the task again on the Counts page: the ledger takes a count that agrees with it as nought |
| The demand forecast | `forecast_runs`, `forecast_lines`, `demand_events`, `plan_lines`, `forecast_accuracy` | A forecast run since is gone and the last before stands until the next is due, an event ops added or took off since is gone or back, a plan line decided since is proposed again, though its transfer or order stands, and a period measured since is measured again from the movements | Adding the events again on the Supply plan page; the next run is due within the planning period |
| Learned drive times | `drive_factors` | The drive times learned the night before `<T>` stand until the next night's run | Nothing: each night's run learns them afresh from the drives done |
| Worked out from other tables | `last_visits`, `ops_settings_snapshot`, `stock_balances`, `stock_lot_balances` | Nothing of their own: triggers keep each from the table it is worked out from | Putting back that table |
| Demand looked up | `pincode_demand` | Lookups since are not counted, so a pincode looked up since ranks a little lower to open next | Nothing: the counts rank, they decide nothing |
| Launches scheduled | `pincode_launches`, `pincode_launch_pincodes` | A launch scheduled or cancelled since is gone or back, and one the cron served since is scheduled again, though its pincodes stay served and those waiting told | Scheduling or cancelling it again in Areas; one served since, marking it live is the cron's next run |
| India Post's pincodes | `pincode_directory` | A quarter's refresh since is undone, so the console offers India Post's pincodes as they were | Loading the file again: `node scripts/ops/load-pincode-directory.ts <environment>` |
| The storage meter | `stored_objects`, `storage_meter` | Objects stored or deleted since are counted wrongly, as R2 is not restored | The rows since `<T>` |
| Housekeeping | `alerts`, `vendor_breakers`, `board_version`, `cron_jobs`, `cron_runs`, `credit_expiry_cursor`, `counters`, `idempotency`, `number_codes`, `otp_challenges`, `tryon_sessions`, `events`, `zoho_access_tokens`, `hr_claims` | Nothing that lasts | Nothing |
| Leave kept in step with Frappe HR | `hr_leave_links`, `hr_sync_marks` | Leave linked to Frappe since is unlinked, and the hourly pass reads Frappe's changes again from where it was | Nothing by hand: the next passes link each leave again to the application Frappe already holds for its days |
| Pay sent to Frappe HR's payroll | `hr_payroll_sends`, `hr_reimbursements`, `hr_payroll_postings` | A month sent since shows on Technician pay as not sent, and an expense report paid since may go in a later month | Sending the month again from Technician pay, which replaces what Frappe holds for it |
| The database's identity, and the restore's own switch | `deployment_identity`, `maintenance` | The identity is the same at every minute. Going back undoes the switch, so the steps turn it on again | Nothing |
| The words ops gave the messages | `message_wordings`, `message_wording_texts` | Words given a message since are lost, and one WhatsApp passed since goes in the words before; one sent to WhatsApp since is known by a name we no longer hold | Giving the words and approving them again, which sends them to WhatsApp under a new name |
| The messages and calls ops wrote for the flows | `flow_messages`, `call_wordings` | One written since is gone, and what was approved of a call since is as it was; a flow published since goes back with it | Writing it and approving it again |
| The kinds of call ops set up | `call_kinds`, `call_kind_versions`, `call_callers`, `call_tries`, `call_tallies` | A kind added since is gone, as is each test call since, and one changed, approved or retired since is as it was; a week counts nothing of a call whose person was erased since | Setting it up again on the console and approving it |
| The rules for calls to us | `call_rules` | A number or words changed since are as they were | Setting them again on the console |
| The calls being made to us | `calls_to_us` | A call heard of since is not known, and one settled since waits to be read again: both are found in the provider's own list, one of somebody erased since among them | The rows since `<T>`, before the switch is turned off |
| What a call was told WhatsApp will confirm | `late_yeses` | Somebody told so since, with nothing booked, is on nobody's list | The rows since `<T>`, before the switch is turned off |
| The call library | `library_items`, `library_versions`, `library_files` | A file added or replaced since is as it was, and its original waits in the bucket under a name we no longer hold; our own item is made again by itself | Adding or replacing the file again |
| The agents of the kinds of call at the calling provider | `call_agents`, `call_agent_edits` | One made since is still at the provider, where it is found by its name; one updated since is looked at the next morning, and what was changed there since is not kept to read | Nothing: the job brings each in step by itself |

## Tables

- [ad_days](#ad_days): Each ad's cost, views and clicks by the day, read from Google's and Meta's ad accounts, and for Meta who reached our page, watched or started a chat (ADR 0400).
- [ad_places](#ad_places): Where Meta showed each ad by the day, in Reels, Feed, Stories or elsewhere, and what it cost there (ADR 0400).
- [ad_weeks](#ad_weeks): Meta's figures for an ad over seven days that single days do not add up to: how often each saw it, and its ratings (ADR 0400).
- [add_on_minutes](#add_on_minutes): An add-on's minutes on one service, where they differ from its usual (ADR 0431).
- [add_on_visits](#add_on_visits): The kinds of visit each add-on goes with (ADR 0431).
- [add_ons](#add_ons): Add-ons, such as dye, a visit may take: name, minutes, kit item, on or off (ADR 0431).
- [addresses](#addresses): Each address a client has given, in the app or to ops on the phone, who then saved it for them (`given_to_staff`). The current one has `replaced_at` empty; earlier ones stay for the visits booked to them (ADR 0042, ADR 0054, ADR 0092).
- [ads](#ads): Each ad's name, ad group and campaign as an ad account last gave them, with our copy of Meta's picture of it (ADR 0400).
- [advance_links](#advance_links): Each advance link a technician or ops sent a client before the fit: the recommended hair system, the share of its fit price asked, when Razorpay made it and when it closes, and the payment that paid it (ADR 0432).
- [alerts](#alerts): One row per alert while it is open, kept once it is resolved; raising it again counts it (ADR 0067).
- [appointment_add_ons](#appointment_add_ons): An add-on on a visit, booked with it or added there, and when the client agreed (ADR 0431).
- [appointments](#appointments): Each visit, mirrored from FSM or booked without it: when, with whom, of what type and in what state, and what we have learnt of each since, such as the window asked for and its invoice. `fsm_id` is FSM's ID for a visit FSM holds, otherwise the row's own (ADR 0032, ADR 0110).
- [audience_members](#audience_members): Each client whose first fit was paid, once a list: added to Google's and Meta's lists of our clients, so our ads for a first fitting skip them, and taken off when they are erased, ask us to stop, or their first fit's payment is refunded in full (ADR 0355).
- [audit_log](#audit_log): Every ops action that reads or changes a client's data, and who took it. An entry is never changed (ADR 0031).
- [board_version](#board_version): One row: a number that triggers raise whenever a visit, a move, leave, a technician or the day's slot times change, so the open dispatch board reads itself again only then (ADR 0069).
- [call_agent_edits](#call_agent_edits): What somebody changed of an agent at the calling provider, kept to read once ours was put back (ADR 0457).
- [call_agents](#call_agents): The calling provider's agent for each kind of call: its ID there, the version calls go by, what that was made from, and how far a change to it has got (ADR 0457).
- [call_asks](#call_asks): Each time a call waited for Growth to say whether a number nobody has proved may be rung, how that ended and who decided (ADR 0446).
- [call_callers](#call_callers): Each caller to try a kind of call with, one that came ready or one kept from a real call: what to say and when it goes well, naming nobody (ADR 0465, ADR 0467).
- [call_kind_versions](#call_kind_versions): Each version of a kind of call: what it says, finds out and is told, how its calls are scored, and who approved it; the newest approved is the one calls go by (ADR 0453).
- [call_kinds](#call_kinds): Each kind of AI call: its name, the team that reviews its calls, and whether it is retired (ADR 0453).
- [call_reviews](#call_reviews): What a team said of a call's score, each kept: agreed, a line or the rules changed, or a note (ADR 0465).
- [call_rules](#call_rules): What ops set for the calls made to us: whom one is passed to, the number the assistant answers, and what it says while Care are away (ADR 0470).
- [call_stops](#call_stops): Each time someone asked us not to call them, which stands until they agree anew to be contacted, inside WhatsApp (ADR 0441).
- [call_tallies](#call_tallies): What the weeks count of a call whose person was erased: its kind, day, city, score and cost, and nothing of whose it was (ADR 0465).
- [call_tries](#call_tries): Each test call of a kind with one caller, on a phone of our own: the version it was rung on, where it stands, what was said and how it was scored; no client and no number (ADR 0467).
- [call_wordings](#call_wordings): Each version of what a flow's call says and finds out, how often it tries and how long it waits, and who approved it.
- [calls](#calls): Each AI call a flow makes, and each made to us once it is over: its tries, what it came to, what was said, the note, the answers asked for, how it was scored and how it stands after its reviews; no recording and no number (ADR 0441, ADR 0465, ADR 0470).
- [calls_to_us](#calls_to_us): Each call to us the calling provider told of, with the number it came from until it is over and read; then its ID, and when a caller on no record said no to messages, for some days, so that it is never kept twice (ADR 0470, ADR 0475).
- [campaign_links](#campaign_links): Growth's campaign links: a society activation's or an offer's short link, its tags, code and discount for the first fit, and when it was retired (ADR 0288).
- [care_leave](#care_leave): Leave for a Care team member, from one date to another; their chats are covered meanwhile (ADR 0134).
- [care_names](#care_names): The first name each Care team member is known by to clients, as their Support card shows it (ADR 0136).
- [care_owners](#care_owners): Each client's named Care person, given at first chat and moved by a Customer Care manager (ADR 0131).
- [care_weekly_off](#care_weekly_off): Each Care team member's weekly days off, as a Customer Care manager sets them (ADR 0134).
- [changed_demos](#changed_demos): A demo made a service of the client's own hair patch: its price, once agreed (ADR 0425).
- [channel_attributions](#channel_attributions): A person who came through a partner's code, and what the friend and the partner earned once fitted (ADR 0123).
- [chat_messages](#chat_messages): Every message in a Care inbox thread: what the client wrote, our replies, and notes only staff see (ADR 0129).
- [chat_photos](#chat_photos): The photographs in Care's chats, each an object in the client photos bucket: one a client sent on WhatsApp or Instagram, copied from there, and one staff sent with a reply (ADR 0410).
- [checkins](#checkins): Each "I have arrived", passed or not, with the distance measured and the radius in force (ADR 0065); an erasure blanks where the phone was (ADR 0094).
- [checklist_items](#checklist_items): Each kind of visit's checklist as ops set it, an item they took off kept as retired; a kind with no rows takes the committed list (ADR 0087).
- [cities](#cities): Our cities, each a row ops edit at Admin › Cities: its state for GST, its zone, whether it is served and offered. A lead, a pincode, a technician and a stock place name one, and a zone groups them for staff access (ADR 0109, ADR 0198).
- [city_blackouts](#city_blackouts): Days on which no visit is offered in one city alone (ADR 0119).
- [city_matters](#city_matters): A matter Customer Care sent from a chat to the client's city, on that city's Tasks until it is closed (ADR 0135).
- [city_prices](#city_prices): A price a city sets apart from the book's, from a day, which comes first there (ADR 0198).
- [city_settings](#city_settings): A rule a city sets apart from the national one: its check-in radius or reminder hour (ADR 0198).
- [client_alerts](#client_alerts): What every technician reads in red before they start on a client, raised by staff or by a technician at a close; one taken off is marked so, never deleted, until an erasure (ADR 0242).
- [client_app_alerts](#client_app_alerts): A client's alerts in their app, over the last 30 days: one beside each message written to them but WhatsApp's own, and one each time a technician asks for their sign-off; when each was pushed and read (ADR 0255).
- [client_push_subscriptions](#client_push_subscriptions): The session that takes a client's pushes, one subscription a session, by the push service's address; a session signed out, revoked or ended takes none (ADR 0255).
- [client_report_photos](#client_report_photos): Up to three photographs a client sends with a report, each an object in the client photos bucket (ADR 0259).
- [client_reports](#client_reports): Each issue a client reports from the app, numbered as MM-ISS-0032, with its category, their words, the Care chat it went into, and when Care closed it or the client marked it sorted or reopened it (ADR 0259).
- [cohort_sends](#cohort_sends): Growth's WhatsApp messages to a cohort's members, a PostHog cohort's or one of people who have not booked yet: a row for each member a send queued one for, with its template, so no one gets one twice within the gap (ADRs 0367 and 0391).
- [consents](#consents): What each person agreed to, under which notice's version, and where (ADR 0094). Rows are only ever added (ADR 0042, ADR 0049).
- [consultation_requests](#consultation_requests): A consultation asked for with self-serve booking off, for ops to fix the hour (ADR 0060).
- [consumable_shortfalls](#consumable_shortfalls): A job that used less than its service expects, or nothing where a visit always uses something, with the technician's reason; one row a visit, open until ops close its task (ADR 0222).
- [consumable_usage](#consumable_usage): What each service, a kind of visit at a tier of the price book, is expected to use of each consumable: where the technician's steppers start (ADR 0087).
- [consumables](#consumables): The consumables ops keep: name, unit, SKU, what one costs, the reorder levels, the day it is retired from, and FSM's part for it (ADR 0087).
- [consumables_used](#consumables_used): The consumables a technician recorded at a job's third step, with what its service expected and what one cost that day (ADR 0038, ADR 0087).
- [conversations](#conversations): The Care inbox: one thread for each number that writes to our WhatsApp number, each account that writes to us on Instagram, and each client we have written to, with what Care's phones last rang for it (ADR 0129, ADR 0388, ADR 0414).
- [conversions](#conversions): Each lead, consultation booked and done, and payment, recorded once for Google and Meta, with the client's channels when it happened and each platform's send (ADR 0288).
- [count_lines](#count_lines): Each item a count task counted: what the ledger held, which the counter never saw, the count, any recount, and whether the ledger took it (ADR 0185).
- [count_tasks](#count_tasks): Each cycle count of one class of items at one place: raised once its period comes round, counted blind, counted again where it differs, signed off where that stands (ADR 0185).
- [counters](#counters): Fixed-window counters for the rate limits and the daily ceilings (ADR 0011).
- [credit_expiry_cursor](#credit_expiry_cursor): One row: how far the pass that closes expired credits has got, so it reads only the grants that expired since.
- [credit_ledger](#credit_ledger): Service-visit credits, entry by entry, each drawing on the grant it spends; a balance is summed, never kept (ADR 0033).
- [crm_contact_updates](#crm_contact_updates): A client's contact change still owed to their CRM lead, which the sweeper sends again until the lead has it (ADR 0203).
- [cron_jobs](#cron_jobs): Each job of the cron, and how many runs in a row it has failed (ADR 0067).
- [cron_runs](#cron_runs): One row: when the cron's latest run started and its last finished run ended, so a run cut short is told by the next.
- [current_patches](#current_patches): The hair patch a person wears that we did not supply, a row each time it is recorded, the last standing: its brand, its type, the month it was fitted and the month it is due to be replaced, which Growth's call comes two weeks before, when another place last serviced it, where it was recorded, and that they asked not to be called (ADR 0407, ADR 0425).
- [custom_orders](#custom_orders): Each hair system made for one client to their exact spec: the spec, supplier and price, its payment link and payment, and the order it was bought on (ADR 0174).
- [deletion_requests](#deletion_requests): A client's request to be erased, waiting for ops, and what ops decided (ADR 0042, ADR 0078).
- [demand_events](#demand_events): The calendar of uplifts ops keep, each an event in a city or every city, which lifts the forecast's baseline (ADR 0179).
- [deployment_identity](#deployment_identity): Which environment's database this is, so a Worker refuses to serve on another's (ADR 0003).
- [discount_code_uses](#discount_code_uses): Each time a discount code was entered on a booking, its hold or its visit: by whom, and what it took off before GST once the price was known. Never deleted: one taken off is marked removed (ADR 0108).
- [discount_codes](#discount_codes): The discount codes ops make: a percentage with an optional cap or an amount, the kinds of visit each covers, its last day and limits, and whether it is switched off (ADR 0108).
- [dispatch_moves](#dispatch_moves): Every move ops make on the dispatch board: from where to where, by whom, why, what FSM said, and whether the client was told (ADR 0069).
- [drive_factors](#drive_factors): Each city's drive times learned from its technicians' drives, a row a weekday or the weekend and hour: the middle drive's time as a per cent of its estimate and how many drives stand behind it, written afresh each night (ADR 0294).
- [dropped_orders](#dropped_orders): The Checkout orders let go before they were paid, and a payment made on one since, given back once (ADR 0100).
- [erasure_follow_ups](#erasure_follow_ups): Each erasure Care still finish by hand in the CRM, which the Tasks board lists until they close it (ADR 0066).
- [events](#events): What happened, for analysis, with no personal data in its payload.
- [failure_reasons](#failure_reasons): Why a hair system failed, as ops set them, one they took off kept as retired; none means the committed list (ADR 0273).
- [first_fit_requests](#first_fit_requests): A first fit asked for on the site's form with the consultation; a person's latest stands (ADR 0086). The form no longer asks for one (ADR 0105), and only the data export, erasure and an old consultation request's line still read it.
- [fit_approvals](#fit_approvals): A one visit's hair system the technician chose, for the client to approve and pay for in their app before the fit starts: one row a visit, asked, asked for another, paid, free by a code, or withdrawn, with Checkout's order and the payment that paid it (ADR 0358).
- [fit_sign_offs](#fit_sign_offs): The client's sign-off of a fit, one row a visit: asked, flagged with their words, signed in their app, or declined with the technician's why, which opens a Tasks row (ADR 0254).
- [flow_events](#flow_events): What changed about a person that may move them in a flow, kept until their runs are looked at (ADR 0440).
- [flow_messages](#flow_messages): Each message ops wrote themselves for a flow: its name, what kind it is, and what it was copied from; its words are in message_wordings.
- [flow_runs](#flow_runs): Each person's way through a flow: what started it and what it is about, the instant its waits count from, the step it stands at and the one it left, and how it ended (ADR 0439, ADR 0440).
- [flow_steps_done](#flow_steps_done): Each step a run has done or waits on, once: what it came to, what it made, and when the run goes on without a result (ADR 0439).
- [flow_versions](#flow_versions): Each version of a flow: what starts it, whom it is for, when they leave it, and its steps; the newest that came into force is run, and one that has not is the draft (ADR 0436, ADR 0440).
- [flows](#flows): Each flow of messages to clients: whether it is on, and what of it is locked (ADR 0436, ADR 0437).
- [forecast_accuracy](#forecast_accuracy): How right each forecast run was: its first period's expected use and high case of each stock code in each city beside what the kits used (ADR 0183).
- [forecast_lines](#forecast_lines): Each forecast run's expected use of each stock code in each city and period, with what each of its four layers gave (ADR 0179).
- [forecast_runs](#forecast_runs): Each demand forecast run, once a planning period: its period, horizon and the rates it learned (ADR 0179).
- [fsm_items](#fsm_items): FSM's catalogue, to read each appointment's visit type from its service item and to compare FSM's prices with the price book (ADR 0032, ADR 0073).
- [grievances](#grievances): A client's grievance, and the answer ops recorded (ADR 0049, ADR 0078).
- [gst_registrations](#gst_registrations): A state's own GST registration, supplying the visits in it, and its Books branch (ADR 0198).
- [hair_profiles](#hair_profiles): Every version of a client's hair profile, the fit spec and the history: the technician's at a visit, once for each of the phone's events, ops' corrections, and the client's own answers before a visit (ADR 0385). Never changed, only blanked (ADR 0106).
- [hair_systems](#hair_systems): Each hair system kept in stock: its product, base size, colour, grey and density, matched exactly to a client's profile; its stock code is a row of `consumables`, counted in pieces (ADR 0156).
- [handoff_notes](#handoff_notes): The note a technician leaves at a visit's close for whoever takes the client's next job, one a visit, shown as Handoff on that job (ADR 0242).
- [hr_claims](#hr_claims): Payroll's sends and postings in flight, each claimed by the run doing it (docs/hr).
- [hr_leave_links](#hr_leave_links): Each Frappe HR leave application a leave in the console is, and which side it began on (docs/hr).
- [hr_payroll_postings](#hr_payroll_postings): Each Payroll Entry posted to Zoho Books, and its payout (docs/hr).
- [hr_payroll_sends](#hr_payroll_sends): Each month's visit and holiday pay sent to Frappe HR's payroll, and what was held back (docs/hr).
- [hr_reimbursements](#hr_reimbursements): Each Zoho Expense report paid with salary: the month it went in, and when it was marked paid (docs/hr).
- [hr_sync_marks](#hr_sync_marks): How far the hourly Frappe HR pass has read each kind of change it applies (docs/hr).
- [idempotency](#idempotency): The stored answer to each `Idempotency-Key`, so a request sent again gets its first answer (ADR 0011).
- [instagram_reads](#instagram_reads): When our Instagram account was linked, before which no message is taken, and when its chats were last read (ADR 0414).
- [job_events](#job_events): The technician app's writes, each once by the ID the phone gave it, and whether it has reached FSM (ADR 0038, ADR 0065).
- [kit_deliveries](#kit_deliveries): Each sending to a technician: their kit, once, when they join, and items after; its items are stock_transfers rows (ADR 0378).
- [kit_requests](#kit_requests): A technician's request of ops for items, with why, open until ops send or decline it or they take it back (ADR 0249, ADR 0378).
- [kit_template_lines](#kit_template_lines): Each tool and consumable a kit template holds, in SKUs (ADR 0378).
- [kit_templates](#kit_templates): What fills a technician's kit in one go, by name, such as one for each clipper (ADR 0378).
- [last_visits](#last_visits): Each client's last first fit, service or replacement done, and last consultation done, kept from the view `last_visits_now` by each write that changes their visits (src/domain/visits/visit-upkeep.ts); the Tasks board's At-risk client and First fit to book read it (ADR 0086), the second along `last_visits_unfitted`, the clients not fitted since their consultation.
- [late_yeses](#late_yeses): The time somebody last said yes to on a call and was told WhatsApp will confirm, as our answer could wait no longer: Care's task where nothing came of it (ADR 0476).
- [lead_alert_pushes](#lead_alert_pushes): No longer written or read: each lead's wait once pushed to Care on shift, until a later release drops it (ADR 0388).
- [lead_contacts](#lead_contacts): Each contact with a lead staff logged: how, what came of it, their note, who and when (ADR 0413).
- [lead_follow_ups](#lead_follow_ups): When a lead is contacted next, one row a person: set with a contact, or the day one lost is tried again (ADR 0413).
- [lead_owners](#lead_owners): Each lead's owner in Growth, given as they reach us and moved by a Growth manager; none while they wait for one (ADR 0413).
- [leads](#leads): Each booking, waitlist sign-up and try-on claim as the CRM receives it, and whether it has reached the CRM and FSM (ADR 0011, ADR 0012).
- [leave_requests](#leave_requests): A technician's ask for leave from their phone, which Operations approve or decline on Tasks; an approval records the leave and names it.
- [library_files](#library_files): Each file uploaded to the call library, kept in the LIBRARY bucket under its ID, and when its original was deleted (ADR 0454).
- [library_items](#library_items): Each item of the call library: its name, its role, who last checked it and whether it is retired; one is our own, made by itself (ADR 0454).
- [library_versions](#library_versions): Each version of a library item: its text, the file it was read from, and whether it is the one in use (ADR 0454).
- [lost_reasons](#lost_reasons): Why a client is not going ahead with a fit after their consultation, as ops set them, one they took off kept as retired; none means the committed list (ADR 0149).
- [made_to_order_asks](#made_to_order_asks): A client's ask for a hair system made to order, kept as the app tells them their size is, one a client, visit and package while open, a Tasks row until ops close it, having ordered it (ADR 0253).
- [maintenance](#maintenance): One row while D1 is being restored: the cron and the queue consumers stand still until it is deleted (runbook, "Restoring D1").
- [message_template_texts](#message_template_texts): Each version's text in English and in Hindi, as WhatsApp has it: its variables, its buttons, and whether WhatsApp has approved it (ADR 0435).
- [message_template_versions](#message_template_versions): Each version of each WhatsApp template but the login code's: the message it is a version of, how WhatsApp files it, and whether a picture goes above it (ADR 0435).
- [message_wording_texts](#message_wording_texts): Those words in English and in Hindi: who gave them, and where WhatsApp stands on them (ADR 0442).
- [message_wordings](#message_wordings): Each set of new words ops give a WhatsApp message: its number, its name at WhatsApp, and who approved it and when (ADR 0442).
- [move_proposals](#move_proposals): A move to another day ops asked a client to confirm: where the visit would go, until when, and whether it was accepted, taken back or made moot (ADR 0115).
- [no_show_cases](#no_show_cases): The evidence a no-show is ruled on, the ruling, and what a charge cost the client (ADR 0065, ADR 0072, ADR 0096).
- [no_show_disputes](#no_show_disputes): A client's dispute of a no-show's charge, one a charge, and ops' ruling on it, refunded or upheld, with their reason (ADR 0096).
- [no_show_refunds](#no_show_refunds): What a no-show's ruling gives back of the visit's payment, kept as owed with the ruling until it is refunded or left to ops (ADR 0096).
- [not_fitted_reasons](#not_fitted_reasons): Why a hair system could not be fitted today, as ops set them, one they took off kept as retired; none means the committed list (ADR 0270).
- [number_change_requests](#number_change_requests): A client's change of mobile number: the codes proven on both numbers, and what ops decided (ADR 0042, ADR 0078).
- [number_codes](#number_codes): Each WhatsApp code sent to prove a number typed into the site, with the number and the code only as hashes (ADR 0081, ADR 0104).
- [ops_settings](#ops_settings): The business inputs ops set in the console, a row each; a row that is not there means the committed default (ADR 0061).
- [ops_settings_snapshot](#ops_settings_snapshot): One row holding every `ops_settings` value, kept by that table's triggers: the one row a request reads (ADR 0088).
- [otp_challenges](#otp_challenges): Each one-time code sent, as a hash, with its sends and attempts (ADR 0030, ADR 0052).
- [outbound_messages](#outbound_messages): Each WhatsApp message, from queued to sent, delivered and read, with its words and buttons as it went (ADR 0041, ADR 0388).
- [own_patch_acceptances](#own_patch_acceptances): That a client accepts we cannot guarantee a patch we did not supply: one row a client, once for every such service, with which wording and when, and the last ask for it from a visit (ADR 0406).
- [packages](#packages): Each package a client chooses and stays on: how often its service visit falls due and how many months its hair system is worn; its first fit, service visit and replacement are rows of `services` under its code, which its hair systems name as their product (ADR 0211).
- [partial_reasons](#partial_reasons): The reasons a job may be left partly done, as ops set them, one they took off kept as retired; none means the committed list (ADR 0087).
- [partner_payouts](#partner_payouts): Each month's payment to a partner, as Finance made it from the payout tool, with its reference (ADR 0124).
- [pay_grades](#pay_grades): The seniority grades Finance names for technicians' pay per visit (ADR 0122).
- [pay_links](#pay_links): Each payment link sent on WhatsApp, under the random token maneman.in/pay/<token> sends on to Razorpay by while it is open: the link, its amount, what it pays for and until when (ADR 0300).
- [payment_links](#payment_links): The Razorpay payment link a consultation and fit in one visit is paid by once the client is fitted: one a visit, the product and its price, when Razorpay made and texted it, and the payment that paid it (ADR 0105).
- [payments](#payments): The mirror of Razorpay's payments, and where each stands in Books (ADR 0044).
- [people](#people): One row per person, keyed by mobile number. D1 owns the identity; the CRM's and Books' IDs are only references (ADR 0011, ADR 0110).
- [person_attribution](#person_attribution): Each person's first and last touch and their channels, what they told ops of how they heard of us, whether they asked us to stop sharing with Google and Meta (ADR 0288), and, of a lead, whether we may call (ADR 0413, 0416).
- [photo_sets](#photo_sets): A visit's set of photographs, before or after (ADR 0028).
- [photos](#photos): One photograph of a set, by its angle, and where it and its thumbnail are kept in R2 (ADR 0028, ADR 0093).
- [piece_returns](#piece_returns): Each piece that came off a client at a replacement, held in the technician's kit as returned until handed in (ADR 0163).
- [pieces](#pieces): Each piece fitted, its base and lot, the day it was fitted and the day it falls due, and a failure with its reason. `fsm_id` is FSM's ID for a piece mirrored from FSM, otherwise the row's own (ADR 0032, ADR 0110).
- [pincode_demand](#pincode_demand): How often each pincode we do not serve is looked up on the site, a count a day, with nobody's data; Areas ranks the next to open by it (ADR 0224).
- [pincode_directory](#pincode_directory): India Post's pincodes across India, one row each: its district, state, post offices and a point, refreshed each quarter from data.gov.in; ops open a city from it, and it holds nobody's data (ADR 0220).
- [pincode_launch_pincodes](#pincode_launch_pincodes): The pincodes each launch serves, one row each (ADR 0221).
- [pincode_launches](#pincode_launches): A launch ops schedule: pincodes of one city served from a later day, which the cron serves on the day; scheduled, then live or cancelled, never deleted (ADR 0221).
- [plan_lines](#plan_lines): Each move the supply plan proposes from a forecast run, a transfer or an order, with the figures behind it and what ops decided (ADR 0180).
- [po_letterhead](#po_letterhead): One row, once ops set it: the legal name, GSTIN and delivery address a printed purchase order carries (ADR 0166).
- [po_lines](#po_lines): Each line of a purchase order: the stock code, how many, the price it was ordered at, and how many have arrived (ADR 0166).
- [price_book](#price_book): Every price from its date, and the only source of prices; an old row stays for what was sold under it (ADR 0045, ADR 0061).
- [purchase_orders](#purchase_orders): Each purchase order to a supplier: its state from drafted to closed or cancelled, who approved, sent or cancelled it, and when (ADR 0166).
- [push_subscriptions](#push_subscriptions): The phone that takes a technician's pushes, one subscription a phone, by the push service's address; a phone signed out or revoked takes none (ADR 0250).
- [qc_points](#qc_points): Each point a hair system is checked against as it arrives, which ops add, rename and switch off, and delete while no claim names it (ADR 0283).
- [quick_replies](#quick_replies): Saved answers Customer Care pick in a chat, kept by a Customer Care manager (ADR 0141).
- [razorpay_events](#razorpay_events): Each Razorpay webhook event, once, by its event ID (ADR 0044).
- [razorpay_settlements](#razorpay_settlements): Each payout Razorpay made to the bank, its fee, and its transfer and fee in Books (ADR 0261).
- [recall_pieces](#recall_pieces): Each fitted piece a recall made due for replacement, and the day it was due before (ADR 0187).
- [recalls](#recalls): Each lot recalled: why, who raised it and when, and when it was closed once dealt with (ADR 0187).
- [receipt_lines](#receipt_lines): What a receipt brought of each order line: accepted, damaged, failed its check, its lot, and what one cost landed (ADR 0167).
- [receipts](#receipts): Each receipt against a purchase order at the warehouse: who received it, the supplier's invoice, the rupee rate and the freight, duty and clearing (ADR 0167).
- [referral_attributions](#referral_attributions): A person who came through an invite, to the first invite they used, what became of its grant, and who attached it and why where ops did (ADR 0048, ADR 0089).
- [referral_channels](#referral_channels): Partners who send us clients on their own code: the friend's reward and the partner's commission (ADR 0123).
- [referral_codes](#referral_codes): A client's invite code, the version of their card, and how often the invite was opened (ADR 0048).
- [refund_asks](#refund_asks): Each refund asked for, by its drawer's key or by what the system owes it for, kept before Razorpay is asked (ADR 0100).
- [refunds](#refunds): The mirror of Razorpay's refunds, and where each stands in Books (ADR 0044).
- [refunds_owed](#refunds_owed): What the system owes back for an add-on taken off, a cancelled fit's advance or a visit closed with its work not done, once each, until it is sent or left to Finance (ADR 0100).
- [remedies](#remedies): Free service visits Customer Care gave a client, with why: given within the limit, or awaiting a manager (ADR 0143).
- [reschedule_requests](#reschedule_requests): A technician's ask that ops move a visit, with why, open until ops settle it or the visit moves, closes or is called off (ADR 0249).
- [retarget_signals](#retarget_signals): Each try-on whose look reached the person's WhatsApp, recorded once for Meta and GA4 to retarget, never as a lead, and each platform's send (ADR 0362).
- [role_levels](#role_levels): Each of the business's own roles' level in each area it reaches (ADR 0335).
- [roles](#roles): The business's own roles, each named, and who made and last changed it; the built-in ones are the release's (ADR 0335).
- [search_share_days](#search_share_days): How much of the searches it could have shown in each Google search campaign was shown in, by the day, and the shares lost to budget and to rank (ADR 0400).
- [second_numbers](#second_numbers): The numbers a client writes and calls from beside the one they sign in with, from records merged into theirs (ADR 0397).
- [serviceable_pincodes](#serviceable_pincodes): Each NCR pincode, its area and city, whether and since when we serve it (ADR 0048, ADR 0061).
- [services](#services): What clients may book: each kind of visit's services, their names, the line clients read under each, lengths and order, when each is retired, and its item in FSM's catalogue and in Books; the price book prices each by its kind and tier (ADR 0085, ADR 0110).
- [sessions](#sessions): The client app's and the technician app's sessions: whose, from which device, and when each ends or was revoked (ADR 0029, ADR 0052).
- [site_session_days](#site_session_days): The site's visits as GA4 counts them, by the day and the visit's source, medium and campaign (ADR 0426).
- [site_word_publishes](#site_word_publishes): Each publish of the site's words from the Words page: the changed lines as they stood, which each build of the site lays over its copy (ADR 0127).
- [slot_claims](#slot_claims): What a hold or a visit takes of a technician's day, a row per half-slot and window, so no time is taken twice (ADR 0034, ADR 0069).
- [slot_hold_add_ons](#slot_hold_add_ons): Add-ons booked with a held slot, each its part of the hold's minutes and amount (ADR 0431).
- [slot_holds](#slot_holds): A slot held while a client pays, at Checkout or by a payment link ops sent, and what became of it (ADR 0045, ADR 0068).
- [slot_times](#slot_times): Each change of the day's half-slot times ops set, from the day it applies; never changed (ADR 0102).
- [sos_alerts](#sos_alerts): A technician's SOS, kept until ops mark it handled: whose, the visit, when, said safe, and where they were while it is open (ADR 0248).
- [spend_entries](#spend_entries): Spend to win clients, by the day, for a city or national, by channel: typed on the console's Spend page, taken from an ad account's CSV, or a society activation's costs; one taken off kept, with who and when (ADR 0150, ADR 0288).
- [staff](#staff): Each member of staff on the console's Staff list, by their Access e-mail, and whether they are let in (ADR 0109).
- [staff_access_mode](#staff_access_mode): One row: whether the console enforces the Staff list yet, and who last set it (ADRs 0109, 0342).
- [staff_notes](#staff_notes): Staff's short notes on a client, at the top of their page: a change writes a new note in the place of the one before, and one taken off is marked so, never deleted, until an erasure.
- [staff_push_subscriptions](#staff_push_subscriptions): The phones that ring for the messages waiting on us, one subscription a phone, by the push service's address and the phone's own keys (ADR 0388).
- [staff_roles](#staff_roles): The roles each member of staff holds, each at a place: national, a zone or a city (ADR 0335).
- [staff_service_tokens](#staff_service_tokens): The Access service tokens let in as every caller was before the Staff list, such as CI's (ADR 0109).
- [staff_tasks](#staff_tasks): A task ops wrote themselves on Tasks: what needs doing, the department it is for, the client it is about if any, its city, when it is due, who wrote it and who marked it done (ADR 0302).
- [standard_costs](#standard_costs): What each first fit and replacement product costs us, from its date, for the margin figures until stock lots carry what was paid; an old row stays for the visits under it (ADR 0152).
- [step_send_backs](#step_send_backs): A landed step of a visit ops sent back to its technician with why; it lands again even after the close, which clears it (ADR 0246).
- [stock_balances](#stock_balances): What each place holds of each consumable, and when it last counted it: the sum of its rows in `stock_movements`, kept by triggers as each is written (ADR 0087).
- [stock_lot_balances](#stock_lot_balances): What each place holds of each lot: the sum of its rows in `stock_lot_moves`, kept by triggers as each is written (ADR 0157).
- [stock_lot_moves](#stock_lot_moves): What each movement moved of each lot, soonest to expire first, at the movement's place (ADR 0157).
- [stock_lots](#stock_lots): Each lot of a stock code a delivery brought: the supplier's lot, or the day it was received, and the day it expires (ADR 0157).
- [stock_movements](#stock_movements): Every movement of a consumable into or out of the central store or a technician's kit, never changed; what a place holds is the sum of its rows (ADR 0087).
- [stock_places](#stock_places): Where stock is kept, as a tree: the national warehouse, zone hubs, city stockrooms and a kit for each technician, which a trigger adds with them (ADR 0155).
- [stock_risks](#stock_risks): Each fit booked ahead found with no hair system in its city, or no profile to match one by, and when it was no longer at risk (ADR 0178).
- [stock_transfers](#stock_transfers): Each transfer sent to a warehouse, a hub or a stockroom: what left, from where, to where, and whether it arrived, in full or short, or was sent back (ADR 0158).
- [stock_unit_events](#stock_unit_events): Each unit's history, only ever added to: the state it moved into, where, and by which movement (ADR 0161).
- [stock_units](#stock_units): Each hair system piece labelled: its label, stock code and lot, and where it is now, held at a place, in transit, fitted or gone (ADR 0161).
- [storage_meter](#storage_meter): What the apps' two buckets, client-photos and referral-cards, hold together: one row, the sum of `stored_objects` kept beside it, and the last mark of the share ops were told of (ADR 0093); and the last mark of the database's own size they were told of.
- [stored_objects](#stored_objects): Each object client-photos and referral-cards hold, and its size, written as it is stored and deleted as it is, so the storage meter never counts one twice (ADR 0093).
- [supplier_claims](#supplier_claims): Each claim on a supplier: what arrived damaged or failed its check, or a returned piece in warranty, and whether it was sent, credited, replaced, rejected or withdrawn (ADR 0169).
- [supplier_items](#supplier_items): What each supplier supplies of a stock code: their code, price of one SKU in their currency and its GST, pack, minimum order and lead time (ADR 0165, ADR 0372).
- [suppliers](#suppliers): Each supplier we buy stock from: its terms, currency and warranty, retired, never deleted (ADR 0165).
- [targets](#targets): Each month's target for a city, by measure, as set on the console's Targets page; set again, it is replaced (ADR 0154).
- [task_closures](#task_closures): A task on the Tasks board ops closed without doing its thing, a visit left partly done alone, with why, who and when, by the task's group and its row's id (ADR 0092).
- [task_exits](#task_exits): Each task that left the Tasks board: its group, row and episode, the client it was about, how it left and who cleared it, and when, which Tasks' Done view lists (ADR 0434).
- [task_owners](#task_owners): The member of staff a task on the Tasks board is theirs, by Access e-mail, by the task's group, its row's id and, where that row can be a new task again, its episode; a task with no row for it is nobody's (ADR 0092).
- [task_snoozes](#task_snoozes): A task on the Tasks board snoozed until a moment, off the board and its counts until then, by the task's group, its row's id and its episode (ADR 0303).
- [task_spans](#task_spans): Each task the Tasks board has held, by its group, row and episode: the city the board had it in, when it opened and the night it was first found gone, from which the reporting copy counts Care cases (ADR 0147).
- [tech_alert_kinds_off](#tech_alert_kinds_off): The kinds of alert a technician turned off; every kind is on until then (ADR 0250).
- [tech_alerts](#tech_alerts): A technician's alerts, the inbox the phone reads over the last seven days: time to leave, the day ahead, a job moved, called off or given to another, running over, and a kit or items sent or a request declined; when each was pushed and read (ADR 0250, ADR 0378).
- [technician_devices](#technician_devices): The phones technicians work from, each bound to a session and revocable by ops (ADR 0052).
- [technician_grades](#technician_grades): A technician's pay grade from a day on, so each visit is paid on the grade held on its day (ADR 0311).
- [technician_hours](#technician_hours): A technician's own week: a row for each day they work, with its hours. One with no rows works their city's hours every day (ADR 0210).
- [technician_leave](#technician_leave): A technician's leave, in whole days or between two times of one day, which the clash check reads beside `slot_claims` (ADR 0062, ADR 0210).
- [technician_updates](#technician_updates): A technician's word to the client from the job card: on the way, at the gate, or running late, sent from our number (ADR 0145).
- [technicians](#technicians): Each technician: name, initials, mobile number, zone and city, as ops keep them on the Technicians page. `fsm_id` is the ID FSM gave a technician it once held, otherwise one of ours. `city` places them for staff access (ADR 0032, ADR 0052, ADR 0109, ADR 0110).
- [terms_acceptances](#terms_acceptances): Each time a person agreed to the terms and the privacy policy as they booked: the versions, where and when. Rows are only ever added.
- [touches](#touches): Everything that reached us carrying where it came from, a page of the site, a WhatsApp chat or a call, with its channel by the rule; a person's once their number names it (ADR 0288).
- [tryon_jobs](#tryon_jobs): One try-on render: the photograph, the look, the provider's job and the result (ADR 0014, ADR 0015).
- [tryon_sessions](#tryon_sessions): The try-on gate's session, which showed a visitor their result (ADR 0014); written no more since the look goes to WhatsApp only (ADR 0104).
- [usage_choices](#usage_choices): Whether each client's use of the app is measured: on until they turn it off in Profile › Privacy, each change its own row, only ever added (docs/posthog/DESIGN.md).
- [usage_cohort_members](#usage_cohort_members): Which clients are in each console cohort, from when and until when, found by the key they are measured under; the hourly sync adds and closes the rows, and a client's go when they turn measurement off (ADR 0366).
- [usage_cohorts](#usage_cohorts): The PostHog cohorts Growth marks for the console, with how many PostHog counts in each and when it last calculated them, from the hourly sync (ADR 0366).
- [usage_events](#usage_events): Each client's milestones PostHog hears of: a consultation and first fit booked and done, a payment, a refund, a visit missed, an issue raised, a cohort's message sent. Each is recorded beside the write that brings it about, once, and sent by the cron, or kept as skipped with why (docs/posthog/DESIGN.md).
- [usage_keys](#usage_keys): The key each person is measured under in PostHog, the reporting copy's key for them, kept once a page is given it, so a page that kept it can ask whether it may still be used (docs/posthog/DESIGN.md).
- [vendor_breakers](#vendor_breakers): Each vendor's failures in a row, and until when its work waits while it is held off (ADR 0203).
- [visit_blackouts](#visit_blackouts): Days on which no visit is offered.
- [visit_changes](#visit_changes): Each move or cancel a client made, and each cancel ops made, with its notice and what it cost (ADR 0046).
- [visit_outcomes](#visit_outcomes): What an appointment became once it closed, or ops closed it by hand: the outcome, its reason and its times (ADR 0032, ADR 0074).
- [visit_pay_rates](#visit_pay_rates): What a visit pays a technician, beside their salary: per grade and kind of visit, for every city or one, from a date (ADR 0122).
- [visit_positions](#visit_positions): Where a technician is on a visit, the latest reading alone, from check-in to the close; deleted then, or by the sweep after 12 hours (ADR 0248).
- [visit_ratings](#visit_ratings): A client's stars for a visit done, one a visit, kept with its technician for their figure on Me, and whether it was low when given, which opens a Tasks row for Care (ADR 0260).
- [visitors](#visitors): Each browser the site's visitor cookie names, with the reference its WhatsApp messages end with, and the person once a number names them (ADR 0288).
- [waitlist_entries](#waitlist_entries): Someone waiting for us to reach their pincode, or their city, and whether they were told it launched (ADR 0424).
- [word_versions](#word_versions): Every wording a line of the site or a WhatsApp message has had on the Words page; the newest is in force (ADR 0126).
- [zoho_access_tokens](#zoho_access_tokens): Each Zoho client's access token, the CRM's, FSM's and Books', and the lease one caller holds while it asks for a new one (ADR 0070, ADR 0110).
- [zones](#zones): A region made of cities, as NCR is, which a grant of staff access may name (ADR 0109).

## ad_days

Each ad's cost, views and clicks by the day, read from Google's and Meta's ad accounts, and for Meta who reached our page, watched or started a chat (ADR 0400).

Made by `0297_ad_level.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `channel` | TEXT | no |  | primary key |  |
| `spent_date` | TEXT | no |  | primary key |  |
| `ad_id` | TEXT | no |  | primary key |  |
| `account_campaign_id` | TEXT | no |  |  |  |
| `amount` | INTEGER | no |  |  |  |
| `impressions` | INTEGER | no |  |  |  |
| `clicks` | INTEGER | no |  |  |  |
| `link_clicks` | INTEGER | yes |  |  | Meta's alone: clicks on the ad's link, those who then reached our page, plays past 3 seconds and to the end of a video, and WhatsApp chats started. |
| `arrived` | INTEGER | yes |  |  |  |
| `views_3s` | INTEGER | yes |  |  |  |
| `views_to_end` | INTEGER | yes |  |  |  |
| `chats` | INTEGER | yes |  |  |  |
| `read_at` | TEXT | no |  |  |  |

Indexes:

- `ad_days_by_day`: on (`spent_date`)

## ad_places

Where Meta showed each ad by the day, in Reels, Feed, Stories or elsewhere, and what it cost there (ADR 0400).

Made by `0297_ad_level.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `spent_date` | TEXT | no |  | primary key |  |
| `ad_id` | TEXT | no |  | primary key |  |
| `place` | TEXT | no |  | primary key |  |
| `amount` | INTEGER | no |  |  |  |
| `impressions` | INTEGER | no |  |  |  |
| `clicks` | INTEGER | no |  |  |  |
| `read_at` | TEXT | no |  |  |  |

## ad_weeks

Meta's figures for an ad over seven days that single days do not add up to: how often each saw it, and its ratings (ADR 0400).

Made by `0297_ad_level.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `ad_id` | TEXT | no |  | primary key |  |
| `last_date` | TEXT | no |  | primary key |  |
| `frequency` | REAL | yes |  |  |  |
| `quality_ranking` | TEXT | yes |  |  |  |
| `engagement_ranking` | TEXT | yes |  |  |  |
| `conversion_ranking` | TEXT | yes |  |  |  |
| `read_at` | TEXT | no |  |  |  |

## add_on_minutes

An add-on's minutes on one service, where they differ from its usual (ADR 0431).

Made by `0302_add_ons.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `add_on` | TEXT | no |  | primary key; → `add_ons.code` |  |
| `kind` | TEXT | no |  | primary key; → `services.kind` |  |
| `tier` | TEXT | no |  | primary key; → `services.tier` |  |
| `minutes` | INTEGER | no |  |  |  |
| `updated_by` | TEXT | no |  |  |  |
| `updated_at` | TEXT | no |  |  |  |

## add_on_visits

The kinds of visit each add-on goes with (ADR 0431).

Made by `0302_add_ons.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `add_on` | TEXT | no |  | primary key; → `add_ons.code` |  |
| `kind` | TEXT | no |  | primary key |  |

## add_ons

Add-ons, such as dye, a visit may take: name, minutes, kit item, on or off (ADR 0431).

Made by `0302_add_ons.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `code` | TEXT | no |  | primary key | Made from the name when the add-on is added and never changed, so a visit booked with it keeps meaning it. |
| `name` | TEXT | no |  |  |  |
| `minutes` | INTEGER | yes |  |  | How long it usually adds to a visit; null until ops set it. It is offered nowhere until it has minutes and a price. |
| `consumable` | TEXT | yes |  | → `consumables.code` | The consumable one of which each takes from the technician's kit; null for none. |
| `offered` | INTEGER | no | `1` |  | 0 once switched off: offered no more, never deleted, and visits booked with it keep it. |
| `created_at` | TEXT | no |  |  |  |
| `updated_by` | TEXT | no |  |  | The Access identity that last changed it, and when; the audit log holds each change. |
| `updated_at` | TEXT | no |  |  |  |

## addresses

Each address a client has given, in the app or to ops on the phone, who then saved it for them (`given_to_staff`). The current one has `replaced_at` empty; earlier ones stay for the visits booked to them (ADR 0042, ADR 0054, ADR 0092).

Made by `0008_profile.sql`; changed by `0028_address_pin.sql`, `0056_task_owners.sql`, `0225_address_pin_approximate.sql`, `0292_waitlist_by_city.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `created_at` | TEXT | no |  |  |  |
| `line1` | TEXT | no |  |  |  |
| `line2` | TEXT | yes |  |  |  |
| `locality` | TEXT | no |  |  |  |
| `city` | TEXT | no |  |  |  |
| `pincode` | TEXT | no |  |  |  |
| `access_notes` | TEXT | yes |  |  | "Gate code 4417 · park in visitor bay B": for the technician, from the day before the visit. |
| `lat` | REAL | yes |  |  | Filled once a geocoder is chosen (plan input 16), for the check-in's distance (P2-M4). |
| `lng` | REAL | yes |  |  |  |
| `geocoded_at` | TEXT | yes |  |  |  |
| `replaced_at` | TEXT | yes |  |  |  |
| `building` | TEXT | yes |  |  | The building or society as the client chose it from the suggestions, kept apart from line1 so the old free-text addresses keep their meaning. |
| `flat` | TEXT | yes |  |  | "Flat 1203", "House 4417": the part no map knows and only the client can give. |
| `floor` | TEXT | yes |  |  |  |
| `tower` | TEXT | yes |  |  |  |
| `landmark` | TEXT | yes |  |  | "Opposite the Sector 65 metro gate": what a technician navigates by when the pin lands in the middle of a large society. |
| `place_id` | TEXT | yes |  |  | Google's Place ID for the building. Exempt from their caching restriction and storable for good, so it is what we keep rather than their suggestion text; it is also what re-resolves the coordinate if the address is ever rechecked (docs/decisions/0054-address-capture.md, "What may be kept"). |
| `geocode_source` | TEXT | yes |  |  | Where lat/lng came from, because the licence differs by source and a coordinate we observed is worth more than one a provider computed: google_geocoding  the Geocoding API, resolved from the Place ID above device            the client's own phone, through navigator.geolocation checkin           a technician who has stood at the door The last two are not written yet (ADR 0054 ranks them first and cheapest); they are listed now so adding them needs no second migration. |
| `given_to_staff` | TEXT | yes |  |  | The Access e-mail of the member of staff a client gave the address to on the phone, who saved it for them; NULL for an address the client saved. |
| `pin_approximate` | INTEGER | no | `0` |  | 1 for a pin Google placed no closer than the street or the area; 0 for one to the building, or none. |

Indexes:

- `addresses_by_person`: on (`person_id`, `replaced_at`)

Triggers: `addresses_end_city_waiting`.

## ads

Each ad's name, ad group and campaign as an ad account last gave them, with our copy of Meta's picture of it (ADR 0400).

Made by `0297_ad_level.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `channel` | TEXT | no |  | primary key |  |
| `ad_id` | TEXT | no |  | primary key |  |
| `account_campaign_id` | TEXT | no |  |  |  |
| `name` | TEXT | no |  |  |  |
| `ad_group` | TEXT | yes |  |  |  |
| `picture` | TEXT | yes |  |  |  |
| `read_at` | TEXT | no |  |  |  |

## advance_links

Each advance link a technician or ops sent a client before the fit: the recommended hair system, the share of its fit price asked, when Razorpay made it and when it closes, and the payment that paid it (ADR 0432).

Made by `0304_advance_links.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `appointment_id` | TEXT | yes |  | → `appointments.id` | The visit a technician sent it from at its close; null when ops sent it from the console. |
| `tier` | TEXT | no |  |  | The recommended hair system's tier and its fit price with GST when sent, and the share of it the link asks for. |
| `price` | INTEGER | no |  |  |  |
| `share_percent` | INTEGER | no |  |  |  |
| `amount` | INTEGER | no |  |  | In paise: the advance with GST, and its parts, at the fit's rate. |
| `amount_ex_gst` | INTEGER | no |  |  |  |
| `gst_percent` | INTEGER | no |  |  |  |
| `razorpay_link_id` | TEXT | yes |  |  | Razorpay's link and its address, once Razorpay has made it and sent it to the client; NULL until then. |
| `short_url` | TEXT | yes |  |  |  |
| `sent_at` | TEXT | yes |  |  |  |
| `closes_at` | TEXT | no |  |  |  |
| `refused_at` | TEXT | yes |  |  | When Razorpay refused to make it; NULL while it may still be asked for. |
| `asked_at` | TEXT | yes |  |  | When a send began asking Razorpay for it; a second send leaves it to that ask until it is answered or a minute on. |
| `razorpay_payment_id` | TEXT | yes |  |  | The payment that paid it, once Razorpay's webhook says so. |
| `paid_at` | TEXT | yes |  |  |  |
| `fit_id` | TEXT | yes |  | → `appointments.id` | The fit whose price it was taken off, once that fit is booked; its cancel refunds the advance in full. |
| `sent_by` | TEXT | no |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `updated_at` | TEXT | no |  |  |  |

Indexes:

- `advance_links_by_fit`: on (`fit_id`), where `fit_id IS NOT NULL`
- `advance_links_by_person`: on (`person_id`, `created_at`)
- A `UNIQUE` constraint: unique on (`razorpay_link_id`)

## alerts

One row per alert while it is open, kept once it is resolved; raising it again counts it (ADR 0067).

Made by `0038_alerts.sql`; changed by `0087_alerts_told.sql`, `0088_alerts_retold.sql`, `0172_retention_reaches_every_table.sql`, `0323_alerts_unanswered.sql`, `0353_links_paid_another_way.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `key` | TEXT | no |  |  |  |
| `message` | TEXT | no |  |  |  |
| `link` | TEXT | yes |  |  | A path in the ops console, "/clients/<personId>", where ops act on it. |
| `count` | INTEGER | no |  |  |  |
| `first_seen_at` | TEXT | no |  |  |  |
| `last_seen_at` | TEXT | no |  |  |  |
| `resolved_at` | TEXT | yes |  |  |  |
| `told_at` | TEXT | yes |  |  |  |
| `last_told_at` | TEXT | yes |  |  |  |
| `unanswered` | INTEGER | no | `0` |  | 1 while the last sighting of it had no answer. |

Indexes:

- `alerts_by_key`: on (`key`)
- `alerts_open_by_key`: unique on (`key`), where `resolved_at IS NULL`
- `alerts_open_told`: on (`told_at`), where `resolved_at IS NULL AND told_at IS NOT NULL`
- `alerts_resolved`: on (`resolved_at`), where `resolved_at IS NOT NULL`

## appointment_add_ons

An add-on on a visit, booked with it or added there, and when the client agreed (ADR 0431).

Made by `0302_add_ons.sql`; changed by `0306_add_on_prices.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `appointment_id` | TEXT | no |  | primary key; → `appointments.id` |  |
| `add_on` | TEXT | no |  | primary key; → `add_ons.code` |  |
| `added_at` | TEXT | no |  |  |  |
| `added_from` | TEXT | no |  |  | 'booking' when it came with the slot, 'visit' when the technician added it there. |
| `minutes` | INTEGER | no |  |  | How long it adds, from then. |
| `amount` | INTEGER | no |  |  | In paise: the price with GST, and its parts, as they stood then; 0 on a visit a credit or free visit covers. |
| `amount_ex_gst` | INTEGER | no |  |  |  |
| `gst_percent` | INTEGER | no |  |  |  |
| `agreed_at` | TEXT | yes |  |  | When the client agreed to it; at booking, when the slot was booked. Null until they have. |
| `removed_at` | TEXT | yes |  |  | When the technician took it off; null while it stands. |
| `late` | INTEGER | no | `0` |  | 1 where the technician added it on the day told it may run into their next visit: ops are told on Tasks. |
| `listed_amount` | INTEGER | yes |  |  | In paise: its price before any code or credit, which a code that changes later is taken off again; null on one booked with the slot. |
| `listed_amount_ex_gst` | INTEGER | yes |  |  |  |
| `code_use_id` | TEXT | yes |  | → `discount_code_uses.id` | The visit's code it was priced under; null where none stood, a credit paid for the visit, or it was booked. |
| `removal_id` | TEXT | yes |  |  | The take-off that ended it, so what that take-off gives back is given once; null while it stands, or where it fell away with its visit. |

Indexes:

- `appointment_add_ons_late`: on (`appointment_id`), where `late = 1 AND removed_at IS NULL`

## appointments

Each visit, mirrored from FSM or booked without it: when, with whom, of what type and in what state, and what we have learnt of each since, such as the window asked for and its invoice. `fsm_id` is FSM's ID for a visit FSM holds, otherwise the row's own (ADR 0032, ADR 0110).

Made by `0011_fsm_mirror.sql`; changed by `0012_fsm_reconciliation.sql`, `0029_invoice_checks.sql`, `0030_invoice_issued.sql`, `0034_leave_and_asked_window.sql`, `0037_cron_indexes.sql`, `0041_vendor_correctness.sql`, `0044_hand_offs_and_messages.sql`, `0048_done_visits.sql`, `0050_services.sql`, `0053_balances_and_last_visits.sql`, `0056_task_owners.sql`, `0059_no_show_charges_and_disputes.sql`, `0060_flat_task_reads.sql`, `0061_one_visit.sql`, `0063_discount_codes.sql`, `0066_client_note_in_fsm.sql`, `0070_field_record_ours.sql`, `0076_books_without_fsm.sql`, `0090_board_version.sql`, `0098_checkin_waivers.sql`, `0099_retention.sql`, `0104_fsm_columns_expand.sql`, `0158_visits_left_open.sql`, `0168_upkeep_out_of_triggers.sql`, `0169_visits_whole.sql`, `0173_fsm_columns_read_the_new.sql`, `0207_safety.sql`, `0208_kit_and_reschedule_requests.sql`, `0209_tech_alerts.sql`, `0215_made_to_order_asks.sql`, `0229_technician_draft.sql`, `0230_drafts_untold_and_chosen.sql`, `0284_leads_for_growth.sql`, `0317_flow_places.sql`, `0328_flow_starts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `fsm_id` | TEXT | no |  |  |  |
| `fsm_work_order_id` | TEXT | yes |  |  |  |
| `person_id` | TEXT | yes |  | → `people.id` | NULL while FSM's client has no mobile number the mirror could match. |
| `type` | TEXT | yes |  |  | NULL for an appointment for none of our four services. |
| `window_start` | TEXT | yes |  |  |  |
| `window_end` | TEXT | yes |  |  |  |
| `technician_id` | TEXT | yes |  | → `technicians.id` | The lead technician. |
| `status` | TEXT | no |  |  |  |
| `service_city` | TEXT | yes |  |  |  |
| `service_pincode` | TEXT | yes |  |  |  |
| `fsm_invoice_id` | TEXT | yes |  |  |  |
| `synced_at` | TEXT | no |  |  |  |
| `deleted_at` | TEXT | yes |  |  | Set when FSM no longer has the appointment. |
| `reconciled_at` | TEXT | yes |  |  | When the last full pass saw the appointment in FSM's list. |
| `invoice_checked_at` | TEXT | yes |  |  |  |
| `invoice_issued_at` | TEXT | yes |  |  |  |
| `asked_window` | TEXT | yes |  |  | The window the client asked for, as against the one the visit was given. FSM holds one time on an appointment and its own Preference subform is read-only there, so the asked window is read from the Request the visit's work order names, and matched to the lead we wrote that Request from (ADR 0063). NULL means nothing recorded one, and the board says so in words. |
| `asked_checked_at` | TEXT | yes |  |  | When the pass last looked, so a visit with no Request behind it — everything our own booking creates — is not asked about again on every run. |
| `asked_failed_at` | TEXT | yes |  |  | When FSM last failed to say what a visit's client asked for. The pass asks about it again an hour later, rather than first on every run (src/domain/booking/asked-windows.ts). |
| `client_note` | TEXT | yes |  |  | The client's note on a visit to come, from the app's "Add a note", which the technician reads on the client's card (src/domain/clients/client-notes.ts). The latest replaces any before it. Blanked when the client is erased. |
| `client_note_at` | TEXT | yes |  |  |  |
| `first_seen_at` | TEXT | yes |  |  | When a visit first reached our records, from a booking or from FSM, which the address it still needs waits from on the Tasks board (src/domain/ops/tasks.ts). Written once, on insert. A visit the Worker already deployed writes has none, and waits from when it was last synced instead. |
| `tier` | TEXT | yes |  |  | The service an appointment is, beside its kind (type): from the hold that booked it, or from its FSM item. Null where neither says, as for every appointment mirrored before this; it is then read as the standard tier. |
| `start_before_move` | TEXT | yes |  |  | When the visit started before ops moved it: the time the client last chose, kept through every move ops make after it and cleared by the client's own. A client's change counts its notice from it where it is later than the visit's time, so a move by ops never takes a free change away. NULL while the visit is where its booking, or the client's last move, put it. |
| `one_visit` | TEXT | yes |  |  | Where a visit booked as one stands: booked until the technician closes it, then fitted, the client having chosen a product and been fitted, or declined, the client having decided against it, when the visit is a consultation. NULL for every other visit. The mirror keeps a fitted visit's product and a declined visit's kind, which FSM's item does not say (docs/decisions/0110-field-work-without-fsm.md, which retired the FSM mirror). |
| `nothing_owed_at` | TEXT | yes |  |  | When the close of a consultation and fit in one visit found its discount code left nothing to pay, so no payment link was made: the fit itself then settles the friend's referral, which otherwise waits for the link's payment. |
| `fsm_note_written_at` | TEXT | yes |  |  | When the visit's note last reached FSM, so an erasure knows which appointments' notes to blank there, and blanks them once. Emptied again when the erasure has blanked it. |
| `fsm_status` | TEXT | yes |  |  | A visit booked without FSM has no FSM status and no time FSM changed it, so both may be empty. Many tables point at appointments, so each column is swapped in place rather than the table rebuilt; no index, trigger or view names either. |
| `fsm_modified_at` | TEXT | yes |  |  |  |
| `checkin_waived_at` | TEXT | yes |  |  |  |
| `checkin_waived_by` | TEXT | yes |  |  |  |
| `checkin_waived_reason` | TEXT | yes |  |  |  |
| `books_invoice_id` | TEXT | yes |  |  |  |
| `technician_draft` | INTEGER | no | `0` |  | Whose a visit is, fixed the evening before (docs/decisions/0290-allotted-the-evening-before.md): until then its technician is a draft the booking engine may change, which neither the client nor the technician is shown. A visit booked from now on is a draft until its day's lock at the reminder hour of the evening before, or at once where that has passed; every visit already booked keeps its technician, so the column starts at 0 with nothing to backfill. |

Indexes:

- `appointments_asked_unchecked`: on (`window_start`), where `asked_checked_at IS NULL AND fsm_work_order_id IS NOT NULL AND deleted_at IS NULL AND status IN ('scheduled', 'dispatched', 'in_progress')`
- `appointments_by_first_seen`: on (`first_seen_at`)
- `appointments_by_person`: on (`person_id`, `window_start`)
- `appointments_by_technician`: on (`technician_id`, `window_start`)
- `appointments_by_window_end`: on (`window_end`)
- `appointments_by_window_start`: on (`window_start`)
- `appointments_done_by_time`: on (`synced_at`), where `status = 'completed' AND one_visit IS NOT 'booked'`
- `appointments_done_visits`: on (`window_start`), where `status = 'completed' AND type IN ('first_fit', 'service', 'replacement') AND deleted_at IS NULL`
- `appointments_drafts`: on (`window_start`), where `technician_draft = 1`
- `appointments_drafts_held`: on (`window_start`), where `status = 'completed' AND invoice_issued_at IS NULL AND books_invoice_id IS NOT NULL AND deleted_at IS NULL`
- `appointments_held_drafts`: on (`window_start`), where `status = 'completed' AND invoice_issued_at IS NULL AND fsm_invoice_id IS NOT NULL AND deleted_at IS NULL`
- `appointments_live_by_person`: on (`person_id`), where `status IN ('scheduled', 'dispatched', 'in_progress') AND deleted_at IS NULL`
- `appointments_live_by_start`: on (`window_start`), where `status IN ('scheduled', 'dispatched', 'in_progress') AND deleted_at IS NULL`
- `appointments_nothing_owed`: on (`nothing_owed_at`), where `nothing_owed_at IS NOT NULL`
- `appointments_to_bill`: on (`window_start`), where `status = 'completed' AND invoice_issued_at IS NULL AND deleted_at IS NULL AND type IN ('first_fit', 'service', 'replacement') AND one_visit IS NOT 'declined'`
- `appointments_to_invoice`: on (`window_start`), where `status = 'completed' AND invoice_issued_at IS NULL AND fsm_work_order_id IS NOT NULL AND deleted_at IS NULL`
- A `UNIQUE` constraint: unique on (`fsm_id`)

Triggers: `appointments_kept_whole`, `appointments_whole`, `flow_events_uncalled_moved`, `flow_events_visit_booked`, `flow_events_visit_changed`, `lost_leads_who_book`, `made_to_order_asks_settled`, `reschedule_requests_settled`, `tech_alerts_job_cancelled`, `tech_alerts_job_moved`, `tech_alerts_job_reassigned`, `visit_positions_end`.

## audience_members

Each client whose first fit was paid, once a list: added to Google's and Meta's lists of our clients, so our ads for a first fitting skip them, and taken off when they are erased, ask us to stop, or their first fit's payment is refunded in full (ADR 0355).

Made by `0251_audience_members.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `person_id` | TEXT | no |  | primary key; → `people.id` |  |
| `platform` | TEXT | no |  | primary key | google: the Customer Match list; meta: the customer-list custom audience. |
| `state` | TEXT | no |  |  | pending: to be added; added: on the list; removing: to be taken off; removed: taken off; skipped: never to be added (a test record, one erased, one who asked us to stop, one with no number, a first fit from before sending began or refunded in full); failed: an add refused, or given up after its tries. |
| `member_hash` | TEXT | yes |  |  | The number, hashed as this platform takes it, while the platform may hold it: kept from the first try to add, a failed one's too, until it is taken off, so a client who leaves is taken off wherever a try may have reached. |
| `tries` | INTEGER | no | `0` |  |  |
| `next_at` | TEXT | yes |  |  |  |
| `error` | TEXT | yes |  |  |  |
| `added_at` | TEXT | yes |  |  |  |
| `removed_at` | TEXT | yes |  |  |  |
| `created_at` | TEXT | no |  |  |  |

Indexes:

- `audience_members_due`: on (`next_at`), where `state IN ('pending', 'removing')`

## audit_log

Every ops action that reads or changes a client's data, and who took it. An entry is never changed (ADR 0031).

Made by `0005_audit.sql`; changed by `0172_retention_reaches_every_table.sql`, `0183_audit_by_request.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | INTEGER | no |  | primary key |  |
| `at` | TEXT | no |  |  |  |
| `surface` | TEXT | no |  |  |  |
| `actor_kind` | TEXT | no |  |  | staff: an Access login, by e-mail. service: an Access service token, by client ID. client, technician: by our own opaque ID. system: a scheduled job, by name. |
| `actor` | TEXT | no |  |  |  |
| `action` | TEXT | no |  |  | e.g. ops.call, photo.view. The list is in src/domain/platform/audit.ts, so a new action needs no migration. |
| `subject_kind` | TEXT | yes |  |  |  |
| `subject_id` | TEXT | yes |  |  |  |
| `request_id` | TEXT | yes |  |  |  |
| `detail` | TEXT | yes |  |  | A JSON object of IDs, counts and codes, never personal details. |

Indexes:

- `audit_log_actor`: on (`actor_kind`, `actor`, `at`)
- `audit_log_by_at`: on (`at`)
- `audit_log_by_request`: on (`request_id`), where `request_id IS NOT NULL`
- `audit_log_subject`: on (`subject_kind`, `subject_id`, `at`)

Triggers: `audit_log_append_only_delete`, `audit_log_append_only_update`.

## board_version

One row: a number that triggers raise whenever a visit, a move, leave, a technician or the day's slot times change, so the open dispatch board reads itself again only then (ADR 0069).

Made by `0090_board_version.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | INTEGER | no |  | primary key |  |
| `version` | INTEGER | no |  |  |  |

## call_agent_edits

What somebody changed of an agent at the calling provider, kept to read once ours was put back (ADR 0457).

Made by `0334_call_agents.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `kind_id` | TEXT | no |  | → `call_kinds.id` |  |
| `provider` | TEXT | no |  |  |  |
| `edits` | TEXT | no |  |  | Each thing changed: where, and what it said there (JSON). |
| `parts` | TEXT | no |  |  | The same by our own names: an opening line, the brief, or `other` for all else (JSON). |
| `found_at` | TEXT | no |  |  |  |
| `put_back_at` | TEXT | yes |  |  | When ours was live again; NULL until then. |

Indexes:

- `call_agent_edits_by_kind`: on (`kind_id`, `found_at`)

## call_agents

The calling provider's agent for each kind of call: its ID there, the version calls go by, what that was made from, and how far a change to it has got (ADR 0457).

Made by `0334_call_agents.sql`; changed by `0338_calls_to_us.sql`, `0340_the_rules_an_agent_has.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `kind_id` | TEXT | no |  | primary key; → `call_kinds.id` |  |
| `provider` | TEXT | no |  | primary key | As CALLING_PROVIDER names it: a change of provider begins again. |
| `agent_id` | TEXT | yes |  |  | The provider's own IDs of it, and of the version new calls go by; NULL until each is known. |
| `live_version` | TEXT | yes |  |  |  |
| `live_hash` | TEXT | yes |  |  | What that version was made from: a hash of all that was sent, and the kind's version. NULL until one is live. |
| `kind_version` | INTEGER | yes |  |  |  |
| `synced_at` | TEXT | yes |  |  |  |
| `next_hash` | TEXT | yes |  |  | A change under way: what it brings, and the version saved for it that no call goes by yet. |
| `next_version` | TEXT | yes |  |  |  |
| `fault` | TEXT | yes |  |  | Since when its last tries failed, and why; NULL while all is well. |
| `fault_detail` | TEXT | yes |  |  | The provider's code, or how many characters too long. |
| `fault_since` | TEXT | yes |  |  |  |
| `try_at` | TEXT | yes |  |  | Not tried again before this. |
| `again_hash` | TEXT | yes |  |  | What was refused and somebody had sent again, as next_hash names it: refused once more, it is told so. |
| `asks_old` | INTEGER | no | `0` |  | 1 while it still has questions of the words before, for the calls that went on them. |
| `not_heard_since` | TEXT | yes |  |  | Since when a wish not to be called would not be heard on its calls, which wait; NULL while it would. |
| `looked_at` | TEXT | yes |  |  | When the daily check last looked at it whole, so that one cut short goes on with the others. |
| `held_by` | TEXT | yes |  |  | The job that has it, and until when no other may take it. |
| `held_until` | TEXT | yes |  |  |  |
| `heard_to` | TEXT | yes |  |  | Up to when the provider's own list of the calls made to this agent was gone through; NULL until it first is. |
| `not_listed_since` | TEXT | yes |  |  | Since when that list could not be gone through; NULL while it can. |
| `rules_sent` | TEXT | yes |  |  | In JSON, for that kind alone; NULL while a change of them is going live, or where a release that did not keep them sent it. |

## call_asks

Each time a call waited for Growth to say whether a number nobody has proved may be rung, how that ended and who decided (ADR 0446).

Made by `0330_call_asks.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `call_id` | TEXT | no |  |  |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `flow_id` | TEXT | no |  | → `flows.id` |  |
| `flow_step` | TEXT | no |  |  |  |
| `asked_at` | TEXT | no |  |  |  |
| `outcome` | TEXT | yes |  |  | call and dont_call are what Growth decided; proved, that they showed the number is theirs; passed, that the time for the call did; let_go, that the call was wanted no longer. NULL while it waits. |
| `ended_at` | TEXT | yes |  |  |  |
| `decided_by` | TEXT | yes |  |  | The e-mail of whoever decided. |
| `number_left_at` | TEXT | yes |  |  | When the number asked about stopped being theirs, so that a yes is for that number alone. NULL while it is. |

Indexes:

- `call_asks_by_person`: on (`person_id`)
- `call_asks_open`: unique on (`call_id`), where `outcome IS NULL`

Triggers: `call_asks_left_with_their_record`.

## call_callers

Each caller to try a kind of call with, one that came ready or one kept from a real call: what to say and when it goes well, naming nobody (ADR 0465, ADR 0467).

Made by `0335_call_reviews.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `kind_id` | TEXT | no |  | → `call_kinds.id` |  |
| `name` | TEXT | no |  |  |  |
| `part` | TEXT | no |  |  | What to say, a line each. |
| `goes_well` | TEXT | no |  |  |  |
| `kept_by` | TEXT | no |  |  |  |
| `kept_at` | TEXT | no |  |  |  |

Indexes:

- `call_callers_by_name`: unique on (`kind_id`, `name`)

## call_kind_versions

Each version of a kind of call: what it says, finds out and is told, how its calls are scored, and who approved it; the newest approved is the one calls go by (ADR 0453).

Made by `0332_call_kinds.sql`; changed by `0335_call_reviews.sql`, `0348_a_kind_that_books_and_moves.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `kind_id` | TEXT | no |  | → `call_kinds.id` |  |
| `version` | INTEGER | no |  |  |  |
| `shape` | TEXT | no |  |  | Its team, opening lines, brief, answers, scorecard, details and picks (JSON). |
| `revision` | TEXT | no |  |  | New at each change, so a change or an approval made over an older one is refused. |
| `set_by` | TEXT | yes |  |  | NULL until someone changes a kind that came ready. |
| `set_at` | TEXT | no |  |  |  |
| `approved_by` | TEXT | yes |  |  | NULL until someone approves it. |
| `approved_at` | TEXT | yes |  |  |  |
| `worked` | TEXT | yes |  |  | The answer that says a call of this version worked, as JSON: { key, is }, `is` being true or false in words for a yes or a no; NULL while none is chosen. Beside the shape, which the release before this one reads whole and would refuse. |
| `moves_too` | INTEGER | no | `0` |  | Whether a kind of call that books a demo moves visits too (src/policy/call-kinds.ts). It is beside the shape, which a release from before it reads whole, as one that books a demo. It says something only where the shape books a demo. |

Indexes:

- A `UNIQUE` constraint: unique on (`kind_id`, `version`)

## call_kinds

Each kind of AI call: its name, the team that reviews its calls, and whether it is retired (ADR 0453).

Made by `0332_call_kinds.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `name` | TEXT | no |  |  |  |
| `position` | INTEGER | no |  |  | Its order in the list. |
| `team` | TEXT | no |  |  | Who reviews its calls and changes it: its last approved version's team, or the one it was added with. |
| `added_by` | TEXT | yes |  |  | NULL for the kinds that came ready. |
| `added_at` | TEXT | no |  |  |  |
| `retired_by` | TEXT | yes |  |  | NULL while it can be chosen for a call. |
| `retired_at` | TEXT | yes |  |  |  |

Indexes:

- `call_kinds_by_name`: unique on (`name`)

## call_reviews

What a team said of a call's score, each kept: agreed, a line or the rules changed, or a note (ADR 0465).

Made by `0335_call_reviews.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `call_id` | TEXT | no |  |  |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `nth` | INTEGER | yes |  |  | Which review of the call it is, from 1; NULL for a note, which is no verdict. |
| `what` | TEXT | no |  |  |  |
| `line` | TEXT | yes |  |  | The line changed, and its new answer. |
| `answer` | TEXT | yes |  |  |  |
| `broken` | TEXT | yes |  |  | The rules it broke, by this review, as JSON. |
| `said` | TEXT | yes |  |  | Why, where they said, or the note itself. |
| `score` | INTEGER | yes |  |  | The score it left. |
| `by` | TEXT | no |  |  |  |
| `at` | TEXT | no |  |  |  |

Indexes:

- `call_reviews_by_call`: on (`call_id`, `at`)
- `call_reviews_by_person`: on (`person_id`)
- `call_reviews_in_turn`: unique on (`call_id`, `nth`), where `nth IS NOT NULL`

## call_rules

What ops set for the calls made to us: whom one is passed to, the number the assistant answers, and what it says while Care are away (ADR 0470).

Made by `0338_calls_to_us.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `key` | TEXT | no |  | primary key |  |
| `value` | TEXT | no |  |  |  |
| `set_by` | TEXT | no |  |  |  |
| `set_at` | TEXT | no |  |  |  |

## call_stops

Each time someone asked us not to call them, which stands until they agree anew to be contacted, inside WhatsApp (ADR 0441).

Made by `0321_calls.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `source` | TEXT | no |  |  | A STOP on WhatsApp, what they told staff, or what they said on a call. |
| `at` | TEXT | no |  |  |  |

Indexes:

- `call_stops_by_person`: on (`person_id`, `at`)

## call_tallies

What the weeks count of a call whose person was erased: its kind, day, city, score and cost, and nothing of whose it was (ADR 0465).

Made by `0335_call_reviews.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `kind_id` | TEXT | no |  | → `call_kinds.id` |  |
| `kind_version` | INTEGER | no |  |  |  |
| `placed_on` | TEXT | no |  |  | The day in India it was placed. |
| `city` | TEXT | yes |  |  |  |
| `answered` | INTEGER | no |  |  |  |
| `worked` | INTEGER | yes |  |  | Whether it came to the answer its kind is made for; NULL where its kind has none. |
| `score` | INTEGER | yes |  |  |  |
| `broken` | INTEGER | no |  |  |  |
| `lines` | TEXT | no |  |  | Each line's answer by its key, as JSON. |
| `cost_cents` | REAL | yes |  |  |  |

Indexes:

- `call_tallies_by_kind`: on (`kind_id`, `placed_on`)

## call_tries

Each test call of a kind with one caller, on a phone of our own: the version it was rung on, where it stands, what was said and how it was scored; no client and no number (ADR 0467).

Made by `0336_call_tries.sql`; changed by `0348_a_kind_that_books_and_moves.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `kind_id` | TEXT | no |  | → `call_kinds.id` |  |
| `caller_id` | TEXT | no |  | → `call_callers.id` |  |
| `staff` | TEXT | no |  |  | Whose phone rang, by their e-mail: the number stays on their staff record. |
| `language` | TEXT | no |  |  |  |
| `shape` | TEXT | no |  |  | The version as it was rung, in the two columns call_kind_versions has it in: a draft is written over in place. |
| `worked` | TEXT | yes |  |  |  |
| `said` | TEXT | no |  |  | A hash of what is said in it (src/policy/call-tries.ts), and one of all the provider was sent for it, files included. |
| `sent_hash` | TEXT | no |  |  |  |
| `provider` | TEXT | no |  |  | Who places it, and the provider's own IDs of its agent, of the version saved for it and never live, and of the call; NULL until each is known. |
| `agent_id` | TEXT | yes |  |  |  |
| `agent_version` | TEXT | yes |  |  |  |
| `provider_call_id` | TEXT | yes |  |  |  |
| `state` | TEXT | no |  |  | Where it stands, and all that says so. The last five are ends: nothing changes one. |
| `placed_at` | TEXT | no |  |  |  |
| `ended_at` | TEXT | yes |  |  |  |
| `seconds` | INTEGER | yes |  |  |  |
| `score` | INTEGER | yes |  |  | The score to 100, and what it came from, as JSON: { lines: [{ key, answer, why }], broken: [{ rule, why }] }. |
| `scored` | TEXT | yes |  |  |  |
| `found` | TEXT | yes |  |  | What it found out, each answer by its key, and what was said, a turn each, as JSON. |
| `transcript` | TEXT | yes |  |  |  |
| `note` | TEXT | yes |  |  |  |
| `cost_cents` | REAL | yes |  |  | In US cents, as the provider reports it. |
| `moves_too` | INTEGER | no | `0` |  | The same of the version a test call was rung by. |

Indexes:

- `call_tries_by_call`: unique on (`provider`, `provider_call_id`), where `provider_call_id IS NOT NULL`
- `call_tries_by_caller`: on (`caller_id`)
- `call_tries_by_kind`: on (`kind_id`, `placed_at`)
- `call_tries_open`: on (`placed_at`), where `state IN ('placing', 'calling')`

## call_wordings

Each version of what a flow's call says and finds out, how often it tries and how long it waits, and who approved it.

Made by `0326_own_messages.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `flow_id` | TEXT | no |  | → `flows.id` |  |
| `step` | TEXT | no |  |  | The step that calls, by its ID in the flow's versions. |
| `version` | INTEGER | no |  |  |  |
| `words` | TEXT | no |  |  | The script in both languages, what to find out, the tries, the hours apart and the longest wait (JSON). |
| `revision` | TEXT | no |  |  |  |
| `set_by` | TEXT | no |  |  |  |
| `set_at` | TEXT | no |  |  |  |
| `approved_by` | TEXT | yes |  |  | One approval for both languages; NULL until someone gives it. |
| `approved_at` | TEXT | yes |  |  |  |

Indexes:

- A `UNIQUE` constraint: unique on (`flow_id`, `step`, `version`)

## calls

Each AI call a flow makes, and each made to us once it is over: its tries, what it came to, what was said, the note, the answers asked for, how it was scored and how it stands after its reviews; no recording and no number (ADR 0441, ADR 0465, ADR 0470).

Made by `0321_calls.sql`; changed by `0328_flow_starts.sql`, `0334_call_agents.sql`, `0335_call_reviews.sql`, `0338_calls_to_us.sql`, `0344_whether_we_have_spoken_to_them.sql`, `0345_a_number_noted_wrong.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key | The step's made_id, or our own for one made to us. A try is known to the provider as this, a dot, and which try it is. |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `made_to_us` | INTEGER | no | `0` |  | 1 for one they made to us, which is here only once it is over. |
| `flow_run_id` | TEXT | yes |  | → `flow_runs.id` | NULL once the run is no longer kept, as a call is with its client's chat, for as long as they are ours. |
| `flow_id` | TEXT | yes |  | → `flows.id` | The flow, its step, and the version whose words it says; NULL for one made to us. |
| `flow_step` | TEXT | yes |  |  |  |
| `flow_version` | INTEGER | yes |  |  | The version of the flow whose words it says. |
| `state` | TEXT | no |  |  | due, or due again after a try nobody took; placing, claimed before the provider is asked; placed, until its result is read; ended; dropped, where it was never placed because it no longer could be. |
| `tries` | INTEGER | no | `0` |  |  |
| `tries_most` | INTEGER | no |  |  |  |
| `due_at` | TEXT | no |  |  | When it may next be placed. |
| `placed_at` | TEXT | yes |  |  | When the last try was claimed, or they called; and when the provider is next asked what became of it. |
| `ask_at` | TEXT | yes |  |  |  |
| `provider` | TEXT | yes |  |  |  |
| `provider_call_id` | TEXT | yes |  |  |  |
| `result` | TEXT | yes |  |  | What it came to; until the next try has come to something, what the last one did. hung_up: they called, and said nothing. |
| `seconds` | INTEGER | yes |  |  | How long they spoke. |
| `transcript` | TEXT | yes |  |  | What was said, as JSON: [{ who: assistant or person, said }]. |
| `note` | TEXT | yes |  |  |  |
| `answers` | TEXT | yes |  |  | What was asked and they answered, as JSON by the question's key. One not here is not known. |
| `created_at` | TEXT | no |  |  |  |
| `ended_at` | TEXT | yes |  |  |  |
| `number_left_at` | TEXT | yes |  |  | When the number a call's last try rang stopped being its person's. NULL while the number is still theirs. |
| `missed` | INTEGER | no | `0` |  | How many tries of it nobody took on the last day it had one, and that day in India. |
| `missed_on` | TEXT | yes |  |  |  |
| `kind_id` | TEXT | yes |  |  | The kind of call a try went by, and the version its agent carried as it was placed; NULL where it needed no agent. |
| `kind_version` | INTEGER | yes |  |  |  |
| `scored` | TEXT | yes |  |  | As the provider first scored it, as JSON: { lines: [{ key, answer, why }], broken: [{ rule, why }] }. |
| `score` | INTEGER | yes |  |  | The score that comes to, to 100; NULL where the call was not scored. |
| `cost_cents` | REAL | yes |  |  | What its tries cost together, in US cents as the provider reports them. |
| `judged` | TEXT | yes |  |  | How it stands, as first scored and then as reviews change it, as JSON: { lines: { key: answer }, broken: [rule] }. |
| `score_now` | INTEGER | yes |  |  |  |
| `broken_now` | INTEGER | no | `0` |  | How many rules it broke, as it stands. |
| `reviewed_by` | TEXT | yes |  |  | Who last agreed or changed it, and when; NULL while it waits for its team. |
| `reviewed_at` | TEXT | yes |  |  |  |
| `reviews` | INTEGER | no | `0` |  | How many times it was agreed with or changed: a review names the number it was made over. |
| `first_placed_at` | TEXT | yes |  |  | When it was first placed, whatever its tries since: the week it counts in, kept as that try ends. NULL while the first is under way, where the provider took none of them, and for one placed by a release that does not keep it, which counts by its last try. |
| `passed` | TEXT | yes |  |  | Whether Care took a call to us that was passed to them; NULL where it was not passed. |
| `told_problem` | INTEGER | no | `0` |  | 1 where they told us, on a call to us, of something wrong with their hair patch. |
| `settled_at` | TEXT | yes |  |  | When a call to us was read and kept, some time after it ended; NULL for one we placed. |
| `call_back_at` | TEXT | yes |  |  | When Care are to call them about a call to us: when it ended, for no time that can be used. NULL where nothing was asked for, or a follow-up has it. |
| `spoken_to` | INTEGER | no | `0` |  | Whether a flow may call them without asking Growth, as we have spoken to them; 0 for every call before this one. |

Indexes:

- `calls_answered_not_known`: on (`ended_at`), where `state = 'ended' AND result = 'failed' AND seconds > 0`
- `calls_asked_for_person`: on (`ended_at`), where `state = 'ended' AND (result = 'asked_for_person' OR call_back_at IS NOT NULL)`
- `calls_by_kind`: on (`kind_id`, `null`), where `kind_id IS NOT NULL`
- `calls_by_person`: on (`person_id`)
- `calls_by_provider`: unique on (`provider`, `provider_call_id`), where `provider_call_id IS NOT NULL`
- `calls_by_state`: on (`state`, `due_at`)
- `calls_reviewed`: on (`reviewed_at`), where `reviewed_at IS NOT NULL`
- `calls_to_review`: on (`kind_id`), where `reviewed_at IS NULL AND kind_id IS NOT NULL`
- `calls_told_problem`: on (`ended_at`), where `told_problem = 1`
- A `UNIQUE` constraint: unique on (`flow_run_id`, `flow_step`)

Triggers: `a_number_found_wrong_since_merged`, `call_reviews_gone_with_their_call`, `call_reviews_moved_with_their_call`, `calls_left_with_their_record`.

## calls_to_us

Each call to us the calling provider told of, with the number it came from until it is over and read; then its ID, and when a caller on no record said no to messages, for some days, so that it is never kept twice (ADR 0470, ADR 0475).

Made by `0338_calls_to_us.sql`; changed by `0339_when_a_call_to_us_began.sql`, `0341_the_call_a_visit_was_booked_on.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key | What its row in calls has too, where it is kept. |
| `provider` | TEXT | no |  |  |  |
| `provider_call_id` | TEXT | no |  |  |  |
| `mobile_e164` | TEXT | yes |  |  | The number they called from; NULL where it was hidden, or one of our own, and once the call is settled. |
| `let_go_by` | TEXT | yes |  | → `people.id` | Whose number it was as they called, once it is theirs no more; NULL while it still is, or was nobody's. |
| `kind_version` | INTEGER | yes |  |  | The version of its kind the agent had as they called; NULL where none was live. |
| `heard_at` | TEXT | no |  |  |  |
| `ask_at` | TEXT | yes |  |  | When the provider is next asked what became of it; NULL once it is settled. |
| `settled_at` | TEXT | yes |  |  |  |
| `maybe_erased` | INTEGER | no | `0` |  | 1 where somebody was erased while no number was known for it, so that it may be theirs: it makes nobody new. Once it is settled, 1 only where it was left to Care, with nothing of what was said: for that, or as nobody could read it and no number was known, or it could not be written for days. |
| `began_at` | TEXT | yes |  |  | As the provider lists it; NULL for one found by a release that did not keep it, which goes by heard_at. |
| `no_messages_at` | TEXT | yes |  |  | When somebody we had no record of last said no, on this call, to messages about a visit: theirs once they are on record. |

Indexes:

- `calls_to_us_by_number`: on (`mobile_e164`), where `mobile_e164 IS NOT NULL`
- `calls_to_us_left_to_care`: on (`settled_at`), where `maybe_erased = 1 AND settled_at IS NOT NULL`
- `calls_to_us_let_go`: on (`let_go_by`), where `let_go_by IS NOT NULL`
- `calls_to_us_settled`: on (`settled_at`), where `settled_at IS NOT NULL`
- `calls_to_us_to_ask`: on (`ask_at`), where `ask_at IS NOT NULL`
- A `UNIQUE` constraint: unique on (`provider`, `provider_call_id`)

## campaign_links

Growth's campaign links: a society activation's or an offer's short link, its tags, code and discount for the first fit, and when it was retired (ADR 0288).

Made by `0227_attribution.sql`; changed by `0249_campaign_landing.sql`, `0269_hair_system_landings.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `kind` | TEXT | no |  |  | society: an activation at a society, /s/<slug>; offer: a link for an ad, a post or a newsletter, /o/<slug>. |
| `slug` | TEXT | no |  |  |  |
| `code` | TEXT | no |  |  | The code the link carries; a society's is short enough to read out. |
| `name` | TEXT | no |  |  | The society's name, or the offer's. |
| `utm_source` | TEXT | no |  |  |  |
| `utm_medium` | TEXT | no |  |  |  |
| `utm_campaign` | TEXT | no |  |  |  |
| `city` | TEXT | yes |  | → `cities.name` |  |
| `pincode` | TEXT | yes |  |  | A society's pincode: its discount holds only for an address in it. |
| `held_date` | TEXT | yes |  |  | A society activation's day, in India. |
| `discount_code_id` | TEXT | yes |  | → `discount_codes.id` | One of Finance's codes, taken off the first fit of anyone who came through the link. |
| `created_by` | TEXT | no |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `retired_by` | TEXT | yes |  |  | Retired: the link sends visitors to /book with nothing, and no new touch carries it. |
| `retired_at` | TEXT | yes |  |  |  |
| `landing` | TEXT | no | `'book'` |  | book: /book; home: the home page; try: the try-on; range, or a hair system: its page; areas: its city's Areas page. |

Indexes:

- `campaign_links_by_discount_code`: on (`discount_code_id`), where `discount_code_id IS NOT NULL`
- A `UNIQUE` constraint: unique on (`slug`)
- A `UNIQUE` constraint: unique on (`code`)

## care_leave

Leave for a Care team member, from one date to another; their chats are covered meanwhile (ADR 0134).

Made by `0117_care_days_off.sql`; changed by `0244_hr_sync.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `email` | TEXT | no |  |  |  |
| `from_date` | TEXT | no |  |  |  |
| `to_date` | TEXT | no |  |  |  |
| `set_by` | TEXT | no |  |  |  |
| `set_at` | TEXT | no |  |  |  |
| `leave_type` | TEXT | yes |  |  |  |
| `hr_synced_at` | TEXT | yes |  |  |  |
| `hr_queued_at` | TEXT | yes |  |  |  |
| `hr_error` | TEXT | yes |  |  |  |
| `hr_tried_at` | TEXT | yes |  |  |  |

Indexes:

- `care_leave_by_end`: on (`to_date`)
- `care_leave_hr_waiting`: on (`hr_queued_at`), where `hr_synced_at IS NULL AND hr_queued_at IS NOT NULL`

## care_names

The first name each Care team member is known by to clients, as their Support card shows it (ADR 0136).

Made by `0119_care_names.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `email` | TEXT | no |  | primary key |  |
| `name` | TEXT | no |  |  |  |
| `set_by` | TEXT | no |  |  |  |
| `set_at` | TEXT | no |  |  |  |

## care_owners

Each client's named Care person, given at first chat and moved by a Customer Care manager (ADR 0131).

Made by `0116_care_owners.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `person_id` | TEXT | no |  | primary key; → `people.id` |  |
| `email` | TEXT | no |  |  | The Care person, by the e-mail the Staff list names them by; one taken off the list keeps their clients until a manager moves them. |
| `since` | TEXT | no |  |  |  |
| `assigned_by` | TEXT | no |  |  | "system" when given at the first chat; else the manager who moved the client. |

Indexes:

- `care_owners_by_email`: on (`email`)

## care_weekly_off

Each Care team member's weekly days off, as a Customer Care manager sets them (ADR 0134).

Made by `0117_care_days_off.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `email` | TEXT | no |  | primary key |  |
| `weekday` | INTEGER | no |  | primary key |  |
| `set_by` | TEXT | no |  |  |  |
| `set_at` | TEXT | no |  |  |  |

## changed_demos

A demo made a service of the client's own hair patch: its price, once agreed (ADR 0425).

Made by `0295_demos_to_services.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `appointment_id` | TEXT | no |  | primary key; → `appointments.id` |  |
| `changed_at` | TEXT | no |  |  |  |
| `minutes` | INTEGER | no |  |  | How long the service takes, from then. |
| `amount` | INTEGER | no |  |  | In paise: the price with GST, and its parts. |
| `amount_ex_gst` | INTEGER | no |  |  |  |
| `gst_percent` | INTEGER | no |  |  |  |
| `agreed_at` | TEXT | yes |  |  | When the client agreed, to our care line and this price; null until they have. |

## channel_attributions

A person who came through a partner's code, and what the friend and the partner earned once fitted (ADR 0123).

Made by `0109_referral_channels.sql`; changed by `0110_partner_payouts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `channel_id` | TEXT | no |  | → `referral_channels.id` |  |
| `referred_person_id` | TEXT | no |  | → `people.id` |  |
| `first_touch_at` | TEXT | no |  |  |  |
| `via` | TEXT | no |  |  |  |
| `pincode` | TEXT | yes |  |  |  |
| `first_fit_appointment_id` | TEXT | yes |  | → `appointments.id` |  |
| `grant_state` | TEXT | no | `'pending'` |  | pending: not fitted yet; granted: the friend's visits given and the commission earned; expired: held on a waitlist past the invite's life; clawed_back: the first fit was refunded under the guarantee. |
| `friend_visits` | INTEGER | yes |  |  | The reward in force when the friend was fitted, kept with it. |
| `valid_days` | INTEGER | yes |  |  |  |
| `commission` | INTEGER | yes |  |  |  |
| `granted_at` | TEXT | yes |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `updated_at` | TEXT | no |  |  |  |
| `clawed_back_at` | TEXT | yes |  |  | When a refund took a friend's commission back, so the taking back falls in that month's statement. |

Indexes:

- `channel_attributions_by_channel`: on (`channel_id`, `grant_state`)
- `channel_attributions_by_clawed_back`: on (`clawed_back_at`), where `clawed_back_at IS NOT NULL`
- `channel_attributions_by_first_fit`: on (`first_fit_appointment_id`), where `first_fit_appointment_id IS NOT NULL`
- `channel_attributions_by_granted`: on (`granted_at`), where `granted_at IS NOT NULL`
- `channel_attributions_pending`: on (`referred_person_id`), where `grant_state = 'pending'`
- A `UNIQUE` constraint: unique on (`referred_person_id`)

## chat_messages

Every message in a Care inbox thread: what the client wrote, our replies, and notes only staff see (ADR 0129).

Made by `0114_conversations.sql`; changed by `0115_chat_replies.sql`, `0248_chat_receipts.sql`, `0264_whatsapp_menu.sql`, `0271_every_message_in_the_chat.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `conversation_id` | TEXT | no |  | → `conversations.id` |  |
| `direction` | TEXT | no |  |  | in: from the client; out: our reply; note: for staff alone, never sent. |
| `author` | TEXT | no |  |  | "client", a member of staff's e-mail, or "system". |
| `text` | TEXT | yes |  |  | Null once the client's record is erased. |
| `provider_message_id` | TEXT | yes |  |  | WhatsApp's ID for it, through the bridge or MSG91: a message filed twice is filed once. |
| `sent_at` | TEXT | no |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `delivery` | TEXT | yes |  |  | For a reply: sent, or failed with why; null for the client's messages and staff's notes. |
| `failure` | TEXT | yes |  |  |  |
| `delivered_at` | TEXT | yes |  |  | When WhatsApp delivered our reply to the client's phone, as MSG91 reported it; null until then, and for the rest. |
| `read_at` | TEXT | yes |  |  | When the client read our reply, as MSG91 reported it; null until then, and for the rest. |
| `menu` | TEXT | yes |  |  |  |
| `buttons` | TEXT | yes |  |  | The words on the buttons under a message of ours, a JSON array; NULL where it had none, or went before they were kept. |

Indexes:

- `chat_messages_by_conversation`: on (`conversation_id`, `sent_at`)
- `chat_messages_by_provider_id`: unique on (`provider_message_id`), where `provider_message_id IS NOT NULL`

## chat_photos

The photographs in Care's chats, each an object in the client photos bucket: one a client sent on WhatsApp or Instagram, copied from there, and one staff sent with a reply (ADR 0410).

Made by `0283_chat_photos.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `conversation_id` | TEXT | no |  |  | The chat it is in, which its file's key is under. No foreign key: a stranger's chat is deleted a year after it closed, and the photographs it leaves go by the hourly job, each file before its row. |
| `message_id` | TEXT | yes |  |  | Its message, in chat_messages or, once the chat is archived, in the chat's file; null for one staff have uploaded and not sent, and once its chat is deleted. |
| `state` | TEXT | no |  |  | 'coming' until the provider's copy is ours; 'lost' where it could not be had, or is no picture. |
| `source_url` | TEXT | yes |  |  | Where the provider holds a client's, for as long as we have not. |
| `object_key` | TEXT | yes |  |  | Where ours is, in the client photos bucket, and what it is. |
| `content_type` | TEXT | yes |  |  |  |
| `width` | INTEGER | yes |  |  |  |
| `height` | INTEGER | yes |  |  |  |
| `tries` | INTEGER | no | `0` |  | How often it was asked for, and when it is next. |
| `next_try_at` | TEXT | yes |  |  |  |
| `created_at` | TEXT | no |  |  |  |

Indexes:

- `chat_photos_coming`: on (`next_try_at`), where `state = 'coming'`
- `chat_photos_conversation`: on (`conversation_id`)
- `chat_photos_message`: unique on (`message_id`), where `message_id IS NOT NULL`
- `chat_photos_unsent`: on (`created_at`), where `message_id IS NULL`

## checkins

Each "I have arrived", passed or not, with the distance measured and the radius in force (ADR 0065); an erasure blanks where the phone was (ADR 0094).

Made by `0026_field_operations.sql`; changed by `0035_checkin_times_and_distance.sql`, `0037_cron_indexes.sql`, `0057_consent_sources_and_checkin_coordinates.sql`, `0085_checkin_job_event.sql`, `0098_checkin_waivers.sql`, `0099_retention.sql`, `0328_flow_starts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `appointment_id` | TEXT | no |  | → `appointments.id` |  |
| `technician_id` | TEXT | no |  | → `technicians.id` |  |
| `address_id` | TEXT | yes |  | → `addresses.id` | The address measured against (migration 0008 holds its lat and lng). |
| `at` | TEXT | no |  |  |  |
| `accuracy_m` | REAL | yes |  |  | What the phone claimed of its own fix, in metres; NULL where it said nothing. |
| `radius_m` | INTEGER | no |  |  |  |
| `passed` | INTEGER | no |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `claimed_at` | TEXT | yes |  |  |  |
| `distance_m` | INTEGER | yes |  |  |  |
| `lat` | REAL | yes |  |  | Where the phone said it was. |
| `lng` | REAL | yes |  |  |  |
| `job_event_id` | TEXT | yes |  | → `job_events.id` |  |
| `waived_by` | TEXT | yes |  |  |  |

Indexes:

- `checkins_by_address`: on (`address_id`), where `address_id IS NOT NULL`
- `checkins_by_appointment`: on (`appointment_id`, `at`)
- `checkins_one_per_job_event`: unique on (`job_event_id`), where `job_event_id IS NOT NULL`
- `checkins_passed_by_time`: on (`created_at`), where `passed = 1`
- `checkins_with_coordinates`: on (`created_at`), where `lat IS NOT NULL`

## checklist_items

Each kind of visit's checklist as ops set it, an item they took off kept as retired; a kind with no rows takes the committed list (ADR 0087).

Made by `0049_consumables_and_stock.sql`; changed by `0177_checklist_client_words.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `visit_type` | TEXT | no |  | primary key |  |
| `code` | TEXT | no |  | primary key | What the app sends back; made from the label when the item is added. |
| `label` | TEXT | no |  |  |  |
| `position` | INTEGER | no |  |  | The order the technician sees them in. |
| `retired_at` | TEXT | yes |  |  |  |
| `set_by` | TEXT | no |  |  |  |
| `set_at` | TEXT | no |  |  |  |
| `client_label` | TEXT | yes |  |  | A checklist item's words on the client's record, under "What was done", which are not the technician's: "Refitted" where the technician ticks "Hair system refitted". Null for an item only the technician needs, such as checking a new hair system against its label. An item already saved keeps showing the client what it showed before. |

## cities

Our cities, each a row ops edit at Admin › Cities: its state for GST, its zone, whether it is served and offered. A lead, a pincode, a technician and a stock place name one, and a zone groups them for staff access (ADR 0109, ADR 0198).

Made by `0002_lead_path.sql`; changed by `0069_staff_and_access.sql`, `0167_cities_as_data.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `name` | TEXT | no |  | primary key |  |
| `served` | INTEGER | no |  |  |  |
| `active` | INTEGER | no | `1` |  |  |
| `sort` | INTEGER | no |  |  |  |
| `zone` | TEXT | yes |  | → `zones.name` | NULL for a city in no zone yet, which only a national grant or a grant of that city reaches. |
| `state_code` | TEXT | yes |  |  |  |
| `state` | TEXT | yes |  |  |  |

## city_blackouts

Days on which no visit is offered in one city alone (ADR 0119).

Made by `0107_city_blackouts_and_fitters.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `date` | TEXT | no |  | primary key |  |
| `city` | TEXT | no |  | primary key; → `cities.name` |  |
| `reason` | TEXT | no |  |  |  |
| `set_by` | TEXT | yes |  |  |  |
| `set_at` | TEXT | yes |  |  |  |

## city_matters

A matter Customer Care sent from a chat to the client's city, on that city's Tasks until it is closed (ADR 0135).

Made by `0118_city_matters.sql`; changed by `0172_retention_reaches_every_table.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `conversation_id` | TEXT | yes |  | → `conversations.id` |  |
| `city` | TEXT | no |  |  | The client's city when it was sent, which decides whose Tasks it waits on. |
| `note` | TEXT | yes |  |  | Care's words to the city team about the client; NULL once the client is erased. |
| `raised_by` | TEXT | no |  |  |  |
| `raised_at` | TEXT | no |  |  |  |

Indexes:

- `city_matters_by_conversation`: on (`conversation_id`), where `conversation_id IS NOT NULL`
- `city_matters_by_person`: on (`person_id`)

## city_prices

A price a city sets apart from the book's, from a day, which comes first there (ADR 0198).

Made by `0167_cities_as_data.sql`; changed by `0220_prices_with_gst.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `item` | TEXT | no |  | primary key |  |
| `tier` | TEXT | no | `'standard'` | primary key |  |
| `city` | TEXT | no |  | primary key; → `cities.name` |  |
| `amount_ex_gst` | INTEGER | no |  |  |  |
| `gst_percent` | INTEGER | no |  |  |  |
| `valid_from` | TEXT | no |  | primary key |  |
| `amount_paise` | INTEGER | yes |  |  | What the client pays in the city, in paise, GST included. |

## city_settings

A rule a city sets apart from the national one: its check-in radius or reminder hour (ADR 0198).

Made by `0167_cities_as_data.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `city` | TEXT | no |  | primary key; → `cities.name` |  |
| `key` | TEXT | no |  | primary key |  |
| `value` | TEXT | no |  |  |  |
| `updated_by` | TEXT | no |  |  |  |
| `updated_at` | TEXT | no |  |  |  |

## client_alerts

What every technician reads in red before they start on a client, raised by staff or by a technician at a close; one taken off is marked so, never deleted, until an erasure (ADR 0242).

Made by `0203_client_alerts_and_handoffs.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `body` | TEXT | no |  |  |  |
| `staff` | TEXT | yes |  |  | Who raised it: a member of staff, by their work e-mail, or a technician at a visit's close. |
| `technician_id` | TEXT | yes |  | → `technicians.id` |  |
| `appointment_id` | TEXT | yes |  | → `appointments.id` |  |
| `written_at` | TEXT | no |  |  |  |
| `taken_off_at` | TEXT | yes |  |  |  |
| `taken_off_by` | TEXT | yes |  |  |  |

Indexes:

- `client_alerts_by_visit`: unique on (`appointment_id`), where `appointment_id IS NOT NULL`
- `client_alerts_person`: on (`person_id`, `written_at`)

## client_app_alerts

A client's alerts in their app, over the last 30 days: one beside each message written to them but WhatsApp's own, and one each time a technician asks for their sign-off; when each was pushed and read (ADR 0255).

Made by `0211_client_app_alerts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `kind` | TEXT | no |  |  | The kind of message it stands beside (src/config/message-kinds.ts), or sign_off_asked. |
| `subject_kind` | TEXT | no |  |  | What it is about, as the message names it: a visit, a payment, a proposed move, a technician's update. |
| `subject_id` | TEXT | no |  |  |  |
| `once_key` | TEXT | no |  |  | One alert a message, and one each time a sign-off is asked. |
| `written_at` | TEXT | no |  |  |  |
| `pushed_at` | TEXT | yes |  |  | When the push went; NULL while it is to go. |
| `read_at` | TEXT | yes |  |  |  |

Indexes:

- `client_app_alerts_by_time`: on (`written_at`)
- `client_app_alerts_inbox`: on (`person_id`, `written_at`)
- A `UNIQUE` constraint: unique on (`person_id`, `once_key`)

## client_push_subscriptions

The session that takes a client's pushes, one subscription a session, by the push service's address; a session signed out, revoked or ended takes none (ADR 0255).

Made by `0211_client_app_alerts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `session_id` | TEXT | no |  | primary key; → `sessions.id` |  |
| `endpoint` | TEXT | no |  |  |  |
| `subscribed_at` | TEXT | no |  |  |  |

Indexes:

- A `UNIQUE` constraint: unique on (`endpoint`)

## client_report_photos

Up to three photographs a client sends with a report, each an object in the client photos bucket (ADR 0259).

Made by `0212_client_reports.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `report_id` | TEXT | no |  | primary key; → `client_reports.id` |  |
| `n` | INTEGER | no |  | primary key |  |
| `object_key` | TEXT | no |  |  |  |
| `bytes` | INTEGER | no |  |  |  |
| `created_at` | TEXT | no |  |  |  |

## client_reports

Each issue a client reports from the app, numbered as MM-ISS-0032, with its category, their words, the Care chat it went into, and when Care closed it or the client marked it sorted or reopened it (ADR 0259).

Made by `0212_client_reports.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `number` | INTEGER | no |  |  | Shown as MM-ISS-0032: one more than the last report's. |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `category` | TEXT | no |  |  |  |
| `visit_id` | TEXT | yes |  | → `appointments.id` |  |
| `claim_visit_id` | TEXT | yes |  | → `appointments.id` | The first fit a report on the fit (guarantee) claims, where it came inside that fit's guarantee (docs/decisions/0256-fit-guarantee-setting.md); NULL for any other report. |
| `text` | TEXT | yes |  |  | The client's words; NULL once they are erased. |
| `conversation_id` | TEXT | yes |  | → `conversations.id` |  |
| `created_at` | TEXT | no |  |  |  |
| `closed_at` | TEXT | yes |  |  | When Care closed its chat after it, when the client marked it sorted, and when they last reopened it. |
| `sorted_at` | TEXT | yes |  |  |  |
| `reopened_at` | TEXT | yes |  |  |  |

Indexes:

- `client_reports_by_conversation`: on (`conversation_id`)
- `client_reports_by_person`: on (`person_id`, `created_at`)
- `client_reports_claims`: on (`claim_visit_id`), where `claim_visit_id IS NOT NULL`
- A `UNIQUE` constraint: unique on (`number`)

## cohort_sends

Growth's WhatsApp messages to a cohort's members, a PostHog cohort's or one of people who have not booked yet: a row for each member a send queued one for, with its template, so no one gets one twice within the gap (ADRs 0367 and 0391).

Made by `0260_cohort_sends.sql`; changed by `0273_cohorts_before_a_booking.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `cohort_id` | INTEGER | yes |  | → `usage_cohorts.posthog_id` | The PostHog cohort it was sent to, or else the cohort of leads. |
| `lead_group` | TEXT | yes |  |  | The cohort of leads it was sent to (LEAD_GROUPS, src/policy/lead-groups.ts). |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `template` | TEXT | no |  |  | The cohort template sent (COHORT_TEMPLATES, src/config/message-templates.ts). |
| `created_at` | TEXT | no |  |  |  |

Indexes:

- `cohort_sends_person_template`: on (`person_id`, `template`, `created_at`)

## consents

What each person agreed to, under which notice's version, and where (ADR 0094). Rows are only ever added (ADR 0042, ADR 0049).

Made by `0002_lead_path.sql`; changed by `0009_consents_v2.sql`, `0057_consent_sources_and_checkin_coordinates.sql`, `0090_board_version.sql`, `0279_two_records_one_client.sql`, `0317_flow_places.sql`, `0337_consents_typed.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `purpose` | TEXT | no |  |  |  |
| `notice_version` | TEXT | no |  |  |  |
| `granted` | INTEGER | no |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `ip_hash` | TEXT | yes |  |  |  |
| `source` | TEXT | yes |  |  |  |
| `typed` | INTEGER | no | `0` |  |  |

Indexes:

- `consents_by_person`: on (`person_id`)
- `consents_by_person_purpose`: on (`person_id`, `purpose`, `created_at`)

Triggers: `consents_no_delete`, `consents_no_update`, `flow_events_consent`.

## consultation_requests

A consultation asked for with self-serve booking off, for ops to fix the hour (ADR 0060).

Made by `0032_consultation_requests.sql`; changed by `0056_task_owners.sql`, `0061_one_visit.sql`, `0063_discount_codes.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `pincode` | TEXT | no |  |  |  |
| `requested_date` | TEXT | no |  |  | The day and window they asked for, in the landing's own three windows. |
| `requested_window` | TEXT | no |  |  |  |
| `referral_code` | TEXT | yes |  | → `referral_codes.code` | The invite they arrived with, where there was one. |
| `created_at` | TEXT | no |  |  |  |
| `booked` | INTEGER | no | `0` |  | Whether the client has a consultation booked or done: one not cancelled, terminated or deleted. A request is a task while they have none, so the board reads only the requests with none, however many leads have asked before. |
| `one_visit` | INTEGER | no | `0` |  | A consultation and fit in one visit asked for while self-serve booking is off, which ops book by hand. |
| `discount_code` | TEXT | yes |  |  | The code the site's form was given with a consultation and fit in one visit asked for while self-serve booking is off, as it was typed and found to apply: ops enter it on the visit they book by hand, which the Tasks board says. |

Indexes:

- `consultation_requests_by_created`: on (`created_at`)
- `consultation_requests_waiting`: on (`created_at`), where `booked = 0`
- A `UNIQUE` constraint: unique on (`person_id`, `requested_date`, `requested_window`)

Triggers: `consultation_requests_booked_asked`.

## consumable_shortfalls

A job that used less than its service expects, or nothing where a visit always uses something, with the technician's reason; one row a visit, open until ops close its task (ADR 0222).

Made by `0198_consumable_shortfalls.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `appointment_id` | TEXT | no |  | primary key |  |
| `technician_id` | TEXT | no |  |  |  |
| `reason` | TEXT | no |  |  |  |
| `short` | TEXT | no |  |  | Each consumable recorded below what was expected: [{"code", "expected", "used"}]; empty where nothing was used. |
| `recorded_at` | TEXT | no |  |  |  |
| `settled_at` | TEXT | yes |  |  |  |

Indexes:

- `consumable_shortfalls_open`: on (`recorded_at`), where `settled_at IS NULL`

## consumable_usage

What each service, a kind of visit at a tier of the price book, is expected to use of each consumable: where the technician's steppers start (ADR 0087).

Made by `0049_consumables_and_stock.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `visit_type` | TEXT | no |  | primary key |  |
| `tier` | TEXT | no | `'standard'` | primary key |  |
| `consumable_code` | TEXT | no |  | primary key; → `consumables.code` |  |
| `quantity` | INTEGER | no |  |  | How many of its unit, a whole number. |
| `set_by` | TEXT | no |  |  |  |
| `set_at` | TEXT | no |  |  |  |

## consumables

The consumables ops keep: name, unit, SKU, what one costs, the reorder levels, the day it is retired from, and FSM's part for it (ADR 0087).

Made by `0049_consumables_and_stock.sql`; changed by `0135_stock_lots.sql`, `0154_cycle_counts.sql`, `0166_store_reorder_levels.sql`, `0263_skus_and_supplier_gst.sql`, `0266_tools_and_kits.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `code` | TEXT | no |  | primary key | What the technician app sends and the ledger keys on. Made from the name when the consumable is added and never changed, so a rename keeps its history and a phone that queued it offline is still understood. |
| `name` | TEXT | no |  |  |  |
| `unit` | TEXT | no |  |  | What one is counted in: strip, ml, sachet. |
| `unit_cost` | INTEGER | no |  |  | In paise, for one unit. |
| `reorder_kit` | INTEGER | yes |  |  | A kit, or the central store, is low at or below its level; NULL for no level. |
| `reorder_central` | INTEGER | yes |  |  |  |
| `retired_date` | TEXT | yes |  |  | The day in India from which it is no longer offered; NULL while it is. |
| `fsm_item_id` | TEXT | yes |  |  | FSM's Part for it, once the hourly check finds one by its name or the push makes one; the name FSM gives that Part; and when the check first found FSM so. All three stay empty until the check has run. |
| `fsm_name` | TEXT | yes |  |  |  |
| `fsm_checked_at` | TEXT | yes |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `updated_at` | TEXT | no |  |  |  |
| `shelf_life_days` | INTEGER | yes |  |  | Lots and expiry (docs/decisions/0157-lots-and-expiry.md): a delivery brings a lot of a stock code, with the supplier's lot and the day it expires, and each movement is broken down by the lots it moved, soonest to expire first, so each place knows what it holds of each lot. A stock code's shelf life gives a lot its expiry when the supplier names none. The ledger's rows and balances stay as they are; stock moved before lots, or of no known lot, has none. |
| `count_class` | TEXT | yes |  |  | How often an item is counted wherever it is held; NULL for its kind's own: a hair system weekly, the rest quarterly. |
| `reorder_store` | INTEGER | yes |  |  |  |
| `sku` | TEXT | yes |  |  | What a consumable is bought and sent in, and the GST suppliers charge (docs/decisions/0372-skus-and-supplier-gst.md). sku names one SKU ("bottle"; NULL, its unit), sku_size says how many units it holds, and sku_cost_paise what one costs us (NULL, its units at unit_cost). A supplier's price and an order's line are per SKU, before GST; stock, use and reorder levels stay in the unit. |
| `sku_size` | INTEGER | no | `1` |  |  |
| `sku_cost_paise` | INTEGER | yes |  |  |  |
| `tool` | INTEGER | no | `0` |  | A tool is a stock code too, each piece of it a unit labelled T-0001, as a hair system's pieces are. |

Indexes:

- `consumables_name`: unique on (`name`)

## consumables_used

The consumables a technician recorded at a job's third step, with what its service expected and what one cost that day (ADR 0038, ADR 0087).

Made by `0026_field_operations.sql`; changed by `0049_consumables_and_stock.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `appointment_id` | TEXT | no |  | → `appointments.id` |  |
| `job_event_id` | TEXT | no |  | → `job_events.id` | The event that carried it, so a replay updates the same rows. |
| `fsm_item_id` | TEXT | yes |  | → `fsm_items.fsm_id` | FSM's part, once the catalogue has it (migration 0011). |
| `name` | TEXT | no |  |  |  |
| `quantity` | INTEGER | no |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `consumable_code` | TEXT | yes |  | → `consumables.code` | A job's use as the technician recorded it, now that the step names each consumable by its code: which one, what the job's service expected of it, and what one cost that day. An item a phone queued by name before this release keeps its name alone, and all three stay empty. |
| `expected_quantity` | INTEGER | yes |  |  |  |
| `unit_cost` | INTEGER | yes |  |  |  |

Indexes:

- `consumables_used_by_appointment`: on (`appointment_id`)
- `consumables_used_by_event_and_code`: unique on (`job_event_id`, `consumable_code`), where `consumable_code IS NOT NULL`
- A `UNIQUE` constraint: unique on (`job_event_id`, `name`)

## conversations

The Care inbox: one thread for each number that writes to our WhatsApp number, each account that writes to us on Instagram, and each client we have written to, with what Care's phones last rang for it (ADR 0129, ADR 0388, ADR 0414).

Made by `0114_conversations.sql`; changed by `0115_chat_replies.sql`, `0124_care_numbers_indexes.sql`, `0179_chat_archives.sql`, `0264_whatsapp_menu.sql`, `0271_every_message_in_the_chat.sql`, `0274_leads_from_whatsapp.sql`, `0285_instagram.sql`, `0328_flow_starts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | yes |  | → `people.id` | The client whose number it is; null for a number we do not know. |
| `mobile_e164` | TEXT | no |  |  | The number the thread is with, as E.164; after an erasure, a placeholder that is nobody's. |
| `state` | TEXT | no | `'open'` |  | open: waiting on us; waiting: on the client; closed: settled, until the client writes again. |
| `opened_at` | TEXT | no |  |  |  |
| `last_message_at` | TEXT | no |  |  |  |
| `last_inbound_at` | TEXT | yes |  |  | When the client last wrote, which opens WhatsApp's 24-hour window for a free reply. |
| `closed_at` | TEXT | yes |  |  |  |
| `closed_by` | TEXT | yes |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `updated_at` | TEXT | no |  |  |  |
| `close_reason` | TEXT | yes |  |  | What the chat was about, as Care closed it. |
| `archive_key` | TEXT | yes |  |  | A client's Care thread, closed and quiet for a year, has its messages moved out of D1 into the backups bucket, one file for the thread (docs/decisions/0207-closed-chats-archived.md). Where that file is, how many messages it holds, and the thread's last message when it was written: a thread written to again since is archived again once it is quiet a year more. |
| `archived_messages` | INTEGER | no | `0` |  |  |
| `archived_through` | TEXT | yes |  |  |  |
| `language` | TEXT | yes |  |  | The WhatsApp menu new people get (docs/decisions/0375-the-whatsapp-menu.md): a chat's language, when its person last asked for one of us, and the menu message last sent in it. A chat message's menu is which of the menu's messages ours was, or which button theirs pressed; NULL for words anyone wrote. Expand only: the Worker already deployed reads none of them. |
| `asked_for_person_at` | TEXT | yes |  |  |  |
| `menu_sent` | TEXT | yes |  |  |  |
| `menu_sent_at` | TEXT | yes |  |  |  |
| `rang_at` | TEXT | yes |  |  | When Care's phones last rang for the chat. |
| `rang_for` | TEXT | yes |  |  | The client's latest message when they did, by when it came (last_inbound_at). |
| `everyone_rang_at` | TEXT | yes |  |  | When every phone of Care's and the admins' last rang for it, nobody on shift having answered. |
| `instagram_name` | TEXT | yes |  |  | The account's name, "rahul.verma", as it was last read; null for a chat on a number, and once its client is erased. |

Indexes:

- `conversations_by_last_message`: on (`last_message_at`, `id`)
- `conversations_by_number`: unique on (`mobile_e164`)
- `conversations_by_opened`: on (`opened_at`)
- `conversations_by_person`: on (`person_id`), where `person_id IS NOT NULL`
- `conversations_by_state`: on (`state`, `last_message_at`)
- `conversations_of_nobody`: on (`last_message_at`), where `person_id IS NULL`
- `conversations_to_archive`: on (`last_message_at`), where `state = 'closed' AND person_id IS NOT NULL AND (archived_through IS NULL OR archived_through <> last_message_at)`

Triggers: `flow_events_chat_changed`, `flow_events_chat_opened`.

## conversions

Each lead, consultation booked and done, and payment, recorded once for Google and Meta, with the client's channels when it happened and each platform's send (ADR 0288).

Made by `0227_attribution.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `event_id` | TEXT | no |  | primary key | The ID each platform is sent, the browser's copy's own where there is one, so Meta counts the two once. |
| `event` | TEXT | no |  |  |  |
| `subject_id` | TEXT | no |  |  | The lead, the visit or the payment it is. |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `occurred_at` | TEXT | no |  |  |  |
| `value_paise` | INTEGER | yes |  |  | A payment's amount before GST, less nothing refunded: what the platforms are told it was worth. |
| `attributed_channel` | TEXT | no |  |  | The client's channels when it happened. |
| `last_touch_channel` | TEXT | no |  |  |  |
| `source_url` | TEXT | yes |  |  | The page a lead was left on, which Meta asks of a website's event. |
| `meta_state` | TEXT | no |  |  | Each platform's send: waiting, sent, given up after its tries, or not for it (with why). |
| `meta_tries` | INTEGER | no | `0` |  |  |
| `meta_next_at` | TEXT | yes |  |  |  |
| `meta_error` | TEXT | yes |  |  |  |
| `meta_sent_at` | TEXT | yes |  |  |  |
| `google_state` | TEXT | no |  |  |  |
| `google_tries` | INTEGER | no | `0` |  |  |
| `google_next_at` | TEXT | yes |  |  |  |
| `google_error` | TEXT | yes |  |  |  |
| `google_sent_at` | TEXT | yes |  |  |  |
| `created_at` | TEXT | no |  |  |  |

Indexes:

- `conversions_by_event`: on (`event`, `occurred_at`)
- `conversions_by_person`: on (`person_id`)
- `conversions_google_due`: on (`google_next_at`), where `google_state = 'pending'`
- `conversions_meta_due`: on (`meta_next_at`), where `meta_state = 'pending'`
- A `UNIQUE` constraint: unique on (`event`, `subject_id`)

## count_lines

Each item a count task counted: what the ledger held, which the counter never saw, the count, any recount, and whether the ledger took it (ADR 0185).

Made by `0154_cycle_counts.sql`; changed by `0162_counts_by_label.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `task_id` | TEXT | no |  | primary key; → `count_tasks.id` |  |
| `consumable_code` | TEXT | no |  | primary key; → `consumables.code` |  |
| `held` | INTEGER | no |  |  | What the ledger held when the line was counted, which the counter never sees. |
| `counted` | INTEGER | no |  |  |  |
| `recounted` | INTEGER | yes |  |  |  |
| `state` | TEXT | no |  |  | settled once the ledger takes it; recount or sign_off while it waits. |
| `labels` | TEXT | yes |  |  | JSON arrays: the labels last scanned, those held and not scanned (gone missing), and those not held there. |
| `missing_labels` | TEXT | yes |  |  |  |
| `unknown_labels` | TEXT | yes |  |  |  |

## count_tasks

Each cycle count of one class of items at one place: raised once its period comes round, counted blind, counted again where it differs, signed off where that stands (ADR 0185).

Made by `0154_cycle_counts.sql`; changed by `0162_counts_by_label.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `place_id` | TEXT | no |  |  | No foreign key: a kit is deleted with a technician added by mistake (migration 0133), and reads leave its tasks out. |
| `count_class` | TEXT | no |  |  |  |
| `due_on` | TEXT | no |  |  |  |
| `state` | TEXT | no |  |  | open until counted; recount while a difference waits to be counted again; sign_off while a recount that still differs waits for a manager; done once every line is settled. |
| `raised_at` | TEXT | no |  |  |  |
| `counted_by` | TEXT | yes |  |  |  |
| `counted_at` | TEXT | yes |  |  |  |
| `recounted_by` | TEXT | yes |  |  |  |
| `recounted_at` | TEXT | yes |  |  |  |
| `signed_off_by` | TEXT | yes |  |  |  |
| `signed_off_at` | TEXT | yes |  |  |  |
| `sign_off_note` | TEXT | yes |  |  |  |
| `done_at` | TEXT | yes |  |  |  |
| `consumable_code` | TEXT | yes |  |  | A task of one item, and who started it; both NULL on the morning's tasks of a class. No foreign key, as place_id has none: an item added by mistake is deleted, and a task of it then reads by its code. |
| `started_by` | TEXT | yes |  |  |  |

Indexes:

- `count_tasks_by_place`: on (`place_id`, `count_class`, `due_on`)
- `count_tasks_done`: on (`done_at`), where `state = 'done'`
- `count_tasks_open`: on (`place_id`, `count_class`), where `state <> 'done'`

## counters

Fixed-window counters for the rate limits and the daily ceilings (ADR 0011).

Made by `0002_lead_path.sql`; changed by `0037_cron_indexes.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `scope` | TEXT | no |  | primary key |  |
| `key` | TEXT | no |  | primary key |  |
| `window_start` | TEXT | no |  | primary key |  |
| `count` | INTEGER | no | `0` |  |  |

Indexes:

- `counters_by_window`: on (`window_start`)

## credit_expiry_cursor

One row: how far the pass that closes expired credits has got, so it reads only the grants that expired since.

Made by `0083_credit_expiry_cursor.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | INTEGER | no |  | primary key |  |
| `open_from_at` | TEXT | no |  |  | Every grant that expired before this has its expire entry; the pass reads from here. |
| `updated_at` | TEXT | no |  |  |  |

## credit_ledger

Service-visit credits, entry by entry, each drawing on the grant it spends; a balance is summed, never kept (ADR 0033).

Made by `0021_referrals.sql`; changed by `0037_cron_indexes.sql`, `0132_credit_closed_once.sql`, `0279_two_records_one_client.sql`, `0317_flow_places.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `kind` | TEXT | no |  |  |  |
| `visits` | INTEGER | no |  |  | Signed: a grant or a restore adds, the others take away. |
| `grant_id` | TEXT | yes |  | → `credit_ledger.id` |  |
| `source_kind` | TEXT | no |  |  | Where it came from: a referral attribution, an appointment, ops, or the pre-January import. |
| `source_id` | TEXT | no |  |  |  |
| `expires_at` | TEXT | yes |  |  |  |
| `created_at` | TEXT | no |  |  |  |

Indexes:

- `credit_ledger_by_grant`: on (`grant_id`)
- `credit_ledger_by_person`: on (`person_id`, `created_at`)
- `credit_ledger_by_source`: on (`source_id`, `kind`)
- `credit_ledger_grants_by_expiry`: on (`expires_at`), where `kind = 'grant'`
- `credit_ledger_one_close`: unique on (`grant_id`), where `kind IN ('expire', 'clawback')`
- `credit_ledger_one_grant`: unique on (`person_id`, `source_kind`, `source_id`), where `kind = 'grant'`
- `credit_ledger_one_use`: unique on (`source_id`, `kind`), where `kind IN ('redeem', 'restore')`

Triggers: `credit_ledger_no_delete`, `credit_ledger_no_update`, `flow_events_credit`.

## crm_contact_updates

A client's contact change still owed to their CRM lead, which the sweeper sends again until the lead has it (ADR 0203).

Made by `0174_crm_held_off_and_owed_updates.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `person_id` | TEXT | no |  | primary key; → `people.id` |  |
| `owed_at` | TEXT | no |  |  | the instant the oldest change the lead does not have was made |
| `changed_at` | TEXT | no |  |  | the instant of the latest change, which a sent update must cover |
| `invite_attached` | INTEGER | no | `0` |  | 1 once ops attached an invite |
| `attempts` | INTEGER | no | `0` |  | tries that did not reach the lead |
| `tried_at` | TEXT | yes |  |  | the instant of the last of them; empty since the latest change |

Indexes:

- `crm_contact_updates_due`: on (`null`)

## cron_jobs

Each job of the cron, and how many runs in a row it has failed (ADR 0067).

Made by `0038_alerts.sql`; changed by `0165_cron_job_leases.sql`, `0352_a_jobs_place.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `job` | TEXT | no |  | primary key |  |
| `failed_runs` | INTEGER | no | `0` |  |  |
| `last_failed_at` | TEXT | yes |  |  |  |
| `last_error` | TEXT | yes |  |  | The error's message, scrubbed of numbers and e-mail addresses. |
| `lease_until` | TEXT | yes |  |  |  |
| `last_success_at` | TEXT | yes |  |  |  |
| `first_seen_at` | TEXT | yes |  |  |  |
| `reached` | TEXT | yes |  |  |  |

Indexes:

- `cron_jobs_failing`: on (`job`), where `failed_runs > 0`

## cron_runs

One row: when the cron's latest run started and its last finished run ended, so a run cut short is told by the next.

Made by `0068_cron_runs.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | INTEGER | no |  | primary key |  |
| `started_at` | TEXT | no |  |  |  |
| `completed_at` | TEXT | yes |  |  | When the last run to finish did so, which a run in progress leaves in place; empty until one has. |
| `failed_jobs` | INTEGER | yes |  |  | How many of that run's jobs failed. |
| `cut_short_at` | TEXT | yes |  |  | When a run last found the one before it cut short; emptied once runs have finished for an hour after. |

## current_patches

The hair patch a person wears that we did not supply, a row each time it is recorded, the last standing: its brand, its type, the month it was fitted and the month it is due to be replaced, which Growth's call comes two weeks before, when another place last serviced it, where it was recorded, and that they asked not to be called (ADR 0407, ADR 0425).

Made by `0282_current_patch.sql`; changed by `0288_other_current_patch.sql`, `0293_patch_brand.sql`, `0296_patch_answers.sql`, `0317_flow_places.sql`, `0328_flow_starts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key | A row each time it is recorded: what Care's call about it is closed by. |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `kind` | TEXT | no |  |  | 'none' for someone who wears none; 'other' for a type that is none of our range's. |
| `fitted_month` | TEXT | yes |  |  | The month it was fitted, "2026-09"; null where they do not know. |
| `ends_month` | TEXT | yes |  |  | The month it ends, "2027-03": worked out from its type, or as staff set it; null where nobody can say. |
| `calls_stopped_at` | TEXT | yes |  |  | They asked not to be called about it, which every row after it keeps. |
| `appointment_id` | TEXT | yes |  | → `appointments.id` | The visit a technician recorded it at; null where Care did. |
| `recorded_at` | TEXT | no |  |  |  |
| `replaced_at` | TEXT | yes |  |  | When another took its place; null for the one they wear now. |
| `brand` | TEXT | yes |  |  | Whose hair patch a person wears and when another place last serviced it (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md), beside its type and months. Null where nobody has said, or it is not known. |
| `last_service_date` | TEXT | yes |  |  | India's day. |
| `recorded_from` | TEXT | yes |  |  | Where it was recorded, and the member of staff who did in the console; null on rows from before they were kept. |
| `recorded_by` | TEXT | yes |  |  |  |
| `answered_at` | TEXT | yes |  |  | When the client answered the questions about it before a visit, so they are asked once, whatever they left empty (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md). |

Indexes:

- `current_patches_by_time`: on (`recorded_at`)
- `current_patches_ending`: on (`ends_month`), where `replaced_at IS NULL AND calls_stopped_at IS NULL AND ends_month IS NOT NULL`
- `current_patches_last_service`: on (`last_service_date`), where `replaced_at IS NULL AND last_service_date IS NOT NULL`
- `current_patches_now`: unique on (`person_id`), where `replaced_at IS NULL`
- `current_patches_person`: on (`person_id`)

Triggers: `flow_events_own_patch`, `flow_events_own_patch_changed`.

## custom_orders

Each hair system made for one client to their exact spec: the spec, supplier and price, its payment link and payment, and the order it was bought on (ADR 0174).

Made by `0147_custom_orders.sql`; changed by `0149_custom_refunds.sql`, `0160_custom_order_money.sql`, `0299_custom_order_free_and_by_hand.sql`, `0310_custom_order_invoiced_fit.sql`, `0317_flow_places.sql`, `0328_flow_starts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `number` | INTEGER | no |  |  |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `product` | TEXT | no |  |  | The spec, from the client's hair profile when raised. |
| `base_width_in` | REAL | no |  |  |  |
| `base_length_in` | REAL | no |  |  |  |
| `colour` | TEXT | no |  |  |  |
| `grey_percent` | INTEGER | no |  |  |  |
| `density_percent` | INTEGER | no |  |  |  |
| `wave` | TEXT | yes |  |  |  |
| `note` | TEXT | yes |  |  |  |
| `supplier_id` | TEXT | no |  | → `suppliers.id` |  |
| `supplier_price` | INTEGER | no |  |  | One piece's price from the supplier, in its currency's smallest unit; and what the client pays, in paise. |
| `promised_on` | TEXT | yes |  |  |  |
| `state` | TEXT | no |  |  |  |
| `razorpay_link_id` | TEXT | yes |  |  |  |
| `short_url` | TEXT | yes |  |  |  |
| `link_sent_at` | TEXT | yes |  |  |  |
| `razorpay_payment_id` | TEXT | yes |  |  |  |
| `paid_at` | TEXT | yes |  |  |  |
| `consumable_code` | TEXT | yes |  | → `consumables.code` | The stock code made to its spec, and the purchase order drafted for it, once paid. |
| `po_id` | TEXT | yes |  | → `purchase_orders.id` |  |
| `raised_by` | TEXT | no |  |  |  |
| `raised_at` | TEXT | no |  |  |  |
| `updated_at` | TEXT | no |  |  |  |
| `refund_reason` | TEXT | yes |  |  | A custom order refunded in full (docs/decisions/0176-custom-order-refunds.md): before its purchase order went out, once its supplier was late past the grace ops set, or once its piece failed its check. Never once the client changes their mind after the order has gone. |
| `razorpay_refund_id` | TEXT | yes |  |  |  |
| `refunded_at` | TEXT | yes |  |  |  |
| `refund_asked_at` | TEXT | yes |  |  |  |
| `payment_checked_at` | TEXT | yes |  |  |  |
| `amount` | INTEGER | no | `0` |  | Migration number: 0299 contract: docs/decisions/0427-free-and-hand-recorded-custom-orders.md custom_orders.amount may be 0, swapped in place as 0265 did, since po_lines reference custom_orders; a `manual:` payment or refund sits in the Razorpay ID columns already. backfill: under 100 custom orders on either database, one write each. |
| `invoiced_fit_id` | TEXT | yes |  | → `appointments.id` | Migration number: 0310 The fit whose Books invoice carries a custom order as its own line (docs/decisions/0428-where-books-stands-and-why.md), which the order's payment is then set against. Null until that invoice is sent. |

Indexes:

- `custom_orders_awaiting_payment`: on (`link_sent_at`), where `state = 'awaiting_payment' AND razorpay_link_id IS NOT NULL`
- `custom_orders_by_person`: on (`person_id`)
- `custom_orders_open`: on (`number`), where `state <> 'cancelled'`
- `custom_orders_refunded`: on (`refunded_at`), where `refunded_at IS NOT NULL`
- A `UNIQUE` constraint: unique on (`number`)
- A `UNIQUE` constraint: unique on (`razorpay_link_id`)

Triggers: `flow_events_patch_ordered`.

## deletion_requests

A client's request to be erased, waiting for ops, and what ops decided (ADR 0042, ADR 0078).

Made by `0008_profile.sql`; changed by `0023_dpdp.sql`, `0279_two_records_one_client.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `created_at` | TEXT | no |  |  |  |
| `state` | TEXT | no |  |  |  |
| `decided_at` | TEXT | yes |  |  |  |
| `decided_by` | TEXT | yes |  |  |  |
| `reason` | TEXT | yes |  |  |  |
| `alerted_at` | TEXT | yes |  |  |  |

Indexes:

- `deletion_requests_by_person`: on (`person_id`)
- `deletion_requests_by_state`: on (`state`, `created_at`)

## demand_events

The calendar of uplifts ops keep, each an event in a city or every city, which lifts the forecast's baseline (ADR 0179).

Made by `0151_forecast.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `name` | TEXT | no |  |  |  |
| `city` | TEXT | yes |  |  | NULL for every city. |
| `starts_on` | TEXT | no |  |  |  |
| `ends_on` | TEXT | no |  |  |  |
| `uplift_percent` | INTEGER | no |  |  |  |
| `created_by` | TEXT | no |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `deleted_at` | TEXT | yes |  |  |  |

Indexes:

- `demand_events_by_end`: on (`ends_on`), where `deleted_at IS NULL`

## deployment_identity

Which environment's database this is, so a Worker refuses to serve on another's (ADR 0003).

Made by `0001_deployment_identity.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | INTEGER | no |  | primary key |  |
| `database_name` | TEXT | no |  |  |  |
| `marked_at` | TEXT | no | `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')` |  |  |

Triggers: `deployment_identity_no_delete`, `deployment_identity_no_update`.

## discount_code_uses

Each time a discount code was entered on a booking, its hold or its visit: by whom, and what it took off before GST once the price was known. Never deleted: one taken off is marked removed (ADR 0108).

Made by `0063_discount_codes.sql`; changed by `0250_fit_approvals.sql`, `0279_two_records_one_client.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `code_id` | TEXT | no |  | → `discount_codes.id` |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `hold_id` | TEXT | yes |  | → `slot_holds.id` | The booking: the hold, for a code entered as the client books; the visit, for one entered after. |
| `appointment_id` | TEXT | yes |  | → `appointments.id` |  |
| `amount_off` | INTEGER | yes |  |  | Paise taken off before GST; NULL until the price is known, as a one visit's is only once its product is chosen. |
| `given_by` | TEXT | no |  |  |  |
| `given_by_id` | TEXT | no |  |  | The client's or the technician's ID, or the Access identity of ops. |
| `created_at` | TEXT | no |  |  |  |
| `removed_at` | TEXT | yes |  |  | Taken off the booking before it was invoiced; NULL while it stands. |
| `removed_by` | TEXT | yes |  |  |  |
| `removed_by_id` | TEXT | yes |  |  |  |

Indexes:

- `discount_code_uses_by_code`: on (`code_id`, `person_id`)
- `discount_code_uses_by_hold`: on (`hold_id`), where `hold_id IS NOT NULL`
- `discount_code_uses_by_person`: on (`person_id`)
- `discount_code_uses_by_visit`: on (`appointment_id`), where `appointment_id IS NOT NULL`
- `discount_code_uses_one_per_hold`: unique on (`hold_id`), where `hold_id IS NOT NULL AND removed_at IS NULL`
- `discount_code_uses_one_per_visit`: unique on (`appointment_id`), where `appointment_id IS NOT NULL AND removed_at IS NULL`

Triggers: `discount_code_uses_kept`, `discount_code_uses_written_once`, `fit_approvals_code_entered`, `fit_approvals_code_removed`.

## discount_codes

The discount codes ops make: a percentage with an optional cap or an amount, the kinds of visit each covers, its last day and limits, and whether it is switched off (ADR 0108).

Made by `0063_discount_codes.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `code` | TEXT | no |  |  | In capitals, of the letters and digits none reads as another (src/policy/discount-codes.ts); matched whatever case it is entered in. |
| `kind` | TEXT | no |  |  | percent: value is whole per cent, 1 to 100; amount: value is paise taken off before GST. |
| `value` | INTEGER | no |  |  |  |
| `cap` | INTEGER | yes |  |  | The most a percent code takes off, in paise before GST; NULL for no cap, and always NULL for an amount. |
| `covers_first_fit` | INTEGER | no |  |  | The kinds of visit it takes money off, 1 for each: a one visit is a first fit. |
| `covers_service` | INTEGER | no |  |  |  |
| `covers_replacement` | INTEGER | no |  |  |  |
| `expires_on` | TEXT | yes |  |  | The last day in India it may be entered; NULL for no end. |
| `max_uses` | INTEGER | yes |  |  | How many bookings it may be on; NULL for no limit. |
| `once_per_client` | INTEGER | no |  |  |  |
| `batch_id` | TEXT | yes |  |  | The codes generated with it in one press, as a batch of single-use codes is; NULL for a code made alone. |
| `created_by` | TEXT | no |  |  | The Access identity that made it. |
| `created_at` | TEXT | no |  |  |  |
| `switched_off_by` | TEXT | yes |  |  | Switched off: no booking takes it from then on, and its uses stay as they are. NULL while it is on. |
| `switched_off_at` | TEXT | yes |  |  |  |

Indexes:

- `discount_codes_by_batch`: on (`batch_id`), where `batch_id IS NOT NULL`
- A `UNIQUE` constraint: unique on (`code`)

## dispatch_moves

Every move ops make on the dispatch board: from where to where, by whom, why, what FSM said, and whether the client was told (ADR 0069).

Made by `0026_field_operations.sql`; changed by `0040_dispatch_claims.sql`, `0060_flat_task_reads.sql`, `0090_board_version.sql`, `0094_dispatch_move_blackout_reason.sql`, `0104_fsm_columns_expand.sql`, `0172_retention_reaches_every_table.sql`, `0173_fsm_columns_read_the_new.sql`, `0328_flow_starts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `appointment_id` | TEXT | no |  | → `appointments.id` |  |
| `was_technician_id` | TEXT | yes |  | → `technicians.id` | A reassignment changes the technician, a reschedule the time; a move may do both. |
| `now_technician_id` | TEXT | yes |  | → `technicians.id` |  |
| `was_start` | TEXT | yes |  |  |  |
| `now_start` | TEXT | yes |  |  |  |
| `reason` | TEXT | no |  |  |  |
| `actor` | TEXT | no |  |  | The Access identity of the ops user who moved it (ADR 0031). |
| `fsm_write_state` | TEXT | no | `'pending'` |  |  |
| `fsm_error` | TEXT | yes |  |  | No personal data: FSM's status and message only. |
| `message_id` | TEXT | yes |  | → `outbound_messages.id` |  |
| `created_at` | TEXT | no |  |  |  |
| `updated_at` | TEXT | no |  |  |  |
| `told_at` | TEXT | yes |  |  | A client who has not agreed to WhatsApp is told of a move by phone. Ops record that they called, which closes the task (src/policy/tasks.ts). |
| `told_by` | TEXT | yes |  |  |  |
| `blackout_reason` | TEXT | yes |  |  |  |
| `write_state` | TEXT | yes |  |  |  |

Indexes:

- `dispatch_moves_by_appointment`: on (`appointment_id`, `created_at`)
- `dispatch_moves_by_message`: on (`message_id`), where `message_id IS NOT NULL`
- `dispatch_moves_by_time`: on (`created_at`)
- `dispatch_moves_not_told`: on (`now_start`), where `write_state = 'written' AND told_at IS NULL`
- `dispatch_moves_one_at_a_time`: unique on (`appointment_id`), where `fsm_write_state = 'pending'`
- `dispatch_moves_one_waiting`: unique on (`appointment_id`), where `write_state = 'pending'`
- `dispatch_moves_untold`: on (`now_start`), where `fsm_write_state = 'written' AND told_at IS NULL`

Triggers: `dispatch_moves_board_added`, `dispatch_moves_board_changed`.

## drive_factors

Each city's drive times learned from its technicians' drives, a row a weekday or the weekend and hour: the middle drive's time as a per cent of its estimate and how many drives stand behind it, written afresh each night (ADR 0294).

Made by `0231_drive_factors.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `city` | TEXT | no |  | primary key |  |
| `day_kind` | TEXT | no |  | primary key |  |
| `hour` | INTEGER | no |  | primary key |  |
| `factor_pct` | INTEGER | no |  |  |  |
| `drives` | INTEGER | no |  |  |  |
| `learned_at` | TEXT | no |  |  |  |

## dropped_orders

The Checkout orders let go before they were paid, and a payment made on one since, given back once (ADR 0100).

Made by `0351_dropped_orders.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `order_id` | TEXT | no |  | primary key | Razorpay's own ID for it, which no client can write. |
| `hold_id` | TEXT | no |  | → `slot_holds.id` |  |
| `dropped_at` | TEXT | no |  |  |  |
| `payment_id` | TEXT | yes |  | → `payments.id` | The payment made on it since, and when it was owed back; NULL while there is none. |
| `owed_at` | TEXT | yes |  |  |  |
| `settled_at` | TEXT | yes |  |  | When it was sent, or left to Finance; NULL while it is still to be asked for. |

Indexes:

- `dropped_orders_by_hold`: on (`hold_id`)
- `dropped_orders_by_payment`: on (`payment_id`), where `payment_id IS NOT NULL`
- `dropped_orders_owed`: on (`owed_at`), where `owed_at IS NOT NULL AND settled_at IS NULL`

## erasure_follow_ups

Each erasure Care still finish by hand in the CRM, which the Tasks board lists until they close it (ADR 0066).

Made by `0222_erasure_follow_ups.sql`; changed by `0321_calls.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `person_id` | TEXT | no |  | primary key; → `people.id` | The person erased, whose own row keeps only their ID and the day. |
| `erased_at` | TEXT | no |  |  | When they were erased, which the task waits from. |
| `calls` | TEXT | no | `'[]'` |  | The calls an erased person had, for Care to have the provider delete its copy of each: a JSON list, one a try, of the provider's name and its ID for the call, or our own reference where it gave none that is kept. |

## events

What happened, for analysis, with no personal data in its payload.

Made by `0002_lead_path.sql`; changed by `0037_cron_indexes.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `created_at` | TEXT | no |  |  |  |
| `name` | TEXT | no |  |  |  |
| `subject_id` | TEXT | yes |  |  |  |
| `payload_json` | TEXT | yes |  |  |  |

Indexes:

- `events_by_name`: on (`name`, `created_at`)
- `events_utilisation_by_day`: on (`subject_id`), where `name = 'dispatch_utilisation'`

## failure_reasons

Why a hair system failed, as ops set them, one they took off kept as retired; none means the committed list (ADR 0273).

Made by `0219_failure_reasons.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `code` | TEXT | no |  | primary key |  |
| `label` | TEXT | no |  |  |  |
| `position` | INTEGER | no |  |  |  |
| `retired_at` | TEXT | yes |  |  |  |
| `set_by` | TEXT | no |  |  |  |
| `set_at` | TEXT | no |  |  |  |

## first_fit_requests

A first fit asked for on the site's form with the consultation; a person's latest stands (ADR 0086). The form no longer asks for one (ADR 0105), and only the data export, erasure and an old consultation request's line still read it.

Made by `0047_first_fit_requests.sql`; changed by `0056_task_owners.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `preferred_window` | TEXT | yes |  |  | The window the fit is wanted in, where one was given. A first fit takes two slots, which do not fit in the evening's (docs/decisions/0035-window-slot-map.md). |
| `created_at` | TEXT | no |  |  |  |
| `fitted_since` | INTEGER | no | `0` |  | Whether the client has had a first fit, service or replacement done since their last consultation, or with none: read from last_visits, which keeps both (migration 0053). A first fit asked for can be a task only while they have not, so the board reads only those requests, however many clients have been fitted since they asked. |

Indexes:

- `first_fit_requests_by_person`: unique on (`person_id`)
- `first_fit_requests_unfitted`: on (`person_id`), where `fitted_since = 0`

Triggers: `first_fit_requests_fitted_asked`.

## fit_approvals

A one visit's hair system the technician chose, for the client to approve and pay for in their app before the fit starts: one row a visit, asked, asked for another, paid, free by a code, or withdrawn, with Checkout's order and the payment that paid it (ADR 0358).

Made by `0250_fit_approvals.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `appointment_id` | TEXT | no |  | primary key; → `appointments.id` |  |
| `tier` | TEXT | no |  |  | The first fit's service the technician chose, by its tier. |
| `state` | TEXT | no |  |  | asked: waiting for the client; not_this_one: the client asked for another; paid: paid in the app; free: a code left nothing to pay; withdrawn: the client decided against the fit, or it was not fitted that day, before paying. |
| `asks` | INTEGER | no |  |  | Each ask a new one: the first, and one for each hair system chosen again. |
| `ask_event_id` | TEXT | yes |  |  | The technician's phone event that asked last, so the same event sent again lands once. |
| `technician_id` | TEXT | yes |  |  |  |
| `asked_at` | TEXT | no |  |  |  |
| `answered_at` | TEXT | yes |  |  |  |
| `razorpay_order_id` | TEXT | yes |  |  | Checkout's order for the price as it stood when the client tapped pay, and that price in paise; both NULL until then, and again once the price changes, so the next pay makes an order for the new one. |
| `order_amount` | INTEGER | yes |  |  |  |
| `order_amount_ex_gst` | INTEGER | yes |  |  |  |
| `order_gst_percent` | INTEGER | yes |  |  |  |
| `order_use_id` | TEXT | yes |  |  | The discount code's use the order was priced under; NULL for none. A payment pays the approval only while the visit still has that code, and no other. |
| `razorpay_payment_id` | TEXT | yes |  |  |  |
| `paid_at` | TEXT | yes |  |  |  |
| `unpaid_alerted_at` | TEXT | yes |  |  | When ops were told the client had not paid a quarter of an hour after the ask; NULL until then. |
| `caught_up_at` | TEXT | yes |  |  | When the cron last asked Razorpay of the order, where its webhook may not have come; NULL until then. |
| `updated_at` | TEXT | no |  |  |  |

Indexes:

- `fit_approvals_open`: on (`state`, `asked_at`)
- A `UNIQUE` constraint: unique on (`razorpay_order_id`)

Triggers: `client_app_alerts_fit_approval_asked`, `client_app_alerts_fit_approval_asked_again`.

## fit_sign_offs

The client's sign-off of a fit, one row a visit: asked, flagged with their words, signed in their app, or declined with the technician's why, which opens a Tasks row (ADR 0254).

Made by `0210_fit_sign_offs.sql`; changed by `0211_client_app_alerts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `appointment_id` | TEXT | no |  | primary key; → `appointments.id` |  |
| `state` | TEXT | no |  |  | asked: waiting for the client; signed: they are happy with the fit; flagged: something isn't right, which the technician puts right and asks again; declined: the technician closed without it, with why. |
| `checks` | TEXT | yes |  |  | The client's three checks as they last answered them, a JSON object of booleans: hairline, blend, secure. |
| `flag_text` | TEXT | yes |  |  | What the client last said isn't right, in their words, kept once they sign. |
| `declined_reason` | TEXT | yes |  |  | Why the technician closed without it. |
| `asked_at` | TEXT | no |  |  |  |
| `asks` | INTEGER | no | `1` |  | How many times it has been asked: again after each flag. |
| `signed_at` | TEXT | yes |  |  |  |
| `ask_event_id` | TEXT | yes |  |  | The technician's phone's event the latest ask came with, so one sent again is answered as it was. |
| `guarantee_days` | INTEGER | yes |  |  | The fit guarantee's days in force when it was signed or declined, which a first fit's guarantee runs for, whatever ops set since (docs/decisions/0256-fit-guarantee-setting.md). |
| `technician_id` | TEXT | yes |  | → `technicians.id` |  |
| `updated_at` | TEXT | no |  |  |  |

Indexes:

- `fit_sign_offs_declined`: on (`updated_at`), where `state = 'declined'`

Triggers: `client_app_alerts_sign_off_asked`, `client_app_alerts_sign_off_asked_again`.

## flow_events

What changed about a person that may move them in a flow, kept until their runs are looked at (ADR 0440).

Made by `0317_flow_places.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `event` | TEXT | no |  |  | What changed, by the name the code tells it by; for reading, as the facts themselves are asked. |
| `at` | TEXT | no |  |  |  |
| `looked_at` | TEXT | yes |  |  | When their runs were first looked at for it: it goes a minute after, once a pass under way by then has written. |

Indexes:

- `flow_events_by_person`: on (`person_id`)

## flow_messages

Each message ops wrote themselves for a flow: its name, what kind it is, and what it was copied from; its words are in message_wordings.

Made by `0326_own_messages.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key | 'own_' and a random end, which no template of the code's begins with. |
| `name` | TEXT | no |  |  |  |
| `kind` | TEXT | no |  |  | What ops say it is, which its consent follows from (src/policy/own-messages.ts). |
| `about_visit` | INTEGER | no |  |  | Whether the flow it is for is about a visit, so its words may say the visit's day. |
| `copied_from` | TEXT | yes |  |  | The code's message it was copied from, whose details its words say and which it goes as; NULL for one of ops' own. |
| `revision` | TEXT | no |  |  | New at each change, so a change made over an older one is refused. |
| `made_by` | TEXT | no |  |  |  |
| `made_at` | TEXT | no |  |  |  |
| `changed_by` | TEXT | yes |  |  |  |
| `changed_at` | TEXT | yes |  |  |  |

## flow_runs

Each person's way through a flow: what started it and what it is about, the instant its waits count from, the step it stands at and the one it left, and how it ended (ADR 0439, ADR 0440).

Made by `0316_flow_runs.sql`; changed by `0317_flow_places.sql`, `0320_flow_engines.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `flow_id` | TEXT | no |  | → `flow_versions.flow_id` |  |
| `version` | INTEGER | no |  | → `flow_versions.version` | The version it was started on, which it keeps to its end. |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `subject_kind` | TEXT | no |  |  | What the event is about, such as a visit: its table's name for it, and its ID. |
| `subject_id` | TEXT | no |  |  |  |
| `event` | TEXT | no |  |  | What started it. |
| `counted_from` | TEXT | no |  |  | What makes this start another one about the same subject, such as the time a visit was moved to. |
| `moment_at` | TEXT | no |  |  | The instant its waits count from. |
| `step` | TEXT | yes |  |  | The wait it stands at; NULL before the first pass that walks it. |
| `started_at` | TEXT | no |  |  |  |
| `ended_at` | TEXT | yes |  |  | Both NULL while it is open. Superseded: its visit moved, or the days it was started for changed. |
| `outcome` | TEXT | yes |  |  |  |
| `step_since` | TEXT | yes |  |  | Since when it stands at its step, and the step a fall-off took it from, for the way back; NULL in a version that is walked from its start. |
| `step_left` | TEXT | yes |  |  |  |
| `walked_version` | INTEGER | yes |  |  | The version it is on, where the release before cannot read that one: `version` is then the newest it can, by which it goes on with the run after a rollback. NULL where the two are one. |
| `on_version` | INTEGER | yes |  |  | The version a run is on and its place there, where the release before cannot run that version. version is then the newest it can, and step and step_left are NULL, so it goes on with the run from the first step, past what was done. NULL where the release before runs the same version. |
| `on_step` | TEXT | yes |  |  |  |
| `on_left` | TEXT | yes |  |  |  |

Indexes:

- `flow_runs_by_person`: on (`person_id`)
- `flow_runs_ended`: on (`ended_at`), where `ended_at IS NOT NULL`
- `flow_runs_open`: on (`flow_id`, `moment_at`), where `ended_at IS NULL`
- A `UNIQUE` constraint: unique on (`flow_id`, `subject_id`, `counted_from`)

## flow_steps_done

Each step a run has done or waits on, once: what it came to, what it made, and when the run goes on without a result (ADR 0439).

Made by `0316_flow_runs.sql`; changed by `0328_flow_starts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `run_id` | TEXT | no |  | primary key; → `flow_runs.id` |  |
| `step` | TEXT | no |  | primary key | The step's ID in the run's version. The key is what lets a step be done once. |
| `kind` | TEXT | no |  |  | message, or any kind a later release can run. |
| `state` | TEXT | no |  |  |  |
| `result` | TEXT | yes |  |  | What it came to, once done. |
| `made_id` | TEXT | yes |  |  | What the step made, such as its message. |
| `at` | TEXT | no |  |  |  |
| `due_at` | TEXT | yes |  |  | For a step that waits, when the run goes on without a result. |
| `place_by` | TEXT | yes |  |  | The last moment the call of a step may be placed, such as the evening before the visit it is about; NULL for none. |
| `ahead_of` | TEXT | yes |  |  | The time of the visit that call is ahead of, as it was when the step began; NULL for none. While the visit is at another time the call waits: one moved and moved back keeps its call, and one moved to a later day has it before that day. |

Indexes:

- `flow_steps_waiting`: on (`due_at`), where `state = 'waiting'`

## flow_versions

Each version of a flow: what starts it, whom it is for, when they leave it, and its steps; the newest that came into force is run, and one that has not is the draft (ADR 0436, ADR 0440).

Made by `0314_flows.sql`; changed by `0317_flow_places.sql`, `0320_flow_engines.sql`, `0327_next_service_wait.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `flow_id` | TEXT | no |  | primary key; → `flows.id` |  |
| `version` | INTEGER | no |  | primary key |  |
| `definition` | TEXT | no |  |  | What starts it, whom it is for, when they leave it, and its steps (JSON). |
| `published_at` | TEXT | yes |  |  | NULL for the draft; the newest published is in force. |
| `published_by` | TEXT | yes |  |  | Who published it; NULL for one a release brought. |
| `in_force_at` | TEXT | yes |  |  | When a version came into force; NULL for the draft, and the newest is in force. The release before this one reads published_at alone, so a version it cannot read has none, and it goes on with the version before. |
| `live_at` | TEXT | yes |  |  | When a version came into force, whichever release can run it; NULL for the draft. The release before this one reads in_force_at, so that has a date only for a version it can run. |
| `engine` | INTEGER | no | `1` |  | 1: messages, waits, checks and fall-offs. 2: calls as well. A release passes over a version past what it can do. |

Indexes:

- `flow_versions_by_engine`: on (`engine`, `flow_id`)
- `flow_versions_calling`: on (`flow_id`, `engine`), where `live_at IS NOT NULL AND instr(definition, '"kind":"call"') > 0`
- `flow_versions_one_draft`: unique on (`flow_id`), where `live_at IS NULL`

## flows

Each flow of messages to clients: whether it is on, and what of it is locked (ADR 0436, ADR 0437).

Made by `0314_flows.sql`; changed by `0316_flow_runs.sql`, `0328_flow_starts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `name` | TEXT | no |  |  |  |
| `position` | INTEGER | no |  |  | Its place in the list. |
| `is_on` | INTEGER | no |  |  |  |
| `locked` | INTEGER | no |  |  | 1 where no one may change it. |
| `step_locks` | TEXT | no |  |  | The steps no edit may change, by ID (JSON): "all" of one, or its "place". |
| `begins_at` | TEXT | yes |  |  | When the engine took the flow over. Only what is recorded from then on starts it; empty, nothing does. |
| `made_at` | TEXT | yes |  |  | When ops made the flow; NULL for one a release brought, whose starts its own code reads. |
| `takes_until` | TEXT | yes |  |  | When it was switched off with those in it left to finish: who started it before then is in it too, though the job that enters them comes later. NULL while it is on, and where those in it were stopped. |
| `had_by` | TEXT | yes |  |  | When other flows had which starts while this one was off, as JSON: whoever they took then is theirs, though this one is on again. NULL for none. |

Indexes:

- `flows_made`: on (`begins_at`), where `made_at IS NOT NULL`

## forecast_accuracy

How right each forecast run was: its first period's expected use and high case of each stock code in each city beside what the kits used (ADR 0183).

Made by `0153_forecast_accuracy.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `run_id` | TEXT | no |  | primary key |  |
| `consumable_code` | TEXT | no |  | primary key |  |
| `city` | TEXT | no |  | primary key | '' where the use behind it names no city. |
| `period_start` | TEXT | no |  |  |  |
| `period_days` | INTEGER | no |  |  |  |
| `expected` | REAL | no |  |  |  |
| `high` | REAL | no |  |  |  |
| `actual` | REAL | no |  |  |  |
| `measured_at` | TEXT | no |  |  |  |

Indexes:

- `forecast_accuracy_by_city`: on (`city`, `period_start`)

## forecast_lines

Each forecast run's expected use of each stock code in each city and period, with what each of its four layers gave (ADR 0179).

Made by `0151_forecast.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `run_id` | TEXT | no |  | primary key; → `forecast_runs.id` |  |
| `consumable_code` | TEXT | no |  | primary key |  |
| `city` | TEXT | no |  | primary key | '' where the visits behind it name no city. |
| `period` | INTEGER | no |  | primary key |  |
| `booked` | REAL | no |  |  |  |
| `due` | REAL | no |  |  |  |
| `pipeline` | REAL | no |  |  |  |
| `baseline` | REAL | no |  |  |  |
| `expected` | REAL | no |  |  |  |
| `high` | REAL | no |  |  |  |

## forecast_runs

Each demand forecast run, once a planning period: its period, horizon and the rates it learned (ADR 0179).

Made by `0151_forecast.sql`; changed by `0153_forecast_accuracy.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `run_on` | TEXT | no |  |  | India's date the run's first period starts on. |
| `period_days` | INTEGER | no |  |  |  |
| `horizon_periods` | INTEGER | no |  |  |  |
| `due_rate` | REAL | no |  |  | The rates it learned: the share of clients due who book, and of consultations that become a first fit. |
| `fit_rate` | REAL | no |  |  |  |
| `ran_at` | TEXT | no |  |  |  |
| `measured_at` | TEXT | yes |  |  | When a run was measured, so one whose period used nothing it expected is measured once all the same. |

Indexes:

- `forecast_runs_by_day`: on (`run_on`)
- `forecast_runs_unmeasured`: on (`run_on`), where `measured_at IS NULL`

## fsm_items

FSM's catalogue, to read each appointment's visit type from its service item and to compare FSM's prices with the price book (ADR 0032, ADR 0073).

Made by `0011_fsm_mirror.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `fsm_id` | TEXT | no |  | primary key |  |
| `name` | TEXT | no |  |  |  |
| `type` | TEXT | no |  |  |  |
| `updated_at` | TEXT | no |  |  |  |

## grievances

A client's grievance, and the answer ops recorded (ADR 0049, ADR 0078).

Made by `0023_dpdp.sql`; changed by `0037_cron_indexes.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `text` | TEXT | no |  |  | The client's own words; blanked if they are erased. |
| `state` | TEXT | no |  |  |  |
| `response` | TEXT | yes |  |  |  |
| `resolved_by` | TEXT | yes |  |  |  |
| `resolved_at` | TEXT | yes |  |  |  |
| `created_at` | TEXT | no |  |  |  |

Indexes:

- `grievances_by_person`: on (`person_id`)
- `grievances_by_state`: on (`state`, `created_at`)

## gst_registrations

A state's own GST registration, supplying the visits in it, and its Books branch (ADR 0198).

Made by `0167_cities_as_data.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `state_code` | TEXT | no |  | primary key |  |
| `gstin` | TEXT | no |  |  |  |
| `books_branch_id` | TEXT | yes |  |  | The Books branch its invoices are raised under; null for an organisation with no branches. |
| `added_by` | TEXT | no |  |  |  |
| `added_at` | TEXT | no |  |  |  |

Indexes:

- A `UNIQUE` constraint: unique on (`gstin`)

## hair_profiles

Every version of a client's hair profile, the fit spec and the history: the technician's at a visit, once for each of the phone's events, ops' corrections, and the client's own answers before a visit (ADR 0385). Never changed, only blanked (ADR 0106).

Made by `0064_hair_profiles.sql`; changed by `0202_consultation_rules_and_inches.sql`, `0270_a_profile_from_the_client.sql`, `0279_two_records_one_client.sql`, `0317_flow_places.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `appointment_id` | TEXT | yes |  | → `appointments.id` |  |
| `event_id` | TEXT | yes |  |  |  |
| `technician_id` | TEXT | yes |  | → `technicians.id` | Who recorded it: a technician at a visit, or a member of staff; the client's own answers name neither. |
| `staff` | TEXT | yes |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `norwood_stage` | TEXT | yes |  |  | The fit spec. |
| `head_circumference_cm` | REAL | yes |  |  |  |
| `front_to_nape_cm` | REAL | yes |  |  |  |
| `ear_to_ear_cm` | REAL | yes |  |  |  |
| `temple_to_temple_cm` | REAL | yes |  |  |  |
| `base_width_in` | REAL | yes |  |  |  |
| `base_length_in` | REAL | yes |  |  |  |
| `colour` | TEXT | yes |  |  |  |
| `grey_percent` | INTEGER | yes |  |  |  |
| `density_percent` | INTEGER | yes |  |  |  |
| `wave` | TEXT | yes |  |  |  |
| `hairline` | TEXT | yes |  |  |  |
| `product` | TEXT | yes |  |  |  |
| `attachment` | TEXT | yes |  |  |  |
| `remedies` | TEXT | yes |  |  | A JSON array of codes. |
| `transplant_year` | INTEGER | yes |  |  |  |
| `skin_and_allergies` | TEXT | yes |  |  |  |
| `head_circumference_in` | REAL | yes |  |  |  |
| `front_to_nape_in` | REAL | yes |  |  |  |
| `ear_to_ear_in` | REAL | yes |  |  |  |
| `temple_to_temple_in` | REAL | yes |  |  |  |

Indexes:

- `hair_profiles_by_event`: unique on (`appointment_id`, `event_id`)
- `hair_profiles_by_person`: on (`person_id`, `created_at`)

Triggers: `flow_events_hair_answered`, `flow_events_hair_changed`, `hair_profiles_inches_blanked`, `hair_profiles_no_delete`, `hair_profiles_only_blanked`.

## hair_systems

Each hair system kept in stock: its product, base size, colour, grey and density, matched exactly to a client's profile; its stock code is a row of `consumables`, counted in pieces (ADR 0156).

Made by `0134_hair_systems.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `code` | TEXT | no |  | primary key; → `consumables.code` |  |
| `product` | TEXT | no |  |  | The tier of the first-fit service it is sold as, as the hair profile names a product. |
| `base_width_in` | REAL | no |  |  | In inches, to one decimal, as the hair profile records the base. |
| `base_length_in` | REAL | no |  |  |  |
| `colour` | TEXT | no |  |  | The suppliers' colour code, #1B written 1B (src/policy/hair-profile.ts). |
| `grey_percent` | INTEGER | no |  |  |  |
| `density_percent` | INTEGER | no |  |  |  |

Indexes:

- A `UNIQUE` constraint: unique on (`product`, `base_width_in`, `base_length_in`, `colour`, `grey_percent`, `density_percent`)

## handoff_notes

The note a technician leaves at a visit's close for whoever takes the client's next job, one a visit, shown as Handoff on that job (ADR 0242).

Made by `0203_client_alerts_and_handoffs.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `appointment_id` | TEXT | no |  | primary key; → `appointments.id` |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `technician_id` | TEXT | no |  | → `technicians.id` |  |
| `body` | TEXT | no |  |  |  |
| `written_at` | TEXT | no |  |  |  |

Indexes:

- `handoff_notes_person`: on (`person_id`, `written_at`)

## hr_claims

Payroll's sends and postings in flight, each claimed by the run doing it (docs/hr).

Made by `0245_hr_payroll.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `claim` | TEXT | no |  | primary key | What is claimed, e.g. "send:2026-12" or "post:HR-PRUN-2026-00012". |
| `held_until` | TEXT | no |  |  | When the claim lapses, if the run holding it never lets it go. |

## hr_leave_links

Each Frappe HR leave application a leave in the console is, and which side it began on (docs/hr).

Made by `0244_hr_sync.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `application` | TEXT | no |  | primary key | Frappe's name for the application, e.g. HR-LAP-2026-00012. |
| `leave_kind` | TEXT | no |  |  |  |
| `leave_id` | TEXT | no |  |  | technician_leave.id or care_leave.id, as leave_kind says. |
| `part` | TEXT | no |  |  |  |
| `from_frappe` | INTEGER | no |  |  | 1 for leave entered in Frappe and recorded here; 0 for leave recorded here and sent there. |
| `linked_at` | TEXT | no |  |  |  |
| `cancel_queued_at` | TEXT | yes |  |  | When the leave was deleted in the console, so its application waits to be cancelled in Frappe; NULL otherwise. |
| `cancel_error` | TEXT | yes |  |  | Why Frappe last refused that cancel, in Frappe's words; NULL until it does. |

Indexes:

- `hr_leave_links_by_leave`: on (`leave_kind`, `leave_id`)
- `hr_leave_links_cancelling`: on (`leave_kind`, `leave_id`), where `cancel_queued_at IS NOT NULL`

## hr_payroll_postings

Each Payroll Entry posted to Zoho Books, and its payout (docs/hr).

Made by `0245_hr_payroll.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `payroll_entry` | TEXT | no |  | primary key | Frappe's Payroll Entry. |
| `month` | TEXT | no |  |  | India's month it pays, YYYY-MM. |
| `journal_id` | TEXT | no |  |  | Books' journal of the payroll, and when it was posted. |
| `posted_at` | TEXT | no |  |  |  |
| `payout_journal_id` | TEXT | yes |  |  | Books' journal of the salaries paid out, and India's date they were; NULL until then. |
| `paid_date` | TEXT | yes |  |  |  |

Indexes:

- `hr_payroll_postings_by_month`: on (`month`)

## hr_payroll_sends

Each month's visit and holiday pay sent to Frappe HR's payroll, and what was held back (docs/hr).

Made by `0245_hr_payroll.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `month` | TEXT | no |  | primary key | India's month the pay is for, YYYY-MM. |
| `sent_at` | TEXT | no |  |  | When it last went to Frappe. |
| `sent_by` | TEXT | no |  |  | The Access identity of whoever sent it, or "cron" for the send on the 1st. |
| `lines_sent` | INTEGER | no |  |  | How many lines Frappe took new or changed. |
| `without_rate` | TEXT | no |  |  | The technicians with visits at no rate in force, a JSON array of names: those visits' pay was held back. |
| `not_in_frappe` | TEXT | no |  |  | The technicians with pay and no Frappe employee, a JSON array of names: their pay was held back. |
| `refused` | INTEGER | no | `0` |  | How many people's lines Frappe refused, sent again with the next send. |

## hr_reimbursements

Each Zoho Expense report paid with salary: the month it went in, and when it was marked paid (docs/hr).

Made by `0245_hr_payroll.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `report_id` | TEXT | no |  | primary key | Zoho Expense's ID for the report. |
| `report_number` | TEXT | no |  |  | Its number, e.g. ER-00012, as the person and Finance know it. |
| `employee_id` | TEXT | no |  |  | The Frappe employee it is owed to. |
| `month` | TEXT | no |  |  | India's month whose payroll it went in, YYYY-MM. |
| `amount_paise` | INTEGER | no |  |  | What was owed, in paise. |
| `sent_at` | TEXT | no |  |  | When it was sent to payroll. |
| `reimbursed_at` | TEXT | yes |  |  | When Zoho Expense was told it was paid; NULL until the month's salaries are. |

Indexes:

- `hr_reimbursements_by_month`: on (`month`)

## hr_sync_marks

How far the hourly Frappe HR pass has read each kind of change it applies (docs/hr).

Made by `0244_hr_sync.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `kind` | TEXT | no |  | primary key |  |
| `seen_until` | TEXT | no |  |  | The latest `modified` Frappe gave a document the pass applied, in Frappe's own form and its site's clock. |

## idempotency

The stored answer to each `Idempotency-Key`, so a request sent again gets its first answer (ADR 0011).

Made by `0002_lead_path.sql`; changed by `0037_cron_indexes.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `key` | TEXT | no |  | primary key |  |
| `route` | TEXT | no |  | primary key |  |
| `request_hash` | TEXT | no |  |  |  |
| `response_json` | TEXT | yes |  |  |  |
| `created_at` | TEXT | no |  |  |  |

Indexes:

- `idempotency_by_created`: on (`created_at`)

## instagram_reads

When our Instagram account was linked, before which no message is taken, and when its chats were last read (ADR 0414).

Made by `0285_instagram.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `account_id` | TEXT | no |  | primary key | Our own account, by Instagram's ID. |
| `linked_at` | TEXT | no |  |  | Messages sent before this are never taken: only what is new from the day our account was linked. |
| `read_at` | TEXT | no |  |  | When its chats were last read whole, everything that came in them filed: the next read goes back to it. |

## job_events

The technician app's writes, each once by the ID the phone gave it, and whether it has reached FSM (ADR 0038, ADR 0065).

Made by `0026_field_operations.sql`; changed by `0090_board_version.sql`, `0101_job_event_phone_time.sql`, `0104_fsm_columns_expand.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `appointment_id` | TEXT | no |  | → `appointments.id` |  |
| `event_id` | TEXT | no |  |  | The device's own ID for the event: what the replay is made idempotent on. |
| `technician_id` | TEXT | no |  | → `technicians.id` |  |
| `device_id` | TEXT | yes |  | → `technician_devices.id` |  |
| `kind` | TEXT | no |  |  | The in-job steps, in the order they are taken (src/policy/in-job-steps.ts). |
| `body` | TEXT | no |  |  | The event's own fields, as JSON, as the device sent them. |
| `occurred_at` | TEXT | no |  |  | The phone's clock, kept as evidence; ours, which orders the queue. |
| `received_at` | TEXT | no |  |  |  |
| `fsm_write_state` | TEXT | no | `'pending'` |  | FSM is written first, and the mirror only after FSM accepts (ADR 0032). |
| `fsm_error` | TEXT | yes |  |  | No personal data: FSM's status and message only. |
| `superseded` | INTEGER | no | `0` |  | Set when FSM had changed underneath, say ops reassigned the job while the phone was offline. The technician is shown what changed; the write is refused. |
| `updated_at` | TEXT | no |  |  |  |
| `claimed_at` | TEXT | yes |  |  |  |
| `write_state` | TEXT | yes |  |  |  |

Indexes:

- `job_events_by_appointment_kind`: on (`appointment_id`, `kind`)
- `job_events_unwritten`: on (`fsm_write_state`, `received_at`)
- A `UNIQUE` constraint: unique on (`appointment_id`, `event_id`)

## kit_deliveries

Each sending to a technician: their kit, once, when they join, and items after; its items are stock_transfers rows (ADR 0378).

Made by `0266_tools_and_kits.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key | Made by the console, so a send tried again is sent once. |
| `technician_id` | TEXT | no |  | → `technicians.id` |  |
| `kind` | TEXT | no |  |  |  |
| `template_id` | TEXT | yes |  |  | The template a kit was filled from, and its name then: it can be renamed or deleted after. |
| `template_name` | TEXT | yes |  |  |  |
| `from_place` | TEXT | no |  | → `stock_places.id` |  |
| `sent_by` | TEXT | no |  |  |  |
| `sent_at` | TEXT | no |  |  |  |
| `token` | TEXT | no |  |  | The sending request's own token, which the rows written with it test for. |

Indexes:

- `kit_deliveries_by_technician`: on (`technician_id`, `sent_at`)

## kit_requests

A technician's request of ops for items, with why, open until ops send or decline it or they take it back (ADR 0249, ADR 0378).

Made by `0208_kit_and_reschedule_requests.sql`; changed by `0266_tools_and_kits.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `technician_id` | TEXT | no |  | → `technicians.id` |  |
| `items` | TEXT | no |  |  | What the kit was short of when asked: [{ "code", "quantity" }], by the job sheet's counts. |
| `requested_at` | TEXT | no |  |  |  |
| `settled_at` | TEXT | yes |  |  |  |
| `reason` | TEXT | yes |  |  | Why the technician asked, in their words too, and what came of it: NULL while open, and for one closed before. |
| `note` | TEXT | yes |  |  |  |
| `outcome` | TEXT | yes |  |  |  |
| `declined_reason` | TEXT | yes |  |  |  |

Indexes:

- `kit_requests_open`: unique on (`technician_id`), where `settled_at IS NULL`
- `kit_requests_used_extra`: on (`requested_at`), where `reason = 'used_extra'`

## kit_template_lines

Each tool and consumable a kit template holds, in SKUs (ADR 0378).

Made by `0266_tools_and_kits.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `template_id` | TEXT | no |  | primary key; → `kit_templates.id` |  |
| `consumable_code` | TEXT | no |  | primary key; → `consumables.code` |  |
| `quantity` | INTEGER | no |  |  | In SKUs. |

Indexes:

- `kit_template_lines_by_item`: on (`consumable_code`)

## kit_templates

What fills a technician's kit in one go, by name, such as one for each clipper (ADR 0378).

Made by `0266_tools_and_kits.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `name` | TEXT | no |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `updated_at` | TEXT | no |  |  |  |

Indexes:

- `kit_templates_name`: unique on (`name`)

## last_visits

Each client's last first fit, service or replacement done, and last consultation done, kept from the view `last_visits_now` by each write that changes their visits (src/domain/visits/visit-upkeep.ts); the Tasks board's At-risk client and First fit to book read it (ADR 0086), the second along `last_visits_unfitted`, the clients not fitted since their consultation.

Made by `0053_balances_and_last_visits.sql`; changed by `0056_task_owners.sql`, `0095_last_visits_unfitted.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `person_id` | TEXT | no |  | primary key |  |
| `visit_id` | TEXT | yes |  |  |  |
| `visit_start` | TEXT | yes |  |  |  |
| `consulted_start` | TEXT | yes |  |  |  |

Indexes:

- `last_visits_by_visit_start`: on (`visit_start`)
- `last_visits_unfitted`: on (`consulted_start`), where `visit_start IS NULL OR visit_start < consulted_start`

Triggers: `last_visits_fitted_added`, `last_visits_fitted_changed`.

## late_yeses

The time somebody last said yes to on a call and was told WhatsApp will confirm, as our answer could wait no longer: Care's task where nothing came of it (ADR 0476).

Made by `0342_what_a_call_was_told_late.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `call_id` | TEXT | no |  | primary key | The call, one we placed or one made to us, which is no row of `calls` until it is settled. |
| `what` | TEXT | no |  |  |  |
| `starts_at` | TEXT | no |  |  | The start they said yes to, and when the request came in. |
| `asked_at` | TEXT | no |  |  |  |
| `why` | TEXT | yes |  |  | 'taken' where the time turned out not to be free; NULL while that is not known. |
| `visit_id` | TEXT | yes |  |  | Of a move, the visit and the start it was to leave; both NULL where they could not be read. |
| `was_start` | TEXT | yes |  |  |  |

Indexes:

- `late_yeses_by_time`: on (`asked_at`)

## lead_alert_pushes

No longer written or read: each lead's wait once pushed to Care on shift, until a later release drops it (ADR 0388).

Made by `0241_lead_alerts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `lead` | TEXT | no |  | primary key |  |
| `pushed_at` | TEXT | no |  |  |  |

Indexes:

- `lead_alert_pushes_by_time`: on (`pushed_at`)

## lead_contacts

Each contact with a lead staff logged: how, what came of it, their note, who and when (ADR 0413).

Made by `0284_leads_for_growth.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `way` | TEXT | no |  |  |  |
| `outcome` | TEXT | no |  |  |  |
| `note` | TEXT | yes |  |  | In the member of staff's words; cleared when the client is erased. |
| `logged_by` | TEXT | no |  |  |  |
| `at` | TEXT | no |  |  |  |

Indexes:

- `lead_contacts_by_person`: on (`person_id`, `at`)

## lead_follow_ups

When a lead is contacted next, one row a person: set with a contact, or the day one lost is tried again (ADR 0413).

Made by `0284_leads_for_growth.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `person_id` | TEXT | no |  | primary key; → `people.id` | One a person: the next time they are contacted. |
| `at` | TEXT | no |  |  |  |
| `why` | TEXT | no |  |  | Set with a contact; or the day a lead lost is tried again. |
| `set_by` | TEXT | no |  |  |  |
| `set_at` | TEXT | no |  |  |  |
| `lost_reason` | TEXT | yes |  |  | Of one tried again: why they were lost, by its code, and their own words. |
| `lost_objection` | TEXT | yes |  |  |  |

Indexes:

- `lead_follow_ups_due`: on (`at`)

## lead_owners

Each lead's owner in Growth, given as they reach us and moved by a Growth manager; none while they wait for one (ADR 0413).

Made by `0284_leads_for_growth.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `person_id` | TEXT | no |  | primary key; → `people.id` |  |
| `email` | TEXT | yes |  |  | The member of Growth, by the e-mail the Staff list names them by; null until the cron gives them one. |
| `since` | TEXT | no |  |  |  |
| `assigned_by` | TEXT | no |  |  | "system" when given as they left their details; else the member of staff who moved them. |

Indexes:

- `lead_owners_by_email`: on (`email`), where `email IS NOT NULL`
- `lead_owners_to_give`: on (`since`), where `email IS NULL`

## leads

Each booking, waitlist sign-up and try-on claim as the CRM receives it, and whether it has reached the CRM and FSM (ADR 0011, ADR 0012).

Made by `0002_lead_path.sql`; changed by `0015_fsm_leads.sql`, `0031_optional_loss_extent.sql`, `0037_cron_indexes.sql`, `0038_alerts.sql`, `0039_money_path.sql`, `0120_whatsapp_leads.sql`, `0127_found_us.sql`, `0227_attribution.sql`, `0273_cohorts_before_a_booking.sql`, `0284_leads_for_growth.sql`, `0285_instagram.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `created_at` | TEXT | no |  |  |  |
| `city` | TEXT | yes |  | → `cities.name` |  |
| `first_choice_window` | TEXT | yes |  |  |  |
| `proposed_visit_date` | TEXT | yes |  |  |  |
| `utm_source` | TEXT | yes |  |  |  |
| `utm_medium` | TEXT | yes |  |  |  |
| `utm_campaign` | TEXT | yes |  |  |  |
| `utm_content` | TEXT | yes |  |  |  |
| `gclid` | TEXT | yes |  |  |  |
| `fbclid` | TEXT | yes |  |  |  |
| `referrer` | TEXT | yes |  |  |  |
| `landing_path` | TEXT | yes |  |  |  |
| `sync_state` | TEXT | no | `'pending'` |  |  |
| `sync_attempts` | INTEGER | no | `0` |  |  |
| `last_sync_error` | TEXT | yes |  |  |  |
| `synced_at` | TEXT | yes |  |  |  |
| `request_id` | TEXT | no |  |  |  |
| `fsm_request_id` | TEXT | yes |  |  |  |
| `loss_extent` | TEXT | yes |  |  |  |
| `fsm_queued_at` | TEXT | yes |  |  | When a booked lead was put on the fsm-sync queue. Empty on a lead whose queueing failed, which the sweeper then queues (src/scheduled/sweeper.ts). |
| `fsm_request_tried_at` | TEXT | yes |  |  | Set before a lead's Request is first asked of FSM, as for a work order above. |
| `found_us` | TEXT | yes |  |  | How the client told Care they found us, for a lead Care saved from a chat (docs/decisions/0148-the-channel-rule.md): one of the channel codes in src/policy/channels.ts. NULL for a lead from the site, whose tags tell. |
| `touch_id` | TEXT | yes |  | → `touches.id` | The touch a lead was made by; empty on a lead from before, which the cron gives one (src/domain/attribution/backfill.ts). |
| `number_proved_at` | TEXT | yes |  |  | When a WhatsApp code proved the number it was left with. |
| `pincode` | TEXT | yes |  |  | The pincode they last gave with it, when, and whether we took new clients there then. |
| `pincode_at` | TEXT | yes |  |  |  |
| `pincode_served` | INTEGER | yes |  |  |  |
| `source` | TEXT | yes |  |  |  |

Indexes:

- `leads_by_created`: on (`created_at`)
- `leads_by_fsm_request`: on (`fsm_request_id`), where `fsm_request_id IS NOT NULL`
- `leads_by_person`: on (`person_id`)
- `leads_by_sync_state`: on (`sync_state`, `created_at`)
- `leads_by_touch`: on (`touch_id`), where `touch_id IS NOT NULL`
- `leads_fsm_unqueued`: on (`created_at`), where `fsm_queued_at IS NULL AND fsm_request_id IS NULL AND source = 'form' AND first_choice_window IS NOT NULL`
- `leads_without_touch`: on (`created_at`), where `touch_id IS NULL`

Triggers: `leads_get_an_owner`.

## leave_requests

A technician's ask for leave from their phone, which Operations approve or decline on Tasks; an approval records the leave and names it.

Made by `0195_leave_requests.sql`; changed by `0244_hr_sync.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `technician_id` | TEXT | no |  | → `technicians.id` |  |
| `from_date` | TEXT | no |  |  | Inclusive, both of them, as technician_leave's. |
| `to_date` | TEXT | no |  |  |  |
| `note` | TEXT | yes |  |  | Why, in the technician's words; never a medical detail asked for. |
| `requested_at` | TEXT | no |  |  |  |
| `decision` | TEXT | yes |  |  |  |
| `decided_by` | TEXT | yes |  |  | The Access identity of whoever decided, and when. |
| `decided_at` | TEXT | yes |  |  |  |
| `leave_id` | TEXT | yes |  | → `technician_leave.id` | The leave an approval recorded. |
| `leave_type` | TEXT | yes |  |  | The kind a technician asked for; NULL for an ask from before types. |

Indexes:

- `leave_requests_by_technician`: on (`technician_id`, `requested_at`)
- `leave_requests_open`: on (`requested_at`), where `decision IS NULL`

## library_files

Each file uploaded to the call library, kept in the LIBRARY bucket under its ID, and when its original was deleted (ADR 0454).

Made by `0333_call_library.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `name` | TEXT | no |  |  |  |
| `kind` | TEXT | no |  |  |  |
| `bytes` | INTEGER | no |  |  |  |
| `uploaded_by` | TEXT | no |  |  |  |
| `uploaded_at` | TEXT | no |  |  |  |
| `taken_at` | TEXT | yes |  |  | NULL until an item takes it; one no item takes is deleted within a day or so. |
| `unused_since` | TEXT | yes |  |  | Since when no version in use has it, its item retired or its text replaced; NULL while one does. |
| `deleted_at` | TEXT | yes |  |  | When its original was deleted, a year after it was last in use. |

Indexes:

- `library_files_untaken`: on (`uploaded_at`), where `taken_at IS NULL`
- `library_files_unused`: on (`unused_since`), where `unused_since IS NOT NULL AND deleted_at IS NULL`

## library_items

Each item of the call library: its name, its role, who last checked it and whether it is retired; one is our own, made by itself (ADR 0454).

Made by `0333_call_library.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `name` | TEXT | no |  |  |  |
| `name_key` | TEXT | no |  |  | The name as two are compared: those that read alike have one (src/policy/word-checks.ts). |
| `role` | TEXT | no |  |  |  |
| `revision` | TEXT | no |  |  | New at each change, so a change made over an older one is refused. |
| `added_by` | TEXT | yes |  |  | NULL for our own, which nobody added and nobody changes. |
| `added_at` | TEXT | no |  |  |  |
| `checked_by` | TEXT | yes |  |  | Who last said its text is right; NULL for our own, looked at by itself. |
| `checked_at` | TEXT | no |  |  |  |
| `retired_by` | TEXT | yes |  |  | NULL while a kind of call may use it. |
| `retired_at` | TEXT | yes |  |  |  |

Indexes:

- `library_items_by_name`: unique on (`name_key`)

## library_versions

Each version of a library item: its text, the file it was read from, and whether it is the one in use (ADR 0454).

Made by `0333_call_library.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `item_id` | TEXT | no |  | → `library_items.id` |  |
| `version` | INTEGER | no |  |  |  |
| `role` | TEXT | no |  |  | The item's role while this was in use. One replaced as a price file stays one, whatever its item is given after. |
| `text` | TEXT | no |  |  |  |
| `text_hash` | TEXT | no |  |  | Of its words, however they are spaced: the same file added twice is found by it. |
| `file_id` | TEXT | yes |  | → `library_files.id` | NULL for our own item, which has no file. |
| `set_by` | TEXT | yes |  |  | NULL for our own item. |
| `set_at` | TEXT | no |  |  |  |
| `replaced_at` | TEXT | yes |  |  | NULL for the one in use. |

Indexes:

- `library_versions_by_file`: on (`file_id`), where `file_id IS NOT NULL`
- `library_versions_by_text`: unique on (`text_hash`), where `replaced_at IS NULL`
- `library_versions_in_use`: unique on (`item_id`), where `replaced_at IS NULL`
- A `UNIQUE` constraint: unique on (`item_id`, `version`)

## lost_reasons

Why a client is not going ahead with a fit after their consultation, as ops set them, one they took off kept as retired; none means the committed list (ADR 0149).

Made by `0128_lost_reasons.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `code` | TEXT | no |  | primary key |  |
| `label` | TEXT | no |  |  |  |
| `position` | INTEGER | no |  |  |  |
| `retired_at` | TEXT | yes |  |  |  |
| `set_by` | TEXT | no |  |  |  |
| `set_at` | TEXT | no |  |  |  |

## made_to_order_asks

A client's ask for a hair system made to order, kept as the app tells them their size is, one a client, visit and package while open, a Tasks row until ops close it, having ordered it (ADR 0253).

Made by `0215_made_to_order_asks.sql`; changed by `0317_flow_places.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `kind` | TEXT | no |  |  | The visit it was asked at, and the package whose hair system is made to order. |
| `tier` | TEXT | no |  |  |  |
| `requested_at` | TEXT | no |  |  |  |
| `settled_at` | TEXT | yes |  |  |  |

Indexes:

- `made_to_order_asks_by_person`: on (`person_id`)
- `made_to_order_asks_open`: unique on (`person_id`, `kind`, `tier`), where `settled_at IS NULL`

Triggers: `flow_events_patch_ask_changed`, `flow_events_patch_asked`.

## maintenance

One row while D1 is being restored: the cron and the queue consumers stand still until it is deleted (runbook, "Restoring D1").

Made by `0071_maintenance.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | INTEGER | no |  | primary key |  |
| `reason` | TEXT | no |  |  |  |
| `started_at` | TEXT | no | `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')` |  |  |

## message_template_texts

Each version's text in English and in Hindi, as WhatsApp has it: its variables, its buttons, and whether WhatsApp has approved it (ADR 0435).

Made by `0313_message_templates.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `name` | TEXT | no |  | primary key; → `message_template_versions.name` |  |
| `language` | TEXT | no |  | primary key |  |
| `body` | TEXT | no |  |  | As WhatsApp has it, its variables numbered from 1. |
| `takes` | TEXT | no |  |  | For each variable in turn, the message's param it takes (JSON). |
| `buttons` | TEXT | no |  |  | Its buttons in order (JSON). |
| `status` | TEXT | no |  |  | 'approved' goes, 'awaiting' waits for WhatsApp; any other is a fault, and the code's text goes. |

## message_template_versions

Each version of each WhatsApp template but the login code's: the message it is a version of, how WhatsApp files it, and whether a picture goes above it (ADR 0435).

Made by `0313_message_templates.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `name` | TEXT | no |  | primary key | What WhatsApp knows it by. |
| `message` | TEXT | no |  |  | The message it is a version of, as the code asks for it: the name of its first version. |
| `version` | INTEGER | no |  |  |  |
| `category` | TEXT | no |  |  | How WhatsApp files it, the same in both languages. |
| `image_header` | INTEGER | no |  |  | 1 where a picture goes above the text. |

Indexes:

- A `UNIQUE` constraint: unique on (`message`, `version`)

## message_wording_texts

Those words in English and in Hindi: who gave them, and where WhatsApp stands on them (ADR 0442).

Made by `0324_message_wordings.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `wording_id` | TEXT | no |  | primary key; → `message_wordings.id` |  |
| `language` | TEXT | no |  | primary key |  |
| `body` | TEXT | no |  |  | As WhatsApp takes it, its variables numbered from 1. |
| `takes` | TEXT | no |  |  | For each variable in turn, the message's param it takes (JSON). |
| `buttons` | TEXT | no |  |  | Its buttons in order (JSON). |
| `set_by` | TEXT | yes |  |  | Who gave these words, and when; NULL where they are the words before, carried over. |
| `set_at` | TEXT | yes |  |  |  |
| `status` | TEXT | no |  |  | 'draft'; 'approved' by us, to be sent; 'asked', sent with no answer yet; 'with_whatsapp'; 'passed'; 'refused'; 'promotional', filed as promotional where we asked for utility. Clients get them once both languages have passed. |
| `reason` | TEXT | yes |  |  | Why WhatsApp refused them, as it says; NULL where it gave no reason that reads as one. |
| `asked_at` | TEXT | yes |  |  |  |
| `read_at` | TEXT | yes |  |  | When WhatsApp's answer kept here was asked for: one asked for before it changes nothing. |
| `missing_at` | TEXT | yes |  |  | Since when they are missing from WhatsApp's list, having been in it; NULL again once they are listed. |

## message_wordings

Each set of new words ops give a WhatsApp message: its number, its name at WhatsApp, and who approved it and when (ADR 0442).

Made by `0324_message_wordings.sql`; changed by `0326_own_messages.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `message` | TEXT | no |  |  | The message they are words of, as message_template_versions.message. |
| `version` | INTEGER | no |  |  |  |
| `name` | TEXT | yes |  |  | What WhatsApp knows them by: NULL until we approve them, and kept before they are sent. |
| `category` | TEXT | no |  |  | How we ask WhatsApp to file them, the same in both languages. |
| `image_header` | INTEGER | no |  |  |  |
| `revision` | TEXT | no |  |  | New at each edit, so an edit or an approval of words since changed is refused. |
| `approved_by` | TEXT | yes |  |  |  |
| `approved_at` | TEXT | yes |  |  |  |
| `went_out_at` | TEXT | yes |  |  | When both languages had passed, so clients first got them; kept where WhatsApp has since taken one back. |
| `let_go_at` | TEXT | yes |  |  | When ops went back to the words going out, so these are no longer new ones; the row and its number are kept. |
| `created_at` | TEXT | no |  |  |  |
| `sent_as` | TEXT | yes |  |  | The template WhatsApp passed these words as, where they were copied with it; NULL where that is their own name. |

Indexes:

- A `UNIQUE` constraint: unique on (`name`)
- A `UNIQUE` constraint: unique on (`message`, `version`)

## move_proposals

A move to another day ops asked a client to confirm: where the visit would go, until when, and whether it was accepted, taken back or made moot (ADR 0115).

Made by `0105_move_proposals.sql`; changed by `0189_proposal_starts_at.sql`, `0328_flow_starts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `appointment_id` | TEXT | no |  | → `appointments.id` |  |
| `technician_id` | TEXT | no |  | → `technicians.id` | Where the visit would go. |
| `date` | TEXT | no |  |  |  |
| `window_label` | TEXT | no |  |  |  |
| `reason` | TEXT | no |  |  |  |
| `proposed_by` | TEXT | no |  |  | The Access identity that asked, which the move names once accepted. |
| `expected_technician_id` | TEXT | yes |  |  | The visit as the board showed it when ops asked: a move since makes the proposal moot. |
| `expected_start` | TEXT | no |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `expires_at` | TEXT | no |  |  | The last moment it may be accepted: two days on, or the visit's own start if that is sooner. |
| `answered_at` | TEXT | yes |  |  |  |
| `answer` | TEXT | yes |  |  |  |
| `move_id` | TEXT | yes |  | → `dispatch_moves.id` |  |
| `message_id` | TEXT | yes |  |  |  |
| `starts_at` | TEXT | yes |  |  | The start a move proposal puts the visit at (docs/decisions/0210-booking-by-start-time.md), which the client's acceptance moves it to, in place of the window's earliest start with room. Only a new column; the code deployed neither reads nor writes it. |

Indexes:

- `move_proposals_by_time`: on (`created_at`)
- `move_proposals_open`: unique on (`appointment_id`), where `answered_at IS NULL`

## no_show_cases

The evidence a no-show is ruled on, the ruling, and what a charge cost the client (ADR 0065, ADR 0072, ADR 0096).

Made by `0026_field_operations.sql`; changed by `0042_no_show_reasons.sql`, `0044_hand_offs_and_messages.sql`, `0054_policies_in_the_console.sql`, `0059_no_show_charges_and_disputes.sql`, `0065_dispute_window.sql`, `0172_retention_reaches_every_table.sql`, `0194_no_show_evidence.sql`, `0328_flow_starts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `checkin_id` | TEXT | no |  | → `checkins.id` | The check-in the wait ran from; one case per check-in. |
| `appointment_id` | TEXT | no |  | → `appointments.id` |  |
| `wait_started_at` | TEXT | no |  |  |  |
| `wait_ends_at` | TEXT | no |  |  | When "Close as no-show" becomes possible, and when the technician used it. |
| `closed_at` | TEXT | yes |  |  |  |
| `message_id` | TEXT | yes |  | → `outbound_messages.id` | The third fact: the WhatsApp ops read the receipt of, and what the BSP reported. |
| `message_delivered_at` | TEXT | yes |  |  |  |
| `decision` | TEXT | no | `'undecided'` |  | Charged under the 24-hour policy (src/policy/moving-a-visit.ts), or waived. |
| `decided_by` | TEXT | yes |  |  | The Access identity of the ops user who ruled (ADR 0031). |
| `decided_at` | TEXT | yes |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `decision_reason` | TEXT | yes |  |  |  |
| `waiver_payment` | TEXT | yes |  |  | What a waiver gave back, kept on the ruling: whether the visit's payment was refunded or kept, and its credit returned or spent. Ops set what a waiver gives in the console now, so the client's message and the money follow what was ruled, whatever is set after. Null for a charge, and for a waiver ruled before, which gave both back (WAIVER_GIVES_BACK, src/policy/no-show.ts). |
| `waiver_credit` | TEXT | yes |  |  |  |
| `charge` | TEXT | yes |  |  | What a charged no-show cost the client, as the booking was sold under it (ADR 0088): the charge, what it kept of the visit's payment, and what it gave back, in paise. NULL on a waiver, and on a case charged before this, which kept whatever the visit took and recorded no amount. |
| `kept_amount` | INTEGER | yes |  |  |  |
| `refund_amount` | INTEGER | yes |  |  |  |
| `ruling_id` | TEXT | yes |  |  | The ID of the request that ruled, written with the ruling. What goes in the ruling's batch beside it (its audit entry, the client's message, a credit given back) is written only where the case carries that ID, so a ruling that loses a race to another member of staff's writes nothing. NULL while undecided, and on a case ruled before. |
| `dispute_until` | TEXT | yes |  |  |  |
| `door_note` | TEXT | yes |  |  |  |
| `door_photo_key` | TEXT | yes |  |  |  |

Indexes:

- `no_show_cases_by_appointment`: on (`appointment_id`, `created_at`)
- `no_show_cases_by_decision`: on (`decision`, `created_at`)
- `no_show_cases_by_message`: on (`message_id`), where `message_id IS NOT NULL`
- `no_show_cases_by_ruling`: on (`decided_at`), where `decided_at IS NOT NULL`
- `no_show_cases_by_time`: on (`created_at`)
- A `UNIQUE` constraint: unique on (`checkin_id`)

## no_show_disputes

A client's dispute of a no-show's charge, one a charge, and ops' ruling on it, refunded or upheld, with their reason (ADR 0096).

Made by `0059_no_show_charges_and_disputes.sql`; changed by `0328_flow_starts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `case_id` | TEXT | no |  | → `no_show_cases.id` |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `reason` | TEXT | yes |  |  | The client's own words; NULL once they are erased. |
| `created_at` | TEXT | no |  |  |  |
| `ruling` | TEXT | yes |  |  |  |
| `ruled_by` | TEXT | yes |  |  |  |
| `ruled_at` | TEXT | yes |  |  |  |
| `ruling_id` | TEXT | yes |  |  | The ID of the request that ruled, which guards what its batch writes beside the ruling, as on no_show_cases. |
| `ruling_reason` | TEXT | yes |  |  | Ops' own words about the client, which reach no message; NULL once the client is erased. |

Indexes:

- `no_show_disputes_by_person`: on (`person_id`)
- `no_show_disputes_by_ruling`: on (`ruled_at`), where `ruled_at IS NOT NULL`
- `no_show_disputes_open`: on (`created_at`), where `ruling IS NULL`
- A `UNIQUE` constraint: unique on (`case_id`)

## no_show_refunds

What a no-show's ruling gives back of the visit's payment, kept as owed with the ruling until it is refunded or left to ops (ADR 0096).

Made by `0161_no_show_refunds_owed.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `appointment_id` | TEXT | no |  | → `appointments.id` |  |
| `why` | TEXT | no |  |  | What gives it back: a waiver, what a charge does not keep, or a dispute refunded. A ruling is made once, so each is owed once a visit. |
| `amount` | INTEGER | no |  |  | In paise, as ruled; what is refunded is at most what is left of the visit's payment then. |
| `created_at` | TEXT | no |  |  |  |
| `asked_at` | TEXT | yes |  |  | When Razorpay was first asked, written before it is, so a second ask is made as one that may have been made. |
| `settled_at` | TEXT | yes |  |  | When it was done with: refunded, or left to ops with an alert, or nothing left to give back. |
| `razorpay_refund_id` | TEXT | yes |  |  |  |

Indexes:

- `no_show_refunds_owed`: on (`created_at`), where `settled_at IS NULL`
- A `UNIQUE` constraint: unique on (`appointment_id`, `why`)

## not_fitted_reasons

Why a hair system could not be fitted today, as ops set them, one they took off kept as retired; none means the committed list (ADR 0270).

Made by `0218_not_fitted_reasons.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `code` | TEXT | no |  | primary key |  |
| `label` | TEXT | no |  |  |  |
| `position` | INTEGER | no |  |  |  |
| `retired_at` | TEXT | yes |  |  |  |
| `set_by` | TEXT | no |  |  |  |
| `set_at` | TEXT | no |  |  |  |

## number_change_requests

A client's change of mobile number: the codes proven on both numbers, and what ops decided (ADR 0042, ADR 0078).

Made by `0008_profile.sql`; changed by `0041_vendor_correctness.sql`, `0102_number_change_session.sql`, `0280_second_number_signed_in_with.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `created_at` | TEXT | no |  |  |  |
| `new_mobile_e164` | TEXT | no |  |  |  |
| `old_verified_at` | TEXT | yes |  |  |  |
| `new_verified_at` | TEXT | yes |  |  |  |
| `state` | TEXT | no |  |  |  |
| `decided_at` | TEXT | yes |  |  |  |
| `decided_by` | TEXT | yes |  |  | The member of staff who decided, by their Access e-mail. |
| `reason` | TEXT | yes |  |  |  |
| `replaced_mobile_e164` | TEXT | yes |  |  | The number a confirmed change replaced, so the referral fraud rule can compare every number a person has held (src/domain/referrals/referral-grants.ts). Null on changes confirmed before this migration, and on any not confirmed. |
| `session_id` | TEXT | yes |  |  |  |
| `was_second` | INTEGER | no | `0` |  | Migration number: 0280 Whether a change of number took a client to a second number of theirs (docs/decisions/0397-merging-two-clients.md), so what they said on it before the change is still read as theirs (the issue log), as it was while it was their second. |

Indexes:

- `number_change_requests_by_number`: on (`new_mobile_e164`, `decided_at`), where `state = 'confirmed'`
- `number_change_requests_by_person`: on (`person_id`, `created_at`)
- `number_change_requests_by_state`: on (`state`, `created_at`)

## number_codes

Each WhatsApp code sent to prove a number typed into the site, with the number and the code only as hashes (ADR 0081, ADR 0104).

Made by `0074_number_codes.sql`; changed by `0273_cohorts_before_a_booking.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `created_at` | TEXT | no |  |  |  |
| `mobile_hash` | TEXT | no |  |  | The number, only as the rate limits key it: HMAC-SHA256 of "mobile:<E.164>" under IP_HASH_SALT. |
| `code_hash` | TEXT | no |  |  | HMAC-SHA256 of the row's ID and its code, under OTP_PEPPER. |
| `attempts` | INTEGER | no | `0` |  |  |
| `expires_at` | TEXT | no |  |  |  |
| `verified_at` | TEXT | yes |  |  |  |
| `voided_at` | TEXT | yes |  |  |  |

Indexes:

- `number_codes_by_expiry`: on (`expires_at`)
- `number_codes_proved`: on (`mobile_hash`, `verified_at`), where `verified_at IS NOT NULL`

## ops_settings

The business inputs ops set in the console, a row each; a row that is not there means the committed default (ADR 0061).

Made by `0033_ops_settings.sql`; changed by `0054_policies_in_the_console.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `name` | TEXT | no |  | primary key | One of OPS_SETTINGS' names. Not a CHECK constraint, so adding an input needs no table rebuild, exactly as audit_log's actions do not. |
| `value` | TEXT | no |  |  | JSON: a number, or an object of numbers keyed by the input's own keys. The register says which, and the bounds, and refuses anything else before it reaches here. |
| `set_by` | TEXT | no |  |  | The Access identity that set it, as every ops action records (ADR 0031). |
| `set_at` | TEXT | no |  |  |  |

Triggers: `ops_settings_snapshot_on_delete`, `ops_settings_snapshot_on_insert`, `ops_settings_snapshot_on_update`.

## ops_settings_snapshot

One row holding every `ops_settings` value, kept by that table's triggers: the one row a request reads (ADR 0088).

Made by `0054_policies_in_the_console.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | INTEGER | no |  | primary key | There is only ever the one row. |
| `inputs` | TEXT | no |  |  | A JSON object: each ops_settings name, with its value as that row holds it. The register decides at read time whether each still stands, exactly as it does for the rows themselves. |

## otp_challenges

Each one-time code sent, as a hash, with its sends and attempts (ADR 0030, ADR 0052).

Made by `0007_login.sql`; changed by `0008_profile.sql`, `0027_pieces_and_zones.sql`, `0037_cron_indexes.sql`, `0079_challenge_number.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `created_at` | TEXT | no |  |  |  |
| `person_id` | TEXT | yes |  | → `people.id` | NULL for a number with no booking. Such a challenge answers exactly as a real one does, but nothing is sent and no code matches it, so the login screen never says whether a number has a booking. |
| `purpose` | TEXT | no |  |  |  |
| `channel` | TEXT | no |  |  | The channel the current code went by. |
| `code_hash` | TEXT | yes |  |  | HMAC-SHA256 of the challenge's ID and its code, under OTP_PEPPER. NULL for a challenge that sends nothing. |
| `last_sent_at` | TEXT | no |  |  |  |
| `sends` | INTEGER | no | `1` |  |  |
| `attempts` | INTEGER | no | `0` |  |  |
| `expires_at` | TEXT | no |  |  |  |
| `verified_at` | TEXT | yes |  |  |  |
| `voided_at` | TEXT | yes |  |  |  |
| `number_change_id` | TEXT | yes |  | → `number_change_requests.id` | Which number change a code belongs to, for its two challenges. |
| `technician_login` | INTEGER | no | `0` |  | A technician's login code. The challenge is otherwise the client's (migration 0007): same table, same lifetime, same five wrong attempts. Two columns, not one. technician_login says whose login the row belongs to, and each login reads only its own rows; technician_id says which technician, and is NULL for a number FSM does not list, exactly as person_id is NULL for a number with no booking. Without the first column a challenge for an unrecognised number could not be told from a client's, and the answer for a number FSM lists would differ from the answer for one it does not. |
| `technician_id` | TEXT | yes |  | → `technicians.id` |  |
| `mobile_hash` | TEXT | yes |  |  | The number, only as the rate limits key it: HMAC-SHA256 of "mobile:<E.164>" under IP_HASH_SALT. |

Indexes:

- `otp_challenges_by_expiry`: on (`expires_at`)
- `otp_challenges_by_number_change`: on (`number_change_id`), where `number_change_id IS NOT NULL`
- `otp_challenges_by_person`: on (`person_id`, `created_at`)

## outbound_messages

Each WhatsApp message, from queued to sent, delivered and read, with its words and buttons as it went (ADR 0041, ADR 0388).

Made by `0003_tryon.sql`; changed by `0006_outbound_messages_v2.sql`, `0044_hand_offs_and_messages.sql`, `0093_outbound_message_due_at.sql`, `0172_retention_reaches_every_table.sql`, `0211_client_app_alerts.sql`, `0221_refused_messages.sql`, `0233_pay_links.sql`, `0252_whatsapp_only_nudges.sql`, `0260_cohort_sends.sql`, `0271_every_message_in_the_chat.sql`, `0294_own_patch_messages.sql`, `0304_advance_links.sql`, `0313_message_templates.sql`, `0316_flow_runs.sql`, `0326_own_messages.sql`, `0334_call_agents.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `created_at` | TEXT | no |  |  |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `kind` | TEXT | no |  |  |  |
| `subject_kind` | TEXT | no | `'tryon_job'` |  | What the message is about, and its ID in that table. |
| `subject_id` | TEXT | no |  |  | The try-on job whose result this message carries. |
| `state` | TEXT | no |  |  |  |
| `queued_at` | TEXT | yes |  |  |  |
| `sending_at` | TEXT | yes |  |  | Claimed before each send, so two overlapping consumer runs cannot both send it. |
| `provider_message_id` | TEXT | yes |  |  |  |
| `attempts` | INTEGER | no | `0` |  |  |
| `last_error` | TEXT | yes |  |  | No personal data: a provider status and code only. |
| `sent_at` | TEXT | yes |  |  |  |
| `delivered_at` | TEXT | yes |  |  | When WhatsApp reported the message delivered to the phone, and read. The first report wins. |
| `read_at` | TEXT | yes |  |  |  |
| `due_at` | TEXT | yes |  |  |  |
| `text` | TEXT | yes |  |  | The words as they went, never the address a button opens; NULL for one sent before they were kept, and once erased. |
| `buttons` | TEXT | yes |  |  | The words on its buttons, a JSON array; NULL where it had none. |
| `template_version` | TEXT | yes |  |  | NULL where it went as a message with buttons in the chat, or before versions were kept. No foreign key: a message already sent must be marked so even where its template's row is missing, or it would go again. |
| `flow_run_id` | TEXT | yes |  | → `flow_runs.id` | The run and step a message was sent by; NULL for one sent by the write it tells of. |
| `flow_step` | TEXT | yes |  |  |  |
| `late_from` | TEXT | yes |  |  | The mark of a message a call nobody had read held: when the hours for promotions next opened after it last did (src/domain/flows/late-messages.ts); NULL for one no call held. |

Indexes:

- `outbound_messages_by_created`: on (`created_at`)
- `outbound_messages_by_flow_step`: unique on (`flow_run_id`, `flow_step`), where `flow_run_id IS NOT NULL`
- `outbound_messages_by_person`: on (`person_id`, `sent_at`)
- `outbound_messages_by_provider_id`: on (`provider_message_id`)
- `outbound_messages_by_state`: on (`state`, `queued_at`)
- `outbound_messages_by_subject`: on (`subject_id`)
- `outbound_messages_one_arrival`: unique on (`subject_id`), where `kind = 'arrival_notice'`
- `outbound_messages_refused`: on (`created_at`), where `state = 'failed' AND provider_message_id IS NOT NULL`

Triggers: `client_app_alerts_beside_messages`, `client_app_alerts_beside_messages_ready`.

## own_patch_acceptances

That a client accepts we cannot guarantee a patch we did not supply: one row a client, once for every such service, with which wording and when, and the last ask for it from a visit (ADR 0406).

Made by `0281_own_patch_service.sql`; changed by `0295_demos_to_services.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `person_id` | TEXT | no |  | primary key; → `people.id` | Once a client, for every service of a patch we did not supply. |
| `terms_version` | TEXT | yes |  |  | Which wording they accepted (OWN_PATCH_TERMS, src/policy/own-patch.ts); null until they do. |
| `accepted_at` | TEXT | yes |  |  |  |
| `asked_at` | TEXT | yes |  |  | When a technician last asked for it at the visit, how many times, for which visit, and their phone's event, so one sent again is answered as it stands. Null while nobody had to ask. |
| `asks` | INTEGER | no | `0` |  |  |
| `asked_for` | TEXT | yes |  | → `appointments.id` |  |
| `ask_event_id` | TEXT | yes |  |  |  |

Triggers: `client_app_alerts_own_patch_asked`, `client_app_alerts_own_patch_asked_again`.

## packages

Each package a client chooses and stays on: how often its service visit falls due and how many months its hair system is worn; its first fit, service visit and replacement are rows of `services` under its code, which its hair systems name as their product (ADR 0211).

Made by `0190_packages.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `code` | TEXT | no |  | primary key | The code its three services share as their tier, and its hair systems name as their product. Its name, description, order and retirement are its first-fit service's. |
| `service_every_days` | INTEGER | no |  |  | Days from a visit to the service visit after it. |
| `replace_after_months` | INTEGER | no |  |  | Months from a fit to the replacement of the hair system fitted. |
| `updated_by` | TEXT | no |  |  |  |
| `updated_at` | TEXT | no |  |  |  |

## partial_reasons

The reasons a job may be left partly done, as ops set them, one they took off kept as retired; none means the committed list (ADR 0087).

Made by `0049_consumables_and_stock.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `code` | TEXT | no |  | primary key |  |
| `label` | TEXT | no |  |  |  |
| `position` | INTEGER | no |  |  |  |
| `retired_at` | TEXT | yes |  |  |  |
| `set_by` | TEXT | no |  |  |  |
| `set_at` | TEXT | no |  |  |  |

## partner_payouts

Each month's payment to a partner, as Finance made it from the payout tool, with its reference (ADR 0124).

Made by `0110_partner_payouts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `channel_id` | TEXT | no |  | → `referral_channels.id` |  |
| `month` | TEXT | no |  |  | The month paid for, "YYYY-MM", in India. |
| `amount` | INTEGER | no |  |  | Paise, as paid: what the month came to, or less where tax was deducted. |
| `paid_on` | TEXT | no |  |  |  |
| `reference` | TEXT | no |  |  | The payout tool's reference for the transfer: a UTR, or a payout's ID. |
| `recorded_by` | TEXT | no |  |  |  |
| `recorded_at` | TEXT | no |  |  |  |

Indexes:

- A `UNIQUE` constraint: unique on (`channel_id`, `month`)

## pay_grades

The seniority grades Finance names for technicians' pay per visit (ADR 0122).

Made by `0108_technician_pay.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `name` | TEXT | no |  |  |  |
| `created_by` | TEXT | no |  |  |  |
| `created_at` | TEXT | no |  |  |  |

Indexes:

- A `UNIQUE` constraint: unique on (`name`)

## pay_links

Each payment link sent on WhatsApp, under the random token maneman.in/pay/<token> sends on to Razorpay by while it is open: the link, its amount, what it pays for and until when (ADR 0300).

Made by `0233_pay_links.sql`; changed by `0304_advance_links.sql`, `0328_flow_starts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `subject_id` | TEXT | no |  |  |  |
| `url` | TEXT | no |  |  |  |
| `amount` | INTEGER | no |  |  |  |
| `what` | TEXT | no |  |  |  |
| `open_until` | TEXT | no |  |  |  |
| `made_at` | TEXT | no |  |  |  |
| `subject_kind` | TEXT | no | `'hold'` |  |  |

Indexes:

- `pay_links_by_person`: on (`person_id`)
- `pay_links_by_subject`: on (`subject_kind`, `subject_id`, `made_at`)
- `pay_links_by_time`: on (`made_at`)

## payment_links

The Razorpay payment link a consultation and fit in one visit is paid by once the client is fitted: one a visit, the product and its price, when Razorpay made and texted it, and the payment that paid it (ADR 0105).

Made by `0061_one_visit.sql`; changed by `0080_payment_link_references.sql`, `0091_razorpay_catch_up.sql`, `0157_payment_link_closes.sql`, `0295_demos_to_services.sql`, `0303_add_on_links.sql`, `0353_links_paid_another_way.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `appointment_id` | TEXT | yes |  | → `appointments.id` | The visit whose own link this is; null on an add-on's link. |
| `add_on` | TEXT | yes |  | → `add_ons.code` | The add-on the technician added at the visit, which this link asks for alone; null for the visit's own link. |
| `add_on_appointment_id` | TEXT | yes |  | → `appointments.id` | The visit the add-on was added at; null on the visit's own link. |
| `tier` | TEXT | no |  |  | The visit's service, by its tier. |
| `amount` | INTEGER | no |  |  | In paise: the price with GST, and its parts, as the price book gave them. |
| `amount_ex_gst` | INTEGER | no |  |  |  |
| `gst_percent` | INTEGER | no |  |  |  |
| `razorpay_link_id` | TEXT | yes |  |  | Razorpay's link and its address, once Razorpay has made it and sent it to the client; NULL until then. |
| `short_url` | TEXT | yes |  |  |  |
| `sent_at` | TEXT | yes |  |  |  |
| `refused_at` | TEXT | yes |  |  | When Razorpay refused to make it, which ops are told of; NULL while it may still be asked for. |
| `razorpay_payment_id` | TEXT | yes |  |  | The payment that paid it, once Razorpay's webhook says so. |
| `paid_at` | TEXT | yes |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `updated_at` | TEXT | no |  |  |  |
| `reference` | TEXT | yes |  |  | The reference its payment will have, "MM-2026-0841"; null on a link written before references. |
| `reference_year` | INTEGER | yes |  |  |  |
| `reference_number` | INTEGER | yes |  |  |  |
| `payment_checked_at` | TEXT | yes |  |  | When the cron last asked Razorpay whether it was paid. |
| `closes_at` | TEXT | yes |  |  | When it stops taking a payment, ops' days after it was sent. |
| `cancelled_at` | TEXT | yes |  |  | When it was closed unpaid, with its visit or its add-on; null on any other. |
| `razorpay_cancelled_at` | TEXT | yes |  |  | When Razorpay said it closed such a link to payment; null while it may still take one. |

Indexes:

- `payment_links_reference`: unique on (`reference`)
- `payment_links_reference_number`: unique on (`reference_year`, `reference_number`)
- `payment_links_unpaid`: on (`created_at`), where `paid_at IS NULL`
- `payment_links_unsent`: on (`created_at`), where `sent_at IS NULL AND refused_at IS NULL`
- `payment_links_unsettled`: on (`payment_checked_at`), where `add_on IS NULL AND paid_at IS NOT NULL AND razorpay_payment_id IS NULL AND razorpay_cancelled_at IS NULL`
- A `UNIQUE` constraint: unique on (`appointment_id`)
- A `UNIQUE` constraint: unique on (`razorpay_link_id`)
- A `UNIQUE` constraint: unique on (`add_on_appointment_id`, `add_on`)

## payments

The mirror of Razorpay's payments, and where each stands in Books (ADR 0044).

Made by `0014_payments.sql`; changed by `0019_books_payments.sql`, `0020_visit_changes.sql`, `0037_cron_indexes.sql`, `0039_money_path.sql`, `0096_payments_to_refund.sql`, `0099_retention.sql`, `0201_trigger_clocks.sql`, `0216_razorpay_settlements.sql`, `0279_two_records_one_client.sql`, `0300_books_refused.sql`, `0304_advance_links.sql`, `0309_books_set_against_nothing.sql`, `0311_books_settled_by_hand.sql`, `0328_flow_starts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `reference` | TEXT | yes |  |  | Ours, for the client and ops: "MM-2026-0841", numbered by year once the payment is captured. |
| `reference_year` | INTEGER | yes |  |  |  |
| `reference_number` | INTEGER | yes |  |  |  |
| `person_id` | TEXT | yes |  | → `people.id` | From the order's notes when we made the order; else the payment's mobile number matched to a person. |
| `appointment_id` | TEXT | yes |  | → `appointments.id` |  |
| `razorpay_order_id` | TEXT | yes |  |  |  |
| `razorpay_payment_id` | TEXT | no |  |  |  |
| `amount` | INTEGER | no |  |  | In paise. |
| `currency` | TEXT | no |  |  |  |
| `method` | TEXT | yes |  |  | upi, card, netbanking, wallet and so on, as Razorpay names them. |
| `vpa_hash` | TEXT | yes |  |  | HMAC of the lower-cased UPI handle under IP_HASH_SALT: compared, never shown. |
| `card_network` | TEXT | yes |  |  |  |
| `status` | TEXT | no |  |  |  |
| `refunded_amount` | INTEGER | no | `0` |  | In paise; refunds that Razorpay has processed. |
| `captured_at` | TEXT | yes |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `updated_at` | TEXT | no |  |  |  |
| `books_payment_id` | TEXT | yes |  |  |  |
| `books_checked_at` | TEXT | yes |  |  |  |
| `books_applied_at` | TEXT | yes |  |  |  |
| `amount_ex_gst` | INTEGER | yes |  |  | What a payment was before GST, and at what rate, as the hold priced it. Null for a payment no hold priced, which the Payments tab splits at GST_PERCENT. |
| `gst_percent` | INTEGER | yes |  |  |  |
| `books_kept_invoice_id` | TEXT | yes |  |  | The invoice Books raised for the charge a payment kept (src/domain/books/books-kept.ts), so a refund reaching into it can name the invoice to free the payment from, and staging's clean-up can find it. |
| `books_customer_id` | TEXT | yes |  |  | The customer in Books a payment was recorded under, which its invoice goes to even once its client is another record. |
| `books_refused` | TEXT | yes |  |  | What Books said when it last refused to record the payment or set it against its invoice; null once it goes through. |
| `kind` | TEXT | no | `'visit'` |  | What a payment paid for: the visit, or a late fee for moving it. |
| `advance_link_id` | TEXT | yes |  | → `advance_links.id` | The advance link an advance paid, so its refund and the fit's balance find it. |
| `books_unapplied_at` | TEXT | yes |  |  | When the sync found no invoice to set the payment against and left it to ops; null for one set against its invoice. |
| `books_settled_at` | TEXT | yes |  |  | When ops marked the payment's task done; null while it waits on them, and again once more of it is refunded. |

Indexes:

- `payments_books_unapplied`: on (`captured_at`), where `books_payment_id IS NOT NULL AND books_applied_at IS NULL`
- `payments_books_unrecorded`: on (`captured_at`), where `books_payment_id IS NULL AND captured_at IS NOT NULL`
- `payments_by_advance_link`: on (`advance_link_id`), where `advance_link_id IS NOT NULL`
- `payments_by_appointment`: on (`appointment_id`)
- `payments_by_order`: on (`razorpay_order_id`)
- `payments_by_person`: on (`person_id`, `created_at`)
- `payments_by_time`: on (`null`)
- `payments_refunded_visits`: on (`appointment_id`), where `status = 'refunded' AND kind = 'visit'`
- `payments_unbooked`: on (`razorpay_order_id`), where `status = 'captured' AND appointment_id IS NULL`
- A `UNIQUE` constraint: unique on (`reference`)
- A `UNIQUE` constraint: unique on (`razorpay_payment_id`)
- A `UNIQUE` constraint: unique on (`reference_year`, `reference_number`)

Triggers: `people_client_by_payment`, `people_client_by_payment_given`.

## people

One row per person, keyed by mobile number. D1 owns the identity; the CRM's and Books' IDs are only references (ADR 0011, ADR 0110).

Made by `0002_lead_path.sql`; changed by `0004_erasure.sql`, `0011_fsm_mirror.sql`, `0023_dpdp.sql`, `0036_erased_files.sql`, `0037_cron_indexes.sql`, `0070_field_record_ours.sql`, `0076_books_without_fsm.sql`, `0077_books_customer_upkeep.sql`, `0099_retention.sql`, `0100_test_record_flag.sql`, `0103_crm_contact_erasure.sql`, `0163_threads_found_their_client.sql`, `0190_packages.sql`, `0237_client_pincode.sql`, `0258_usage_forget.sql`, `0274_leads_from_whatsapp.sql`, `0279_two_records_one_client.sql`, `0284_leads_for_growth.sql`, `0291_birth_year.sql`, `0301_client_service_interval.sql`, `0317_flow_places.sql`, `0328_flow_starts.sql`, `0330_call_asks.sql`, `0338_calls_to_us.sql`, `0345_a_number_noted_wrong.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `created_at` | TEXT | no |  |  |  |
| `mobile_e164` | TEXT | no |  |  |  |
| `name` | TEXT | no |  |  |  |
| `email` | TEXT | yes |  |  |  |
| `zoho_lead_id` | TEXT | yes |  |  |  |
| `contactable` | INTEGER | no | `0` |  | 1 only once a `contact` consent exists: ops may call and message. |
| `erased_at` | TEXT | yes |  |  |  |
| `crm_erased_at` | TEXT | yes |  |  |  |
| `crm_erasure_attempts` | INTEGER | no | `0` |  |  |
| `crm_erasure_error` | TEXT | yes |  |  | A provider status and code only, never the person's details. |
| `fsm_contact_id` | TEXT | yes |  |  | The FSM contact a person is, once the mirror has matched them by mobile number. |
| `fsm_erased_at` | TEXT | yes |  |  |  |
| `fsm_erasure_attempts` | INTEGER | no | `0` |  |  |
| `files_erased_at` | TEXT | yes |  |  |  |
| `books_customer_id` | TEXT | yes |  |  | The person's customer in Zoho Books, once the Books pass has made it. |
| `books_checked_at` | TEXT | yes |  |  | When the Books pass last tried to make the person's customer: one it could not make waits an hour before it is tried again. |
| `books_erased_at` | TEXT | yes |  |  | The Books erasure pass (src/domain/books/books-erasure.ts), with the tries it took, as the CRM's and FSM's erasures keep theirs. |
| `books_erasure_attempts` | INTEGER | no | `0` |  |  |
| `books_details_changed_at` | TEXT | yes |  |  | When the client's number or address last changed, until the Books pass has written it to their customer. |
| `client_since` | TEXT | yes |  |  |  |
| `test_record` | INTEGER | no | `0` |  |  |
| `crm_contact_id` | TEXT | yes |  |  |  |
| `crm_contact_erased_at` | TEXT | yes |  |  |  |
| `crm_contact_erasure_attempts` | INTEGER | no | `0` |  |  |
| `package` | TEXT | yes |  |  | The package a client is on: the one they last booked a first fit or a replacement of, or ops chose. Null for one who has booked neither, whose consultation's recommendation, in their hair profile, stands in. |
| `pincode` | TEXT | yes |  |  | The pincode they told ops on the call; null where none was asked. |
| `name_unproved` | INTEGER | no | `0` |  | 1 while the name is WhatsApp's, or one typed in a form with the number not proved, or none: a name they give with their number proved takes its place. |
| `not_client_at` | TEXT | yes |  |  | When Care marked them "Not a client", and who did; null for everyone else. |
| `not_client_by` | TEXT | yes |  |  |  |
| `merged_into` | TEXT | yes |  | → `people.id` | The client this record was merged into; null for everyone else. A merged record is erased_at from that moment. |
| `said_city` | TEXT | yes |  |  | The city staff set: one of ours, by its name, or "elsewhere" for one that is not. The address we visit wins over it. |
| `birth_year` | INTEGER | yes |  |  | The year they were born, as they told us: the year alone, never the day. Null until someone asks. |
| `service_every_days` | INTEGER | yes |  |  | A client's own days from one service visit to the next (docs/decisions/0429-a-clients-own-service-interval.md), set by ops on their page or by the technician at a service visit's close; null to follow their package. |

Indexes:

- `people_books_erasure_due`: on (`erased_at`), where `erased_at IS NOT NULL AND books_customer_id IS NOT NULL AND books_erased_at IS NULL`
- `people_books_update_due`: on (`books_details_changed_at`), where `books_details_changed_at IS NOT NULL AND books_customer_id IS NOT NULL AND erased_at IS NULL`
- `people_by_books_customer`: unique on (`books_customer_id`), where `books_customer_id IS NOT NULL`
- `people_by_fsm_contact`: unique on (`fsm_contact_id`), where `fsm_contact_id IS NOT NULL`
- `people_crm_contact_erasure_due`: on (`erased_at`), where `crm_contact_id IS NOT NULL AND crm_contact_erased_at IS NULL`
- `people_crm_erasure_due`: on (`erased_at`), where `erased_at IS NOT NULL AND crm_erased_at IS NULL`
- `people_erased`: on (`erased_at`), where `erased_at IS NOT NULL AND merged_into IS NULL`
- `people_files_to_erase`: on (`erased_at`), where `erased_at IS NOT NULL AND files_erased_at IS NULL`
- `people_fsm_erasure_due`: on (`erased_at`), where `erased_at IS NOT NULL AND fsm_contact_id IS NOT NULL AND fsm_erased_at IS NULL`
- `people_merged`: on (`merged_into`), where `merged_into IS NOT NULL`
- `people_never_clients`: on (`created_at`), where `erased_at IS NULL AND client_since IS NULL`
- `people_own_service_days`: on (`service_every_days`), where `service_every_days IS NOT NULL`
- A `UNIQUE` constraint: unique on (`mobile_e164`)

Triggers: `a_number_found_wrong_is_merged`, `a_number_noted_wrong_changes`, `call_asks_left_their_number`, `calls_left_their_number`, `calls_to_us_number_changed`, `conversations_linked_to_new_number`, `conversations_linked_to_new_person`, `flow_events_merged`, `people_made_with_no_second_number`, `people_merged_once`, `people_take_no_second_number`, `usage_keys_forget_when_erased`.

## person_attribution

Each person's first and last touch and their channels, what they told ops of how they heard of us, whether they asked us to stop sharing with Google and Meta (ADR 0288), and, of a lead, whether we may call (ADR 0413, 0416).

Made by `0227_attribution.sql`; changed by `0239_lead_lost.sql`, `0284_leads_for_growth.sql`, `0286_calls_stopped.sql`, `0289_link_tags.sql`, `0317_flow_places.sql`, `0345_a_number_noted_wrong.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `person_id` | TEXT | no |  | primary key; → `people.id` |  |
| `first_touch_id` | TEXT | yes |  | → `touches.id` | Empty, with both channels, for a person no touch names yet, whose answer below is kept all the same. |
| `last_touch_id` | TEXT | yes |  | → `touches.id` |  |
| `attributed_channel` | TEXT | yes |  |  | The client's channel: the first touch's, or a code's that came before booking (src/policy/channels.ts). |
| `last_touch_channel` | TEXT | yes |  |  |  |
| `settled_at` | TEXT | yes |  |  | When the first consultation was booked: the channel no longer moves after it. |
| `heard_from` | TEXT | yes |  |  | What the client told ops (src/policy/heard-from.ts), apart from the channel, and ops' own words for "other". |
| `heard_from_other` | TEXT | yes |  |  |  |
| `heard_from_by` | TEXT | yes |  |  |  |
| `heard_from_at` | TEXT | yes |  |  |  |
| `sharing_stopped_at` | TEXT | yes |  |  | The client asked that nothing more of theirs go to Google or Meta: when, and the member of staff who recorded it. |
| `sharing_stopped_by` | TEXT | yes |  |  |  |
| `updated_at` | TEXT | no |  |  |  |
| `lost_reason` | TEXT | yes |  |  | Why it was lost: one of the job sheet's lost reasons, by its code (docs/decisions/0149-lost-reasons.md). |
| `lost_objection` | TEXT | yes |  |  | The client's objection, in ops' words. |
| `lost_at` | TEXT | yes |  |  | When the lead was first recorded as lost; kept while it stays lost. |
| `lost_try_on` | TEXT | yes |  |  | India's day a lead lost is tried again; null to let them go. |
| `lost_no_contact` | INTEGER | no | `0` |  | 1 where they asked us not to contact them again, as they were lost. It stands, whatever becomes of the loss, until they agree to it again, which makes them contactable. |
| `calls_stopped_at` | TEXT | yes |  |  | contract: docs/decisions/0416-the-try-on-notice-tells-of-a-call.md When a lead stopped our calls themselves, by a STOP on WhatsApp or the stop link in a visit's message: apart from what staff noted (lost_no_contact), as it hides nothing of a visit or an order of theirs. It stands until they agree again, which makes them contactable. |
| `tagged_link_id` | TEXT | yes |  | → `campaign_links.id` | The campaign link ops tagged a person to, over their first touch's and beside it (docs/decisions/0421-one-campaign-link-a-person.md): one a person, as their row is. |
| `tagged_channel` | TEXT | yes |  |  | The channel that link's visitors come by: the client's while they are tagged, over attributed_channel, which stays. |
| `tagged_by` | TEXT | yes |  |  | The member of staff who tagged them, and when. |
| `tagged_at` | TEXT | yes |  |  |  |
| `number_wrong_at` | TEXT | yes |  |  | When staff last noted that the person's number is somebody else's; NULL for none. It is kept apart from why a lead is lost, which ends as soon as we hear from them: the note ends as the number changes, or as staff take it back. |

Indexes:

- `person_attribution_by_first_touch`: on (`first_touch_id`)
- `person_attribution_by_last_touch`: on (`last_touch_id`)
- `person_attribution_by_tagged_link`: on (`tagged_link_id`), where `tagged_link_id IS NOT NULL`
- `person_attribution_to_try`: on (`lost_try_on`), where `lost_try_on IS NOT NULL`

Triggers: `a_number_noted_wrong_at_first`, `a_number_noted_wrong_by_reason`, `flow_events_person_lost`, `flow_events_person_lost_changed`.

## photo_sets

A visit's set of photographs, before or after (ADR 0028).

Made by `0013_client_photos.sql`; changed by `0045_kept_try_ons.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `appointment_id` | TEXT | no |  | → `appointments.id` |  |
| `phase` | TEXT | no |  |  |  |
| `created_at` | TEXT | no |  |  |  |

Indexes:

- `photo_sets_by_created`: on (`created_at`)
- A `UNIQUE` constraint: unique on (`appointment_id`, `phase`)

## photos

One photograph of a set, by its angle, and where it and its thumbnail are kept in R2 (ADR 0028, ADR 0093).

Made by `0013_client_photos.sql`; changed by `0055_storage_meter.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `photo_set_id` | TEXT | no |  | → `photo_sets.id` |  |
| `angle` | TEXT | no |  |  |  |
| `r2_key` | TEXT | no |  |  |  |
| `content_type` | TEXT | no |  |  |  |
| `bytes` | INTEGER | no |  |  |  |
| `width` | INTEGER | yes |  |  | NULL when the image's header does not say. |
| `height` | INTEGER | yes |  |  |  |
| `taken_at` | TEXT | no |  |  |  |
| `fsm_attachment_id` | TEXT | yes |  |  | The FSM attachment it came from, while photographs are taken in FSM's own app. |
| `created_at` | TEXT | no |  |  |  |
| `thumbnail_key` | TEXT | yes |  |  | The small copy the technician's phone makes of each photograph for the client app's rows, in the client-photos bucket beside it (visits/<appointment>/<phase>-<angle>-<take>-small.jpg). Empty for a photograph copied from FSM, or taken before the phone made one: the app shows the photograph itself. |

Indexes:

- A `UNIQUE` constraint: unique on (`r2_key`)
- A `UNIQUE` constraint: unique on (`fsm_attachment_id`)
- A `UNIQUE` constraint: unique on (`photo_set_id`, `angle`)

## piece_returns

Each piece that came off a client at a replacement, held in the technician's kit as returned until handed in (ADR 0163).

Made by `0139_piece_returns.sql`; changed by `0144_supplier_claims.sql`, `0145_stock_photos.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `piece_code` | TEXT | no |  |  |  |
| `appointment_id` | TEXT | no |  |  | The visit it came off at, and the technician whose kit holds it. |
| `technician_id` | TEXT | no |  |  |  |
| `reason` | TEXT | yes |  |  | Why it came off, as the technician said; never the client's name. |
| `returned_at` | TEXT | no |  |  |  |
| `handed_in_at` | TEXT | yes |  |  | Where and when it was handed in; null while the kit still holds it. |
| `handed_in_to` | TEXT | yes |  |  |  |
| `settled_at` | TEXT | yes |  |  | A returned piece handed in is settled once: claimed on its supplier, or written off with why. |
| `settled_by` | TEXT | yes |  |  |  |
| `claim_id` | TEXT | yes |  | → `supplier_claims.id` |  |
| `write_off_reason` | TEXT | yes |  |  |  |
| `settlement_id` | TEXT | yes |  |  | The request that settled it, which what follows from the settlement is written under. |
| `photo_id` | TEXT | yes |  |  | Photographs of stock (docs/decisions/0170-stock-photos.md), each kept in the client-photos bucket under stock/ and counted by the storage meter: a returned piece's when it is written off, which it must have, and a claim's when it is sent, which it may. |

Indexes:

- `piece_returns_held`: on (`technician_id`, `returned_at`), where `handed_in_at IS NULL`
- `piece_returns_to_settle`: on (`handed_in_at`), where `handed_in_at IS NOT NULL AND settled_at IS NULL`
- A `UNIQUE` constraint: unique on (`appointment_id`, `piece_code`)

## pieces

Each piece fitted, its base and lot, the day it was fitted and the day it falls due, and a failure with its reason. `fsm_id` is FSM's ID for a piece mirrored from FSM, otherwise the row's own (ADR 0032, ADR 0110).

Made by `0027_pieces_and_zones.sql`; changed by `0060_flat_task_reads.sql`, `0151_forecast.sql`, `0156_pieces_replaced.sql`, `0213_replacement_booked_from_its_month.sql`, `0219_failure_reasons.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `fsm_id` | TEXT | no |  |  |  |
| `person_id` | TEXT | yes |  | → `people.id` |  |
| `piece_code` | TEXT | no |  |  | FSM's Asset_Number: the label on the piece, e.g. MM-STD-4417-B. The format is a placeholder until the owner sets it (docs/open-points.md, item 25). |
| `base` | TEXT | yes |  |  | The base the piece is built on, from the part item FSM's asset names. |
| `supplier_lot` | TEXT | yes |  |  |  |
| `fitted_at` | TEXT | yes |  |  |  |
| `replacement_due_at` | TEXT | yes |  |  | fitted_at plus the base's cycle (src/config/pieces.ts); NULL until it is fitted. |
| `appointment_id` | TEXT | yes |  | → `appointments.id` | The visit it was fitted on, where we wrote it ourselves. |
| `failed_at` | TEXT | yes |  |  |  |
| `failure_reason` | TEXT | yes |  |  | From the job sheet once its template exists (docs/open-points.md, item 13). |
| `synced_at` | TEXT | no |  |  |  |
| `deleted_at` | TEXT | yes |  |  | Set when FSM no longer has the asset. |
| `replacement_booked` | INTEGER | no | `0` |  | Whether a replacement is booked for the piece: a replacement visit of its client's, not cancelled, on or after the day the piece fell due. |
| `replaced_at` | TEXT | yes |  |  | A piece taken off at a replacement is marked replaced, apart from one that failed, so it no longer reads as worn; a worn piece with a later one fitted for the same client is marked replaced as that one was recorded (docs/decisions/0191-a-replaced-piece-comes-off.md). A piece's recalls are found by the piece, for what a client is owed free (docs/decisions/0192-free-remakes.md). |
| `failure_code` | TEXT | yes |  |  |  |

Indexes:

- `pieces_by_code`: on (`piece_code`)
- `pieces_by_due`: on (`null`)
- `pieces_by_person`: on (`person_id`, `fitted_at`)
- `pieces_to_replace`: on (`replacement_due_at`), where `replacement_booked = 0 AND deleted_at IS NULL AND failed_at IS NULL AND replacement_due_at IS NOT NULL`
- A `UNIQUE` constraint: unique on (`fsm_id`)

Triggers: `pieces_replacement_booked_added`, `pieces_replacement_booked_changed`.

## pincode_demand

How often each pincode we do not serve is looked up on the site, a count a day, with nobody's data; Areas ranks the next to open by it (ADR 0224).

Made by `0200_pincode_demand.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `pincode` | TEXT | no |  | primary key |  |
| `day` | TEXT | no |  | primary key | India's date. |
| `checks` | INTEGER | no |  |  |  |

Indexes:

- `pincode_demand_by_day`: on (`day`)

## pincode_directory

India Post's pincodes across India, one row each: its district, state, post offices and a point, refreshed each quarter from data.gov.in; ops open a city from it, and it holds nobody's data (ADR 0220).

Made by `0196_pincode_directory.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `pincode` | TEXT | no |  | primary key |  |
| `district` | TEXT | no |  |  |  |
| `state` | TEXT | no |  |  |  |
| `office_names` | TEXT | no |  |  | The post offices in the pincode, separated by semicolons, as the directory names them ("Saket SO;Pushp Vihar SO"). |
| `latitude` | REAL | yes |  |  | The delivering office's point: rough, for a map and for opening a city, never for a drive. |
| `longitude` | REAL | yes |  |  |  |
| `refreshed_on` | TEXT | no |  |  | The directory's own date, from the file it was loaded from. |

Indexes:

- `pincode_directory_by_district`: on (`state`, `district`)

## pincode_launch_pincodes

The pincodes each launch serves, one row each (ADR 0221).

Made by `0197_pincode_launches.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `launch_id` | TEXT | no |  | primary key; → `pincode_launches.id` |  |
| `pincode` | TEXT | no |  | primary key; → `serviceable_pincodes.pincode` |  |

Indexes:

- `pincode_launch_pincodes_by_pincode`: on (`pincode`)

## pincode_launches

A launch ops schedule: pincodes of one city served from a later day, which the cron serves on the day; scheduled, then live or cancelled, never deleted (ADR 0221).

Made by `0197_pincode_launches.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `city` | TEXT | no |  | → `cities.name` |  |
| `go_live_on` | TEXT | no |  |  | India's date the pincodes are served from. |
| `state` | TEXT | no |  |  |  |
| `created_by` | TEXT | no |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `live_at` | TEXT | yes |  |  | When the cron served them, and how many it told. |
| `alerted` | INTEGER | yes |  |  |  |
| `cancelled_by` | TEXT | yes |  |  |  |
| `cancelled_at` | TEXT | yes |  |  |  |
| `held_because` | TEXT | yes |  |  | Why the cron could not serve them on the day, kept while the launch waits for ops. |

Indexes:

- `pincode_launches_due`: on (`go_live_on`), where `state = 'scheduled'`

## plan_lines

Each move the supply plan proposes from a forecast run, a transfer or an order, with the figures behind it and what ops decided (ADR 0180).

Made by `0152_supply_plan.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `run_id` | TEXT | no |  |  | The forecast run it was drafted from (forecast_runs), let go with it. |
| `kind` | TEXT | no |  |  |  |
| `consumable_code` | TEXT | no |  | → `consumables.code` |  |
| `city` | TEXT | yes |  |  | The city it is for; NULL for an order, which the warehouse receives for every city. |
| `from_place` | TEXT | yes |  | → `stock_places.id` |  |
| `to_place` | TEXT | yes |  | → `stock_places.id` |  |
| `supplier_id` | TEXT | yes |  | → `suppliers.id` |  |
| `proposed` | INTEGER | no |  |  |  |
| `quantity` | INTEGER | yes |  |  | As approved, where ops changed it. |
| `usable` | INTEGER | no |  |  | Why: what the city could use, and what it needs over the lead time and a period, and its safety stock. |
| `need` | REAL | no |  |  |  |
| `safety` | REAL | no |  |  |  |
| `state` | TEXT | no |  |  |  |
| `reject_reason` | TEXT | yes |  |  |  |
| `decided_by` | TEXT | yes |  |  |  |
| `decided_at` | TEXT | yes |  |  |  |
| `po_id` | TEXT | yes |  | → `purchase_orders.id` | The purchase order an approved order drafted. |
| `drafted_at` | TEXT | no |  |  |  |

Indexes:

- `plan_lines_by_run`: on (`run_id`)
- `plan_lines_open`: on (`drafted_at`), where `state = 'proposed'`

## po_letterhead

One row, once ops set it: the legal name, GSTIN and delivery address a printed purchase order carries (ADR 0166).

Made by `0176_po_letterhead.sql`; changed by `0180_letterhead_office.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | INTEGER | no |  | primary key |  |
| `legal_name` | TEXT | no |  |  |  |
| `gstin` | TEXT | yes |  |  |  |
| `deliver_to` | TEXT | no |  |  |  |
| `set_by` | TEXT | no |  |  |  |
| `set_at` | TEXT | no |  |  |  |
| `registered_office` | TEXT | yes |  |  | A company's registered office and its CIN, which a printed purchase order carries beside its legal name, as the Companies Act 2013 asks of a company's business letters (s.12(3)(c); docs/decisions/0166-purchase-orders.md). Null until ops set them. |
| `cin` | TEXT | yes |  |  |  |

## po_lines

Each line of a purchase order: the stock code, how many, the price it was ordered at, and how many have arrived (ADR 0166).

Made by `0141_purchase_orders.sql`; changed by `0147_custom_orders.sql`, `0159_receipts_held_to_the_order.sql`, `0263_skus_and_supplier_gst.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `po_id` | TEXT | no |  | → `purchase_orders.id` |  |
| `consumable_code` | TEXT | no |  | → `consumables.code` |  |
| `quantity` | INTEGER | no |  |  |  |
| `unit_price` | INTEGER | no |  |  | One unit's price in the order's currency, in its smallest unit, as the supplier listed it when drafted. |
| `received_quantity` | INTEGER | no | `0` |  |  |
| `custom_order_id` | TEXT | yes |  | → `custom_orders.id` |  |
| `sku_size` | INTEGER | no | `1` |  | Both as they were when the line was drafted. |
| `gst_percent` | INTEGER | no | `0` |  |  |

Indexes:

- `po_lines_by_order`: on (`po_id`)

Triggers: `po_lines_not_over_received`.

## price_book

Every price from its date, and the only source of prices; an old row stays for what was sold under it (ADR 0045, ADR 0061).

Made by `0016_booking.sql`; changed by `0220_prices_with_gst.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `item` | TEXT | no |  | primary key | consultation, first_fit, service, replacement, late_fee_first_fit or late_fee_replacement. |
| `tier` | TEXT | no | `'standard'` | primary key |  |
| `amount_ex_gst` | INTEGER | no |  |  | In paise, before GST. |
| `gst_percent` | INTEGER | no |  |  |  |
| `valid_from` | TEXT | no |  | primary key | India's calendar date it applies from. |
| `amount_paise` | INTEGER | yes |  |  | What the client pays, in paise, GST included. |

## purchase_orders

Each purchase order to a supplier: its state from drafted to closed or cancelled, who approved, sent or cancelled it, and when (ADR 0166).

Made by `0141_purchase_orders.sql`; changed by `0232_made_to_order_task_indexes.sql`, `0307_supplier_figures_and_delivery_place.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `number` | INTEGER | no |  |  | Shown as PO-0001, one after another. |
| `supplier_id` | TEXT | no |  | → `suppliers.id` |  |
| `currency` | TEXT | no |  |  | The supplier's currency when it was drafted, which its lines' prices are in. |
| `state` | TEXT | no |  |  |  |
| `expected_on` | TEXT | yes |  |  | India's date the supplier promised it for. |
| `note` | TEXT | yes |  |  | Ops' own words. Never a client's name. |
| `drafted_by` | TEXT | no |  |  |  |
| `drafted_at` | TEXT | no |  |  |  |
| `approved_by` | TEXT | yes |  |  |  |
| `approved_at` | TEXT | yes |  |  |  |
| `second_approved_by` | TEXT | yes |  |  |  |
| `second_approved_at` | TEXT | yes |  |  |  |
| `sent_by` | TEXT | yes |  |  |  |
| `sent_at` | TEXT | yes |  |  |  |
| `cancelled_by` | TEXT | yes |  |  |  |
| `cancelled_at` | TEXT | yes |  |  |  |
| `cancel_reason` | TEXT | yes |  |  |  |
| `updated_at` | TEXT | no |  |  |  |
| `change_id` | TEXT | yes |  |  | The last change's own token, which its audit entry is written only where it stands. |
| `delivery_place_id` | TEXT | yes |  | → `stock_places.id` | The warehouse, hub or stockroom the order is delivered to and received at. Every order drafted before this was delivered to the warehouse. |

Indexes:

- `purchase_orders_by_delivery_place`: on (`delivery_place_id`, `state`)
- `purchase_orders_open`: on (`expected_on`), where `state IN ('approved', 'sent', 'part_received')`
- `purchase_orders_unsent`: on (`drafted_at`), where `state IN ('drafted', 'approved')`
- A `UNIQUE` constraint: unique on (`number`)

## push_subscriptions

The phone that takes a technician's pushes, one subscription a phone, by the push service's address; a phone signed out or revoked takes none (ADR 0250).

Made by `0209_tech_alerts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `device_id` | TEXT | no |  | primary key; → `technician_devices.id` |  |
| `endpoint` | TEXT | no |  |  |  |
| `subscribed_at` | TEXT | no |  |  |  |

Indexes:

- A `UNIQUE` constraint: unique on (`endpoint`)

## qc_points

Each point a hair system is checked against as it arrives, which ops add, rename and switch off, and delete while no claim names it (ADR 0283).

Made by `0226_qc_points.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key | The key a receipt and a claim name the point by: one of the five below, or a new point's UUID. |
| `name` | TEXT | no |  |  |  |
| `sort` | INTEGER | no |  |  |  |
| `checked` | INTEGER | no | `1` |  | 1 while each hair system that arrives is checked against it; 0 once ops switch it off. |

Indexes:

- `qc_points_by_name`: unique on (`null`)

## quick_replies

Saved answers Customer Care pick in a chat, kept by a Customer Care manager (ADR 0141).

Made by `0122_quick_replies.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `title` | TEXT | no |  |  |  |
| `text` | TEXT | no |  |  |  |
| `created_by` | TEXT | no |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `retired_at` | TEXT | yes |  |  | Taken off the list; kept, as the record of what was offered. |

## razorpay_events

Each Razorpay webhook event, once, by its event ID (ADR 0044).

Made by `0014_payments.sql`; changed by `0172_retention_reaches_every_table.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `event_id` | TEXT | no |  | primary key |  |
| `event` | TEXT | no |  |  |  |
| `received_at` | TEXT | no |  |  |  |

Indexes:

- `razorpay_events_by_received`: on (`received_at`)

## razorpay_settlements

Each payout Razorpay made to the bank, its fee, and its transfer and fee in Books (ADR 0261).

Made by `0216_razorpay_settlements.sql`; changed by `0275_payout_fees.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key | Razorpay's ID, setl_… |
| `amount` | INTEGER | no |  |  | Paise: what reached the bank, and Razorpay's fee taken out of it, the GST in that fee within it. |
| `fees` | INTEGER | no |  |  |  |
| `tax` | INTEGER | no |  |  |  |
| `utr` | TEXT | yes |  |  | The bank's reference for the payout, which its line in the bank feed carries. |
| `settled_at` | TEXT | no |  |  |  |
| `received_at` | TEXT | no |  |  |  |
| `books_transfer_id` | TEXT | yes |  |  |  |
| `books_fee_id` | TEXT | yes |  |  |  |
| `books_checked_at` | TEXT | yes |  |  | When the Books pass last claimed it, so two passes record it once. |
| `fee_read_at` | TEXT | yes |  |  |  |
| `fee_tries` | INTEGER | no | `0` |  | How many times the report did not give it, so one that never does is left to Finance. |

Indexes:

- `razorpay_settlements_fee_unread`: on (`fee_tries`, `settled_at` descending), where `fee_read_at IS NULL`
- `razorpay_settlements_to_record`: on (`settled_at`), where `books_transfer_id IS NULL OR (books_fee_id IS NULL AND fees > 0)`

## recall_pieces

Each fitted piece a recall made due for replacement, and the day it was due before (ADR 0187).

Made by `0155_recalls.sql`; changed by `0156_pieces_replaced.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `recall_id` | TEXT | no |  | primary key; → `recalls.id` |  |
| `piece_id` | TEXT | no |  | primary key | No foreign key: a client's pieces go with them when they are erased, and reads leave such a row out. |
| `due_before` | TEXT | yes |  |  |  |

Indexes:

- `recall_pieces_by_piece`: on (`piece_id`)

## recalls

Each lot recalled: why, who raised it and when, and when it was closed once dealt with (ADR 0187).

Made by `0155_recalls.sql`; changed by `0328_flow_starts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `number` | INTEGER | no |  |  |  |
| `lot_id` | TEXT | no |  | → `stock_lots.id` |  |
| `reason` | TEXT | no |  |  |  |
| `raised_by` | TEXT | no |  |  |  |
| `raised_at` | TEXT | no |  |  |  |
| `closed_by` | TEXT | yes |  |  |  |
| `closed_at` | TEXT | yes |  |  |  |

Indexes:

- `recalls_by_time`: on (`raised_at`)
- `recalls_one_open`: unique on (`lot_id`), where `closed_at IS NULL`
- A `UNIQUE` constraint: unique on (`number`)

## receipt_lines

What a receipt brought of each order line: accepted, damaged, failed its check, its lot, and what one cost landed (ADR 0167).

Made by `0142_receipts.sql`; changed by `0144_supplier_claims.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `receipt_id` | TEXT | no |  | → `receipts.id` |  |
| `po_line_id` | TEXT | no |  | → `po_lines.id` |  |
| `received` | INTEGER | no |  |  | Accepted into stock; the damaged and those that failed their check never enter it. |
| `damaged` | INTEGER | no |  |  |  |
| `qc_failed` | INTEGER | no |  |  |  |
| `lot_code` | TEXT | yes |  |  |  |
| `expires_on` | TEXT | yes |  |  |  |
| `landed_unit_paise` | INTEGER | no |  |  |  |
| `movement_id` | TEXT | yes |  | → `stock_movements.id` | The delivery into the warehouse; null where nothing of the line was accepted. |

Indexes:

- `receipt_lines_by_movement`: on (`movement_id`), where `movement_id IS NOT NULL`
- `receipt_lines_by_receipt`: on (`receipt_id`)

## receipts

Each receipt against a purchase order at the warehouse: who received it, the supplier's invoice, the rupee rate and the freight, duty and clearing (ADR 0167).

Made by `0142_receipts.sql`; changed by `0143_books_bills.sql`, `0178_receipt_rate_micro.sql`, `0300_books_refused.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `po_id` | TEXT | no |  | → `purchase_orders.id` |  |
| `received_by` | TEXT | no |  |  |  |
| `received_at` | TEXT | no |  |  |  |
| `supplier_invoice` | TEXT | yes |  |  | The supplier's own invoice number, as printed. |
| `rupee_rate` | INTEGER | no |  |  | Paise per one unit of the order's currency: 100 for rupees, 8325 for a dollar at Rs. 83.25. |
| `freight_paise` | INTEGER | no |  |  |  |
| `duty_paise` | INTEGER | no |  |  |  |
| `clearing_paise` | INTEGER | no |  |  |  |
| `note` | TEXT | yes |  |  | Ops' own words. Never a client's name. |
| `books_bill_id` | TEXT | yes |  |  |  |
| `books_checked_at` | TEXT | yes |  |  |  |
| `rate_micro` | INTEGER | yes |  |  | A receipt's exchange rate in micro-rupees to one whole unit of the order's currency, beside rupee_rate's whole paise: a paisa to the yen, or to the dong, was too coarse a step, and its price in the currency's smallest unit was assumed to be hundredths (src/config/currencies.ts). The code reads rate_micro where it is set, and rupee_rate's paise until then. |
| `books_refused` | TEXT | yes |  |  | What Books said when it last refused the receipt's bill; null once the bill is made. |

Indexes:

- `receipts_by_order`: on (`po_id`)
- `receipts_to_bill`: on (`received_at`), where `books_bill_id IS NULL`

## referral_attributions

A person who came through an invite, to the first invite they used, what became of its grant, and who attached it and why where ops did (ADR 0048, ADR 0089).

Made by `0021_referrals.sql`; changed by `0037_cron_indexes.sql`, `0044_hand_offs_and_messages.sql`, `0051_invites_ops_attach.sql`, `0060_flat_task_reads.sql`, `0062_referral_reward_kept.sql`, `0073_invite_told_notice.sql`, `0328_flow_starts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `code` | TEXT | no |  | → `referral_codes.code` |  |
| `referred_person_id` | TEXT | no |  | → `people.id` |  |
| `first_touch_at` | TEXT | no |  |  |  |
| `via` | TEXT | no |  |  | How they came: a consultation booked, or a place on the waitlist. |
| `pincode` | TEXT | yes |  |  |  |
| `consultation_appointment_id` | TEXT | yes |  | → `appointments.id` |  |
| `first_fit_appointment_id` | TEXT | yes |  | → `appointments.id` |  |
| `grant_state` | TEXT | no | `'pending'` |  | pending: not fitted yet; held: waiting for ops' review; approved and granted; rejected; expired: the invite lapsed, so a consultation but no credits; clawed_back: the first fit was refunded under the guarantee. |
| `fraud_signals` | TEXT | yes |  |  | Why a grant was held: a JSON list of the fraud rules it met. |
| `review_reason` | TEXT | yes |  |  |  |
| `reviewed_by` | TEXT | yes |  |  |  |
| `reviewed_at` | TEXT | yes |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `updated_at` | TEXT | no |  |  |  |
| `friend_first_name` | TEXT | yes |  |  | The friend's first name, kept with the referral when it is granted, so the referrer's tracker reads it without the friend's record, and an erasure, which blanks it, shows "A friend" rather than "Erased" (src/routes/client/refer.ts). Filled here for the grants already made to a friend not erased. |
| `attached_by` | TEXT | yes |  |  |  |
| `attach_reason` | TEXT | yes |  |  |  |
| `referrer_visits` | INTEGER | yes |  |  |  |
| `friend_visits` | INTEGER | yes |  |  |  |
| `credit_valid_days` | INTEGER | yes |  |  |  |
| `told_notice` | TEXT | yes |  |  |  |
| `granted_at` | TEXT | yes |  |  | When it was granted: updated_at is written again by a later booking. NULL for those before this, whom no flow takes. |

Indexes:

- `referral_attributions_by_code`: on (`code`, `created_at`)
- `referral_attributions_by_first_fit`: on (`first_fit_appointment_id`), where `first_fit_appointment_id IS NOT NULL`
- `referral_attributions_granted`: on (`granted_at`), where `granted_at IS NOT NULL`
- `referral_attributions_held`: on (`code`), where `grant_state = 'held'`
- `referral_attributions_pending`: on (`referred_person_id`), where `grant_state = 'pending'`
- `referral_attributions_ruled`: on (`reviewed_at`), where `reviewed_at IS NOT NULL`
- A `UNIQUE` constraint: unique on (`referred_person_id`)

## referral_channels

Partners who send us clients on their own code: the friend's reward and the partner's commission (ADR 0123).

Made by `0109_referral_channels.sql`; changed by `0111_partner_discount.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `name` | TEXT | no |  |  | As the invite page names it: "Recommended by Looks Salon". |
| `code` | TEXT | no |  |  | In capitals, of the letters and digits none reads as another, as a client's code is; never one a client has. |
| `friend_visits` | INTEGER | no |  |  | What the friend gets once fitted: service visits, and how many days they last. |
| `valid_days` | INTEGER | no |  |  |  |
| `commission` | INTEGER | no |  |  | What the partner earns for each friend fitted, in paise; 0 for none. |
| `paused_at` | TEXT | yes |  |  | Paused: nobody new comes through it, and its code reads as one we do not have. |
| `opens` | INTEGER | no | `0` |  | The invite page opened, once a day for each address, as a client's code counts its opens. |
| `created_by` | TEXT | no |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `changed_by` | TEXT | yes |  |  |  |
| `changed_at` | TEXT | yes |  |  |  |
| `discount_code_id` | TEXT | yes |  | → `discount_codes.id` | A partner's discount code for the friends it sends (docs/decisions/0125-partner-discount-codes.md): one of Finance's codes, which comes off the friend's first paid visit by itself, beside or instead of the partner's free visits. |

Indexes:

- `referral_channels_by_discount_code`: on (`discount_code_id`)
- A `UNIQUE` constraint: unique on (`name`)
- A `UNIQUE` constraint: unique on (`code`)

## referral_codes

A client's invite code, the version of their card, and how often the invite was opened (ADR 0048).

Made by `0021_referrals.sql`; changed by `0024_referral_opens.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `code` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `card_state` | TEXT | no | `'house'` |  |  |
| `card_version` | INTEGER | no | `1` |  |  |
| `card_key` | TEXT | yes |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `updated_at` | TEXT | no |  |  |  |
| `opens` | INTEGER | no | `0` |  |  |

Indexes:

- A `UNIQUE` constraint: unique on (`person_id`)

## refund_asks

Each refund asked for, by its drawer's key or by what the system owes it for, kept before Razorpay is asked (ADR 0100).

Made by `0322_refund_asks.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `drawer_key` | TEXT | no |  | primary key | The key the drawer made once, when it opened: the same drawer pressed again is the same ask. |
| `payment_id` | TEXT | no |  | → `payments.id` |  |
| `amount` | INTEGER | no |  |  | In paise. |
| `receipt` | TEXT | no |  |  | What Razorpay knows the refund by: it makes one refund for each. |
| `asked_at` | TEXT | no |  |  |  |
| `ended_at` | TEXT | yes |  |  | When Razorpay answered; NULL while it is being asked, or where it gave no answer or the asking was cut off. |
| `answer` | TEXT | yes |  |  | What Razorpay said; NULL until it does, as it may have made one it never answered. |
| `nth` | INTEGER | no |  |  | Which ask of the payment this is, counting from 1: a drawer pressed again asks anew. |

Indexes:

- `refund_asks_by_payment`: on (`payment_id`)

## refunds

The mirror of Razorpay's refunds, and where each stands in Books (ADR 0044).

Made by `0014_payments.sql`; changed by `0019_books_payments.sql`, `0037_cron_indexes.sql`, `0096_payments_to_refund.sql`, `0309_books_set_against_nothing.sql`, `0315_refund_recorded_by_hand.sql`, `0318_refund_left_closed.sql`, `0319_refund_gave_back.sql`, `0328_flow_starts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `payment_id` | TEXT | no |  | → `payments.id` |  |
| `razorpay_refund_id` | TEXT | no |  |  |  |
| `amount` | INTEGER | no |  |  |  |
| `status` | TEXT | no |  |  |  |
| `speed` | TEXT | yes |  |  | normal or optimum, as asked; Razorpay reports the speed it used. |
| `created_at` | TEXT | no |  |  |  |
| `processed_at` | TEXT | yes |  |  |  |
| `updated_at` | TEXT | no |  |  |  |
| `books_refund_id` | TEXT | yes |  |  |  |
| `books_checked_at` | TEXT | yes |  |  |  |
| `books_refused` | TEXT | yes |  |  | What Books said when it last refused to record the refund; null once it goes through. |
| `books_settled_at` | TEXT | yes |  |  | When Finance were told of it with its payment, or marked its own task done; null while neither. |
| `left_closed` | TEXT | yes |  |  | What the refund was when Finance closed it: 'failed', of which nothing more is owed; or 'sent', which paid towards what was closed, so is owed again only should it fail since. Null for one no closing has met. |
| `gave_back` | TEXT | yes |  |  | 'add_on' an add-on taken off its visit, for Books to settle the rest of its payment; 'dispute' what a no-show's charge had kept; 'other' anything else. The first two are each owed for themselves, so neither ever makes good another refund that failed. Null for one made before this was kept, until the Books sync tells an add-on's by its sum. |

Indexes:

- `refunds_books_unrecorded`: on (`created_at`), where `status = 'processed' AND books_refund_id IS NULL`
- `refunds_by_payment`: on (`payment_id`)
- `refunds_failed`: on (`payment_id`), where `status = 'failed'`
- `refunds_made`: on (`processed_at`), where `processed_at IS NOT NULL`
- A `UNIQUE` constraint: unique on (`razorpay_refund_id`)

## refunds_owed

What the system owes back for an add-on taken off, a cancelled fit's advance or a visit closed with its work not done, once each, until it is sent or left to Finance (ADR 0100).

Made by `0325_refunds_owed.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key | What it is for, once ever, so it is never owed twice. |
| `kind` | TEXT | no |  |  |  |
| `payment_id` | TEXT | no |  | → `payments.id` |  |
| `appointment_id` | TEXT | no |  | → `appointments.id` |  |
| `what` | TEXT | no |  |  | As ops are told of it, after its sum: "for head wash at visit …". |
| `amount` | INTEGER | no |  |  | In paise; 0 where nothing was left of the payment. |
| `created_at` | TEXT | no |  |  |  |
| `settled_at` | TEXT | yes |  |  | When it was sent, or left to Finance; NULL while it is still to be asked for. |

Indexes:

- `refunds_owed_by_payment`: on (`payment_id`)
- `refunds_owed_unsettled`: on (`created_at`), where `settled_at IS NULL`

## remedies

Free service visits Customer Care gave a client, with why: given within the limit, or awaiting a manager (ADR 0143).

Made by `0123_remedies.sql`; changed by `0124_care_numbers_indexes.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `visits` | INTEGER | no |  |  |  |
| `reason` | TEXT | no |  |  |  |
| `note` | TEXT | yes |  |  | Care's words about it; NULL once the client is erased. |
| `given_by` | TEXT | no |  |  |  |
| `given_at` | TEXT | no |  |  |  |
| `state` | TEXT | no |  |  |  |
| `decided_by` | TEXT | yes |  |  |  |
| `decided_at` | TEXT | yes |  |  |  |

Indexes:

- `remedies_awaiting`: on (`given_at`), where `state = 'awaiting'`
- `remedies_by_given`: on (`given_at`)
- `remedies_by_person`: on (`person_id`, `given_at`)

## reschedule_requests

A technician's ask that ops move a visit, with why, open until ops settle it or the visit moves, closes or is called off (ADR 0249).

Made by `0208_kit_and_reschedule_requests.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `appointment_id` | TEXT | no |  | → `appointments.id` |  |
| `technician_id` | TEXT | no |  | → `technicians.id` |  |
| `reason` | TEXT | no |  |  |  |
| `requested_at` | TEXT | no |  |  |  |
| `settled_at` | TEXT | yes |  |  |  |

Indexes:

- `reschedule_requests_open`: unique on (`appointment_id`), where `settled_at IS NULL`

## retarget_signals

Each try-on whose look reached the person's WhatsApp, recorded once for Meta and GA4 to retarget, never as a lead, and each platform's send (ADR 0362).

Made by `0253_tryon_look_shared.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `event_id` | TEXT | no |  | primary key | The ID each platform is sent. |
| `signal` | TEXT | no |  |  |  |
| `subject_id` | TEXT | no |  |  | The try-on's first look: a second look of the same photograph is the same signal. |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `occurred_at` | TEXT | no |  |  | When WhatsApp first reported the look delivered (or read). |
| `meta_state` | TEXT | no |  |  | Each platform's send: waiting, sent, given up after its tries, or not for it (with why). |
| `meta_tries` | INTEGER | no | `0` |  |  |
| `meta_next_at` | TEXT | yes |  |  |  |
| `meta_error` | TEXT | yes |  |  |  |
| `meta_sent_at` | TEXT | yes |  |  |  |
| `ga4_state` | TEXT | no |  |  |  |
| `ga4_tries` | INTEGER | no | `0` |  |  |
| `ga4_next_at` | TEXT | yes |  |  |  |
| `ga4_error` | TEXT | yes |  |  |  |
| `ga4_sent_at` | TEXT | yes |  |  |  |
| `created_at` | TEXT | no |  |  |  |

Indexes:

- `retarget_signals_by_person`: on (`person_id`)
- `retarget_signals_ga4_due`: on (`ga4_next_at`), where `ga4_state = 'pending'`
- `retarget_signals_meta_due`: on (`meta_next_at`), where `meta_state = 'pending'`
- A `UNIQUE` constraint: unique on (`signal`, `subject_id`)

## role_levels

Each of the business's own roles' level in each area it reaches (ADR 0335).

Made by `0242_roles.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `role_id` | TEXT | no |  | primary key; → `roles.id` |  |
| `area` | TEXT | no |  | primary key |  |
| `level` | TEXT | no |  |  |  |

## roles

The business's own roles, each named, and who made and last changed it; the built-in ones are the release's (ADR 0335).

Made by `0242_roles.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `name` | TEXT | no |  |  |  |
| `created_by` | TEXT | no |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `changed_by` | TEXT | yes |  |  |  |
| `changed_at` | TEXT | yes |  |  |  |

Indexes:

- A `UNIQUE` constraint: unique on (`name`)

## search_share_days

How much of the searches it could have shown in each Google search campaign was shown in, by the day, and the shares lost to budget and to rank (ADR 0400).

Made by `0297_ad_level.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `spent_date` | TEXT | no |  | primary key |  |
| `account_campaign_id` | TEXT | no |  | primary key |  |
| `impressions` | INTEGER | no |  |  |  |
| `shown_share` | REAL | yes |  |  |  |
| `budget_lost_share` | REAL | yes |  |  |  |
| `rank_lost_share` | REAL | yes |  |  |  |
| `read_at` | TEXT | no |  |  |  |

## second_numbers

The numbers a client writes and calls from beside the one they sign in with, from records merged into theirs (ADR 0397).

Made by `0279_two_records_one_client.sql`; changed by `0338_calls_to_us.sql`, `0345_a_number_noted_wrong.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `mobile_e164` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `added_at` | TEXT | no |  |  |  |
| `number_wrong_at` | TEXT | yes |  |  | The same of a number they have beside the one they sign in with: found wrong while a record since merged into theirs had it. |

Indexes:

- `second_numbers_by_person`: on (`person_id`)

Triggers: `a_number_noted_wrong_is_second`, `calls_to_us_second_number_gone`.

## serviceable_pincodes

Each NCR pincode, its area and city, whether and since when we serve it (ADR 0048, ADR 0061).

Made by `0021_referrals.sql`; changed by `0043_area_names.sql`, `0167_cities_as_data.sql`, `0187_technician_days.sql`, `0197_pincode_launches.sql`, `0247_pincode_neighbourhoods.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `pincode` | TEXT | no |  | primary key |  |
| `area` | TEXT | no |  |  | The area a client would recognise ("Saket"), and the city. |
| `city` | TEXT | no |  |  |  |
| `served` | INTEGER | no | `0` |  |  |
| `launched_at` | TEXT | yes |  |  | When a technician started coming, or will start. |
| `area_named_by` | TEXT | yes |  |  |  |
| `centre_lat` | REAL | yes |  |  | A pincode's centre, as Google places the pincode, and when it was last asked for, so one Google cannot place is not asked for every hour. |
| `centre_lng` | REAL | yes |  |  |  |
| `centre_asked_at` | TEXT | yes |  |  |  |
| `paused_until` | TEXT | yes |  |  | A pincode served but taking no new clients until this India date: the site and the app offer no consultation there, and clients we already come to book as before. Null when it is not paused. |
| `neighbourhoods` | TEXT | no | `'[]'` |  |  |

Indexes:

- `serviceable_pincodes_unplaced`: on (`centre_asked_at`), where `centre_lat IS NULL`

Triggers: `serviceable_pincodes_in_a_city`, `serviceable_pincodes_moved_to_a_city`.

## services

What clients may book: each kind of visit's services, their names, the line clients read under each, lengths and order, when each is retired, and its item in FSM's catalogue and in Books; the price book prices each by its kind and tier (ADR 0085, ADR 0110).

Made by `0050_services.sql`; changed by `0070_field_record_ours.sql`, `0092_service_description.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `kind` | TEXT | no |  | primary key | The kind of visit, which decides the technician's steps, the booking rules and the fees. |
| `tier` | TEXT | no |  | primary key | The code the price book prices it under: small letters, digits and _, a letter first (PRICE_TIER, src/policy/ops-settings.ts). Made from its first name, and never changed after, so its prices stay its own. |
| `name` | TEXT | no |  |  | What clients, ops and FSM's catalogue call it. One name, one service, so FSM's item can be found by it. |
| `minutes` | INTEGER | no |  |  | How long FSM books it for, which is the time the scheduler reserves (src/policy/visit-length.ts). |
| `sort` | INTEGER | no | `0` |  | Its place among its kind's services, as the console and the app list them. |
| `retired_date` | TEXT | yes |  |  | India's date from which clients no longer see it or book it; null while it is offered. |
| `fsm_item_id` | TEXT | yes |  |  | Its service item in FSM's catalogue, once found or made; until then it is looked for by name. |
| `updated_by` | TEXT | no |  |  | The Access identity that last changed it, and when; the audit log holds each change. |
| `updated_at` | TEXT | no |  |  |  |
| `books_item_id` | TEXT | yes |  |  | The service's item in Zoho Books, once found by name or made. |
| `description` | TEXT | yes |  |  |  |

Indexes:

- A `UNIQUE` constraint: unique on (`name`)

## sessions

The client app's and the technician app's sessions: whose, from which device, and when each ends or was revoked (ADR 0029, ADR 0052).

Made by `0007_login.sql`; changed by `0037_cron_indexes.sql`, `0350_sessions_by_browser.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key | SHA-256 of the cookie's token. The token itself is never stored. |
| `subject_kind` | TEXT | no |  |  | A client (people.id) now; a technician from P2-M4. |
| `subject_id` | TEXT | no |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `last_seen_at` | TEXT | no |  |  |  |
| `expires_at` | TEXT | no |  |  |  |
| `device_label` | TEXT | yes |  |  | What the browser said it was at login, e.g. "Chrome on Android", for the profile's list of devices. |
| `revoked_at` | TEXT | yes |  |  |  |
| `browser` | TEXT | yes |  |  | Migration number: 0350 Which browser a client's session was opened on: the SHA-256 of a name the browser keeps in a cookie, which says nothing of a person (docs/decisions/0029-sessions.md). A sign in ends the other client sessions of its browser. Null for a session opened before this, or by a page that names none. The code already deployed neither reads nor writes it. |

Indexes:

- `sessions_by_browser`: on (`browser`), where `browser IS NOT NULL`
- `sessions_by_expiry`: on (`expires_at`)
- `sessions_by_revoked`: on (`revoked_at`), where `revoked_at IS NOT NULL`
- `sessions_by_subject`: on (`subject_kind`, `subject_id`)

## site_session_days

The site's visits as GA4 counts them, by the day and the visit's source, medium and campaign (ADR 0426).

Made by `0297_ad_level.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `session_date` | TEXT | no |  | primary key |  |
| `source` | TEXT | no |  | primary key |  |
| `medium` | TEXT | no |  | primary key |  |
| `campaign` | TEXT | no |  | primary key |  |
| `sessions` | INTEGER | no |  |  |  |
| `engaged_sessions` | INTEGER | no |  |  |  |
| `read_at` | TEXT | no |  |  |  |

## site_word_publishes

Each publish of the site's words from the Words page: the changed lines as they stood, which each build of the site lays over its copy (ADR 0127).

Made by `0113_site_word_publishes.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `words` | TEXT | no |  |  | JSON: each changed line's key, as src/config/words.json names it, and its words. |
| `lines` | INTEGER | no |  |  |  |
| `published_by` | TEXT | no |  |  |  |
| `published_at` | TEXT | no |  |  |  |

Indexes:

- `site_word_publishes_by_time`: on (`published_at`)

## slot_claims

What a hold or a visit takes of a technician's day, a row per half-slot and window, so no time is taken twice (ADR 0034, ADR 0069).

Made by `0016_booking.sql`; changed by `0040_dispatch_claims.sql`, `0188_hold_starts_at.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `technician_id` | TEXT | no |  | primary key; → `technicians.id` |  |
| `date` | TEXT | no |  | primary key |  |
| `claim` | TEXT | no |  | primary key |  |
| `hold_id` | TEXT | yes |  | → `slot_holds.id` |  |
| `move_id` | TEXT | yes |  | → `dispatch_moves.id` |  |

Indexes:

- `slot_claims_by_date`: on (`date`)
- `slot_claims_by_hold`: on (`hold_id`)
- `slot_claims_by_move`: on (`move_id`), where `move_id IS NOT NULL`

## slot_hold_add_ons

Add-ons booked with a held slot, each its part of the hold's minutes and amount (ADR 0431).

Made by `0302_add_ons.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `hold_id` | TEXT | no |  | primary key; → `slot_holds.id` |  |
| `add_on` | TEXT | no |  | primary key; → `add_ons.code` |  |
| `minutes` | INTEGER | no |  |  |  |
| `amount` | INTEGER | no |  |  | In paise: its price with GST, and its parts. |
| `amount_ex_gst` | INTEGER | no |  |  |  |
| `gst_percent` | INTEGER | no |  |  |  |

## slot_holds

A slot held while a client pays, at Checkout or by a payment link ops sent, and what became of it (ADR 0045, ADR 0068).

Made by `0016_booking.sql`; changed by `0017_hold_refunds.sql`, `0020_visit_changes.sql`, `0022_credit_bookings.sql`, `0037_cron_indexes.sql`, `0039_money_path.sql`, `0050_services.sql`, `0053_balances_and_last_visits.sql`, `0054_policies_in_the_console.sql`, `0058_held_bookings.sql`, `0061_one_visit.sql`, `0075_pay_by_link.sql`, `0078_consents_shown.sql`, `0080_payment_link_references.sql`, `0086_automatic_refunds.sql`, `0091_razorpay_catch_up.sql`, `0181_pay_at_visit.sql`, `0188_hold_starts_at.sql`, `0217_booked_from.sql`, `0230_drafts_untold_and_chosen.sql`, `0265_booked_in_whatsapp.sql`, `0304_advance_links.sql`, `0317_flow_places.sql`, `0341_the_call_a_visit_was_booked_on.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `type` | TEXT | no |  |  |  |
| `date` | TEXT | no |  |  | India's calendar date, and the window booked on it. |
| `window_label` | TEXT | no |  |  |  |
| `technician_id` | TEXT | no |  | → `technicians.id` |  |
| `start_unit` | INTEGER | no |  |  | The half-slot the visit starts in (src/config/scheduling.ts). |
| `amount` | INTEGER | no |  |  | The price when it was held, in paise: what the client pays, and its GST. |
| `amount_ex_gst` | INTEGER | no |  |  |  |
| `gst_percent` | INTEGER | no |  |  |  |
| `state` | TEXT | no |  |  | held: waiting to be paid; booked: paid (or free) and written to FSM; released: let go or expired unpaid. |
| `razorpay_order_id` | TEXT | yes |  |  |  |
| `appointment_id` | TEXT | yes |  | → `appointments.id` |  |
| `expires_at` | TEXT | no |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `updated_at` | TEXT | no |  |  |  |
| `refunded_at` | TEXT | yes |  |  |  |
| `moves_appointment_id` | TEXT | yes |  | → `appointments.id` | A hold made to move a visit: which visit, and whether it moves in place ('move': free, or once its late fee is paid) or is replaced by a new visit ('replace': a service visit moved inside 24 hours, the old one charged). |
| `move_kind` | TEXT | yes |  |  |  |
| `use_credit` | INTEGER | no | `0` |  |  |
| `confirmed_at` | TEXT | yes |  |  | When the client's side of a hold was done: Razorpay's own time for its payment, or when a free visit was booked. From then the hold keeps its time until it is booked or refunded, however long FSM takes, and nothing else lets it go. |
| `queued_at` | TEXT | yes |  |  | When the booking was put on the fsm-sync queue, or was due to be. The cron puts back one still neither booked nor refunded 30 minutes later. |
| `booking_until` | TEXT | yes |  |  | The lease one consumer holds while it writes the hold to FSM, so two never write it at once. |
| `fsm_tried_at` | TEXT | yes |  |  | Set before the work order is first asked for, so a later try knows FSM may have made one whose answer never reached us, and looks for it first. |
| `fsm_work_order_id` | TEXT | yes |  |  | FSM's IDs, each kept the moment FSM answers with it, so a retry reuses them. |
| `fsm_appointment_id` | TEXT | yes |  |  |  |
| `pincode` | TEXT | yes |  |  | Where the visit is: the pincode it was booked at, for the visit and FSM. |
| `late_fee_ex_gst` | INTEGER | yes |  |  | A first fit's or a replacement's late fee when it was held, in paise before GST, and its rate: what moving or cancelling it late costs, whatever the price book says later. |
| `late_fee_gst_percent` | INTEGER | yes |  |  |  |
| `tier` | TEXT | no | `'standard'` |  | The service a hold is for, beside its kind (type): its price, late fee and length are copied onto it as it is made, so what the client was sold stays sold whatever ops change after. |
| `minutes` | INTEGER | yes |  |  | How long the hold's visit was held for, in minutes: the service's length when it was made. Null for a hold made before services had lengths of their own, which took its kind's (VISIT_BLOCKS). |
| `grace_seconds` | INTEGER | yes |  |  | The grace a hold was made with, in seconds: how long after its countdown a payment Razorpay made still counts as in time, and how long an unpaid hold keeps its time (docs/decisions/0068-a-paid-hold-is-kept.md). Ops set it in the console now; a hold keeps the one it was made with. Null for a hold made before, which had the committed two minutes (PAYMENT_GRACE_SECONDS, src/config/scheduling.ts). |
| `change_notice_hours` | INTEGER | yes |  |  | The terms a hold was sold under, so a change in the console never moves a promise already made: how many hours before its window moving or cancelling it stops being free, and what its kind costs inside that notice, and what it costs if the client is not home. Each charge is one of src/policy/moving-a-visit.ts's Charge ('nothing', 'late_fee', 'visit'); there is no CHECK, since slot_holds is referenced by other tables and could not be rebuilt to change one. Null for a hold made before, which was sold under the committed terms (FREE_CHANGE_NOTICE_HOURS, LATE_CHANGE_CHARGES, NO_SHOW_CHARGES). |
| `late_change_charge` | TEXT | yes |  |  |  |
| `no_show_charge` | TEXT | yes |  |  |  |
| `fsm_held_at` | TEXT | yes |  |  | When FSM's fifth refusal running held the booking for ops, rather than giving it up. The hourly tries count their 24 hours from it, and the Tasks board lists the booking from it until it is booked or refunded. Kept once the booking is booked or refunded, as the record that it waited. |
| `fsm_refusal` | TEXT | yes |  |  | FSM's latest refusal, as the log gives it (failureReason, src/log.ts), for ops to read beside the booking. |
| `one_visit` | INTEGER | no | `0` |  | A hold the site's form made for a consultation and fit in one visit: a first fit, sold with nothing paid. |
| `pay_by_link` | INTEGER | no | `0` |  | A hold ops made that the client pays for by a payment link, rather than at the app's Checkout. |
| `payment_link_id` | TEXT | yes |  |  | The link Razorpay made for it, and the address Razorpay texted the client. |
| `payment_link_url` | TEXT | yes |  |  |  |
| `consents_shown` | TEXT | yes |  |  | The purposes shown, comma-separated, as "photos_own_record,photos_referral_cards". |
| `consents_ip_hash` | TEXT | yes |  |  | The tapping client's hashed address, which the consent rows carry. |
| `reference` | TEXT | yes |  |  |  |
| `reference_year` | INTEGER | yes |  |  |  |
| `reference_number` | INTEGER | yes |  |  |  |
| `auto_refund_reason` | TEXT | yes |  |  |  |
| `payment_checked_at` | TEXT | yes |  |  |  |
| `pay_at_visit` | INTEGER | no | `0` |  | A paid visit ops booked while online payment is off: nothing is taken at booking, the client pays by UPI at the visit, and ops record the payment once it reaches the account (docs/decisions/0209-paid-at-the-visit-by-upi.md). |
| `starts_at` | TEXT | yes |  |  | The start a hold keeps (docs/decisions/0210-booking-by-start-time.md), in place of the window's half-slot, and the claims by their day, which booking reads every technician's lock on. Only a new column and an index; the code deployed neither reads nor writes the column. |
| `technician_chosen` | INTEGER | no | `0` |  | A technician ops chose when booking in the console: the visit is booked fixed with them, never a draft the re-plan may give another. |
| `booked_from` | TEXT | yes |  |  | Migration number: 0265 contract: docs/decisions/0376-booking-inside-whatsapp.md slot_holds.booked_from gains 'whatsapp', swapped in place as 0120 did for leads.source; no index reads it. backfill: under 2,000 holds on either database, one write each. |
| `advance_link_id` | TEXT | yes |  | → `advance_links.id` | The kept advance a first fit's hold is priced net of, so booking it takes that advance off the fit. |
| `call_id` | TEXT | yes |  |  | The call a demo was booked on (docs/decisions/0475-a-demo-booked-on-a-call.md): the ID of one we placed, or of one made to us, which is no row of `calls` until it is settled. NULL for every other hold. |

Indexes:

- `slot_holds_by_appointment`: on (`appointment_id`), where `appointment_id IS NOT NULL`
- `slot_holds_by_payment_link`: unique on (`payment_link_id`), where `payment_link_id IS NOT NULL`
- `slot_holds_by_person`: on (`person_id`, `created_at`)
- `slot_holds_call`: on (`call_id`), where `call_id IS NOT NULL`
- `slot_holds_confirmed`: on (`queued_at`), where `state = 'held' AND confirmed_at IS NOT NULL`
- `slot_holds_confirmed_by_person`: on (`person_id`), where `state = 'held' AND confirmed_at IS NOT NULL`
- `slot_holds_held`: on (`expires_at`), where `state = 'held'`
- `slot_holds_pay_at_visit`: on (`appointment_id`), where `pay_at_visit = 1 AND state = 'booked'`
- `slot_holds_reference`: unique on (`reference`)
- `slot_holds_reference_number`: unique on (`reference_year`, `reference_number`)
- `slot_holds_unconfirmed`: on (`expires_at`), where `confirmed_at IS NULL`
- A `UNIQUE` constraint: unique on (`razorpay_order_id`)

Triggers: `flow_events_hold_changed`, `flow_events_hold_made`.

## slot_times

Each change of the day's half-slot times ops set, from the day it applies; never changed (ADR 0102).

Made by `0067_slot_times.sql`; changed by `0090_board_version.sql`, `0185_slot_times_withdrawn.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `applies_from` | TEXT | no |  |  |  |
| `unit_starts` | TEXT | no |  |  | A JSON array of eight "HH:MM", in order. |
| `day_end` | TEXT | no |  |  |  |
| `set_by` | TEXT | no |  |  | The member of staff's Access e-mail, and when they set it. |
| `set_at` | TEXT | no |  |  |  |

Indexes:

- A `UNIQUE` constraint: unique on (`applies_from`)

Triggers: `slot_times_board_added`, `slot_times_no_delete`, `slot_times_no_update`.

## sos_alerts

A technician's SOS, kept until ops mark it handled: whose, the visit, when, said safe, and where they were while it is open (ADR 0248).

Made by `0207_safety.sql`; changed by `0343_the_holds_an_sos_stands_for.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `technician_id` | TEXT | no |  | → `technicians.id` |  |
| `appointment_id` | TEXT | yes |  | → `appointments.id` | The visit they were on, where there was one. |
| `lat` | REAL | yes |  |  | Where they were, last heard while it is open; blanked once it is handled. |
| `lng` | REAL | yes |  |  |  |
| `accuracy_m` | REAL | yes |  |  |  |
| `position_at` | TEXT | yes |  |  |  |
| `sent_at` | TEXT | no |  |  |  |
| `safe_at` | TEXT | yes |  |  | The technician said they are safe. |
| `paged_at` | TEXT | yes |  |  | When ops were last paged with it, and with its "I'm safe": each pages at most once in a few minutes. |
| `safe_paged_at` | TEXT | yes |  |  |  |
| `handled_at` | TEXT | yes |  |  | Ops marked it handled, by their work e-mail. |
| `handled_by` | TEXT | yes |  |  |  |
| `holds` | TEXT | no | `'[]'` |  | The holds of the SOS button each SOS stands for (docs/decisions/0248-safety.md): the phone's random key for each, the oldest first, as a JSON list. One it stands for already never raises it again, however late or often it comes, and "I'm safe" is taken only where it names them all. A key says nothing of anyone. The Worker already deployed names the columns it writes, so its rows stand for none and it reads as before. |

Indexes:

- `sos_alerts_open`: unique on (`technician_id`), where `handled_at IS NULL`
- `sos_alerts_open_sent`: on (`sent_at`), where `handled_at IS NULL`
- `sos_alerts_technician`: on (`technician_id`)

## spend_entries

Spend to win clients, by the day, for a city or national, by channel: typed on the console's Spend page, taken from an ad account's CSV, or a society activation's costs; one taken off kept, with who and when (ADR 0150, ADR 0288).

Made by `0129_spend_entries.sql`; changed by `0227_attribution.sql`, `0277_spend_from_ad_accounts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `month` | TEXT | no |  |  |  |
| `city` | TEXT | yes |  | → `cities.name` |  |
| `channel` | TEXT | no |  |  |  |
| `campaign` | TEXT | yes |  |  |  |
| `amount` | INTEGER | no |  |  |  |
| `note` | TEXT | yes |  |  |  |
| `entered_by` | TEXT | no |  |  |  |
| `entered_at` | TEXT | no |  |  |  |
| `removed_by` | TEXT | yes |  |  |  |
| `removed_at` | TEXT | yes |  |  |  |
| `spent_date` | TEXT | yes |  |  | The day spent, where the entry came from, and the link and cost line a society's spend was on. |
| `source` | TEXT | no | `'manual'` |  |  |
| `link_id` | TEXT | yes |  | → `campaign_links.id` |  |
| `cost_line` | TEXT | yes |  |  |  |
| `import_id` | TEXT | yes |  |  | The CSV a row came in with, so one file is never taken twice. |
| `account_campaign_id` | TEXT | yes |  |  | The ad account's own ID for the campaign, which its renaming leaves as it was. |

Indexes:

- `spend_entries_by_day`: on (`spent_date`), where `removed_at IS NULL AND spent_date IS NOT NULL`
- `spend_entries_by_link`: on (`link_id`), where `link_id IS NOT NULL`
- `spend_entries_by_month`: on (`month`), where `removed_at IS NULL`
- `spend_entries_from_accounts`: unique on (`channel`, `spent_date`, `account_campaign_id`), where `source = 'api'`

## staff

Each member of staff on the console's Staff list, by their Access e-mail, and whether they are let in (ADR 0109).

Made by `0069_staff_and_access.sql`; changed by `0121_care_shifts.sql`, `0329_staff_mobile.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `email` | TEXT | no |  | primary key | In lower case, as the Worker reads it from the Access token. |
| `active` | INTEGER | no |  |  | 0: kept on the list, with their grants, but let in nowhere. |
| `added_by` | TEXT | no |  |  |  |
| `added_at` | TEXT | no |  |  |  |
| `changed_by` | TEXT | yes |  |  |  |
| `changed_at` | TEXT | yes |  |  |  |
| `on_shift_since` | TEXT | yes |  |  | When each of the Care team went on shift, as they mark it themselves on the Messages page (docs/decisions/0139-care-shifts.md); NULL while off shift. A Care person off shift has their chats covered. |
| `mobile_e164` | TEXT | yes |  |  |  |

## staff_access_mode

One row: whether the console enforces the Staff list yet, and who last set it (ADRs 0109, 0342).

Made by `0069_staff_and_access.sql`; changed by `0242_roles.sql`, `0243_roles_since.sql`, `0246_grants_dropped.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | INTEGER | no |  | primary key |  |
| `enforced` | INTEGER | no |  |  | 0: nothing is refused, and what would have been is logged. 1: the Staff list decides. |
| `set_by` | TEXT | yes |  |  |  |
| `set_at` | TEXT | yes |  |  |  |

## staff_notes

Staff's short notes on a client, at the top of their page: a change writes a new note in the place of the one before, and one taken off is marked so, never deleted, until an erasure.

Made by `0193_staff_notes.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `body` | TEXT | no |  |  |  |
| `written_by` | TEXT | no |  |  | The member of staff's work e-mail. |
| `written_at` | TEXT | no |  |  |  |
| `replaces` | TEXT | yes |  | → `staff_notes.id` | The note this one changed, which is taken off as it is written. |
| `taken_off_at` | TEXT | yes |  |  |  |
| `taken_off_by` | TEXT | yes |  |  |  |

Indexes:

- `staff_notes_person`: on (`person_id`, `written_at`)
- `staff_notes_replaces`: on (`replaces`)

## staff_push_subscriptions

The phones that ring for the messages waiting on us, one subscription a phone, by the push service's address and the phone's own keys (ADR 0388).

Made by `0241_lead_alerts.sql`; changed by `0271_every_message_in_the_chat.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `endpoint` | TEXT | no |  | primary key |  |
| `email` | TEXT | no |  | → `staff.email` |  |
| `subscribed_at` | TEXT | no |  |  |  |
| `p256dh` | TEXT | yes |  |  | The phone's own keys, which encrypt a push to it; NULL for a phone turned on before a push said anything. |
| `auth` | TEXT | yes |  |  | Its secret beside that key, for the same; NULL with it. |

Indexes:

- `staff_push_subscriptions_by_email`: on (`email`, `subscribed_at`)

## staff_roles

The roles each member of staff holds, each at a place: national, a zone or a city (ADR 0335).

Made by `0242_roles.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | INTEGER | no |  | primary key |  |
| `email` | TEXT | no |  | → `staff.email` |  |
| `role` | TEXT | no |  |  | A built-in role's key (src/policy/roles.ts), or a row of roles. |
| `geography` | TEXT | no |  |  |  |
| `place` | TEXT | yes |  |  | The zone's or the city's name; NULL for national, which names no place. |
| `given_by` | TEXT | no |  |  |  |
| `given_at` | TEXT | no |  |  |  |

Indexes:

- `staff_roles_by_role`: on (`role`)
- `staff_roles_once`: unique on (`email`, `role`, `geography`, `null`)

## staff_service_tokens

The Access service tokens let in as every caller was before the Staff list, such as CI's (ADR 0109).

Made by `0069_staff_and_access.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `client_id` | TEXT | no |  | primary key | What Access sends as the token's common name. |
| `label` | TEXT | no |  |  |  |
| `added_by` | TEXT | no |  |  |  |
| `added_at` | TEXT | no |  |  |  |

## staff_tasks

A task ops wrote themselves on Tasks: what needs doing, the department it is for, the client it is about if any, its city, when it is due, who wrote it and who marked it done (ADR 0302).

Made by `0234_staff_tasks.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `department` | TEXT | no |  |  |  |
| `what` | TEXT | no |  |  |  |
| `person_id` | TEXT | yes |  | → `people.id` |  |
| `city` | TEXT | yes |  |  |  |
| `due_at` | TEXT | no |  |  |  |
| `created_by` | TEXT | no |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `done_at` | TEXT | yes |  |  |  |
| `done_by` | TEXT | yes |  |  |  |

Indexes:

- `staff_tasks_by_person`: on (`person_id`), where `person_id IS NOT NULL`
- `staff_tasks_open`: on (`department`, `created_at`), where `done_at IS NULL`

## standard_costs

What each first fit and replacement product costs us, from its date, for the margin figures until stock lots carry what was paid; an old row stays for the visits under it (ADR 0152).

Made by `0130_standard_costs.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `item` | TEXT | no |  | primary key |  |
| `tier` | TEXT | no |  | primary key |  |
| `cost` | INTEGER | no |  |  |  |
| `valid_from` | TEXT | no |  | primary key |  |
| `set_by` | TEXT | no |  |  |  |
| `set_at` | TEXT | no |  |  |  |

## step_send_backs

A landed step of a visit ops sent back to its technician with why; it lands again even after the close, which clears it (ADR 0246).

Made by `0204_step_send_backs.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `appointment_id` | TEXT | no |  | → `appointments.id` |  |
| `kind` | TEXT | no |  |  |  |
| `reason` | TEXT | no |  |  |  |
| `sent_by` | TEXT | no |  |  | The member of staff who sent it back, by their work e-mail; never shown on a phone. |
| `sent_at` | TEXT | no |  |  |  |
| `cleared_at` | TEXT | yes |  |  | When the step landed again, which clears it. |

Indexes:

- `step_send_backs_open`: unique on (`appointment_id`, `kind`), where `cleared_at IS NULL`
- `step_send_backs_visit`: on (`appointment_id`, `sent_at`)

## stock_balances

What each place holds of each consumable, and when it last counted it: the sum of its rows in `stock_movements`, kept by triggers as each is written (ADR 0087).

Made by `0053_balances_and_last_visits.sql`; changed by `0154_cycle_counts.sql`, `0182_counts_below_zero.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `consumable_code` | TEXT | no |  | primary key; → `consumables.code` |  |
| `place` | TEXT | no |  | primary key | 'central' for the central store; for a technician's kit, their ID. |
| `quantity` | INTEGER | no |  |  |  |
| `counted_at` | TEXT | yes |  |  | When the place last counted it; NULL if never. |

Indexes:

- `stock_balances_by_place`: on (`place`, `consumable_code`), where `quantity > 0`
- `stock_balances_counted`: on (`place`, `consumable_code`), where `quantity <> 0`

## stock_lot_balances

What each place holds of each lot: the sum of its rows in `stock_lot_moves`, kept by triggers as each is written (ADR 0157).

Made by `0135_stock_lots.sql`; changed by `0137_held_lots.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `lot_id` | TEXT | no |  | primary key; → `stock_lots.id` |  |
| `place` | TEXT | no |  | primary key |  |
| `quantity` | INTEGER | no |  |  |  |

Indexes:

- `stock_lot_balances_by_place`: on (`place`, `lot_id`)
- `stock_lot_balances_held`: on (`lot_id`, `place`), where `quantity > 0`

## stock_lot_moves

What each movement moved of each lot, soonest to expire first, at the movement's place (ADR 0157).

Made by `0135_stock_lots.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `movement_id` | TEXT | no |  | primary key; → `stock_movements.id` |  |
| `lot_id` | TEXT | no |  | primary key; → `stock_lots.id` |  |
| `place` | TEXT | no |  |  |  |
| `quantity` | INTEGER | no |  |  |  |

Triggers: `stock_lot_moves_balance`, `stock_lot_moves_taken_out`.

## stock_lots

Each lot of a stock code a delivery brought: the supplier's lot, or the day it was received, and the day it expires (ADR 0157).

Made by `0135_stock_lots.sql`; changed by `0138_stock_units.sql`, `0142_receipts.sql`, `0155_recalls.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `consumable_code` | TEXT | no |  | → `consumables.code` |  |
| `lot_code` | TEXT | no |  |  | The supplier's lot, as printed, or the day it was received where it carries none. |
| `expires_on` | TEXT | yes |  |  | India's date it expires on; null for one that does not. |
| `received_at` | TEXT | no |  |  |  |
| `label` | TEXT | yes |  |  | A lot's label, for its boxes: e.g. MM-LT-0000042-Q. |
| `label_serial` | INTEGER | yes |  |  |  |
| `landed_cost_paise` | INTEGER | yes |  |  |  |
| `recalled_at` | TEXT | yes |  |  | When a lot was recalled; it stays blocked after its recall is closed. |

Indexes:

- A `UNIQUE` constraint: unique on (`consumable_code`, `lot_code`)
- `stock_lots_by_label`: unique on (`label`)
- `stock_lots_by_label_serial`: unique on (`label_serial`)

## stock_movements

Every movement of a consumable into or out of the central store or a technician's kit, never changed; what a place holds is the sum of its rows (ADR 0087).

Made by `0049_consumables_and_stock.sql`; changed by `0053_balances_and_last_visits.sql`, `0133_stock_places.sql`, `0151_forecast.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `consumable_code` | TEXT | no |  | → `consumables.code` |  |
| `location` | TEXT | no |  |  |  |
| `technician_id` | TEXT | yes |  | → `technicians.id` | Whose kit; NULL for the central store. |
| `quantity` | INTEGER | no |  |  | Into the place, positive; out of it, negative. Only a count that matched is nought. |
| `reason` | TEXT | no |  |  |  |
| `transfer_id` | TEXT | yes |  |  | The two rows of one transfer share it. |
| `appointment_id` | TEXT | yes |  | → `appointments.id` | A job's use: the visit, and the technician's event that recorded it. |
| `job_event_id` | TEXT | yes |  | → `job_events.id` |  |
| `actor_kind` | TEXT | no |  |  | Who: a member of staff by their Access identity, or the technician by our ID. |
| `actor` | TEXT | no |  |  |  |
| `note` | TEXT | yes |  |  | Ops' own words: the supplier's note, what was lost. Never a client's name. |
| `created_at` | TEXT | no |  |  |  |
| `place_id` | TEXT | yes |  | → `stock_places.id` | A hub's or a stockroom's row names it; the warehouse's and a kit's leave it null, as every row before. |

Indexes:

- `stock_movements_by_job`: on (`appointment_id`), where `reason = 'used'`
- `stock_movements_held`: on (`technician_id`, `consumable_code`)
- `stock_movements_latest`: on (`created_at`)
- `stock_movements_used`: unique on (`job_event_id`, `consumable_code`), where `reason = 'used'`
- `stock_movements_used_by_day`: on (`created_at`), where `reason = 'used'`

Triggers: `stock_movements_balance`, `stock_movements_no_update`, `stock_movements_taken_out`.

## stock_places

Where stock is kept, as a tree: the national warehouse, zone hubs, city stockrooms and a kit for each technician, which a trigger adds with them (ADR 0155).

Made by `0133_stock_places.sql`; changed by `0307_supplier_figures_and_delivery_place.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `kind` | TEXT | no |  |  |  |
| `name` | TEXT | yes |  |  | A kit is named by its technician. |
| `parent_id` | TEXT | yes |  | → `stock_places.id` |  |
| `zone` | TEXT | yes |  | → `zones.name` | A hub's zone; a stockroom's city. A kit is in its technician's city. |
| `city` | TEXT | yes |  | → `cities.name` |  |
| `technician_id` | TEXT | yes |  |  | A kit's technician, whose ID it shares. No foreign key: the code before this release deletes a technician added by mistake without knowing of kits, so a kit can outlive its technician, and reads leave such a kit out. |
| `active` | INTEGER | no | `1` |  |  |
| `created_by` | TEXT | no |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `delivery_address` | TEXT | yes |  |  | A hub's or stockroom's address for deliveries, as the lines printed on a purchase order. The warehouse's is the letterhead's own. |

Indexes:

- `stock_places_by_parent`: on (`parent_id`)

## stock_risks

Each fit booked ahead found with no hair system in its city, or no profile to match one by, and when it was no longer at risk (ADR 0178).

Made by `0150_stock_risks.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `appointment_id` | TEXT | no |  | primary key; → `appointments.id` |  |
| `consumable_code` | TEXT | yes |  |  | The stock code it needs; NULL where the client has no profile to match one by. |
| `city` | TEXT | yes |  |  |  |
| `found_at` | TEXT | no |  |  |  |
| `cleared_at` | TEXT | yes |  |  |  |

Indexes:

- `stock_risks_open`: on (`found_at`), where `cleared_at IS NULL`

## stock_transfers

Each transfer sent to a warehouse, a hub or a stockroom: what left, from where, to where, and whether it arrived, in full or short, or was sent back (ADR 0158).

Made by `0136_stock_transfers.sql`; changed by `0266_tools_and_kits.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `consumable_code` | TEXT | no |  | → `consumables.code` |  |
| `quantity` | INTEGER | no |  |  |  |
| `from_place` | TEXT | no |  | → `stock_places.id` |  |
| `to_place` | TEXT | no |  | → `stock_places.id` |  |
| `state` | TEXT | no |  |  |  |
| `received_quantity` | INTEGER | yes |  |  | What arrived; short of the quantity sent where some was lost on the way. |
| `note` | TEXT | yes |  |  | Ops' own words on what arrived. Never a client's name. |
| `sent_by` | TEXT | no |  |  |  |
| `sent_at` | TEXT | no |  |  |  |
| `settled_by` | TEXT | yes |  |  |  |
| `settled_at` | TEXT | yes |  |  |  |
| `settlement_id` | TEXT | yes |  |  | The settling request's own token, which the rows written with the settlement test for. |
| `delivery_id` | TEXT | yes |  | → `kit_deliveries.id` |  |
| `shortfall` | TEXT | yes |  |  | What its technician marked not received: open until ops find it back in the warehouse, or lost. |

Indexes:

- `stock_transfers_by_delivery`: on (`delivery_id`), where `delivery_id IS NOT NULL`
- `stock_transfers_in_transit`: on (`sent_at`), where `state = 'in_transit'`
- `stock_transfers_short`: on (`to_place`), where `shortfall = 'open'`

## stock_unit_events

Each unit's history, only ever added to: the state it moved into, where, and by which movement (ADR 0161).

Made by `0138_stock_units.sql`; changed by `0148_custom_reservations.sql`, `0266_tools_and_kits.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `unit_id` | TEXT | no |  | → `stock_units.id` |  |
| `at` | TEXT | no |  |  |  |
| `state` | TEXT | no |  |  |  |
| `place` | TEXT | yes |  |  |  |
| `movement_id` | TEXT | yes |  |  |  |
| `transfer_id` | TEXT | yes |  |  |  |
| `appointment_id` | TEXT | yes |  |  |  |
| `actor` | TEXT | no |  |  |  |
| `note` | TEXT | yes |  |  | Why a tool went for repair. |

Indexes:

- `stock_unit_events_by_movement`: on (`movement_id`), where `movement_id IS NOT NULL`
- `stock_unit_events_by_unit`: on (`unit_id`, `at`)

## stock_units

Each hair system piece labelled: its label, stock code and lot, and where it is now, held at a place, in transit, fitted or gone (ADR 0161).

Made by `0138_stock_units.sql`; changed by `0148_custom_reservations.sql`, `0155_recalls.sql`, `0232_made_to_order_task_indexes.sql`, `0266_tools_and_kits.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `code` | TEXT | no |  |  | The label on the piece and in its QR code, e.g. MM-STA-0000123-K; a piece fitted keeps it as its piece code. |
| `serial` | INTEGER | no |  |  |  |
| `consumable_code` | TEXT | no |  | → `consumables.code` |  |
| `lot_id` | TEXT | yes |  | → `stock_lots.id` |  |
| `state` | TEXT | no |  |  |  |
| `place` | TEXT | yes |  |  | The place holding it, or one in transit is going to; null once it has left the stock. |
| `transfer_id` | TEXT | yes |  | → `stock_transfers.id` |  |
| `appointment_id` | TEXT | yes |  |  | The visit it was fitted on, or came off at. |
| `labelled_at` | TEXT | no |  |  |  |
| `moved_at` | TEXT | no |  |  |  |
| `custom_order_id` | TEXT | yes |  | → `custom_orders.id` | A custom order's piece reserved to its client (docs/decisions/0175-custom-pieces-reserved.md): the unit a receipt of its order's line labels names the custom order, and never joins free stock. |
| `cost_paise` | INTEGER | yes |  |  | A tool's own: what it cost (NULL, what its item costs) and India's date it was bought (NULL, the day it was labelled); since when it is in repair; when its technician last said they have it, and since when that they do not. |
| `bought_on` | TEXT | yes |  |  |  |
| `repair_since` | TEXT | yes |  |  |  |
| `checked_at` | TEXT | yes |  |  |  |
| `missed_at` | TEXT | yes |  |  |  |

Indexes:

- A `UNIQUE` constraint: unique on (`code`)
- A `UNIQUE` constraint: unique on (`serial`)
- `stock_units_by_item`: on (`consumable_code`)
- `stock_units_by_lot`: on (`lot_id`), where `lot_id IS NOT NULL`
- `stock_units_by_transfer`: on (`transfer_id`), where `transfer_id IS NOT NULL`
- `stock_units_by_visit`: on (`appointment_id`), where `appointment_id IS NOT NULL`
- `stock_units_custom_held`: on (`custom_order_id`), where `state = 'held' AND custom_order_id IS NOT NULL`
- `stock_units_held`: on (`place`, `consumable_code`), where `state = 'held'`
- `stock_units_missed`: on (`place`), where `missed_at IS NOT NULL`
- `stock_units_reserved`: on (`custom_order_id`), where `custom_order_id IS NOT NULL`

## storage_meter

What the apps' two buckets, client-photos and referral-cards, hold together: one row, the sum of `stored_objects` kept beside it, and the last mark of the share ops were told of (ADR 0093); and the last mark of the database's own size they were told of.

Made by `0055_storage_meter.sql`; changed by `0072_database_size_told.sql`, `0164_storage_growth_by_day.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | INTEGER | no |  | primary key |  |
| `bytes` | INTEGER | no |  |  |  |
| `told_percent` | INTEGER | no | `0` |  |  |
| `database_told_percent` | INTEGER | no | `0` |  |  |
| `growth_date` | TEXT | yes |  |  |  |
| `growth_from_bytes` | INTEGER | yes |  |  |  |

## stored_objects

Each object client-photos and referral-cards hold, and its size, written as it is stored and deleted as it is, so the storage meter never counts one twice (ADR 0093).

Made by `0055_storage_meter.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `key` | TEXT | no |  | primary key |  |
| `bytes` | INTEGER | no |  |  |  |

## supplier_claims

Each claim on a supplier: what arrived damaged or failed its check, or a returned piece in warranty, and whether it was sent, credited, replaced, rejected or withdrawn (ADR 0169).

Made by `0144_supplier_claims.sql`; changed by `0145_stock_photos.sql`, `0146_vendor_credits.sql`, `0224_claim_failed_points.sql`, `0226_qc_points.sql`, `0300_books_refused.sql`, `0312_claim_notes_apart.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `number` | INTEGER | no |  |  |  |
| `supplier_id` | TEXT | no |  | → `suppliers.id` |  |
| `consumable_code` | TEXT | no |  | → `consumables.code` |  |
| `quantity` | INTEGER | no |  |  |  |
| `reason` | TEXT | no |  |  |  |
| `receipt_line_id` | TEXT | no |  | → `receipt_lines.id` |  |
| `unit_id` | TEXT | yes |  | → `stock_units.id` | The returned piece a warranty claim is for. |
| `unit_price` | INTEGER | no |  |  | One unit's price on the order, in the order's currency's smallest unit. |
| `currency` | TEXT | no |  |  |  |
| `state` | TEXT | no |  |  |  |
| `outcome` | TEXT | yes |  |  |  |
| `credit_amount` | INTEGER | yes |  |  |  |
| `note` | TEXT | yes |  |  |  |
| `drafted_by` | TEXT | no |  |  |  |
| `drafted_at` | TEXT | no |  |  |  |
| `sent_by` | TEXT | yes |  |  |  |
| `sent_at` | TEXT | yes |  |  |  |
| `decided_by` | TEXT | yes |  |  |  |
| `decided_at` | TEXT | yes |  |  |  |
| `change_id` | TEXT | yes |  |  |  |
| `photo_id` | TEXT | yes |  |  |  |
| `books_credit_id` | TEXT | yes |  |  | Vendor credits in Zoho Books (docs/decisions/0171-vendor-credits.md): each claim settled as a credit made a vendor credit on its supplier's vendor, once, tried again an hour after a failure. |
| `books_checked_at` | TEXT | yes |  |  |  |
| `failed_points` | TEXT | yes |  |  | A JSON array of the IDs of the checks failed (src/domain/purchasing/qc-points.ts); null for any other claim, or one made before. |
| `failed_point_names` | TEXT | yes |  |  | A JSON array of the points' names as they read when the claim was drafted; null where failed_points is. |
| `books_refused` | TEXT | yes |  |  | What Books said when it last refused the claim's vendor credit; null once the credit is made. |
| `note_sent` | TEXT | yes |  |  | What the supplier was told as it was sent. |
| `note_settled` | TEXT | yes |  |  | What was written as it was settled. |
| `note_withdrawn` | TEXT | yes |  |  | Why it was withdrawn. |

Indexes:

- A `UNIQUE` constraint: unique on (`number`)
- `supplier_claims_by_receipt_line`: unique on (`receipt_line_id`, `reason`), where `unit_id IS NULL`
- `supplier_claims_by_supplier`: on (`supplier_id`)
- `supplier_claims_by_unit`: unique on (`unit_id`), where `unit_id IS NOT NULL`
- `supplier_claims_open`: on (`number`), where `state IN ('drafted', 'sent')`
- `supplier_claims_to_credit`: on (`decided_at`), where `outcome = 'credit' AND books_credit_id IS NULL`

## supplier_items

What each supplier supplies of a stock code: their code, price of one SKU in their currency and its GST, pack, minimum order and lead time (ADR 0165, ADR 0372).

Made by `0140_suppliers.sql`; changed by `0263_skus_and_supplier_gst.sql`, `0307_supplier_figures_and_delivery_place.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `supplier_id` | TEXT | no |  | primary key; → `suppliers.id` |  |
| `consumable_code` | TEXT | no |  | primary key; → `consumables.code` |  |
| `their_code` | TEXT | yes |  |  |  |
| `pack_size` | INTEGER | no |  |  |  |
| `minimum_order` | INTEGER | no |  |  |  |
| `updated_at` | TEXT | no |  |  |  |
| `gst_percent` | INTEGER | no | `0` |  |  |
| `unit_price` | INTEGER | yes |  |  | One unit's price in the supplier's currency, in its smallest unit: paise for rupees, cents for dollars. |
| `lead_time_days` | INTEGER | yes |  |  |  |

Indexes:

- `supplier_items_by_code`: on (`consumable_code`)

## suppliers

Each supplier we buy stock from: its terms, currency and warranty, retired, never deleted (ADR 0165).

Made by `0140_suppliers.sql`; changed by `0143_books_bills.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `name` | TEXT | no |  |  |  |
| `gstin` | TEXT | yes |  |  | India's GST number; null for a supplier abroad, or one not registered. |
| `country` | TEXT | no |  |  | ISO 3166 alpha-2, and the ISO 4217 currency its invoices are in, which its prices are kept in. |
| `currency` | TEXT | no |  |  |  |
| `contact_name` | TEXT | yes |  |  |  |
| `contact_phone` | TEXT | yes |  |  |  |
| `contact_email` | TEXT | yes |  |  |  |
| `payment_terms_days` | INTEGER | no |  |  |  |
| `warranty_days` | INTEGER | no |  |  | How long after a piece is fitted the supplier takes it back if it fails; nought for none. |
| `retired_at` | TEXT | yes |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `updated_at` | TEXT | no |  |  |  |
| `books_vendor_id` | TEXT | yes |  |  | Bills in Zoho Books (docs/decisions/0168-bills-in-books.md): each supplier with a receipt to bill made a Books vendor, and each receipt a bill, once, each tried again an hour after a failure. |
| `books_checked_at` | TEXT | yes |  |  |  |

Indexes:

- `suppliers_by_name`: unique on (`name`)

## targets

Each month's target for a city, by measure, as set on the console's Targets page; set again, it is replaced (ADR 0154).

Made by `0131_targets.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `month` | TEXT | no |  | primary key |  |
| `city` | TEXT | no |  | primary key; → `cities.name` |  |
| `measure` | TEXT | no |  | primary key |  |
| `target` | INTEGER | no |  |  |  |
| `set_by` | TEXT | no |  |  |  |
| `set_at` | TEXT | no |  |  |  |

## task_closures

A task on the Tasks board ops closed without doing its thing, a visit left partly done alone, with why, who and when, by the task's group and its row's id (ADR 0092).

Made by `0056_task_owners.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `task_group` | TEXT | no |  |  |  |
| `subject_id` | TEXT | no |  |  |  |
| `reason` | TEXT | yes |  |  | Ops' own words about the client's visit; NULL once the client is erased. |
| `closed_by` | TEXT | no |  |  |  |
| `closed_at` | TEXT | no |  |  |  |

Indexes:

- A `UNIQUE` constraint: unique on (`task_group`, `subject_id`)

## task_exits

Each task that left the Tasks board: its group, row and episode, the client it was about, how it left and who cleared it, and when, which Tasks' Done view lists (ADR 0434).

Made by `0305_task_exits.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `task_group` | TEXT | no |  |  |  |
| `subject_id` | TEXT | no |  |  | The task's row and episode, as the board names it; with the group, which task it was. |
| `episode` | TEXT | no |  |  |  |
| `person_id` | TEXT | yes |  | → `people.id` | The client it was about; NULL for a task about nobody. |
| `subject` | TEXT | yes |  |  | The task's line as the board said it: the client's name, or what a task about nobody named. Blanked on erasure. |
| `city` | TEXT | yes |  |  | The city the board had it in; NULL where none is known. Done is kept to the places a login sees. |
| `opened_at` | TEXT | yes |  |  |  |
| `facts` | TEXT | yes |  |  | What the task turned on, as the board's facts (JSON), and when it fell due: its second line in Done. NULL where the look wrote the exit, which reads no task. The facts are blanked on erasure. |
| `due` | TEXT | yes |  |  |  |
| `how` | TEXT | no |  |  |  |
| `reason` | TEXT | yes |  |  | Closed by hand: the reason given. |
| `closed_by` | TEXT | yes |  |  | A member of staff's e-mail; 'client' where the client did it, 'technician:' and their ID where a technician did; NULL where nobody did. |
| `closed_at` | TEXT | no |  |  |  |

Indexes:

- `task_exits_by_close`: on (`closed_at`)
- `task_exits_by_person`: on (`person_id`, `closed_at`)
- `task_exits_by_task`: on (`task_group`, `subject_id`, `episode`, `closed_at`)

## task_owners

The member of staff a task on the Tasks board is theirs, by Access e-mail, by the task's group, its row's id and, where that row can be a new task again, its episode; a task with no row for it is nobody's (ADR 0092).

Made by `0056_task_owners.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `task_group` | TEXT | no |  | primary key |  |
| `subject_id` | TEXT | no |  | primary key |  |
| `episode` | TEXT | no |  |  |  |
| `owner` | TEXT | no |  |  |  |
| `assigned_by` | TEXT | no |  |  |  |
| `assigned_at` | TEXT | no |  |  |  |

## task_snoozes

A task on the Tasks board snoozed until a moment, off the board and its counts until then, by the task's group, its row's id and its episode (ADR 0303).

Made by `0235_task_snoozes.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `task_group` | TEXT | no |  | primary key |  |
| `subject_id` | TEXT | no |  | primary key |  |
| `episode` | TEXT | no |  |  |  |
| `task_since` | TEXT | no |  |  |  |
| `until` | TEXT | no |  |  |  |
| `snoozed_by` | TEXT | no |  |  |  |
| `snoozed_at` | TEXT | no |  |  |  |

Indexes:

- `task_snoozes_until`: on (`until`)

## task_spans

Each task the Tasks board has held, by its group, row and episode: the city the board had it in, when it opened and the night it was first found gone, from which the reporting copy counts Care cases (ADR 0147).

Made by `0126_task_spans.sql`; changed by `0290_task_spans_by_subject.sql`, `0305_task_exits.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `task_group` | TEXT | no |  |  |  |
| `subject_id` | TEXT | no |  |  | The task's row and episode, as the board names it; with the group, which task it is. |
| `episode` | TEXT | no |  |  |  |
| `city` | TEXT | yes |  |  | The client's city when it opened; NULL where none is known. |
| `opened_at` | TEXT | no |  |  |  |
| `closed_at` | TEXT | yes |  |  |  |
| `person_id` | TEXT | yes |  | → `people.id` | Whose each task is, so a look that finds one gone can say who it was about. |

Indexes:

- `task_spans_by_close`: on (`closed_at`)
- `task_spans_by_person`: on (`person_id`)
- `task_spans_by_subject`: on (`subject_id`)
- `task_spans_open`: unique on (`task_group`, `subject_id`, `episode`), where `closed_at IS NULL`

## tech_alert_kinds_off

The kinds of alert a technician turned off; every kind is on until then (ADR 0250).

Made by `0209_tech_alerts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `technician_id` | TEXT | no |  | primary key; → `technicians.id` |  |
| `kind` | TEXT | no |  | primary key |  |
| `set_at` | TEXT | no |  |  |  |

## tech_alerts

A technician's alerts, the inbox the phone reads over the last seven days: time to leave, the day ahead, a job moved, called off or given to another, running over, and a kit or items sent or a request declined; when each was pushed and read (ADR 0250, ADR 0378).

Made by `0209_tech_alerts.sql`; changed by `0267_kit_alerts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `technician_id` | TEXT | no |  | → `technicians.id` |  |
| `kind` | TEXT | no |  |  |  |
| `appointment_id` | TEXT | yes |  | → `appointments.id` | The job it is about: for the day ahead, the day's first; NULL for the kit's. |
| `date` | TEXT | no |  |  | India's date the alert is for: the job's day, the day ahead's, or the day the kit's was sent. |
| `starts_at` | TEXT | yes |  |  | The job's start, or the day ahead's first; and a moved job's start before the move. |
| `was_starts_at` | TEXT | yes |  |  |  |
| `leave_by` | TEXT | yes |  |  | Time to leave: when to set off, and the drive. |
| `drive_minutes` | INTEGER | yes |  |  |  |
| `finish_by` | TEXT | yes |  |  | Running over: when the job under way must be done to reach this one on time. |
| `jobs` | INTEGER | yes |  |  | The day ahead: how many jobs it holds. |
| `once_key` | TEXT | no |  |  | One alert of a kind for a job, a day, a move to a time, a delivery or a request. |
| `sent_at` | TEXT | no |  |  |  |
| `pushed_at` | TEXT | yes |  |  | When the push went; NULL while it is to go. |
| `read_at` | TEXT | yes |  |  |  |
| `note` | TEXT | yes |  |  | A request declined: why, in ops' words. |

Indexes:

- A `UNIQUE` constraint: unique on (`technician_id`, `once_key`)
- `tech_alerts_by_time`: on (`sent_at`)
- `tech_alerts_inbox`: on (`technician_id`, `sent_at`)

## technician_devices

The phones technicians work from, each bound to a session and revocable by ops (ADR 0052).

Made by `0026_field_operations.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `technician_id` | TEXT | no |  | → `technicians.id` |  |
| `device_id` | TEXT | no |  |  | The app's own ID for the phone, kept in its storage. Never a hardware serial. |
| `session_id` | TEXT | yes |  | → `sessions.id` | The session it logged in with (migration 0007); NULL once that session ended. |
| `label` | TEXT | yes |  |  | What the browser said it was at login, e.g. "Chrome on Android". |
| `created_at` | TEXT | no |  |  |  |
| `last_seen_at` | TEXT | no |  |  |  |
| `revoked_at` | TEXT | yes |  |  |  |
| `revoked_by` | TEXT | yes |  |  | The Access identity of the ops user who revoked it (ADR 0031). |
| `wiped_at` | TEXT | yes |  |  | When the device confirmed it had dropped its cached jobs. |

Indexes:

- A `UNIQUE` constraint: unique on (`technician_id`, `device_id`)
- `technician_devices_by_session`: on (`session_id`)

## technician_grades

A technician's pay grade from a day on, so each visit is paid on the grade held on its day (ADR 0311).

Made by `0238_technician_grades.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `technician_id` | TEXT | no |  | primary key; → `technicians.id` |  |
| `grade_id` | TEXT | yes |  | → `pay_grades.id` |  |
| `effective_from` | TEXT | no |  | primary key | India's date it applies from. |
| `set_by` | TEXT | no |  |  |  |
| `set_at` | TEXT | no |  |  |  |

Indexes:

- `technician_grades_grade`: on (`grade_id`)

## technician_hours

A technician's own week: a row for each day they work, with its hours. One with no rows works their city's hours every day (ADR 0210).

Made by `0187_technician_days.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `technician_id` | TEXT | no |  | primary key; → `technicians.id` |  |
| `weekday` | INTEGER | no |  | primary key |  |
| `starts` | TEXT | no |  |  |  |
| `ends` | TEXT | no |  |  |  |
| `set_by` | TEXT | no |  |  |  |
| `set_at` | TEXT | no |  |  |  |

## technician_leave

A technician's leave, in whole days or between two times of one day, which the clash check reads beside `slot_claims` (ADR 0062, ADR 0210).

Made by `0034_leave_and_asked_window.sql`; changed by `0090_board_version.sql`, `0187_technician_days.sql`, `0244_hr_sync.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `technician_id` | TEXT | no |  | → `technicians.id` |  |
| `from_date` | TEXT | no |  |  | Inclusive, both of them: a single day's leave has the same date twice. |
| `to_date` | TEXT | no |  |  |  |
| `note` | TEXT | yes |  |  | Why, in ops' own words, for whoever reads the board later. Never a medical detail. |
| `actor` | TEXT | no |  |  | The Access identity of the ops user who recorded it, and of whoever took it back (ADR 0031). |
| `created_at` | TEXT | no |  |  |  |
| `cancelled_at` | TEXT | yes |  |  |  |
| `cancelled_by` | TEXT | yes |  |  |  |
| `from_time` | TEXT | yes |  |  | Leave over part of one day: the times it runs between, both NULL for whole days. |
| `to_time` | TEXT | yes |  |  |  |
| `leave_type` | TEXT | yes |  |  | The kind of leave, as Frappe counts balances; NULL for leave recorded before types, sent as casual. |
| `hr_synced_at` | TEXT | yes |  |  | When the leave, or its taking back, last reached Frappe; NULL while it waits. |
| `hr_queued_at` | TEXT | yes |  |  | When it began waiting to reach Frappe; NULL for leave from before the sync, which is never sent. |
| `hr_error` | TEXT | yes |  |  | Why Frappe last refused it, in Frappe's words; NULL once it reached Frappe. |
| `hr_tried_at` | TEXT | yes |  |  | When Frappe last refused it, so the hourly retries take the least lately tried first; NULL once it reached Frappe. |

Indexes:

- `technician_leave_by_technician`: on (`technician_id`, `from_date`)
- `technician_leave_hr_waiting`: on (`hr_queued_at`), where `hr_synced_at IS NULL AND hr_queued_at IS NOT NULL`

Triggers: `technician_leave_board_added`, `technician_leave_board_changed`.

## technician_updates

A technician's word to the client from the job card: on the way, at the gate, or running late, sent from our number (ADR 0145).

Made by `0125_technician_updates.sql`; changed by `0328_flow_starts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `appointment_id` | TEXT | no |  | → `appointments.id` |  |
| `technician_id` | TEXT | no |  |  |  |
| `preset` | TEXT | no |  |  |  |
| `minutes` | INTEGER | yes |  |  | How many minutes away, or late; NULL at the gate. |
| `written_at` | TEXT | no |  |  | When the phone queued it, from its event ID. |
| `created_at` | TEXT | no |  |  |  |

Indexes:

- `technician_updates_by_time`: on (`created_at`)
- `technician_updates_by_visit`: on (`appointment_id`, `written_at`)

## technicians

Each technician: name, initials, mobile number, zone and city, as ops keep them on the Technicians page. `fsm_id` is the ID FSM gave a technician it once held, otherwise one of ours. `city` places them for staff access (ADR 0032, ADR 0052, ADR 0109, ADR 0110).

Made by `0011_fsm_mirror.sql`; changed by `0027_pieces_and_zones.sql`, `0046_hand_written_technicians.sql`, `0081_technician_city.sql`, `0090_board_version.sql`, `0097_technician_sign_in_stopped.sql`, `0106_technician_test_record.sql`, `0107_city_blackouts_and_fitters.sql`, `0108_technician_pay.sql`, `0133_stock_places.sql`, `0187_technician_days.sql`, `0199_technician_reach.sql`, `0201_trigger_clocks.sql`, `0223_technician_training.sql`, `0228_technician_radius.sql`, `0236_technician_start.sql`, `0244_hr_sync.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `fsm_id` | TEXT | no |  |  |  |
| `name` | TEXT | no |  |  |  |
| `initials` | TEXT | no |  |  |  |
| `active` | INTEGER | no |  |  |  |
| `updated_at` | TEXT | no |  |  |  |
| `zone` | TEXT | yes |  |  | The zone migration 0026 left for the code that reads it: the dispatch board groups technicians by it, and FSM calls it a territory. NULL until each technician has one there (docs/open-points.md, item 12). |
| `mobile_e164` | TEXT | yes |  |  | The technician's own number, as ops keep it on the Technicians page, which they sign in with by a one-time code, the same flow as clients' but a separate role (src/routes/tech/auth.ts). NULL for a technician with no number, who then cannot sign in. |
| `hand_written` | INTEGER | no | `0` |  |  |
| `city` | TEXT | yes |  | → `cities.name` |  |
| `sign_in_stopped_at` | TEXT | yes |  |  |  |
| `test_record` | INTEGER | no | `0` |  |  |
| `fits_trained` | INTEGER | no | `0` |  |  |
| `pay_grade_id` | TEXT | yes |  | → `pay_grades.id` |  |
| `home_label` | TEXT | yes |  |  | Where a technician's day starts: the place ops chose for them, its name as Google gave it, and its coordinate. |
| `home_place_id` | TEXT | yes |  |  |  |
| `home_lat` | REAL | yes |  |  |  |
| `home_lng` | REAL | yes |  |  |  |
| `reach_min` | INTEGER | yes |  |  | How far a technician goes from home, in minutes of driving by the estimate booking plans with (docs/decisions/0223-reach-from-home.md). Null takes the ops setting's. |
| `training_end_date` | TEXT | yes |  |  | The day the training is expected to end, which the console shows; null once ops mark it done, or never in training. |
| `radius_km` | INTEGER | yes |  |  | How far a technician goes from home, in straight-line km (docs/decisions/0289-who-takes-a-visit.md); null takes the ops setting's. It replaces reach_min, minutes of driving, which stays until the release before it has gone. A technician's own reach becomes the km it covered, the drive estimate's defaults run backwards: (minutes less ten to park) at 24 km/h, over a road 40% longer than the straight line, so 45 minutes is 10 km. |
| `start_date` | TEXT | yes |  |  | The day they started with us; null where it was never given. |
| `hr_employee` | TEXT | yes |  |  | The Frappe employee a technician is, e.g. HR-EMP-00002; NULL until linked. |
| `hr_relieving_date` | TEXT | yes |  |  | India's date Frappe says they leave on, their last day; they are switched off the day after. NULL for none. |

Indexes:

- A `UNIQUE` constraint: unique on (`fsm_id`)
- `technicians_by_mobile`: on (`mobile_e164`)
- `technicians_hr_employee`: unique on (`hr_employee`), where `hr_employee IS NOT NULL`

Triggers: `technicians_board_added`, `technicians_board_changed`, `technicians_kit`.

## terms_acceptances

Each time a person agreed to the terms and the privacy policy as they booked: the versions, where and when. Rows are only ever added.

Made by `0191_terms_acceptances.sql`; changed by `0279_two_records_one_client.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `terms_version` | TEXT | no |  |  |  |
| `privacy_version` | TEXT | no |  |  |  |
| `source` | TEXT | no |  |  |  |
| `ip_hash` | TEXT | yes |  |  | A one-way hash of the network address it was given from, as a consent keeps. |
| `created_at` | TEXT | no |  |  |  |

Indexes:

- `terms_acceptances_person`: on (`person_id`, `created_at`)

Triggers: `terms_acceptances_no_delete`, `terms_acceptances_no_update`.

## touches

Everything that reached us carrying where it came from, a page of the site, a WhatsApp chat or a call, with its channel by the rule; a person's once their number names it (ADR 0288).

Made by `0227_attribution.sql`; changed by `0285_instagram.sql`, `0287_touches_by_link_person.sql`, `0349_a_landing_on_screen.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `at` | TEXT | no |  |  |  |
| `visitor_id` | TEXT | yes |  | → `visitors.id` |  |
| `person_id` | TEXT | yes |  | → `people.id` |  |
| `mobile_e164` | TEXT | yes |  |  | A chat's number while no person has it: the touch becomes theirs once Care save or link the chat. |
| `utm_source` | TEXT | yes |  |  |  |
| `utm_medium` | TEXT | yes |  |  |  |
| `utm_campaign` | TEXT | yes |  |  |  |
| `utm_content` | TEXT | yes |  |  |  |
| `utm_term` | TEXT | yes |  |  |  |
| `gclid` | TEXT | yes |  |  |  |
| `gbraid` | TEXT | yes |  |  |  |
| `wbraid` | TEXT | yes |  |  |  |
| `fbclid` | TEXT | yes |  |  |  |
| `fbc` | TEXT | yes |  |  | Meta's cookies as the browser had them, or the click cookie built from fbclid. |
| `fbp` | TEXT | yes |  |  |  |
| `ctwa_clid` | TEXT | yes |  |  | A click-to-WhatsApp ad's click ID, ad and post, from the chat's first message. |
| `ad_source_id` | TEXT | yes |  |  |  |
| `ad_source_url` | TEXT | yes |  |  |  |
| `referrer` | TEXT | yes |  |  |  |
| `landing_path` | TEXT | yes |  |  |  |
| `invite_code` | TEXT | yes |  |  | A friend's or a partner's code (?ref, /r/:code), as it was given. |
| `code_kind` | TEXT | yes |  |  | The code of ours it carried, where it was one: a friend's, a partner's or a society's. |
| `link_id` | TEXT | yes |  | → `campaign_links.id` |  |
| `declared_channel` | TEXT | yes |  |  | What a call was put under, and by whom: ops now, a tracking number later. |
| `declared_by` | TEXT | yes |  |  |  |
| `channel` | TEXT | no |  |  | The touch's channel by the rule (src/policy/channels.ts). |
| `campaign_signal` | INTEGER | no |  |  | 1 where a campaign put something in it: only such a touch moves the last touch. |
| `ad_consent` | TEXT | yes |  |  | The visitor's answer to the site's cookie bar: null while unanswered. Denied sends Meta neither cookie nor address. |
| `ad_notice` | TEXT | yes |  |  | The version of the line /book's first step shows on Google and Meta (src/config/notices.ts, AD_NOTICE), where the touch is that step's; its time is the touch's own. |
| `user_agent` | TEXT | yes |  |  | For Meta's match only, never shown; cleared 90 days on. |
| `client_ip` | TEXT | yes |  |  |  |
| `landing_key` | TEXT | yes |  |  | A page's own mark for its landing, the moment the browser kept it: a landing sent again is one touch. |
| `via` | TEXT | yes |  |  | How it reached us: a page of the site, a WhatsApp chat, a call ops took. |
| `on_screen` | INTEGER | yes |  |  | Whether the landing's page was ever on screen, as the page told it: 1 or 0; NULL where it is not known, as for a landing told before pages said so, and for a chat's, a call's or a lead's own touch. |

Indexes:

- `touches_by_link`: on (`link_id`), where `link_id IS NOT NULL`
- `touches_by_link_person`: on (`link_id`, `person_id`)
- `touches_by_person`: on (`person_id`, `at`), where `person_id IS NOT NULL`
- `touches_by_visitor`: on (`visitor_id`, `at`), where `visitor_id IS NOT NULL`
- `touches_one_per_landing`: unique on (`visitor_id`, `landing_key`), where `landing_key IS NOT NULL`
- `touches_unclaimed_by_mobile`: on (`mobile_e164`), where `person_id IS NULL AND mobile_e164 IS NOT NULL`
- `touches_with_address`: on (`at`), where `client_ip IS NOT NULL OR user_agent IS NOT NULL`

## tryon_jobs

One try-on render: the photograph, the look, the provider's job and the result (ADR 0014, ADR 0015).

Made by `0003_tryon.sql`; changed by `0037_cron_indexes.sql`, `0045_kept_try_ons.sql`, `0074_number_codes.sql`, `0171_tryon_on_youcam.sql`, `0221_refused_messages.sql`, `0253_tryon_look_shared.sql`, `0254_tryon_ad_consent.sql`, `0268_a_look_asked_for_in_whatsapp.sql`, `0274_leads_from_whatsapp.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `created_at` | TEXT | no |  |  |  |
| `upload_key` | TEXT | no |  |  | The photo in the UPLOADS bucket. A second look reuses its first look's key. |
| `uploaded_at` | TEXT | yes |  |  |  |
| `upload_deleted_at` | TEXT | yes |  |  |  |
| `parent_job_id` | TEXT | yes |  | → `tryon_jobs.id` | The first look of this photo, for a second or later look; NULL otherwise. |
| `stage` | TEXT | yes |  |  | Chosen at generate. |
| `preset` | TEXT | yes |  |  |  |
| `hair_color` | TEXT | yes |  |  |  |
| `endpoint` | TEXT | yes |  |  |  |
| `provider_color` | TEXT | yes |  |  | The colour sent to the provider, and why: 'as_detected', or the UNKNOWN_COLOR_ROUTE taken. |
| `color_route` | TEXT | yes |  |  |  |
| `state` | TEXT | no |  |  |  |
| `submit_started_at` | TEXT | yes |  |  | The render. submit_started_at is claimed before submitting, so a job is never submitted (and billed) twice. |
| `submit_attempts` | INTEGER | no | `0` |  |  |
| `submitted_at` | TEXT | yes |  |  |  |
| `provider_task_id` | TEXT | yes |  |  |  |
| `provider_result_url` | TEXT | yes |  |  | Kept before downloading: the image is billed on generation, and this URL is the only way back to it for 24 hours. |
| `provider_result_expires_at` | TEXT | yes |  |  |  |
| `download_attempts` | INTEGER | no | `0` |  |  |
| `download_attempted_at` | TEXT | yes |  |  |  |
| `result_key` | TEXT | yes |  |  |  |
| `failure_code` | TEXT | yes |  |  |  |
| `provider_error_detail` | TEXT | yes |  |  | The provider's error, with the API key scrubbed out. Never shown to the customer. |
| `latency_ms` | INTEGER | yes |  |  |  |
| `person_id` | TEXT | yes |  | → `people.id` | Who, once the gate is passed (or the session that asked for a second look). |
| `lead_id` | TEXT | yes |  | → `leads.id` |  |
| `session_id` | TEXT | yes |  |  |  |
| `claimed_at` | TEXT | yes |  |  |  |
| `expires_at` | TEXT | yes |  |  | When the result is deleted: 30 days after it is ready. |
| `photo_consent_version` | TEXT | no |  |  | The photo consent, given before the upload. Copied into consents at claim. |
| `photo_consent_at` | TEXT | no |  |  |  |
| `ip_hash` | TEXT | no |  |  |  |
| `request_id` | TEXT | no |  |  |  |
| `copy_key` | TEXT | yes |  |  | The photograph's small copy in the client-photos bucket (tryons/<job>/before.jpg), from its upload until the sweeper deletes it: with the photograph, with the look, or never once the try-on is kept. Blank once deleted. |
| `kept_at` | TEXT | yes |  |  | When the sweeper kept the try-on, on its look's last day: its person had booked a visit by then. |
| `kept_look_key` | TEXT | yes |  |  | The kept look, moved to the client-photos bucket (tryons/<job>/look.<ext>), where no lifecycle rule can take it, until the client's first fit is photographed. Blank once deleted. |
| `number_proved_at` | TEXT | yes |  |  | When the try-on's claim came with its number proved by a code. The app shows and keeps a client's try-on only when it did. |
| `failure_reason` | TEXT | yes |  |  |  |
| `render_key` | TEXT | yes |  |  | A sha256 over the photograph's own bytes, the look and the references' version. |
| `renders` | INTEGER | no | `0` |  | The renders YouCam took for the job: one more is made when its model fails or runs out of time. |
| `look_shown_at` | TEXT | yes |  |  | When the client app showed a look WhatsApp refused, once, after sign-in; null until then, or for a look delivered. |
| `ga_client_id` | TEXT | yes |  |  |  |
| `ga_session_id` | TEXT | yes |  |  |  |
| `gate_notice` | TEXT | yes |  |  | The gate's notice the claim agreed to (src/config/notices.ts); null for a job claimed before this release. |
| `ad_consent` | TEXT | yes |  |  | The cookie bar's answer at the claim: what the page sent, or denied where its browser had declined already and the page did not say it has since accepted; null where neither, or for a job claimed before this release. |
| `whatsapp_language` | TEXT | yes |  |  | Migration number: 0268 A try-on's photograph sent in our form inside WhatsApp: the language of that form, which its look, or what went wrong, is told in, in the same chat (docs/decisions/0379-the-try-on-inside-whatsapp.md). NULL for one from the site. |

Indexes:

- `tryon_jobs_by_lead`: on (`lead_id`), where `lead_id IS NOT NULL`
- `tryon_jobs_by_person`: on (`person_id`), where `person_id IS NOT NULL`
- `tryon_jobs_by_render`: on (`render_key`), where `state = 'ready' AND result_key IS NOT NULL`
- `tryon_jobs_by_session`: on (`session_id`)
- `tryon_jobs_by_state`: on (`state`, `created_at`)
- `tryon_jobs_by_upload`: on (`upload_key`)
- `tryon_jobs_one_kept`: unique on (`person_id`), where `kept_at IS NOT NULL`
- `tryon_jobs_photos_held`: on (`upload_key`, `created_at`, `state`), where `upload_deleted_at IS NULL AND uploaded_at IS NOT NULL`

## tryon_sessions

The try-on gate's session, which showed a visitor their result (ADR 0014); written no more since the look goes to WhatsApp only (ADR 0104).

Made by `0003_tryon.sql`; changed by `0037_cron_indexes.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `created_at` | TEXT | no |  |  |  |
| `expires_at` | TEXT | no |  |  |  |

Indexes:

- `tryon_sessions_by_expiry`: on (`expires_at`)
- `tryon_sessions_by_person`: on (`person_id`)

## usage_choices

Whether each client's use of the app is measured: on until they turn it off in Profile › Privacy, each change its own row, only ever added (docs/posthog/DESIGN.md).

Made by `0255_usage_choices.sql`; changed by `0258_usage_forget.sql`, `0259_usage_cohorts.sql`, `0279_two_records_one_client.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `measured` | INTEGER | no |  |  |  |
| `source` | TEXT | no |  |  | Where the change was made: app_profile, the app's Profile › Privacy. |
| `created_at` | TEXT | no |  |  |  |

Indexes:

- `usage_choices_person`: on (`person_id`, `created_at`)

Triggers: `usage_choices_no_delete`, `usage_choices_no_update`, `usage_cohort_members_forget_when_off`, `usage_keys_forget_when_off`, `usage_keys_measured_again`.

## usage_cohort_members

Which clients are in each console cohort, from when and until when, found by the key they are measured under; the hourly sync adds and closes the rows, and a client's go when they turn measurement off (ADR 0366).

Made by `0259_usage_cohorts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `cohort_id` | INTEGER | no |  | primary key; → `usage_cohorts.posthog_id` |  |
| `person_id` | TEXT | no |  | primary key; → `people.id` |  |
| `joined_at` | TEXT | no |  | primary key |  |
| `left_at` | TEXT | yes |  |  |  |

Indexes:

- `usage_cohort_members_open`: unique on (`cohort_id`, `person_id`), where `left_at IS NULL`
- `usage_cohort_members_person`: on (`person_id`)

## usage_cohorts

The PostHog cohorts Growth marks for the console, with how many PostHog counts in each and when it last calculated them, from the hourly sync (ADR 0366).

Made by `0259_usage_cohorts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `posthog_id` | INTEGER | no |  | primary key |  |
| `name` | TEXT | no |  |  |  |
| `posthog_count` | INTEGER | no | `0` |  | How many PostHog counts in it, ours or not. |
| `calculated_at` | TEXT | yes |  |  | PostHog's last calculation of it, so its members are read again only once that changes. |
| `synced_at` | TEXT | yes |  |  | The run that last found its members as PostHog has them; null before one has. |
| `removed_at` | TEXT | yes |  |  | When PostHog no longer had it, or it lost its console mark; its members left then. |

## usage_events

Each client's milestones PostHog hears of: a consultation and first fit booked and done, a payment, a refund, a visit missed, an issue raised, a cohort's message sent. Each is recorded beside the write that brings it about, once, and sent by the cron, or kept as skipped with why (docs/posthog/DESIGN.md).

Made by `0257_usage_events.sql`; changed by `0261_usage_events_cohort_message.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key | The ID PostHog is sent, so a send tried again counts once. |
| `event` | TEXT | no |  |  |  |
| `subject_id` | TEXT | no |  |  | The visit, payment, refund, report, no-show case or cohort send it is. |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `occurred_at` | TEXT | no |  |  |  |
| `by_link` | INTEGER | yes |  |  | A payment's: whether it came through a payment link. NULL for every other milestone. |
| `state` | TEXT | no |  |  | Waiting, sent, given up after its tries, or not for PostHog (with why). |
| `tries` | INTEGER | no | `0` |  |  |
| `next_at` | TEXT | yes |  |  |  |
| `error` | TEXT | yes |  |  |  |
| `sent_at` | TEXT | yes |  |  |  |
| `created_at` | TEXT | no |  |  |  |

Indexes:

- A `UNIQUE` constraint: unique on (`event`, `subject_id`)
- `usage_events_by_person`: on (`person_id`)
- `usage_events_due`: on (`next_at`), where `state = 'pending'`

## usage_keys

The key each person is measured under in PostHog, the reporting copy's key for them, kept once a page is given it, so a page that kept it can ask whether it may still be used (docs/posthog/DESIGN.md).

Made by `0256_usage_keys.sql`; changed by `0258_usage_forget.sql`, `0272_new_usage_keys.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `person_id` | TEXT | no |  | primary key; → `people.id` |  |
| `usage_key` | TEXT | no |  |  |  |
| `created_at` | TEXT | no |  |  |  |
| `facts_sent` | TEXT | yes |  |  | What PostHog was last told of them, and when; null until the nightly facts first are. |
| `facts_sent_at` | TEXT | yes |  |  |  |
| `forgotten_at` | TEXT | yes |  |  | When PostHog was told to forget them. |
| `forget_from` | TEXT | yes |  |  |  |

Indexes:

- A `UNIQUE` constraint: unique on (`usage_key`)
- `usage_keys_to_forget`: on (`forget_from`), where `forget_from IS NOT NULL`
- `usage_keys_untold`: on (`created_at`), where `facts_sent IS NULL`

## vendor_breakers

Each vendor's failures in a row, and until when its work waits while it is held off (ADR 0203).

Made by `0174_crm_held_off_and_owed_updates.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `vendor` | TEXT | no |  | primary key | "crm" |
| `failures` | INTEGER | no | `0` |  | the vendor's own failures in a row, its refusals of a record not among them |
| `reopens_at` | TEXT | yes |  |  | the instant its work may be tried again; empty while it is not held |
| `opened_at` | TEXT | yes |  |  | the instant the hold that is open, or the run of them, began |

## visit_blackouts

Days on which no visit is offered.

Made by `0002_lead_path.sql`; changed by `0054_policies_in_the_console.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `date` | TEXT | no |  | primary key |  |
| `reason` | TEXT | no |  |  |  |
| `set_by` | TEXT | yes |  |  | Blackout days are set in the console now, where the runbook's SQL set them: who set each and when, as every ops change records it (ADR 0031). Null for a day the runbook's SQL wrote before. |
| `set_at` | TEXT | yes |  |  |  |

## visit_changes

Each move or cancel a client made, and each cancel ops made, with its notice and what it cost (ADR 0046).

Made by `0020_visit_changes.sql`; changed by `0037_cron_indexes.sql`, `0082_ops_cancel_and_close.sql`, `0084_cancel_refund_settled.sql`, `0279_two_records_one_client.sql`, `0328_flow_starts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `appointment_id` | TEXT | no |  | → `appointments.id` |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `kind` | TEXT | no |  |  | moved: the same visit at a new time; replaced: cancelled for a new visit; cancelled. |
| `notice` | TEXT | no |  |  |  |
| `was_start` | TEXT | no |  |  | When the visit was to start, and, for a move, when it starts now. |
| `now_start` | TEXT | yes |  |  |  |
| `refund_amount` | INTEGER | no | `0` |  | In paise: what goes back to the client, and what is kept as a charge. |
| `kept_amount` | INTEGER | no | `0` |  |  |
| `payment_id` | TEXT | yes |  | → `payments.id` | The payment refunded or kept, and Razorpay's refund once asked for. |
| `razorpay_refund_id` | TEXT | yes |  |  |  |
| `hold_id` | TEXT | yes |  | → `slot_holds.id` |  |
| `created_at` | TEXT | no |  |  |  |
| `cancelled_by` | TEXT | yes |  |  | A cancel ops made: the Access e-mail of who made it, their reason as they typed it, and the terms it was made on: free to the client, or the client's own late terms. |
| `cancel_reason` | TEXT | yes |  |  |  |
| `ops_terms` | TEXT | yes |  |  |  |
| `refund_settled_at` | TEXT | yes |  |  |  |

Indexes:

- `visit_changes_by_appointment`: on (`appointment_id`, `created_at`)
- `visit_changes_by_payment`: on (`payment_id`)
- `visit_changes_by_person`: on (`person_id`)
- `visit_changes_by_time`: on (`created_at`)
- `visit_changes_one_end`: unique on (`appointment_id`), where `kind IN ('replaced', 'cancelled')`
- `visit_changes_refund_owed`: on (`created_at`), where `kind = 'cancelled' AND refund_settled_at IS NULL`

## visit_outcomes

What an appointment became once it closed, or ops closed it by hand: the outcome, its reason and its times (ADR 0032, ADR 0074).

Made by `0169_visits_whole.sql`; changed by `0186_going_ahead.sql`, `0205_finish_the_work.sql`, `0206_consultation_pick.sql`, `0218_not_fitted_reasons.sql`, `0317_flow_places.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `appointment_id` | TEXT | no |  | → `appointments.id` |  |
| `started_at` | TEXT | yes |  |  |  |
| `ended_at` | TEXT | yes |  |  |  |
| `duration_minutes` | INTEGER | yes |  |  |  |
| `outcome` | TEXT | no |  |  |  |
| `partial_reason` | TEXT | yes |  |  | From the technician's outcome, for a partial visit only (src/config/job-sheet.ts). |
| `updated_at` | TEXT | no |  |  |  |
| `followed_up` | INTEGER | no | `0` |  | Whether a visit left partly done has been followed: any visit of its client's, not cancelled, booked after it. |
| `closed_by` | TEXT | yes |  |  | A visit ops closed by hand: who closed it, and why, as they typed it. |
| `close_reason` | TEXT | yes |  |  |  |
| `lost_reason` | TEXT | yes |  |  |  |
| `going_ahead` | INTEGER | yes |  |  | After a consultation, the client's yes to a fit, kept beside the reason for a no (lost_reason): 1 for yes, 0 for no, NULL where the technician was not asked or the visit is no consultation. Only a new column, which the code deployed neither reads nor writes. |
| `finish_ask` | TEXT | yes |  |  | Migration number: 0205 When a technician who left a visit partly done, or could not fit, suggests finishing it: tomorrow morning, tomorrow evening, or ops to call the client (docs/decisions/0246-closed-and-sent-back.md). Ops read it on the visit's task. Only new columns, which the code deployed neither reads nor writes. |
| `finish_asked_at` | TEXT | yes |  |  |  |
| `picked_tier` | TEXT | yes |  |  | Migration number: 0206 The hair system a consultation's client picked from Options, going ahead with a fit, by its tier (docs/decisions/0247-the-steps-left.md). Ops read it on the client's First fit to book task. Only a new column, which the code deployed neither reads nor writes. |
| `not_fitted_reason` | TEXT | yes |  |  |  |

Indexes:

- A `UNIQUE` constraint: unique on (`appointment_id`)
- `visits_partial`: on (`appointment_id`), where `outcome = 'partial'`
- `visits_partial_open`: on (`appointment_id`), where `outcome = 'partial' AND followed_up = 0`

Triggers: `flow_events_outcome_changed`, `flow_events_outcome_given`, `visits_followed_up_added`, `visits_followed_up_changed`.

## visit_pay_rates

What a visit pays a technician, beside their salary: per grade and kind of visit, for every city or one, from a date (ADR 0122).

Made by `0108_technician_pay.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `grade_id` | TEXT | no |  | → `pay_grades.id` |  |
| `city` | TEXT | yes |  | → `cities.name` | One city's rate, which stands in for every city's there; NULL for every city. |
| `visit_kind` | TEXT | no |  |  |  |
| `amount` | INTEGER | yes |  |  | Paise. NULL from this date: no rate of its own, so a city's falls back to every city's, and every city's to none. |
| `effective_from` | TEXT | no |  |  | India's date it applies from. |
| `set_by` | TEXT | no |  |  |  |
| `set_at` | TEXT | no |  |  |  |

Indexes:

- `visit_pay_rates_one_a_day`: unique on (`grade_id`, `null`, `visit_kind`, `effective_from`)

## visit_positions

Where a technician is on a visit, the latest reading alone, from check-in to the close; deleted then, or by the sweep after 12 hours (ADR 0248).

Made by `0207_safety.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `appointment_id` | TEXT | no |  | primary key; → `appointments.id` |  |
| `technician_id` | TEXT | no |  | → `technicians.id` |  |
| `lat` | REAL | no |  |  |  |
| `lng` | REAL | no |  |  |  |
| `accuracy_m` | REAL | yes |  |  |  |
| `at` | TEXT | no |  |  | When the phone read it, and when it reached us. |
| `received_at` | TEXT | no |  |  |  |

Indexes:

- `visit_positions_received`: on (`received_at`)

## visit_ratings

A client's stars for a visit done, one a visit, kept with its technician for their figure on Me, and whether it was low when given, which opens a Tasks row for Care (ADR 0260).

Made by `0214_visit_ratings.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `appointment_id` | TEXT | no |  | primary key; → `appointments.id` |  |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `technician_id` | TEXT | yes |  | → `technicians.id` | Whoever did the visit, as it was closed; NULL for one no technician held. |
| `stars` | INTEGER | no |  |  |  |
| `low` | INTEGER | no |  |  | Under ops' setting `ratings.low_below` when given: a later change of the setting moves no rating. |
| `created_at` | TEXT | no |  |  |  |

Indexes:

- `visit_ratings_by_person`: on (`person_id`)
- `visit_ratings_by_technician`: on (`technician_id`, `created_at`)
- `visit_ratings_low`: on (`created_at`), where `low = 1`

## visitors

Each browser the site's visitor cookie names, with the reference its WhatsApp messages end with, and the person once a number names them (ADR 0288).

Made by `0227_attribution.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key | The site's visitor cookie's value. |
| `ref` | TEXT | no |  |  | The reference a WhatsApp message from this visitor ends with (src/config/ref-tokens.ts). |
| `person_id` | TEXT | yes |  | → `people.id` | Once a number they gave, or a chat their reference opened, names them. |
| `created_at` | TEXT | no |  |  |  |
| `seen_at` | TEXT | no |  |  | Their latest touch: a visitor never named is deleted 13 months after it. |
| `declined_at` | TEXT | yes |  |  | When their browser declined the cookie bar: a landing reported after, unless it says they accepted, is declined. |

Indexes:

- A `UNIQUE` constraint: unique on (`ref`)
- `visitors_by_person`: on (`person_id`), where `person_id IS NOT NULL`
- `visitors_unnamed_by_seen`: on (`seen_at`), where `person_id IS NULL`

## waitlist_entries

Someone waiting for us to reach their pincode, or their city, and whether they were told it launched (ADR 0424).

Made by `0021_referrals.sql`; changed by `0037_cron_indexes.sql`, `0292_waitlist_by_city.sql`, `0328_flow_starts.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `pincode` | TEXT | yes |  |  | Null for someone who waits for a city, whose pincode we do not know. |
| `city` | TEXT | yes |  |  | The city they wait for, or the one the pincode was in as they joined; null where neither was known. |
| `person_id` | TEXT | no |  | → `people.id` |  |
| `referral_code` | TEXT | yes |  | → `referral_codes.code` |  |
| `contact_consent_at` | TEXT | yes |  |  | When they agreed to be contacted: joining by pincode, or before staff said their city; null where they never had. |
| `launch_alert` | INTEGER | no | `0` |  | Whether they asked to be told when we launch there, and when we told them. Never asked of a place by city. |
| `alerted_at` | TEXT | yes |  |  |  |
| `created_at` | TEXT | no |  |  |  |

Indexes:

- A `UNIQUE` constraint: unique on (`pincode`, `person_id`)
- `waitlist_entries_by_person`: on (`person_id`)
- `waitlist_entries_by_pincode`: on (`pincode`, `created_at`)
- `waitlist_entries_by_time`: on (`created_at`)
- `waitlist_entries_once_a_city`: unique on (`city`, `person_id`), where `pincode IS NULL`

## word_versions

Every wording a line of the site or a WhatsApp message has had on the Words page; the newest is in force (ADR 0126).

Made by `0112_words.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `id` | TEXT | no |  | primary key |  |
| `key` | TEXT | no |  |  |  |
| `text` | TEXT | yes |  |  |  |
| `set_by` | TEXT | no |  |  |  |
| `set_at` | TEXT | no |  |  |  |

Indexes:

- `word_versions_by_key`: on (`key`, `set_at`)

## zoho_access_tokens

Each Zoho client's access token, the CRM's, FSM's and Books', and the lease one caller holds while it asks for a new one (ADR 0070, ADR 0110).

Made by `0041_vendor_correctness.sql`; changed by `0070_field_record_ours.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `client` | TEXT | no |  | primary key |  |
| `access_token` | TEXT | yes |  |  |  |
| `expires_at` | TEXT | yes |  |  |  |
| `refreshing_until` | TEXT | yes |  |  |  |
| `cool_down_until` | TEXT | yes |  |  |  |

## zones

A region made of cities, as NCR is, which a grant of staff access may name (ADR 0109).

Made by `0069_staff_and_access.sql`.

| Column | Type | May be empty | Default | Key | What it holds |
| --- | --- | --- | --- | --- | --- |
| `name` | TEXT | no |  | primary key |  |
| `sort` | INTEGER | no |  |  |  |
