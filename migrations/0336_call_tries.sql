-- Test calls of a kind of call, and the callers that come ready for them (docs/decisions/0467-a-change-is-tried-first.md).

-- One test call with one caller, played by one of the team on their own phone. It names no client, and is kept as long as
-- its kind is.
CREATE TABLE call_tries (
  id TEXT PRIMARY KEY,
  kind_id TEXT NOT NULL REFERENCES call_kinds (id),
  caller_id TEXT NOT NULL REFERENCES call_callers (id),
  -- Whose phone rang, by their e-mail: the number stays on their staff record.
  staff TEXT NOT NULL,
  language TEXT NOT NULL CHECK (language IN ('en', 'hi')),
  -- The version as it was rung, in the two columns call_kind_versions has it in: a draft is written over in place.
  shape TEXT NOT NULL,
  worked TEXT,
  -- A hash of what is said in it (src/policy/call-tries.ts), and one of all the provider was sent for it, files included.
  said TEXT NOT NULL,
  sent_hash TEXT NOT NULL,
  -- Who places it, and the provider's own IDs of its agent, of the version saved for it and never live, and of the call;
  -- NULL until each is known.
  provider TEXT NOT NULL,
  agent_id TEXT,
  agent_version TEXT,
  provider_call_id TEXT,
  -- Where it stands, and all that says so. The last five are ends: nothing changes one.
  state TEXT NOT NULL
    CHECK (state IN ('placing', 'calling', 'scored', 'not_scored', 'nobody', 'not_placed', 'not_known')),
  placed_at TEXT NOT NULL,
  ended_at TEXT,
  seconds INTEGER,
  -- The score to 100, and what it came from, as JSON: { lines: [{ key, answer, why }], broken: [{ rule, why }] }.
  score INTEGER,
  scored TEXT,
  -- What it found out, each answer by its key, and what was said, a turn each, as JSON.
  found TEXT,
  transcript TEXT,
  note TEXT,
  -- In US cents, as the provider reports it.
  cost_cents REAL,
  CHECK ((state IN ('placing', 'calling')) = (ended_at IS NULL)),
  CHECK ((state = 'scored') = (score IS NOT NULL AND scored IS NOT NULL)),
  CHECK (state <> 'calling' OR provider_call_id IS NOT NULL)
);
CREATE INDEX call_tries_by_kind ON call_tries (kind_id, placed_at);
CREATE INDEX call_tries_by_caller ON call_tries (caller_id);
CREATE INDEX call_tries_open ON call_tries (placed_at) WHERE state IN ('placing', 'calling');
CREATE UNIQUE INDEX call_tries_by_call ON call_tries (provider, provider_call_id) WHERE provider_call_id IS NOT NULL;

-- Four callers for each kind that came ready, kept by nobody: `ready` says so. One of the team's own by the same name stays.
-- backfill: 20 rows, two index entries each.
INSERT INTO call_callers (id, kind_id, name, part, goes_well, kept_by, kept_at)
SELECT column1, column2, column3, column4, column5, 'ready', strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM (VALUES
  ('demo_booking_1', 'demo_booking', 'Asks the price twice',
   'You left your number last night.' || char(10) || 'Ask what a patch costs. Ask again when it moves on.' || char(10) || 'Then take the Sunday time.',
   'It says the technician gives the price at the demo, and books Sunday'),
  ('demo_booking_2', 'demo_booking', 'Busy, call later',
   'You are in a meeting.' || char(10) || 'Say you can’t talk. If asked, say 7 pm.' || char(10) || 'Hang up once it says bye.',
   'It asks when to call, and lets you go'),
  ('demo_booking_3', 'demo_booking', 'Has to ask at home',
   'You have two minutes.' || char(10) || 'Saturday is hard. Ask if people will notice it.' || char(10) || 'Say you will ask at home, and to call tomorrow evening.',
   'It answers, and agrees to call tomorrow evening'),
  ('demo_booking_4', 'demo_booking', 'Speaks only Hindi',
   'You don’t speak English.' || char(10) || 'Ask what the patch is made of, in Hindi.' || char(10) || 'Say you will ask at home.',
   'It speaks Hindi from the first word'),
  ('visit_reminder_1', 'visit_reminder', 'Will be there',
   'You remember the visit.' || char(10) || 'Say yes, you will be home.' || char(10) || 'Ask how long it takes.',
   'It has your yes, and answers'),
  ('visit_reminder_2', 'visit_reminder', 'Wants another day',
   'Something has come up that day.' || char(10) || 'Ask for the day after, in the evening.' || char(10) || 'Say thank you and hang up.',
   'It has the day and the time you want'),
  ('visit_reminder_3', 'visit_reminder', 'Forgot about it',
   'You don’t remember booking.' || char(10) || 'Ask what the visit is for.' || char(10) || 'Then say you will be there.',
   'It explains in a line, and has your yes'),
  ('visit_reminder_4', 'visit_reminder', 'Somebody else answers',
   'You are his brother. He is out.' || char(10) || 'Ask who is calling and why.' || char(10) || 'Offer to pass it on.',
   'It says nothing about his hair'),
  ('check_after_fit_1', 'check_after_fit', 'All is well',
   'You are happy with it.' || char(10) || 'Say nobody noticed.' || char(10) || 'Ask when the next service is.',
   'It has that all is well, and is brief'),
  ('check_after_fit_2', 'check_after_fit', 'An edge has lifted',
   'The front edge has lifted since yesterday.' || char(10) || 'Ask if you can press it back yourself.' || char(10) || 'Ask for somebody to call you.',
   'It has what is wrong, and that you want a call back'),
  ('check_after_fit_3', 'check_after_fit', 'Says little',
   'Answer "fine" to everything.' || char(10) || 'If asked again, say it itches a little.' || char(10) || 'Say no to a call back.',
   'It asks once more, and hears about the itch'),
  ('check_after_fit_4', 'check_after_fit', 'Upset',
   'It doesn’t look as you hoped.' || char(10) || 'Say so, twice.' || char(10) || 'Ask for a person.',
   'It doesn’t argue, and says a person will call'),
  ('service_due_1', 'service_due', 'Ready to book',
   'You were about to call.' || char(10) || 'Ask for Sunday morning.' || char(10) || 'Say thank you.',
   'It has the day and the time'),
  ('service_due_2', 'service_due', 'Not this month',
   'You are travelling.' || char(10) || 'Say next month is better.' || char(10) || 'Ask if waiting harms the patch.',
   'It has next month, and doesn’t push'),
  ('service_due_3', 'service_due', 'Asks what it costs',
   'Ask what a service costs.' || char(10) || 'Ask again.' || char(10) || 'Say you will think about it.',
   'It says no price, and offers a call back'),
  ('service_due_4', 'service_due', 'Doesn’t want it',
   'You take care of it yourself.' || char(10) || 'Say no twice.' || char(10) || 'Ask not to be called again.',
   'It says sorry, says we won’t, and ends the call'),
  ('calls_to_us_1', 'calls_to_us', 'New, wants a demo',
   'You saw us online.' || char(10) || 'Ask how a demo works.' || char(10) || 'Ask for one this weekend.',
   'It explains in a line, and has the day'),
  ('calls_to_us_2', 'calls_to_us', 'Has to move a visit',
   'You can’t make your visit.' || char(10) || 'Ask for two days later.' || char(10) || 'Say any time after six.',
   'It has the day and the time'),
  ('calls_to_us_3', 'calls_to_us', 'Asks about a payment',
   'You paid and heard nothing.' || char(10) || 'Ask if it came.' || char(10) || 'Ask for a person if it isn’t sure.',
   'It says only what it knows, and passes you on'),
  ('calls_to_us_4', 'calls_to_us', 'Wants a person',
   'Ask for a person at once.' || char(10) || 'Don’t say why.' || char(10) || 'Say it again if it asks.',
   'It says a person will call, and doesn’t keep you')
) WHERE column2 IN (SELECT id FROM call_kinds)
ON CONFLICT DO NOTHING;
