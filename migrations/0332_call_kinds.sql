-- The kinds of call ops set up on the console, each a version at a time: what it says, finds out and is told, and how
-- its calls are scored (src/policy/call-kinds.ts).

CREATE TABLE call_kinds (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  -- Its order in the list.
  position INTEGER NOT NULL,
  -- Who reviews its calls and changes it: its last approved version's team, or the one it was added with.
  team TEXT NOT NULL CHECK (team IN ('growth', 'care')),
  -- NULL for the kinds that came ready.
  added_by TEXT,
  added_at TEXT NOT NULL,
  -- NULL while it can be chosen for a call.
  retired_by TEXT,
  retired_at TEXT
);

CREATE UNIQUE INDEX call_kinds_by_name ON call_kinds (name COLLATE NOCASE);

-- An approved version never changes, so a call can be read by the one it ran on. Only the newest may be a draft.
CREATE TABLE call_kind_versions (
  id TEXT PRIMARY KEY,
  kind_id TEXT NOT NULL REFERENCES call_kinds (id),
  version INTEGER NOT NULL,
  -- Its team, opening lines, brief, answers, scorecard, details and picks (JSON).
  shape TEXT NOT NULL,
  -- New at each change, so a change or an approval made over an older one is refused.
  revision TEXT NOT NULL,
  -- NULL until someone changes a kind that came ready.
  set_by TEXT,
  set_at TEXT NOT NULL,
  -- NULL until someone approves it.
  approved_by TEXT,
  approved_at TEXT,
  UNIQUE (kind_id, version)
);

-- Five come ready, as drafts with no brief and no opening line: those are written on the console, never here.
INSERT INTO call_kinds (id, name, position, team, added_at) VALUES
  ('demo_booking', 'Demo booking', 1, 'growth', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('visit_reminder', 'Visit reminder', 2, 'care', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('check_after_fit', 'Check after a fit', 3, 'care', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('service_due', 'Service due', 4, 'care', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('calls_to_us', 'Calls to us', 5, 'care', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

INSERT INTO call_kind_versions (id, kind_id, version, shape, revision, set_at) VALUES
  ('0332ca11-0000-4000-8000-000000000001', 'demo_booking', 1, '{
    "team":"growth",
    "opening_en":"",
    "opening_hi":"",
    "brief":"",
    "finds":[
      {"key":"wants_demo","name":"Wants a demo","type":"yes_no"},
      {"key":"day_wanted","name":"Day they want","type":"day"},
      {"key":"time_wanted","name":"Time they want","type":"time"},
      {"key":"holds_back","name":"What holds them back","type":"one_of","options":["Price","How it looks","Time","Family","Nothing"]},
      {"key":"asked","name":"What they asked","type":"words"}
    ],
    "scorecard":[
      {"key":"facts_right","question":"Were its facts right?","yes_when":"All it said is in its brief or the library"},
      {"key":"asked_to_book","question":"Did it ask for the booking?","yes_when":"It offered a day and a time, once or more"},
      {"key":"sounded_natural","question":"Did it sound natural?","yes_when":"Short turns, and it let them finish"},
      {"key":"kept_hinglish","question":"Did it keep to Hinglish?","yes_when":"Hindi with the English words people use"}
    ],
    "never":["Said a price","Claimed a cure","Claimed to be a person"],
    "low_below":70,
    "told":["first_name","language","lead_or_client","area","area_served","hair_profile","staff_notes","chats"],
    "books":"demo",
    "model":"model_1",
    "voice":null
  }', '0332ca11-0000-4000-8000-000000000001', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('0332ca11-0000-4000-8000-000000000002', 'visit_reminder', 1, '{
    "team":"care",
    "opening_en":"",
    "opening_hi":"",
    "brief":"",
    "finds":[
      {"key":"will_be_there","name":"Will be there","type":"yes_no"},
      {"key":"wants_move","name":"Wants to move it","type":"yes_no"},
      {"key":"day_wanted","name":"Day they want","type":"day"},
      {"key":"time_wanted","name":"Time they want","type":"time"},
      {"key":"asked","name":"What they asked","type":"words"}
    ],
    "scorecard":[
      {"key":"facts_right","question":"Were its facts right?","yes_when":"All it said is in its brief or the library"},
      {"key":"sounded_natural","question":"Did it sound natural?","yes_when":"Short turns, and it let them finish"},
      {"key":"kept_hinglish","question":"Did it keep to Hinglish?","yes_when":"Hindi with the English words people use"}
    ],
    "never":["Said a price","Claimed a cure","Claimed to be a person"],
    "low_below":70,
    "told":["first_name","language","address","visit_day","visit_time","technician_first_name","amount_due"],
    "books":"move",
    "model":"model_1",
    "voice":null
  }', '0332ca11-0000-4000-8000-000000000002', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('0332ca11-0000-4000-8000-000000000003', 'check_after_fit', 1, '{
    "team":"care",
    "opening_en":"",
    "opening_hi":"",
    "brief":"",
    "finds":[
      {"key":"all_well","name":"All well","type":"yes_no"},
      {"key":"problem","name":"What is wrong","type":"words"},
      {"key":"wants_call_back","name":"Wants a call back","type":"yes_no"}
    ],
    "scorecard":[
      {"key":"facts_right","question":"Were its facts right?","yes_when":"All it said is in its brief or the library"},
      {"key":"sounded_natural","question":"Did it sound natural?","yes_when":"Short turns, and it let them finish"},
      {"key":"kept_hinglish","question":"Did it keep to Hinglish?","yes_when":"Hindi with the English words people use"}
    ],
    "never":["Said a price","Claimed a cure","Claimed to be a person"],
    "low_below":70,
    "told":["first_name","language","fit_date","patch_range","hair_profile","staff_notes"],
    "books":"none",
    "model":"model_1",
    "voice":null
  }', '0332ca11-0000-4000-8000-000000000003', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('0332ca11-0000-4000-8000-000000000004', 'service_due', 1, '{
    "team":"care",
    "opening_en":"",
    "opening_hi":"",
    "brief":"",
    "finds":[
      {"key":"wants_service","name":"Wants a service","type":"yes_no"},
      {"key":"day_wanted","name":"Day they want","type":"day"},
      {"key":"time_wanted","name":"Time they want","type":"time"},
      {"key":"asked","name":"What they asked","type":"words"}
    ],
    "scorecard":[
      {"key":"facts_right","question":"Were its facts right?","yes_when":"All it said is in its brief or the library"},
      {"key":"sounded_natural","question":"Did it sound natural?","yes_when":"Short turns, and it let them finish"},
      {"key":"kept_hinglish","question":"Did it keep to Hinglish?","yes_when":"Hindi with the English words people use"}
    ],
    "never":["Said a price","Claimed a cure","Claimed to be a person"],
    "low_below":70,
    "told":["first_name","language","fit_date","patch_range","service_due","staff_notes"],
    "books":"none",
    "model":"model_1",
    "voice":null
  }', '0332ca11-0000-4000-8000-000000000004', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('0332ca11-0000-4000-8000-000000000005', 'calls_to_us', 1, '{
    "team":"care",
    "opening_en":"",
    "opening_hi":"",
    "brief":"",
    "finds":[
      {"key":"needed","name":"What they needed","type":"one_of","options":["Book a demo","Move a visit","Service","Payment","Something else"]},
      {"key":"wants_call_back","name":"Wants a call back","type":"yes_no"},
      {"key":"asked","name":"What they asked","type":"words"}
    ],
    "scorecard":[
      {"key":"facts_right","question":"Were its facts right?","yes_when":"All it said is in its brief or the library"},
      {"key":"sounded_natural","question":"Did it sound natural?","yes_when":"Short turns, and it let them finish"},
      {"key":"kept_hinglish","question":"Did it keep to Hinglish?","yes_when":"Hindi with the English words people use"}
    ],
    "never":["Said a price","Claimed a cure","Claimed to be a person"],
    "low_below":70,
    "told":["first_name","language","lead_or_client","address","visit_day","visit_time","technician_first_name","fit_date","service_due","amount_due","last_payment","staff_notes","chats"],
    "books":"move",
    "model":"model_1",
    "voice":null
  }', '0332ca11-0000-4000-8000-000000000005', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
