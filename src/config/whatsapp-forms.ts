// The booking form inside WhatsApp, in English and Hindi (docs/decisions/0376-booking-inside-whatsapp.md): its words, and
// the form WhatsApp holds of it in each environment. scripts/ops/whatsapp-forms.ts gives WhatsApp the form made from
// these words (scripts/lib/booking-form.ts). A published form never changes, so changed words need a new form.
//
// WhatsApp's limits, which the form's test holds these to: a screen's title 30 characters, a field's label 20 and its
// help 80, a choice's name 30, a button 35; and a refusal the two lines of the bar it is said in, about 84.

import type { EnvironmentName } from "./environments.ts";
import type { ChatLanguage } from "./whatsapp-menu.ts";

/** Where WhatsApp sends each press in a form of ours. */
export const WHATSAPP_FORMS_PATH = "/api/hooks/whatsapp-forms";

/**
 * The form's screens: the pincode, one we do not come to, the visit, the address, the building Google found for it, and
 * all of it to check.
 */
export const BOOKING_SCREENS = ["AREA", "OFF", "VISIT", "ADDRESS", "BUILDING", "CHECK"] as const;
export type BookingScreen = (typeof BOOKING_SCREENS)[number];

/** The form WhatsApp holds, by its ID; null until one is published, and Book opens the site's page instead. */
export const BOOKING_FORMS: Readonly<Record<EnvironmentName, Readonly<Record<ChatLanguage, string>> | null>> = {
  local: null,
  staging: { en: "1187647470617953", hi: "1483199493268765" },
  production: { en: "1480023930864535", hi: "4921939078026255" },
};

/** What our forms inside WhatsApp need: our half of their lock, the secret WhatsApp signs each request with, and their IDs. */
export interface WhatsappFormSettings {
  readonly privateKey: string;
  readonly appSecret: string;
  readonly booking: Readonly<Record<ChatLanguage, string>> | null;
  readonly look: Readonly<Record<ChatLanguage, string>> | null;
  readonly questions: Readonly<Record<ChatLanguage, string>> | null;
}

/** A finished form's answer carries this, so the chat's own report of it is told from a message. */
export const FORM_MARK = "mm_form";

interface FormWords {
  readonly next: string;
  readonly area: {
    readonly title: string;
    readonly heading: string;
    readonly pincode: string;
    readonly check: string;
    readonly invalid: string;
    /** Further on, where we have since stopped coming to the pincode. */
    readonly gone: string;
  };
  readonly off: {
    /** "{area}" is the area's name. */
    readonly heading: string;
    readonly headingUnnamed: string;
    readonly body: string;
    readonly join: string;
  };
  readonly visit: {
    readonly title: string;
    readonly legend: string;
    readonly consultation: string;
    readonly oneVisit: string;
    readonly paidInApp: string;
    readonly paidByLink: string;
    readonly ownPatch: string;
    /** "{price}" is what it costs on the day picked, or today's before one is. */
    readonly ownPatchPaid: string;
    readonly date: string;
    readonly time: string;
    readonly taken: string;
    readonly closed: string;
    /** Nothing is left to book in the fortnight; then, of what they picked alone. */
    readonly full: string;
    readonly pickedFull: string;
    readonly fullDay: string;
  };
  readonly address: {
    readonly title: string;
    readonly name: string;
    readonly noName: string;
    readonly lettersOnly: string;
    readonly flat: string;
    readonly building: string;
    readonly buildingHelp: string;
    readonly locality: string;
    readonly landmark: string;
    readonly missing: string;
  };
  /** Google's buildings for the address typed, to pick one from (docs/decisions/0417-the-form-finds-the-building.md). */
  readonly building: {
    readonly title: string;
    readonly question: string;
    readonly notListed: string;
    readonly asTyped: string;
    /** Google asks for its name against suggestions shown without a map. */
    readonly attribution: string;
  };
  readonly check: {
    readonly title: string;
    readonly visit: string;
    readonly consultation: string;
    readonly when: string;
    readonly where: string;
    /** The agreement, its two documents as links. */
    readonly agree: string;
    readonly book: string;
    readonly bookOneVisit: string;
    readonly ownPatch: string;
    readonly toPay: string;
    readonly bookOwnPatch: string;
    readonly taken: string;
  };
  /** Why a number we know books nothing. "{when}" is the visit it has already. */
  readonly notBooked: {
    readonly consultation_exists: string;
    readonly book_in_app: string;
    readonly address_not_served: string;
  };
  readonly tooMany: string;
  readonly failed: string;
  /** In the chat, where ops fix the hour of what they asked for. */
  readonly requested: string;
  /** In the chat once it is booked, where its address has no place on the map; and the button, at most 20 characters. */
  readonly noPlace: { readonly text: string; readonly find: string };
}

const TERMS = "https://maneman.in/terms";
const PRIVACY = "https://maneman.in/privacy";

export const FORM_WORDS: Readonly<Record<ChatLanguage, FormWords>> = {
  en: {
    next: "Continue",
    area: {
      title: "Your area",
      heading: "Do we come to you?",
      pincode: "Pincode",
      check: "Check",
      invalid: "That isn’t a 6-digit Indian pincode.",
      gone: "We don’t come to this pincode yet. Go back and try another.",
    },
    off: {
      heading: "We’re not in {area} yet",
      headingUnnamed: "We’re not there yet",
      body: "Gurgaon only, for now.",
      join: "Tell me when you are",
    },
    visit: {
      title: "Your visit",
      legend: "What to book",
      consultation: "Consultation · 60 minutes",
      oneVisit: "Consultation and fit",
      paidInApp: "Pay in the app before your fit. Decide against it and pay nothing.",
      paidByLink: "Paid through a Razorpay link once you’re fitted. Decide against it and you pay nothing.",
      ownPatch: "Service my own patch",
      ownPatchPaid: "60 minutes at home. {price}, paid online when you book.",
      date: "Pick a date",
      time: "Time",
      taken: "That time isn’t available. Pick another.",
      closed: "That day isn’t available. Pick another.",
      full: "Fully booked for the next two weeks. Message us in this chat for the next opening.",
      pickedFull: "That’s fully booked for the next two weeks.",
      fullDay: "Fully booked",
    },
    address: {
      title: "Your address",
      name: "Name",
      noName: "Enter your name.",
      lettersOnly: "Use letters only in your name.",
      flat: "Flat or house number",
      building: "Building or street",
      buildingHelp: "Or your society’s name",
      locality: "Sector or area",
      landmark: "Landmark",
      missing: "Enter your full address.",
    },
    building: {
      title: "Your building",
      question: "Is it one of these?",
      notListed: "It’s not listed",
      asTyped: "Use the address as I typed it",
      attribution: "Google Maps",
    },
    check: {
      title: "Check and book",
      visit: "Visit",
      consultation: "Consultation · 60 minutes, free",
      when: "When",
      where: "Where",
      agree: `By booking, you agree to our [Terms](${TERMS}) and [Privacy Policy](${PRIVACY}), and to WhatsApp updates.`,
      book: "Book the consultation",
      bookOneVisit: "Book the consultation and fit",
      ownPatch: "Service, your own patch · 60 minutes",
      toPay: "To pay",
      bookOwnPatch: "Book and pay",
      taken: "That time isn’t available. Go back and pick another.",
    },
    notBooked: {
      consultation_exists: "You’re already booked: {when}.",
      book_in_app: "This number has a Mane Man account, so its visits are booked in the app.",
      address_not_served: "We don’t come to the address on your account yet. Moved? Message us.",
    },
    tooMany: "That’s too many tries for today. Message us in this chat instead.",
    failed: "That didn’t go through. Try again.",
    requested: "We’ll message you here to fix the time.",
    noPlace: {
      text: "We couldn’t place your address on the map.\nSearch for your building or society in the app, so your technician can find you.",
      find: "Find your building",
    },
  },
  hi: {
    next: "आगे बढ़ें",
    area: {
      title: "आपका इलाका",
      heading: "क्या हम आपके यहां आते हैं?",
      pincode: "पिनकोड",
      check: "चेक करें",
      invalid: "यह 6 अंकों का भारतीय पिनकोड नहीं है।",
      gone: "हम अभी इस पिनकोड पर नहीं आते। पीछे जाकर दूसरा डालें।",
    },
    off: {
      heading: "हम अभी {area} में नहीं हैं",
      headingUnnamed: "हम अभी वहां नहीं हैं",
      body: "फ़िलहाल सिर्फ़ गुड़गांव में।",
      join: "जब आएं तो बताएं",
    },
    visit: {
      title: "आपकी विज़िट",
      legend: "क्या बुक करें",
      consultation: "कंसल्टेशन · 60 मिनट",
      oneVisit: "कंसल्टेशन और फ़िट",
      paidInApp: "फ़िट से पहले ऐप में पेमेंट करें। मना करें तो कुछ नहीं देना।",
      paidByLink: "फ़िट होने के बाद Razorpay लिंक से पेमेंट करें। मना करें तो कुछ नहीं देना।",
      ownPatch: "मेरे अपने पैच की सर्विस",
      ownPatchPaid: "घर पर 60 मिनट। {price}, बुक करते समय ऑनलाइन पेमेंट।",
      date: "तारीख चुनें",
      time: "समय",
      taken: "यह समय खाली नहीं है। दूसरा चुनें।",
      closed: "यह दिन खाली नहीं है। दूसरा चुनें।",
      full: "अगले दो हफ़्ते पूरे बुक हैं। अगली खाली तारीख के लिए इसी चैट में मैसेज करें।",
      pickedFull: "यह अगले दो हफ़्ते पूरा बुक है।",
      fullDay: "पूरा बुक है",
    },
    address: {
      title: "आपका पता",
      name: "नाम",
      noName: "अपना नाम लिखें।",
      lettersOnly: "नाम में सिर्फ़ अक्षर लिखें।",
      flat: "फ़्लैट या मकान नंबर",
      building: "बिल्डिंग या सड़क",
      buildingHelp: "या सोसाइटी का नाम",
      locality: "सेक्टर या इलाका",
      landmark: "लैंडमार्क",
      missing: "अपना पूरा पता लिखें।",
    },
    building: {
      title: "आपकी बिल्डिंग",
      question: "क्या इनमें से कोई है?",
      notListed: "लिस्ट में नहीं है",
      asTyped: "जैसा मैंने लिखा, वही पता रखें",
      attribution: "Google Maps",
    },
    check: {
      title: "देखें और बुक करें",
      visit: "विज़िट",
      consultation: "कंसल्टेशन · 60 मिनट, मुफ़्त",
      when: "कब",
      where: "कहां",
      agree: `बुक करके आप हमारी [शर्तों](${TERMS}), [प्राइवेसी पॉलिसी](${PRIVACY}) और WhatsApp अपडेट से सहमत होते हैं।`,
      book: "कंसल्टेशन बुक करें",
      bookOneVisit: "कंसल्टेशन और फ़िट बुक करें",
      ownPatch: "सर्विस, आपका अपना पैच · 60 मिनट",
      toPay: "पेमेंट",
      bookOwnPatch: "बुक करें और पेमेंट करें",
      taken: "यह समय खाली नहीं है। पीछे जाकर दूसरा चुनें।",
    },
    notBooked: {
      consultation_exists: "आपकी बुकिंग पहले से है: {when}।",
      book_in_app: "इस नंबर पर Mane Man अकाउंट है, इसलिए इसकी विज़िट ऐप से बुक होती है।",
      address_not_served: "आपके अकाउंट वाले पते पर हम अभी नहीं आते। घर बदला है? इसी चैट में मैसेज करें।",
    },
    tooMany: "आज बहुत बार कोशिश हो चुकी है। इसी चैट में मैसेज करें।",
    failed: "यह नहीं हो पाया। फिर से कोशिश करें।",
    requested: "समय तय करने के लिए हम आपको यहीं मैसेज करेंगे।",
    noPlace: {
      text: "आपका पता हमें मैप पर नहीं मिला।\nऐप में अपनी बिल्डिंग या सोसाइटी खोजें, ताकि टेक्नीशियन आप तक पहुंच सकें।",
      find: "बिल्डिंग खोजें",
    },
  },
};

/**
 * A form that is over: opened more than a day after it was sent, or one whose press we cannot read. In both languages,
 * since nothing says which it was in.
 */
export const FORM_EXPIRED =
  "This form has expired. Message us for a new one.\nयह फ़ॉर्म बंद हो चुका है। नए फ़ॉर्म के लिए हमें मैसेज करें।";

/** Our cities in Hindi, for a place that is one; any other name is said as we hold it. */
export const HINDI_PLACES: Readonly<Record<string, string>> = {
  Gurgaon: "गुड़गांव",
  Delhi: "दिल्ली",
  Noida: "नोएडा",
  Faridabad: "फ़रीदाबाद",
  Ghaziabad: "ग़ाज़ियाबाद",
};
