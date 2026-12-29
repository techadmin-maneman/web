-- Whether a flow may call them without asking Growth, as we have spoken to them; 0 for every call before this one.
ALTER TABLE calls ADD COLUMN spoken_to INTEGER NOT NULL DEFAULT 0 CHECK (spoken_to IN (0, 1));
