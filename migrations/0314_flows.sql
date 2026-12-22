-- Flows as rows (docs/decisions/0436-flows-as-data.md, 0437-locked-flows.md): what starts each, and its steps, by
-- version. Nothing sends from them yet: src/policy/flows.ts says what a definition may hold.

CREATE TABLE flows (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  -- Its place in the list.
  position INTEGER NOT NULL,
  is_on INTEGER NOT NULL CHECK (is_on IN (0, 1)),
  -- 1 where no one may change it.
  locked INTEGER NOT NULL CHECK (locked IN (0, 1)),
  -- The steps no edit may change, by ID (JSON): "all" of one, or its "place".
  step_locks TEXT NOT NULL
);

CREATE TABLE flow_versions (
  flow_id TEXT NOT NULL REFERENCES flows (id),
  version INTEGER NOT NULL,
  -- What starts it, whom it is for, when they leave it, and its steps (JSON).
  definition TEXT NOT NULL,
  -- NULL for the draft; the newest published is in force.
  published_at TEXT,
  -- Who published it; NULL for one a release brought.
  published_by TEXT,
  PRIMARY KEY (flow_id, version)
);
CREATE UNIQUE INDEX flow_versions_one_draft ON flow_versions (flow_id) WHERE published_at IS NULL;

INSERT INTO flows (id, name, position, is_on, locked, step_locks) VALUES
  ('tryon', 'Try-on', 1, 1, 0, '{"result":"place"}'),
  ('waitlist', 'Waitlist', 2, 1, 0, '{"what":"all","asked":"all","listed":"place","listed_alert":"place","told":"all","city_agreed":"all","launch":"place"}'),
  ('booking', 'Demo booking', 3, 1, 0, '{"which":"all","pays":"all","demo_booked":"place","one_visit_booked":"place","one_visit_booked_in_app":"place"}'),
  ('site', 'Site booking not taken', 4, 1, 0, '{"why":"all","already_booked":"place","book_in_app":"place","not_served":"place","on_account":"place"}'),
  ('day', 'Visit day', 5, 1, 0, '{"what":"all","on_the_way":"place","at_gate":"place","running_late":"place","in_time":"all","arrived":"all"}'),
  ('after', 'After the demo', 6, 1, 0, '{}'),
  ('fit', 'After a fit', 7, 1, 0, '{}'),
  ('service', 'After the second service', 8, 1, 0, '{}'),
  ('recall', 'Recall', 9, 1, 0, '{"notice":"place"}'),
  ('payments', 'Payments and refunds', 10, 1, 1, '{}'),
  ('moves', 'Moves, cancels and no-shows', 11, 1, 0, '{"what":"all","moved":"place","proposed":"place","what_back":"all","missed_by_us":"place","cancelled_credit":"place","cancelled_credit_lost":"place","cancelled_credit_gone":"place","cancelled_refund":"all","cancelled":"place","ruling":"all","ruled":"all","charged_how":"all","missed":"place","charged_paid":"all","charged_fee":"all","charged_credit":"place","waived":"place","waived_paid":"all","waived_refund":"all","waived_credit":"place","waived_credit_back":"place","waived_credit_gone":"place","dispute":"all","dispute_upheld":"place","dispute_refunded":"all","dispute_credit_back":"place","dispute_credit_gone":"place","given_back":"all","move_back":"all","move_refunded":"all","move_not_made":"place","booking_refunded":"all","not_made":"place","not_made_credit":"place"}'),
  ('credits', 'Free service visits running out', 12, 1, 0, '{}'),
  ('referrals', 'Referrals', 13, 1, 0, '{"held":"all","review":"all","allowed":"all","told_no":"all","whose_refused":"all","referrer_refused":"place","friend_refused":"place","whose":"all","referrer_given":"all","referrer_thanks":"place","referrer_only":"place","referrer_same":"place","referrer_each":"place","friend_given":"all","friend_credited":"place"}'),
  ('next', 'Next service', 14, 1, 0, '{}'),
  ('own', 'Own hair patch', 15, 1, 0, '{"what":"all","may_welcome":"all","welcome":"place"}'),
  ('code', 'Sign-in code', 16, 1, 1, '{}'),
  ('account', 'Account and privacy', 17, 1, 1, '{}');

INSERT INTO flow_versions (flow_id, version, definition) VALUES
  ('tryon', 1, '{"starts":[{"event":"tryon_done","often":"every_time"}],"only_for":[],"leaves":[],"steps":[
    {"id":"result","kind":"message","template":"tryon_result_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"end","kind":"end","outcome":"done"}
  ]}'),
  ('waitlist', 1, '{"starts":[{"event":"area_not_served","often":"once_a_subject"},{"event":"area_opened","often":"every_time"}],"only_for":[],"leaves":[],"steps":[
    {"id":"what","kind":"branch","paths":[{"when":[{"event":"area_opened"}],"next":"told"}],"otherwise":"asked"},
    {"id":"asked","kind":"branch","paths":[{"when":[{"not":"asked_to_be_told"},{"not":"agreed_to_launches"}],"next":"listed"}],"otherwise":"listed_alert"},
    {"id":"listed","kind":"message","template":"waitlist_listed_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"listed_alert","kind":"message","template":"waitlist_listed_alert_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"told","kind":"branch","paths":[{"when":[{"fact":"told_of_opening"}],"next":"end_nothing"},{"when":[{"fact":"city_alone"}],"next":"city_agreed"},{"when":[{"not":"asked_to_be_told"},{"not":"agreed_to_launches"}],"next":"end_nothing"}],"otherwise":"launch"},
    {"id":"city_agreed","kind":"branch","paths":[{"when":[{"fact":"lets_us_tell_of_launches"}],"next":"launch"}],"otherwise":"end_nothing"},
    {"id":"launch","kind":"message","template":"launch_alert_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"end","kind":"end","outcome":"done"},
    {"id":"end_nothing","kind":"end","outcome":"nothing_sent"}
  ]}'),
  ('booking', 1, '{"starts":[{"event":"visit_booked","often":"once_a_subject"}],"only_for":["demo"],"leaves":[],"steps":[
    {"id":"which","kind":"branch","paths":[{"when":[{"fact":"one_visit"}],"next":"pays"}],"otherwise":"demo_booked"},
    {"id":"pays","kind":"branch","paths":[{"when":[{"fact":"pays_in_app"}],"next":"one_visit_booked_in_app"}],"otherwise":"one_visit_booked"},
    {"id":"demo_booked","kind":"message","template":"consultation_booked_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"one_visit_booked","kind":"message","template":"one_visit_booked_v3","goes":"any_time","late":"any","next":"end"},
    {"id":"one_visit_booked_in_app","kind":"message","template":"one_visit_booked_v4","goes":"any_time","late":"any","next":"end"},
    {"id":"end","kind":"end","outcome":"done"}
  ]}'),
  ('site', 1, '{"starts":[{"event":"site_booking_answered","often":"every_time"}],"only_for":[],"leaves":[],"steps":[
    {"id":"why","kind":"branch","paths":[{"when":[{"fact":"already_booked"}],"next":"already_booked"},{"when":[{"fact":"books_in_app"}],"next":"book_in_app"},{"when":[{"fact":"address_not_served"}],"next":"not_served"},{"when":[{"fact":"address_on_account"}],"next":"on_account"}],"otherwise":"end_nothing"},
    {"id":"already_booked","kind":"message","template":"consultation_exists_v2","goes":"any_time","late":"any","next":"end"},
    {"id":"book_in_app","kind":"message","template":"book_in_app_v4","goes":"any_time","late":"any","next":"end"},
    {"id":"not_served","kind":"message","template":"address_not_served_v3","goes":"any_time","late":"any","next":"end"},
    {"id":"on_account","kind":"message","template":"address_on_account_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"end","kind":"end","outcome":"done"},
    {"id":"end_nothing","kind":"end","outcome":"nothing_sent"}
  ]}'),
  ('day', 1, '{"starts":[{"event":"visit_booked","often":"anew"},{"event":"visit_moved","often":"anew"},{"event":"technician_on_the_way","often":"every_time"},{"event":"technician_at_gate","often":"every_time"},{"event":"technician_running_late","often":"every_time"},{"event":"technician_arrived","often":"once_a_subject"}],"only_for":[],"leaves":["visit_cancelled"],"steps":[
    {"id":"what","kind":"branch","paths":[{"when":[{"event":"technician_on_the_way"}],"next":"on_the_way"},{"when":[{"event":"technician_at_gate"}],"next":"at_gate"},{"when":[{"event":"technician_running_late"}],"next":"running_late"},{"when":[{"event":"technician_arrived"}],"next":"in_time"}],"otherwise":"evening_before"},
    {"id":"evening_before","kind":"wait","until":{"before":"visit","by":{"days":1}},"next":"which_reminder"},
    {"id":"which_reminder","kind":"branch","paths":[{"when":[{"fact":"own_patch_service"}],"next":"own_patch_reminder"},{"when":[{"fact":"questions_left"}],"next":"reminder_questions"}],"otherwise":"reminder"},
    {"id":"own_patch_reminder","kind":"message","template":"own_patch_reminder_v1","goes":"from_reminder_hour","late":"same_day","unless":[{"sent":["own_patch_reminder","reminder_questions","reminder"],"within":{"days":1}}],"next":"demo_soon"},
    {"id":"reminder_questions","kind":"message","template":"visit_reminder_questions_v1","goes":"from_reminder_hour","late":"same_day","unless":[{"sent":["own_patch_reminder","reminder_questions","reminder"],"within":{"days":1}}],"next":"demo_soon"},
    {"id":"reminder","kind":"message","template":"visit_reminder_v1","goes":"from_reminder_hour","late":"same_day","unless":[{"sent":["own_patch_reminder","reminder_questions","reminder"],"within":{"days":1}}],"next":"demo_soon"},
    {"id":"demo_soon","kind":"branch","paths":[{"when":[{"fact":"demo"}],"next":"two_hours_before"}],"otherwise":"end"},
    {"id":"two_hours_before","kind":"wait","until":{"before":"visit","by":{"minutes":120},"if_past":"end"},"next":"soon"},
    {"id":"soon","kind":"message","template":"consultation_soon_v1","goes":"any_time","late":"until_moment","unless":[{"sent":["soon"],"within":{"hours":4}}],"next":"end"},
    {"id":"on_the_way","kind":"message","template":"technician_on_the_way_v1","goes":"any_time","late":{"minutes":30},"next":"end"},
    {"id":"at_gate","kind":"message","template":"technician_at_gate_v1","goes":"any_time","late":{"minutes":10},"next":"end"},
    {"id":"running_late","kind":"message","template":"technician_running_late_v1","goes":"any_time","late":{"minutes":30},"next":"end"},
    {"id":"in_time","kind":"branch","paths":[{"when":[{"within":{"minutes":{"setting":"arrival_notice_min"}}}],"next":"arrived"}],"otherwise":"end_nothing"},
    {"id":"arrived","kind":"message","template":"technician_arrived_v1","goes":"any_time","late":{"minutes":{"setting":"arrival_notice_min"}},"next":"end"},
    {"id":"end","kind":"end","outcome":"done"},
    {"id":"end_nothing","kind":"end","outcome":"nothing_sent"}
  ]}'),
  ('after', 1, '{"starts":[{"event":"demo_done","often":"once_a_subject"}],"only_for":[],"leaves":[],"steps":[
    {"id":"few_hours","kind":"wait","until":{"after":"visit","by":{"hours":3}},"next":"follow_up"},
    {"id":"follow_up","kind":"message","template":"consultation_follow_up_v3","goes":"from_reminder_hour","late":{"hours":45},"unless":[{"fact":"fit_was_booked"},{"fact":"demo_lost"}],"next":"two_days"},
    {"id":"two_days","kind":"wait","until":{"after":"visit","by":{"days":2}},"next":"going_ahead"},
    {"id":"going_ahead","kind":"branch","paths":[{"when":[{"fact":"agreed_to_launches"}],"next":"nudge"}],"otherwise":"week"},
    {"id":"nudge","kind":"message","template":"fit_nudge_v1","goes":"from_reminder_hour","late":"same_day","unless":[{"fact":"fit_booked"},{"fact":"on_order"},{"fact":"own_patch_welcomed"},{"fact":"demo_lost"}],"next":"week"},
    {"id":"week","kind":"wait","until":{"after":"visit","by":{"days":7}},"next":"still_going_ahead"},
    {"id":"still_going_ahead","kind":"branch","paths":[{"when":[{"fact":"agreed_to_launches"}],"next":"last_nudge"}],"otherwise":"end_nothing"},
    {"id":"last_nudge","kind":"message","template":"fit_last_nudge_v1","goes":"from_reminder_hour","late":"same_day","unless":[{"fact":"fit_booked"},{"fact":"on_order"},{"fact":"own_patch_welcomed"},{"fact":"demo_lost"}],"next":"end"},
    {"id":"end","kind":"end","outcome":"done"},
    {"id":"end_nothing","kind":"end","outcome":"nothing_sent"}
  ]}'),
  ('fit', 1, '{"starts":[{"event":"fit_done","often":"once_a_subject"}],"only_for":[],"leaves":[],"steps":[
    {"id":"few_hours","kind":"wait","until":{"after":"visit","by":{"hours":3}},"next":"aftercare"},
    {"id":"aftercare","kind":"message","template":"fit_aftercare_v4","goes":"from_reminder_hour","late":{"hours":45},"next":"first_days"},
    {"id":"first_days","kind":"wait","until":{"after":"visit","by":{"days":{"setting":"check_in_days","key":"first"}}},"next":"first_check_in"},
    {"id":"first_check_in","kind":"message","template":"first_check_in_v1","goes":"from_reminder_hour","late":"same_day","next":"week"},
    {"id":"week","kind":"wait","until":{"after":"visit","by":{"days":7}},"next":"may_ask"},
    {"id":"may_ask","kind":"branch","paths":[{"when":[{"fact":"replacement"},{"fact":"review_asked"}],"next":"weeks"},{"when":[{"fact":"agreed_to_launches"}],"next":"review"}],"otherwise":"weeks"},
    {"id":"review","kind":"message","template":"review_request_v1","goes":"from_reminder_hour","late":"same_day","next":"weeks"},
    {"id":"weeks","kind":"wait","until":{"after":"visit","by":{"days":{"setting":"check_in_days","key":"second"}}},"next":"second_check_in"},
    {"id":"second_check_in","kind":"message","template":"second_check_in_v3","goes":"from_reminder_hour","late":"same_day","next":"end"},
    {"id":"end","kind":"end","outcome":"done"}
  ]}'),
  ('service', 1, '{"starts":[{"event":"service_done","often":"once_a_person"}],"only_for":["second_service"],"leaves":[],"steps":[
    {"id":"few_hours","kind":"wait","until":{"after":"visit","by":{"hours":3}},"next":"agreed"},
    {"id":"agreed","kind":"branch","paths":[{"when":[{"fact":"agreed_to_launches"}],"next":"invite"}],"otherwise":"end_nothing"},
    {"id":"invite","kind":"message","template":"referral_nudge_v1","goes":"from_reminder_hour","late":{"hours":45},"next":"end"},
    {"id":"end","kind":"end","outcome":"done"},
    {"id":"end_nothing","kind":"end","outcome":"nothing_sent"}
  ]}'),
  ('recall', 1, '{"starts":[{"event":"batch_recalled","often":"once_a_subject"}],"only_for":[],"leaves":[],"steps":[
    {"id":"notice","kind":"message","template":"recall_notice_v2","goes":"any_time","late":"any","next":"care"},
    {"id":"care","kind":"end","outcome":"care_task"}
  ]}'),
  ('payments', 1, '{"starts":[{"event":"visit_booked","often":"once_a_subject"},{"event":"payment_asked","often":"every_time"},{"event":"payment_made","often":"once_a_subject"},{"event":"nothing_to_pay","often":"once_a_subject"},{"event":"refund_made","often":"once_a_subject"}],"only_for":[],"leaves":[],"steps":[
    {"id":"what","kind":"branch","paths":[{"when":[{"event":"payment_asked"}],"next":"which_link"},{"when":[{"event":"payment_made"}],"next":"which_payment"},{"when":[{"event":"nothing_to_pay"}],"next":"fitted_code"},{"when":[{"event":"refund_made"}],"next":"which_refund"}],"otherwise":"paid_how"},
    {"id":"paid_how","kind":"branch","paths":[{"when":[{"fact":"demo"}],"next":"end_nothing"},{"when":[{"fact":"paid"}],"next":"whose_patch"},{"when":[{"fact":"paid_by_credit"}],"next":"booked_credit"},{"when":[{"fact":"covered_by_code"}],"next":"booked_code"},{"when":[{"fact":"pays_at_visit"}],"next":"booked_at_visit"}],"otherwise":"end_nothing"},
    {"id":"whose_patch","kind":"branch","paths":[{"when":[{"fact":"own_patch_service"}],"next":"agreed"}],"otherwise":"booked"},
    {"id":"agreed","kind":"branch","paths":[{"when":[{"fact":"agreed_to_visits"}],"next":"booked_own_patch"}],"otherwise":"booked"},
    {"id":"booked","kind":"message","template":"visit_booked_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"booked_own_patch","kind":"message","template":"own_patch_booked_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"booked_credit","kind":"message","template":"visit_booked_credit_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"booked_code","kind":"message","template":"visit_booked_code_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"booked_at_visit","kind":"message","template":"visit_booked_at_visit_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"which_link","kind":"branch","paths":[{"when":[{"fact":"advance"}],"next":"advance_link"}],"otherwise":"link"},
    {"id":"link","kind":"message","template":"payment_link_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"advance_link","kind":"message","template":"advance_link_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"which_payment","kind":"branch","paths":[{"when":[{"fact":"order_payment_recorded"}],"next":"order_paid"},{"when":[{"fact":"upi_payment_recorded"}],"next":"upi_received"},{"when":[{"fact":"visit_price_paid"}],"next":"link_paid"}],"otherwise":"end_nothing"},
    {"id":"order_paid","kind":"message","template":"custom_order_paid_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"upi_received","kind":"message","template":"upi_received_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"link_paid","kind":"message","template":"link_paid_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"fitted_code","kind":"message","template":"visit_fitted_code_v4","goes":"any_time","late":"any","next":"end"},
    {"id":"which_refund","kind":"branch","paths":[{"when":[{"fact":"order_refunded"}],"next":"order_refunded"},{"when":[{"fact":"visit_given_back"}],"next":"fit_refunded"}],"otherwise":"end_nothing"},
    {"id":"order_refunded","kind":"message","template":"custom_order_refunded_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"fit_refunded","kind":"message","template":"fit_refunded_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"end","kind":"end","outcome":"done"},
    {"id":"end_nothing","kind":"end","outcome":"nothing_sent"}
  ]}'),
  ('moves', 1, '{"starts":[{"event":"visit_moved","often":"every_time"},{"event":"move_proposed","often":"once_a_subject"},{"event":"visit_cancelled","often":"once_a_subject"},{"event":"client_not_home","often":"once_a_subject"},{"event":"dispute_ruled","often":"once_a_subject"},{"event":"booking_given_back","often":"once_a_subject"}],"only_for":[],"leaves":[],"steps":[
    {"id":"what","kind":"branch","paths":[{"when":[{"event":"move_proposed"}],"next":"proposed"},{"when":[{"event":"visit_cancelled"}],"next":"what_back"},{"when":[{"event":"client_not_home"}],"next":"ruling"},{"when":[{"event":"dispute_ruled"}],"next":"dispute"},{"when":[{"event":"booking_given_back"}],"next":"given_back"}],"otherwise":"moved"},
    {"id":"moved","kind":"message","template":"visit_moved_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"proposed","kind":"message","template":"move_proposed_v1","goes":"any_time","late":"any","next":"answer"},
    {"id":"answer","kind":"wait","until":{"events":["visit_moved"],"longest":{"hours":{"setting":"move_proposal_hours"}},"if_none":"end"},"next":"end"},
    {"id":"what_back","kind":"branch","paths":[{"when":[{"fact":"refunded"},{"fact":"part_refunded"}],"next":"cancelled_refund"},{"when":[{"fact":"missed_by_us"}],"next":"missed_by_us"},{"when":[{"fact":"credit_back"}],"next":"cancelled_credit"},{"when":[{"fact":"credit_kept"}],"next":"cancelled_credit_lost"},{"when":[{"fact":"credit_gone"}],"next":"cancelled_credit_gone"}],"otherwise":"cancelled"},
    {"id":"missed_by_us","kind":"message","template":"visit_missed_by_us_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"cancelled_credit","kind":"message","template":"visit_cancelled_credit_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"cancelled_credit_lost","kind":"message","template":"visit_cancelled_credit_lost_v2","goes":"any_time","late":"any","next":"end"},
    {"id":"cancelled_credit_gone","kind":"message","template":"visit_cancelled_credit_gone_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"cancelled_refund","kind":"message","template":"visit_cancelled_refund_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"cancelled","kind":"message","template":"visit_cancelled_v2","goes":"any_time","late":"any","next":"end"},
    {"id":"ruling","kind":"wait","until":{"events":["no_show_ruled"],"longest":null,"if_none":null},"next":"ruled"},
    {"id":"ruled","kind":"branch","paths":[{"when":[{"fact":"refunded"}],"next":"waived_refund"},{"when":[{"fact":"part_refunded"}],"next":"charged_fee"},{"when":[{"fact":"credit_back"}],"next":"waived_credit_back"},{"when":[{"fact":"credit_gone"}],"next":"waived_credit_gone"},{"when":[{"fact":"charged"}],"next":"charged_how"},{"when":[{"fact":"paid"}],"next":"waived_paid"},{"when":[{"fact":"paid_by_credit"}],"next":"waived_credit"}],"otherwise":"waived"},
    {"id":"charged_how","kind":"branch","paths":[{"when":[{"fact":"paid"}],"next":"charged_paid"},{"when":[{"fact":"paid_by_credit"}],"next":"charged_credit"}],"otherwise":"missed"},
    {"id":"missed","kind":"message","template":"no_show_missed_v2","goes":"any_time","late":"any","next":"end"},
    {"id":"charged_paid","kind":"message","template":"no_show_charged_paid_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"charged_fee","kind":"message","template":"no_show_charged_fee_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"charged_credit","kind":"message","template":"no_show_charged_credit_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"waived","kind":"message","template":"no_show_waived_v2","goes":"any_time","late":"any","next":"end"},
    {"id":"waived_paid","kind":"message","template":"no_show_waived_paid_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"waived_refund","kind":"message","template":"no_show_waived_refund_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"waived_credit","kind":"message","template":"no_show_waived_credit_v2","goes":"any_time","late":"any","next":"end"},
    {"id":"waived_credit_back","kind":"message","template":"no_show_waived_credit_back_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"waived_credit_gone","kind":"message","template":"no_show_waived_credit_gone_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"dispute","kind":"branch","paths":[{"when":[{"fact":"refunded"}],"next":"dispute_refunded"},{"when":[{"fact":"credit_back"}],"next":"dispute_credit_back"},{"when":[{"fact":"credit_gone"}],"next":"dispute_credit_gone"}],"otherwise":"dispute_upheld"},
    {"id":"dispute_upheld","kind":"message","template":"no_show_dispute_upheld_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"dispute_refunded","kind":"message","template":"no_show_dispute_refunded_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"dispute_credit_back","kind":"message","template":"no_show_dispute_credit_back_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"dispute_credit_gone","kind":"message","template":"no_show_dispute_credit_gone_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"given_back","kind":"branch","paths":[{"when":[{"fact":"was_a_move"}],"next":"move_back"},{"when":[{"fact":"refunded"}],"next":"booking_refunded"},{"when":[{"fact":"paid_by_credit"}],"next":"not_made_credit"}],"otherwise":"not_made"},
    {"id":"move_back","kind":"branch","paths":[{"when":[{"fact":"refunded"}],"next":"move_refunded"}],"otherwise":"move_not_made"},
    {"id":"move_refunded","kind":"message","template":"move_refunded_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"move_not_made","kind":"message","template":"move_not_made_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"booking_refunded","kind":"message","template":"booking_refunded_v3","goes":"any_time","late":"any","next":"end"},
    {"id":"not_made","kind":"message","template":"booking_not_made_v3","goes":"any_time","late":"any","next":"end"},
    {"id":"not_made_credit","kind":"message","template":"booking_not_made_credit_v3","goes":"any_time","late":"any","next":"end"},
    {"id":"end","kind":"end","outcome":"done"}
  ]}'),
  ('credits', 1, '{"starts":[{"event":"credits_ending","often":"once_a_subject"}],"only_for":[],"leaves":[],"steps":[
    {"id":"first_days","kind":"wait","until":{"before":"credits_end","by":{"days":{"setting":"credit_reminder_days","key":"first"}},"if_past":"last_days"},"next":"first"},
    {"id":"first","kind":"message","template":"credits_expiring_v2","goes":"from_reminder_hour","late":"until_next_wait","unless":[{"fact":"credits_used"}],"next":"last_days"},
    {"id":"last_days","kind":"wait","until":{"before":"credits_end","by":{"days":{"setting":"credit_reminder_days","key":"last"}},"if_past":"end"},"next":"last"},
    {"id":"last","kind":"message","template":"credits_expiring_v2","goes":"from_reminder_hour","late":"until_moment","unless":[{"fact":"credits_used"}],"next":"end"},
    {"id":"end","kind":"end","outcome":"done"}
  ]}'),
  ('referrals', 1, '{"starts":[{"event":"friend_fitted","often":"once_a_subject"}],"only_for":[],"leaves":[],"steps":[
    {"id":"held","kind":"branch","paths":[{"when":[{"fact":"referral_held"}],"next":"review"}],"otherwise":"whose"},
    {"id":"review","kind":"wait","until":{"events":["referral_ruled"],"longest":null,"if_none":null},"next":"allowed"},
    {"id":"allowed","kind":"branch","paths":[{"when":[{"fact":"referral_refused"}],"next":"told_no"}],"otherwise":"whose"},
    {"id":"told_no","kind":"branch","paths":[{"when":[{"fact":"given_nothing"}],"next":"end_nothing"}],"otherwise":"whose_refused"},
    {"id":"whose_refused","kind":"branch","paths":[{"when":[{"fact":"referrer"}],"next":"referrer_refused"}],"otherwise":"friend_refused"},
    {"id":"referrer_refused","kind":"message","template":"referral_rejected_referrer_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"friend_refused","kind":"message","template":"referral_rejected_friend_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"whose","kind":"branch","paths":[{"when":[{"fact":"referrer"}],"next":"referrer_given"}],"otherwise":"friend_given"},
    {"id":"referrer_given","kind":"branch","paths":[{"when":[{"fact":"given_nothing"}],"next":"referrer_thanks"},{"when":[{"fact":"friend_given_nothing"}],"next":"referrer_only"},{"when":[{"fact":"both_given_the_same"}],"next":"referrer_same"}],"otherwise":"referrer_each"},
    {"id":"referrer_thanks","kind":"message","template":"friend_fitted_thanks_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"referrer_only","kind":"message","template":"friend_fitted_yours_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"referrer_same","kind":"message","template":"friend_fitted_v2","goes":"any_time","late":"any","next":"end"},
    {"id":"referrer_each","kind":"message","template":"friend_fitted_each_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"friend_given","kind":"branch","paths":[{"when":[{"fact":"given_nothing"}],"next":"end_nothing"}],"otherwise":"friend_credited"},
    {"id":"friend_credited","kind":"message","template":"friend_credited_v2","goes":"any_time","late":"any","next":"end"},
    {"id":"end","kind":"end","outcome":"done"},
    {"id":"end_nothing","kind":"end","outcome":"nothing_sent"}
  ]}'),
  ('next', 1, '{"starts":[{"event":"service_due","often":"once_a_subject"}],"only_for":[],"leaves":[],"steps":[
    {"id":"before_due","kind":"wait","until":{"before":"service_due","by":{"days":{"setting":"booking_days","key":"reminder_before_due"}}},"next":"overdue"},
    {"id":"overdue","kind":"branch","paths":[{"when":[{"fact":"service_overdue"}],"next":"overdue_reminder"}],"otherwise":"due_reminder"},
    {"id":"due_reminder","kind":"message","template":"next_visit_due_v1","goes":"from_reminder_hour","late":"until_next_wait","unless":[{"fact":"booked_since"}],"next":"past_due"},
    {"id":"overdue_reminder","kind":"message","template":"next_visit_overdue_v1","goes":"from_reminder_hour","late":"until_next_wait","unless":[{"fact":"booked_since"}],"next":"past_due"},
    {"id":"past_due","kind":"wait","until":{"after":"service_due","by":{"days":{"setting":"booking_days","key":"at_risk_after_due"}}},"next":"still_due"},
    {"id":"still_due","kind":"branch","paths":[{"when":[{"fact":"booked_since"}],"next":"end"}],"otherwise":"at_risk"},
    {"id":"end","kind":"end","outcome":"done"},
    {"id":"at_risk","kind":"end","outcome":"care_task"}
  ]}'),
  ('own', 1, '{"starts":[{"event":"own_patch_marked","often":"once_a_person"},{"event":"own_patch_service_done","often":"once_a_person"}],"only_for":[],"leaves":[],"steps":[
    {"id":"what","kind":"branch","paths":[{"when":[{"event":"own_patch_service_done"}],"next":"few_hours"}],"otherwise":"may_welcome"},
    {"id":"may_welcome","kind":"branch","paths":[{"when":[{"fact":"own_service_booked_or_done"}],"next":"end_nothing"},{"when":[{"fact":"agreed_to_launches"}],"next":"welcome"}],"otherwise":"end_nothing"},
    {"id":"welcome","kind":"message","template":"own_patch_welcome_v1","goes":"any_time","late":"any","next":"few_days"},
    {"id":"few_days","kind":"wait","until":{"after":{"step":"welcome"},"by":{"days":{"setting":"own_patch_nudge_days"}}},"next":"welcomed"},
    {"id":"welcomed","kind":"branch","paths":[{"when":[{"step":"welcome","result":"not_sent"}],"next":"end_nothing"}],"otherwise":"nudge"},
    {"id":"nudge","kind":"message","template":"own_patch_nudge_v1","goes":"from_reminder_hour","late":"same_day","unless":[{"fact":"visit_booked_or_own_service_done"},{"fact":"person_lost"},{"not":"own_patch"},{"not":"agreed_to_launches"}],"next":"end"},
    {"id":"few_hours","kind":"wait","until":{"after":"visit","by":{"hours":3}},"next":"care"},
    {"id":"care","kind":"message","template":"own_patch_care_v1","goes":"from_reminder_hour","late":{"hours":45},"next":"end"},
    {"id":"end","kind":"end","outcome":"done"},
    {"id":"end_nothing","kind":"end","outcome":"nothing_sent"}
  ]}'),
  ('code', 1, '{"starts":[{"event":"code_asked","often":"every_time"}],"only_for":[],"leaves":[],"steps":[
    {"id":"code","kind":"message","template":"login_code_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"end","kind":"end","outcome":"done"}
  ]}'),
  ('account', 1, '{"starts":[{"event":"concern_raised","often":"once_a_subject"},{"event":"deletion_asked","often":"once_a_subject"}],"only_for":[],"leaves":[],"steps":[
    {"id":"what","kind":"branch","paths":[{"when":[{"event":"deletion_asked"}],"next":"ruling"}],"otherwise":"concern_received"},
    {"id":"concern_received","kind":"message","template":"concern_received_v1","goes":"any_time","late":"any","next":"answer"},
    {"id":"answer","kind":"wait","until":{"events":["concern_answered"],"longest":null,"if_none":null},"next":"concern_answered"},
    {"id":"concern_answered","kind":"message","template":"concern_answered_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"ruling","kind":"wait","until":{"events":["deletion_ruled"],"longest":null,"if_none":null},"next":"ruled"},
    {"id":"ruled","kind":"branch","paths":[{"when":[{"fact":"deletion_refused"}],"next":"deletion_refused"}],"otherwise":"deletion_done"},
    {"id":"deletion_done","kind":"message","template":"deletion_done_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"deletion_refused","kind":"message","template":"deletion_rejected_v1","goes":"any_time","late":"any","next":"end"},
    {"id":"end","kind":"end","outcome":"done"}
  ]}');

-- backfill: the 17 rows above, two writes each at most.
UPDATE flow_versions SET published_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');
