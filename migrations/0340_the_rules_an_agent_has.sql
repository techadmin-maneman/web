-- The rules ops set for the calls made to us, as the agent that answers our line was last sent them
-- (docs/decisions/0472-the-main-line-answered.md).

-- In JSON, for that kind alone; NULL while a change of them is going live, or where a release that did not keep them sent it.
ALTER TABLE call_agents ADD COLUMN rules_sent TEXT;
