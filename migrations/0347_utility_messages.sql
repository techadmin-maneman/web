-- The try-on's look, a demo's confirmation, the care of their own hair patch and an address we do not come to, each in a
-- version WhatsApp has approved as utility (docs/decisions/0276-a-message-whatsapp-refuses.md, point 7), the code's texts
-- of them (src/config/message-templates.ts, src/config/hindi-templates.ts).

INSERT INTO message_template_versions (name, message, version, category, image_header) VALUES
  ('tryon_result_v3', 'tryon_result_v1', 3, 'utility', 1),
  ('consultation_booked_v3', 'consultation_booked_v1', 3, 'utility', 0),
  ('own_patch_care_v2', 'own_patch_care_v1', 2, 'utility', 0),
  ('address_not_served_v4', 'address_not_served_v3', 2, 'utility', 0);

INSERT INTO message_template_texts (name, language, body, takes, buttons, status) VALUES
  ('tryon_result_v3', 'en', 'Hi {{1}}, the look you asked for is ready.' || char(10) || 'It''s an illustration made from your photo.', '[1]', '[]', 'approved'),
  ('tryon_result_v3', 'hi', 'नमस्ते {{1}}, आपने जो लुक माँगा था, वह तैयार है।' || char(10) || 'यह आपकी फ़ोटो से बना एक चित्रण है।', '[1]', '[]', 'approved'),
  ('consultation_booked_v3', 'en', 'Hi {{1}}, you''re booked.' || char(10) || 'Your demo is {{2}}, {{3}}, at home. To change it, open the Mane Man app.', '[1,3,4]', '[{"kind":"app","label":"Open the Mane Man app"}]', 'approved'),
  ('consultation_booked_v3', 'hi', 'नमस्ते {{1}}, आपकी बुकिंग हो गई।' || char(10) || 'आपका डेमो {{2}}, {{3}} बजे के बीच, आपके घर पर है। बदलने के लिए Mane Man ऐप खोलें।', '[1,3,4]', '[{"kind":"app","label":"ऐप खोलें"}]', 'approved'),
  ('own_patch_care_v2', 'en', 'Hi {{1}}, your visit is done.' || char(10) || 'How to look after your hair patch: {{2}}' || char(10) || 'Any question, reply here.', '[1,2]', '[]', 'approved'),
  ('address_not_served_v4', 'en', 'Hi {{1}}, your booking wasn''t made.' || char(10) || 'Pincode {{2}}, your address on file, isn''t in our service area. If you''ve moved, change your address in the Mane Man app.', '[1,2]', '[{"kind":"app","label":"Open the Mane Man app"}]', 'approved'),
  ('address_not_served_v4', 'hi', 'नमस्ते {{1}}, आपकी बुकिंग नहीं हुई।' || char(10) || 'आपके पते का पिनकोड {{2}} हमारे सर्विस एरिया में नहीं है। घर बदला हो तो Mane Man ऐप में अपना पता बदलें।', '[1,2]', '[{"kind":"app","label":"ऐप खोलें"}]', 'approved');
