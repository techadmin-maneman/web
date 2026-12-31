# Settings, and where each lives

Written by `npm run settings` (scripts/lib/settings-doc.ts) from where each is kept; a test fails while it is out of date. To change one, change it where the table says.

## Worker vars

In `wrangler.jsonc`, read at startup and checked by the startup guard (`src/config/settings.ts`). Only what differs by environment, or is a vendor's ID, belongs here.

| Var | Local | Staging | Production |
| --- | --- | --- | --- |
| `ACCESS_OPS_AUD` | — | `c291b99aae607b12ae256176566169e7a50dcfa839ef0834ad807563353dcee4` | `aeb0323bfcacdaac2935265df92982ac031e2175fa6b111878d11dabd6de3773` |
| `ACCESS_PROVIDER` | `stub` | `cloudflare` | `cloudflare` |
| `AD_SPEND_PROVIDER` | `none` | `accounts` | `accounts` |
| `ANALYTICS_PROVIDER` | `stub` | `none` | `none` |
| `BOOKS_BANK_ACCOUNT_ID` | — | — | `4242595000001689024` |
| `BOOKS_BILL_CONSUMABLES_ACCOUNT` | — | `4242595000000034057` | `4242595000000034057` |
| `BOOKS_BILL_HAIR_SYSTEMS_ACCOUNT` | — | `4242595000000000567` | `4242595000000000567` |
| `BOOKS_BILL_TOOLS_ACCOUNT` | — | `4242595000000000465` | `4242595000000000465` |
| `BOOKS_GATEWAY_FEES_ACCOUNT_ID` | — | — | `4242595000000000507` |
| `BOOKS_GATEWAY_GSTIN` | — | — | `29AANCR6717K1ZN` |
| `BOOKS_GATEWAY_GST_STATE` | — | — | `KA` |
| `BOOKS_GSTIN` | — | `07AAVCM6347C1Z5` | `07AAVCM6347C1Z5` |
| `BOOKS_GST_STATE` | — | `DL` | `DL` |
| `BOOKS_ITEM_PUSH` | `false` | `false` | `true` |
| `BOOKS_PROVIDER` | `stub` | `stub` | `zoho` |
| `BOOKS_REFUND_ACCOUNT_ID` | — | `4242595000001556003` | `4242595000001556003` |
| `CALLING_PROVIDER` | `none` | `none` | `none` |
| `CALL_AGENTS_PROVIDER` | `none` | `none` | `none` |
| `CLIENT_SIGN_OFF` | `true` | `true` | `true` |
| `CONVERSIONS_FROM` | — | `2026-11-21` | `2026-11-26` |
| `CONVERSIONS_TEST_MODE` | `true` | `true` | `false` |
| `CRM_PROVIDER` | `stub` | `stub` | `zoho` |
| `ENVIRONMENT` | `local` | `staging` | `production` |
| `FRAPPE_TEST_EMPLOYEES_ONLY` | `false` | `true` | `false` |
| `GA4_MP_PROVIDER` | `stub` | `ga4` | `ga4` |
| `GA4_PROPERTY_ID` | — | `565265106` | `560643919` |
| `GEOCODE_PROVIDER` | `stub` | `google` | `google` |
| `GOOGLE_ADS_PROVIDER` | `stub` | `google` | `google` |
| `HR_PROVIDER` | `stub` | `frappe` | `frappe` |
| `IMAGE_PROVIDER` | `stub` | `youcam` | `youcam` |
| `MESSAGE_WORDS_SUBMITTED` | `false` | `false` | `true` |
| `MESSAGING_ENABLED` | `true` | `true` | `true` |
| `MESSAGING_PROVIDER` | `stub` | `msg91` | `msg91` |
| `META_AD_ACCOUNT_ID` | — | `29024836017144602` | `29024836017144602` |
| `META_CAPI_PROVIDER` | `stub` | `stub` | `meta` |
| `PAYMENTS_PROVIDER` | `stub` | `razorpay` | `razorpay` |
| `PAY_BEFORE_FIT` | `false` | `true` | `true` |
| `POSTHOG_PROVIDER` | `stub` | `stub` | `posthog` |
| `RAZORPAY_KEY_ID` | — | `rzp_test_Tz0U9jnWcW6ZYU` | `rzp_live_U6iXxdrFzIWtgM` |
| `REFERRER_NAME_ON_INVITE` | `true` | `true` | `true` |
| `RENDER_DAILY_CEILING` | `20` | `20` | `40` |
| `RESULT_READ_DAILY_CEILING` | `400` | `400` | `800` |
| `RESULT_RETENTION_DAYS` | `3` | `3` | `14` |
| `ROUTES_PROVIDER` | `stub` | `google` | `google` |
| `SELF_SERVE_BOOKING` | `true` | `true` | `true` |
| `SELF_SERVE_CONSULTATIONS` | `true` | `true` | `true` |
| `SERVICE_TOKEN_ACTS_AS` | — | `test-operator@maneman.in` | — |
| `SMS_PROVIDER` | `stub` | `none` | `none` |
| `STAFF_BOOTSTRAP_ADMINS` | `ops@localhost` | `tech@maneman.in,adwate@gmail.com` | `tech@maneman.in,adwate@gmail.com` |
| `TRYON_REFS_URL` | `http://localhost:4321/refs/v1` | `https://maneman.in/refs/v1` | `https://maneman.in/refs/v1` |
| `TURNSTILE_ACCEPT_TEST_TOKEN` | `true` | `true` | `false` |
| `UPLOAD_DAILY_CEILING` | `40` | `40` | `80` |
| `ZOHO_BOOKS_ACCOUNTS_HOST` | — | `accounts.zoho.in` | `accounts.zoho.in` |
| `ZOHO_BOOKS_API_HOST` | — | `www.zohoapis.in` | `www.zohoapis.in` |
| `ZOHO_BOOKS_ORG_ID` | — | `60088931635` | `60088931635` |
| `ZOHO_EXPENSE_ACCOUNT_ID` | — | — | `4242595000001947003` |
| `ZOHO_EXPENSE_ORG_ID` | — | — | `60088931635` |

## Secrets

Set with `wrangler secret put` in each environment (docs/provisioning.md); never in the repository. Locally in `.dev.vars`.

- `ALERT_WEBHOOK_URL`
- `ANALYTICS_CLIENT_KEY`
- `BACKUP_PUBLIC_KEY`
- `CALLING_ALLOWLIST`
- `CALLING_API_KEY`
- `CALLING_FROM_NUMBER`
- `CALLING_WEBHOOK_TOKEN`
- `EVOLUTION_API_KEY`
- `EVOLUTION_API_URL`
- `EVOLUTION_INSTANCE_NAME`
- `EVOLUTION_WEBHOOK_TOKEN`
- `FRAPPE_API_KEY`
- `FRAPPE_API_SECRET`
- `FRAPPE_URL`
- `FRAPPE_WEBHOOK_SECRET`
- `GA4_MP_API_SECRET`
- `GOOGLE_ADS_ACTION_CONSULT_BOOKED`
- `GOOGLE_ADS_ACTION_CONSULT_DONE`
- `GOOGLE_ADS_ACTION_FIRST_FIT_PAID`
- `GOOGLE_ADS_ACTION_SERVICE_PAID`
- `GOOGLE_ADS_AUDIENCE_LIST_ID`
- `GOOGLE_ADS_CUSTOMER_ID`
- `GOOGLE_ADS_LOGIN_CUSTOMER_ID`
- `GOOGLE_ADS_READER_KEY`
- `GOOGLE_MAPS_API_KEY`
- `GOOGLE_SERVICE_ACCOUNT_KEY`
- `HEARTBEAT_URL`
- `INSTAGRAM_PAGE_TOKEN`
- `INSTAGRAM_TEST_ACCOUNTS`
- `IP_HASH_SALT`
- `LEAD_WEBHOOK_URL`
- `MESSAGING_ALLOWLIST`
- `META_APP_SECRET`
- `META_AUDIENCE_ID`
- `META_AUDIENCE_TOKEN`
- `META_CAPI_TOKEN`
- `META_CHATS_DATASET_ID`
- `META_CHATS_TOKEN`
- `META_DATASET_ID`
- `META_TEST_EVENT_CODE`
- `META_WABA_ID`
- `MSG91_AUTH_KEY`
- `MSG91_INTEGRATED_NUMBER`
- `MSG91_SMS_TEMPLATE_ID`
- `MSG91_WEBHOOK_TOKEN`
- `OTP_PEPPER`
- `POSTHOG_API_KEY`
- `RAZORPAY_KEY_SECRET`
- `RAZORPAY_WEBHOOK_SECRET`
- `RESULT_SIGNING_KEY`
- `SENTRY_DSN`
- `TURNSTILE_SECRET`
- `URGENT_WEBHOOK_URL`
- `VAPID_PRIVATE_KEY`
- `VAPID_PUBLIC_KEY`
- `WHATSAPP_FORM_PRIVATE_KEY`
- `WHATSAPP_STAGING_NUMBERS`
- `WHATSAPP_STAGING_TOKEN`
- `YOUCAM_API_KEY`
- `ZOHO_ACCOUNTS_HOST`
- `ZOHO_API_HOST`
- `ZOHO_BOOKS_CLIENT_ID`
- `ZOHO_BOOKS_CLIENT_SECRET`
- `ZOHO_BOOKS_REFRESH_TOKEN`
- `ZOHO_CLIENT_ID`
- `ZOHO_CLIENT_SECRET`
- `ZOHO_LAR_ID`
- `ZOHO_REFRESH_TOKEN`

## Fixed limits

In `src/config/limits.ts`: the same everywhere. Only a local run may raise one, with a var of the same name.

| Limit | Figure |
| --- | --- |
| `OTP_MOBILE_DAILY_LIMIT` | 5 |
| `OTP_IP_HOURLY_LIMIT` | 10 |
| `OTP_DAILY_CEILING` | 300 |
| `OTP_TECH_DAILY_CEILING` | 100 |
| `FORM_CODE_DAILY_CEILING` | 1000 |
| `LEAD_MOBILE_DAILY_LIMIT` | 15 |
| `LEAD_IP_DAILY_LIMIT` | 100 |
| `TRYON_UPLOAD_IP_HOURLY_LIMIT` | 5 |
| `TRYON_GENERATE_IP_HOURLY_LIMIT` | 5 |
| `TRYON_CLAIM_MOBILE_DAILY_LIMIT` | 3 |
| `RESULT_MESSAGE_MOBILE_DAILY_LIMIT` | 3 |
| `GEOCODE_DAILY_CEILING` | 200 |

## Per-environment constants

In `src/config/environments.ts`: hosts, origins and resource names, which change only with the infrastructure.

| Constant | Value |
| --- | --- |
| `ACCESS_TEAM_DOMAIN` | `summer-math-0275.cloudflareaccess.com` |
| `CLIENT_ORIGIN` | `{"local":"http://app.localhost:4322","staging":"https://app-staging.maneman.in","production":"https://app.maneman.in"}` |
| `ENABLED_SURFACES` | `{"local":["public","client","ops","tech"],"staging":["public","client","ops","tech"],"production":["public","client","ops","tech"]}` |
| `ENVIRONMENTS` | `["local","staging","production"]` |
| `EXPECTED_DATABASE_NAME` | `{"local":"maneman-local","staging":"maneman-staging","production":"maneman-prod"}` |
| `HOSTNAME` | `{"staging":"staging.maneman.in","production":"maneman.in"}` |
| `OPS_ORIGIN` | `{"local":"http://ops.localhost:4323","staging":"https://ops-staging.maneman.in","production":"https://ops.maneman.in"}` |
| `PUBLIC_ORIGIN` | `{"local":"http://localhost:4321","staging":"https://staging.maneman.in","production":"https://maneman.in"}` |
| `REMOTE_ENVIRONMENTS` | `["staging","production"]` |
| `RESOURCE_TOKEN` | `{"local":"local","staging":"staging","production":"prod"}` |
| `SURFACE_HOSTS` | `{"staging":{"public":"staging.maneman.in","client":"app-staging.maneman.in","ops":"ops-staging.maneman.in","tech":"tech-staging.maneman.in"},"production":{"public":"maneman.in","client":"app.maneman.in","ops":"ops.maneman.in","tech":"tech.maneman.in"}}` |
| `SURFACES` | `["public","client","ops","tech"]` |
| `TURNSTILE_HOSTS` | `{"staging":["staging.maneman.in","app-staging.maneman.in","tech-staging.maneman.in"],"production":["maneman.in","www.maneman.in","app.maneman.in","tech.maneman.in"]}` |
| `ZONE_ID` | `d33891be281c088bf3e0e927d7ed20f9` |
| `ZONE_NAME` | `maneman.in` |

## Rules ops set

In the console, Settings · Rules: kept in D1 (`ops_settings`), in force from the next request. The committed figure stands until ops set one (`src/policy/ops-settings.ts`); `daily_ceilings` shows each environment's own figures until then.

| Rule | Title | Unit | Committed figure |
| --- | --- | --- | --- |
| `checkin_radius_m` | Check-in radius | metres | `200` |
| `checkin_radius_approximate_m` | Check-in radius at a rough pin | metres | `2000` |
| `no_show_wait_min` | No-show wait | minutes | `{"consultation":15,"service":15,"replacement":15,"first_fit":15}` |
| `change_notice_hours` | Free to move or cancel until | hours before the visit | `24` |
| `late_change_charge` | Late move or cancel charge | a choice | `{"consultation":"nothing","first_fit":"late_fee","replacement":"late_fee","service":"visit"}` |
| `no_show_charge` | No-show charge | a choice | `{"consultation":"nothing","first_fit":"late_fee","replacement":"late_fee","service":"visit"}` |
| `no_show_waiver` | No-show waiver | a choice | `{"payment":"refunded","credit":"returned"}` |
| `address_unlock_hour` | Address unlock | hour of the day, in India | `18` |
| `reminder_hour` | Reminder time | hour of the day, in India | `18` |
| `phone_clock` | Phone clock limits | minutes | `{"before_start":60,"held_offline":24}` |
| `task_sla_hours` | Task deadlines | hours | `{"untold_move":4,"move_unanswered":4,"reschedule_request":4,"visit_not_begun":1,"late_for_next_visit":1,"visit_left_open":24,"unassigned_visit":24,"recall_call":24,"unanswered_chat":24,"message_undelivered":24,"asked_for_person":4,"told_problem":4,"told_booked":4,"told_moved":4,"call_not_known":24,"call_this_number":24,"city_matter":24,"remedy_approval":24,"leave_request":24,"fit_details_missing":4,"leave_conflict":48,"address_to_confirm":48,"lead_to_contact":24,"lead_follow_up":24,"lead_chat":24,"consultation_request":48,"first_fit_to_book":48,"patch_ending":48,"patch_service_due":48,"heard_from_missing":48,"replacement_order":48,"made_to_order_ask":24,"custom_order_to_send":24,"custom_piece_to_fit":48,"stock_at_risk":48,"at_risk_client":48,"partial_visit":48,"consumables_short":48,"fit_unsigned":48,"fit_guarantee_claim":48,"low_rating":48,"erasure_follow_up":8,"kit_request":24,"items_missing":48,"kit_to_issue":48,"referral_review":48,"no_show_decision":48,"no_show_dispute":48,"number_change":48,"erasure_request":720,"grievance":720,"draft_invoice":48,"payment_owed":48,"upi_due":12,"payment_to_refund":24,"staff_task_operations":48,"staff_task_customer_care":48,"staff_task_finance":48,"staff_task_growth":48,"staff_task_admin":48}` |
| `task_lapse_days` | Tasks lapse after | days | `60` |
| `payment_hold` | Payment hold | minutes | `{"countdown":10,"grace":2}` |
| `dispute_window_days` | Dispute window | days | `30` |
| `technician_work` | Technician figures | days | `{"period":90,"over_by":15}` |
| `booking_days` | Booking and next visits | days | `{"first_fit_lead":0,"reminder_before_due":7,"at_risk_after_due":7,"first_fit_to_book":7,"horizon":45,"invoice_prompt":14,"replacement_order_lead":30}` |
| `referral_reward` | Referral reward | service visits | `{"referrer_visits":3,"friend_visits":3,"valid_days":365}` |
| `care_times` | Customer Care hours | time of the day, in India | `{"opens":570,"closes":1140,"first_reply":60,"answered_by":600,"lead_alert":5}` |
| `remedy_limit` | Remedies without approval | service visits | `{"visits":1,"days":90}` |
| `lost_after_days` | Count a client lost after | days | `90` |
| `booking_rules` | Start times | minutes | `{"step":30,"arrival":30,"wrap_up":10,"lead":3,"break":30,"break_from":12,"break_to":16,"visits":5,"fits":2}` |
| `same_day_booking` | Booking for today | a choice | `{"consultation":"yes","first_fit":"no","service":"yes","replacement":"yes"}` |
| `working_hours` | Working hours | hour of the day, in India | `{"opens":9,"closes":20}` |
| `drive_estimate` | Drive estimate | minutes | `{"road_factor":140,"peak_kmh":18,"offpeak_kmh":24,"parking":10,"least":10,"morning_from":8,"morning_to":11,"evening_from":17,"evening_to":21}` |
| `one_visit_minutes` | Demo and fit length | minutes | `120` |
| `technician_radius_km` | Technician radius | km | `10` |
| `allotment` | Who takes a visit | minutes | `{"overflow":150,"overflow_cost":30,"stockroom_cost":30,"no_piece_cost":90,"share_cost":10}` |
| `steering` | Times offered to clients | minutes | `{"recommended":3,"drive_cap":30}` |
| `drive_times` | Drive times | a choice | `{"use":"learned"}` |
| `drive_learning` | Learning drive times | drives | `{"min_drives":20,"weeks":8,"spread":3}` |
| `payment_links` | Payment links | hours | `{"holds_hours":24,"closes_before_hours":2,"pay_within_days":14,"one_visit_days":0,"advance_percent":20,"advance_hours":24}` |
| `arrival_notice_min` | Arrival message | minutes | `10` |
| `move_proposal_hours` | Move proposals | hours | `48` |
| `guarantee_days` | Fit guarantee | days | `14` |
| `ratings` | Ratings | days | `{"low_below":4,"average_days":90,"shown_from":5,"rate_within_days":30}` |
| `call_hours` | Call hours | time of the day, in India | `{"opens":540,"closes":1260}` |
| `promotion_hours` | Promotional message hours | time of the day, in India | `{"opens":540,"closes":1260}` |
| `person_limits` | Limits for one person | a day | `{"talks":1,"unanswered":3,"promotions":1}` |
| `technician_words` | Messages from a technician | a visit | `12` |
| `credit_reminder_days` | Free visit reminders | days | `{"first":30,"last":7}` |
| `check_in_days` | Follow-ups after a fit | days | `{"first":2,"second":21}` |
| `patch_wear` | Hair patches from elsewhere | months | `{"mono":8,"french_lace":6,"silk":6,"skin":4,"other":6,"call_days":14}` |
| `own_patch_nudge_days` | Own hair patch nudge | days | `3` |
| `referral_monthly_cap` | Hold referral rewards above | fits a month | `5` |
| `tryon_look_days` | One try-on look per number every | days | `30` |
| `cohort_message_days` | Same cohort message again after | days | `30` |
| `library_check_days` | Library files checked every | days | `90` |
| `lead_follow_up` | Following up leads | minutes | `{"first_contact":15,"tries":6}` |
| `ad_limits` | Ads held back | per cent | `{"budget_lost":20,"rank_lost":50,"seen_often":4,"weak_opening":25,"few_arrive":60}` |
| `whatsapp_menu` | WhatsApp menu | a choice | `{"new_people":"off"}` |
| `leave_notice_min` | Time to leave | minutes | `10` |
| `day_ahead_hour` | Day ahead | hour of the day, in India | `20` |
| `refused_messages` | WhatsApp refused | per cent | `{"share":20,"least":5}` |
| `half_day_leave_hours` | Half-day leave | hours | `4` |
| `stock_watch` | Stock alerts | days | `{"expiry_warning_days":30,"demand_days":28,"transfer_overdue_days":7}` |
| `stock_usage` | Usage flags | days | `{"days":28,"over_percent":20,"min_visits":5,"write_offs":3}` |
| `stock_quality` | Quality figures | days | `{"failure_days":365,"pace_days":28,"fewest_fitted":10}` |
| `cycle_counts` | Cycle counts | days | `{"weekly":7,"monthly":30,"quarterly":90,"recount_above_percent":5}` |
| `kit_check` | Tomorrow's kits | hour of the day, in India | `{"from_hour":17,"one_visit_range":5,"top_up_weekday":0}` |
| `scorecard_days` | Supplier scorecard | days | `365` |
| `po_second_approval_above_rupees` | Second approver for orders above | rupees | `50000` |
| `po_own_approval` | Orders approved by their drafter | a choice | `{"drafter":"alone"}` |
| `po_rupees_to_one` | Exchange rates, for approvals | rupees | `{"default":0}` |
| `custom_order_grace_days` | Custom order late when overdue by | days | `7` |
| `planning_period_days` | Planning period | days | `7` |
| `planning_horizon_periods` | Forecast ahead by | periods | `12` |
| `forecast_assumptions` | Forecast assumptions | days | `{"baseline_periods":8,"learning_days":180,"enough_to_learn":10,"due_booking_percent":80,"consultation_fit_percent":50,"consultation_to_fit_days":14}` |
| `daily_ceilings` | Daily ceilings | a day | `{"upload":80,"render":40,"result_read":800,"login_code":300,"tech_code":100,"form_code":1000,"geocode":200,"route":1000,"route_map":300}` |

A flow's own waits are not set there but on the flow's page, Settings · Flows (docs/decisions/0444-ops-change-the-flows.md): `booking_days.reminder_before_due`, `move_proposal_hours`, `credit_reminder_days`, `check_in_days`, `own_patch_nudge_days`. A wait not changed there yet still reads the figure last set here.

## Dated tables

In D1, each row from a day on, so a document already issued keeps what was true then (docs/decisions/0061-ops-editable-inputs.md).

| Table | Holds | Changed in the console under |
| --- | --- | --- |
| `price_book` | Each product's price, from a day on | Prices |
| `city_prices` | A city's own price for a product, from a day on | Cities |
| `services` | The services sold, and the Books item each is invoiced on | Prices |
| `serviceable_pincodes` | The pincodes served, and each one's city | Areas |
| `slot_times` | The booking windows' times, from a day on | none yet: a migration |
| `visit_blackouts` | The days closed everywhere | Settings · Blackouts |
| `city_blackouts` | The days one city alone is closed, for a local holiday | Settings · Blackouts |
| `checklist_items` | The job sheet's checklist, in the technician's and the client's words | Settings · Job sheet |
| `partial_reasons` | Why a visit is left partly done | Settings · Job sheet |
| `lost_reasons` | Why a lead is lost | Settings · Job sheet |
| `not_fitted_reasons` | Why a hair patch could not be fitted today | Settings · Job sheet |
| `failure_reasons` | Why a hair patch failed | Settings · Job sheet |
| `word_versions` | The words the site and the apps show, as ops edit them | Words |
| `flow_versions` | What starts each flow of messages, its waits and its steps | Settings · Flows |
