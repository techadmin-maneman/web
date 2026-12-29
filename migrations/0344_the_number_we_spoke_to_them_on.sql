-- Whether we spoke to somebody on the number their record has (docs/decisions/0446-who-may-be-called.md): 1 where that was
-- so as the call was kept, so that a flow may call them without asking Growth. 0 for every call before this one, and for any
-- it was not so of.
ALTER TABLE calls ADD COLUMN on_their_number INTEGER NOT NULL DEFAULT 0 CHECK (on_their_number IN (0, 1));
