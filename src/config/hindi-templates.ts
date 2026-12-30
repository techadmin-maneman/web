// The WhatsApp texts in Hindi (docs/decisions/0377-messages-in-hindi.md), for someone who chose Hindi from the menu, before
// their consultation and after it. Each is a text of ./message-templates.ts under the same name and with the same params,
// as WhatsApp approves it: a link is a button.

import type { TemplateName } from "./message-templates.ts";
import { QUESTIONS_WORDS } from "./questions-form.ts";

export const HINDI_TEXTS: Partial<Record<TemplateName, string>> = {
  tryon_result_v1: "नमस्ते {{1}}, यह रहा आपका नया लुक।\nयह एक चित्रण है। असली लुक मुफ़्त कंसल्टेशन में देखें।",
  consultation_booked_v1:
    "नमस्ते {{1}}, आपकी बुकिंग हो गई।\nआपका मुफ़्त कंसल्टेशन {{3}}, {{4}} बजे के बीच, आपके घर पर है। बदलने के लिए Mane Man ऐप खोलें।",
  one_visit_booked_v4:
    "नमस्ते {{1}}, आपकी बुकिंग हो गई।\nआपका कंसल्टेशन और फ़िट {{3}}, {{4}} बजे के बीच, आपके घर पर है। टेक्नीशियन के साथ अपना हेयर पैच चुनें, फिर फ़िट से पहले Mane Man ऐप में मंज़ूरी दें और पेमेंट करें।",
  consultation_exists_v2:
    "नमस्ते {{1}}, आपकी बुकिंग पहले से है, इसलिए दोबारा बुक नहीं किया।\n{{3}} को {{4}} बजे के बीच आपका {{2}} है। देखने या बदलने के लिए Mane Man ऐप खोलें।",
  consultation_soon_v1:
    "नमस्ते {{1}}, थोड़ी देर में मिलते हैं।\n{{5}} के साथ आपका {{2}} आज {{4}} बजे के बीच, आपके घर पर है।",
  hair_questions_v1: "नमस्ते {{1}}, कल से पहले कुछ सवाल।\nआपके जवाबों से टेक्नीशियन को तैयारी में मदद मिलेगी।",
  visit_reminder_v1:
    "नमस्ते {{1}}, कल मिलते हैं।\n{{3}} को {{4}} बजे के बीच {{5}} के साथ आपका {{2}} है। समय बदलना हो तो Mane Man ऐप खोलें।",
  visit_reminder_questions_v1:
    "नमस्ते {{1}}, कल मिलते हैं।\n{{3}} को {{4}} बजे के बीच {{5}} के साथ आपका {{2}} है। कुछ सवालों के जवाब दें, ताकि टेक्नीशियन तैयारी कर सकें।\nसमय बदलना हो तो Mane Man ऐप खोलें।",
  technician_on_the_way_v1: "नमस्ते {{1}}, {{5}} रास्ते में हैं, पहुंचने में करीब {{9}} मिनट लगेंगे।",
  technician_running_late_v1: "नमस्ते {{1}}, {{5}} को आने में करीब {{9}} मिनट की देर होगी। इंतज़ार के लिए माफ़ी।",
  technician_at_gate_v1: "नमस्ते {{1}}, {{5}} आपके गेट पर हैं।",
  technician_arrived_v1: "नमस्ते {{1}}, {{5}} आपकी विज़िट के लिए दरवाज़े पर हैं।",
  visit_moved_v1:
    "नमस्ते {{1}}, आपकी बुकिंग का समय बदल गया है।\n{{5}} के साथ आपका {{2}} अब {{3}}, {{4}} बजे के बीच है। इसे Mane Man ऐप में देखें।",
  move_proposed_v1:
    "नमस्ते {{1}}, हमें आपकी बुकिंग का समय बदलना होगा।\n{{3}} का आपका {{2}}: क्या {{4}}, {{5}} बजे के बीच, {{6}} के साथ ठीक रहेगा? Mane Man ऐप में हां करें या दूसरा समय चुनें।",
  move_not_made_v1:
    "नमस्ते {{1}}, आपकी बुकिंग नहीं बदली है।\nहम आपका {{2}} बदलकर {{3}} को नहीं कर पाए, इसलिए वह पहले जैसा ही है।",
  visit_cancelled_v2: "नमस्ते {{1}}, आपकी बुकिंग रद्द हो गई है।\n{{3}} का आपका {{2}} अब बुक नहीं है।",
  visit_missed_by_us_v1:
    "नमस्ते {{1}}, माफ़ कीजिए, हम नहीं आ पाए।\n{{3}} का आपका {{2}} रद्द कर दिया है और आपको कुछ नहीं देना है। नया समय तय करने के लिए हम आपको मैसेज करेंगे।",
  no_show_missed_v2:
    "नमस्ते {{1}}, आपसे मुलाकात नहीं हो पाई।\n{{3}} को आपके {{2}} के लिए {{5}} ने {{9}} मिनट इंतज़ार किया, पर आपसे बात नहीं हो पाई।",
  no_show_waived_v2:
    "नमस्ते {{1}}, आपसे मुलाकात नहीं हो पाई।\n{{3}} को आपके {{2}} के लिए {{5}} ने {{9}} मिनट इंतज़ार किया, पर आपसे बात नहीं हो पाई। आपको कुछ नहीं देना है।",
  booking_not_made_v3: "नमस्ते {{1}}, आपकी बुकिंग नहीं हो पाई।\n{{3}} का आपका {{2}} बुक नहीं हुआ है।",
  waitlist_listed_v1: "नमस्ते {{1}}, आप {{2}} की लिस्ट में हैं। हम अभी वहां नहीं आते।",
  waitlist_listed_alert_v1: "नमस्ते {{1}}, आप {{2}} की लिस्ट में हैं। वहां आना शुरू करते ही हम आपको WhatsApp करेंगे।",
  launch_alert_v1: "नमस्ते {{1}}, Mane Man अब {{2}} में भी है। नीचे अपना मुफ़्त कंसल्टेशन बुक करें।",
  address_on_account_v1:
    "नमस्ते {{1}}, हम आपके अकाउंट वाले पते पर आएंगे, अभी लिखे पते पर नहीं।\nपता बदलने के लिए Mane Man ऐप खोलें।",
  address_not_served_v3:
    "नमस्ते {{1}}, आपकी बुकिंग नहीं हुई।\nआपके पते का पिनकोड {{2}} है, जहां हम अभी नहीं आते। घर बदला हो तो Mane Man ऐप में अपना पता बदलें।",
  book_in_app_v4:
    "नमस्ते {{1}}, आपकी बुकिंग नहीं हुई।\nइस नंबर पर Mane Man अकाउंट है, इसलिए इसकी विज़िट Mane Man ऐप से बुक होती है।",
  consultation_follow_up_v3:
    "नमस्ते {{1}}, आपका कंसल्टेशन पूरा हुआ।\nटेक्नीशियन की सलाह Mane Man ऐप में है। कोई सवाल हो तो यहीं जवाब दें।",
  // The next versions (NEXT_VERSION, ./template-versions.ts).
  tryon_result_v2: "नमस्ते {{1}}, यह रहा आपका नया लुक।\nयह एक चित्रण है। असली लुक मुफ़्त डेमो में देखें।",
  consultation_booked_v2:
    "नमस्ते {{1}}, आपकी बुकिंग हो गई।\nआपका मुफ़्त डेमो {{3}}, {{4}} बजे के बीच, आपके घर पर है। बदलने के लिए Mane Man ऐप खोलें।",
  one_visit_booked_v6:
    "नमस्ते {{1}}, आपकी बुकिंग हो गई।\nआपका डेमो और फ़िट {{3}}, {{4}} बजे के बीच, आपके घर पर है। टेक्नीशियन के साथ अपना हेयर पैच चुनें, फिर फ़िट से पहले Mane Man ऐप में मंज़ूरी दें और पेमेंट करें।",
  launch_alert_v2: "नमस्ते {{1}}, Mane Man अब {{2}} में भी है। नीचे अपना मुफ़्त डेमो बुक करें।",
  consultation_follow_up_v4:
    "नमस्ते {{1}}, आपका डेमो पूरा हुआ।\nटेक्नीशियन की सलाह Mane Man ऐप में है। कोई सवाल हो तो यहीं जवाब दें।",
  no_show_missed_v3:
    "नमस्ते {{1}}, आपसे मुलाकात नहीं हो पाई।\n{{3}} को आपके {{2}} के लिए आपके टेक्नीशियन ने {{9}} मिनट इंतज़ार किया, पर आपसे बात नहीं हो पाई।",
  no_show_waived_v3:
    "नमस्ते {{1}}, आपसे मुलाकात नहीं हो पाई।\n{{3}} को आपके {{2}} के लिए आपके टेक्नीशियन ने {{9}} मिनट इंतज़ार किया, पर आपसे बात नहीं हो पाई। आपको कुछ नहीं देना है।",
  tryon_result_v3: "नमस्ते {{1}}, आपने जो लुक माँगा था, वह तैयार है।\nयह आपकी फ़ोटो से बना एक चित्रण है।",
  consultation_booked_v3:
    "नमस्ते {{1}}, आपकी बुकिंग हो गई।\nआपका डेमो {{3}}, {{4}} बजे के बीच, आपके घर पर है। बदलने के लिए Mane Man ऐप खोलें।",
  address_not_served_v4:
    "नमस्ते {{1}}, आपकी बुकिंग नहीं हुई।\nआपके पते का पिनकोड {{2}} हमारे सर्विस एरिया में नहीं है। घर बदला हो तो Mane Man ऐप में अपना पता बदलें।",
  custom_order_paid_v1:
    "नमस्ते {{1}}, धन्यवाद: पेमेंट मिल गया।\nआपके कस्टम हेयर पैच, ऑर्डर {{2}}, के लिए {{6}} (रेफ़ {{7}})।",
  custom_order_refunded_v1:
    "नमस्ते {{1}}, आपका रिफ़ंड भेज दिया गया है।\nआपके कस्टम हेयर पैच, ऑर्डर {{2}}, के {{6}} आपके {{8}} में वापस भेजे गए हैं।",
};

/** What a button to book or pay says in Hindi, by its English. */
export const HINDI_LINKS: Readonly<Partial<Record<string, string>>> = {
  "Book a consultation": "कंसल्टेशन बुक करें",
  "Book a demo": "डेमो बुक करें",
  "Book a service": "सर्विस बुक करें",
  "Pay now": "पेमेंट करें",
};

/** What any other button of an English template says in Hindi. */
export const HINDI_BUTTONS = {
  stop: "ये मैसेज बंद करें",
  app: "ऐप खोलें",
  review: "रिव्यू लिखें",
  reply: QUESTIONS_WORDS.hi.answerHere,
} as const;

/**
 * The Hindi texts WhatsApp has approved, sent in Hindi; the others go in English. A text joins the list once a Hindi
 * reader has read it and WhatsApp has approved it (docs/whatsapp-templates.md).
 */
export const HINDI_APPROVED: ReadonlySet<TemplateName> = new Set<TemplateName>([
  "tryon_result_v1",
  "consultation_booked_v1",
  "one_visit_booked_v4",
  "consultation_exists_v2",
  "consultation_soon_v1",
  "visit_reminder_v1",
  "visit_reminder_questions_v1",
  "hair_questions_v1",
  "technician_on_the_way_v1",
  "technician_running_late_v1",
  "technician_at_gate_v1",
  "technician_arrived_v1",
  "visit_moved_v1",
  "move_proposed_v1",
  "move_not_made_v1",
  "visit_cancelled_v2",
  "visit_missed_by_us_v1",
  "no_show_missed_v2",
  "no_show_waived_v2",
  "booking_not_made_v3",
  "waitlist_listed_v1",
  "waitlist_listed_alert_v1",
  "launch_alert_v1",
  "address_on_account_v1",
  "address_not_served_v3",
  "book_in_app_v4",
  "consultation_follow_up_v3",
  "tryon_result_v2",
  "consultation_booked_v2",
  "one_visit_booked_v6",
  "launch_alert_v2",
  "consultation_follow_up_v4",
  "no_show_missed_v3",
  "no_show_waived_v3",
  "tryon_result_v3",
  "consultation_booked_v3",
  "address_not_served_v4",
]);
