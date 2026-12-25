-- The agent the calling provider holds for each kind of call: what it carries, and how far a change to it has got
-- (src/domain/calls/call-agents.ts).

CREATE TABLE call_agents (
  kind_id TEXT NOT NULL REFERENCES call_kinds (id),
  -- As CALLING_PROVIDER names it: a change of provider begins again.
  provider TEXT NOT NULL,
  -- The provider's own IDs of it, and of the version new calls go by; NULL until each is known.
  agent_id TEXT,
  live_version TEXT,
  -- What that version was made from: a hash of all that was sent, and the kind's version. NULL until one is live.
  live_hash TEXT,
  kind_version INTEGER,
  synced_at TEXT,
  -- A change under way: what it brings, and the version saved for it that no call goes by yet.
  next_hash TEXT,
  next_version TEXT,
  -- Since when its last tries failed, and why; NULL while all is well.
  fault TEXT CHECK (fault IN ('unreachable', 'refused', 'too_long')),
  -- The provider's code, or how many characters too long.
  fault_detail TEXT,
  fault_since TEXT,
  -- Not tried again before this.
  try_at TEXT,
  -- What was refused and somebody had sent again, as next_hash names it: refused once more, it is told so.
  again_hash TEXT,
  -- 1 while it still has questions of the words before, for the calls that went on them.
  asks_old INTEGER NOT NULL DEFAULT 0,
  -- Since when a wish not to be called would not be heard on its calls, which wait; NULL while it would.
  not_heard_since TEXT,
  -- When the daily check last looked at it whole, so that one cut short goes on with the others.
  looked_at TEXT,
  -- The job that has it, and until when no other may take it.
  held_by TEXT,
  held_until TEXT,
  PRIMARY KEY (kind_id, provider)
);

-- What somebody changed at the provider, kept to read once ours was put back.
CREATE TABLE call_agent_edits (
  id TEXT PRIMARY KEY,
  kind_id TEXT NOT NULL REFERENCES call_kinds (id),
  provider TEXT NOT NULL,
  -- Each thing changed: where, and what it said there (JSON).
  edits TEXT NOT NULL,
  -- The same by our own names: an opening line, the brief, or `other` for all else (JSON).
  parts TEXT NOT NULL,
  found_at TEXT NOT NULL,
  -- When ours was live again; NULL until then.
  put_back_at TEXT
);

CREATE INDEX call_agent_edits_by_kind ON call_agent_edits (kind_id, found_at);

-- The kind of call a try went by, and the version its agent carried as it was placed; NULL where it needed no agent.
ALTER TABLE calls ADD COLUMN kind_id TEXT;
ALTER TABLE calls ADD COLUMN kind_version INTEGER;

-- When the hours for promotions next opened after a call nobody had read first held the message: until then it may go
-- however late, and after by its step's own times (src/domain/flows/late-messages.ts); NULL for one no call held.
ALTER TABLE outbound_messages ADD COLUMN late_from TEXT;
