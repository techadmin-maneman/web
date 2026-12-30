-- Every version of a kind of call takes the voice and the model a new kind begins with. No voice stands for
-- that one (src/policy/call-kinds.ts): a release that does not have it can read no voice, and not its name. Approved versions
-- change too, as no call has gone by one.
UPDATE call_kind_versions
   SET shape = json_set(shape, '$.voice', NULL, '$.model', 'model_1')
 WHERE shape ->> '$.voice' IS NOT NULL OR shape ->> '$.model' IS NOT 'model_1';
