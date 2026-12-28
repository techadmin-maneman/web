// The rest of the history ./cron-reads.test.ts measures a run against, a row for each of `n`: the photographs in chats,
// and the call library's files, each in an item of its own, with the site's words published as often.

export const moreHistory = (ago: string): string[] => [
  // A photograph kept with each (docs/decisions/0410-photos-in-the-chat.md).
  `INSERT INTO chat_photos (id, conversation_id, message_id, state, object_key, content_type, created_at)
   SELECT 'cph-' || i, 'cv-' || i, 'cm-' || i, 'kept', 'chats/cv-' || i || '/cph-' || i || '.jpg', 'image/jpeg',
     '${ago}' FROM n`,
  `INSERT INTO library_items (id, name, name_key, role, revision, added_by, added_at, checked_by, checked_at)
   SELECT 'library_' || i, 'File ' || i, 'file ' || i, 'knowledge', 'r-' || i, 'history', '${ago}', 'history', '${ago}' FROM n`,
  `INSERT INTO library_files (id, name, kind, bytes, uploaded_by, uploaded_at, taken_at)
   SELECT 'lf-' || i, i || '.txt', 'text', 5, 'history', '${ago}', '${ago}' FROM n`,
  `INSERT INTO library_versions (id, item_id, version, role, text, text_hash, file_id, set_by, set_at)
   SELECT 'lv-' || i, 'library_' || i, 1, 'knowledge', 'Words ' || i, 'h-' || i, 'lf-' || i, 'history', '${ago}' FROM n`,
  `INSERT INTO call_agent_edits (id, kind_id, provider, edits, parts, found_at)
   SELECT 'cae-' || i, 'demo_booking', 'sparrow', '[]', '[]', '${ago}' FROM n`,
  `INSERT INTO site_word_publishes (id, words, lines, published_by, published_at)
   SELECT 'swp-' || i, '{}', 0, 'history', '${ago}' FROM n`,
  `INSERT INTO call_reviews (id, call_id, person_id, nth, what, by, at)
   SELECT 'cr-' || i, 'reviewed-' || i, 'p-' || i, 1, 'agreed', 'history', '${ago}' FROM n`,
  `INSERT INTO call_tries (id, kind_id, caller_id, staff, language, shape, said, sent_hash, provider, state, placed_at, ended_at)
   SELECT 'cy-' || i, 'demo_booking', 'demo_booking_1', 'history', 'hi', '{}', 's', 'h', 'sparrow', 'nobody', '${ago}',
     '${ago}' FROM n`,
  `INSERT INTO call_tallies (id, kind_id, kind_version, placed_on, answered, broken, lines)
   SELECT 'ct-' || i, 'service_due', 1, substr('${ago}', 1, 10), 1, 0, '{}' FROM n`,
  // Settled, as nearly every one is.
  `INSERT INTO calls_to_us (id, provider, provider_call_id, heard_at, settled_at)
   SELECT 'ctu-' || i, 'bolna', 'theirs-to-us-' || i, '${ago}', strftime('%Y-%m-%dT%H:%M:%fZ', '${ago}', '+59 days') FROM n`,
  `INSERT INTO late_yeses (call_id, what, starts_at, asked_at) SELECT 'ctu-' || i, 'demo', '${ago}', '${ago}' FROM n`,
];
