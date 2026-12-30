-- Whether the landing's page was ever on screen, as the page told it: 1 or 0; NULL where it is not known, as for a landing told
-- before pages said so, and for a chat's, a call's or a lead's own touch.
ALTER TABLE touches ADD COLUMN on_screen INTEGER CHECK (on_screen IN (0, 1));
