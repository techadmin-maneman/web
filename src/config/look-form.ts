// The try-on form inside WhatsApp, in English and Hindi (docs/decisions/0379-the-try-on-inside-whatsapp.md): its words, what
// the chat says of the look afterwards, and the form WhatsApp holds of it in each environment. scripts/ops/whatsapp-forms.ts
// gives WhatsApp the form made from these words (scripts/lib/look-form.ts). The English is /try's own.

import type { EnvironmentName } from "./environments.ts";
import type { PresetId } from "./presets.ts";
import type { FailureCode, FailureReason } from "./tryon.ts";
import type { ChatLanguage } from "./whatsapp-menu.ts";

/** The form's screens: the photograph, the look, and that it is on its way. */
export const LOOK_SCREENS = ["PHOTO", "LOOKS", "WAY"] as const;
export type LookScreen = (typeof LOOK_SCREENS)[number];

/** The form WhatsApp holds, by its ID; null until one is published, and See your new look opens the site's page instead. */
export const LOOK_FORMS: Readonly<Record<EnvironmentName, Readonly<Record<ChatLanguage, string>> | null>> = {
  local: null,
  staging: { en: "1947204113311492", hi: "1162435342865971" },
  production: { en: "3471546009704395", hi: "2267494707984004" },
};

/** The largest photograph the form takes, as it comes from the phone. */
export const MAX_FORM_PHOTO_BYTES = 10 * 1024 * 1024;

/** What a look that was not made is said to be: the fault found in the photograph, else the job's own. */
export type LookFault = FailureReason | FailureCode;

/** The faults another photograph may put right. */
export const PHOTO_FAULTS: readonly LookFault[] = [
  "no_face",
  "no_shoulders",
  "face_angle",
  "several_people",
  "not_styleable",
  "refused",
  "photo_unreadable",
  "photo_invalid_file",
];

interface LookWords {
  readonly photo: {
    readonly title: string;
    readonly heading: string;
    readonly pick: string;
    readonly trust: string;
    /** The agreement, its notice as a link. */
    readonly agree: string;
  };
  readonly looks: {
    readonly title: string;
    readonly body: string;
    readonly legend: string;
    readonly names: Readonly<Record<PresetId, string>>;
    readonly send: string;
    /** The photograph they chose is no picture we can read. */
    readonly unread: string;
  };
  readonly way: { readonly title: string; readonly heading: string; readonly body: string; readonly done: string };
  /** The number has had its look, and how often it gets one: "{days}" is how many days apart, where that is more than one. */
  readonly sent: string;
  readonly oncePer: { readonly day: string; readonly days: string };
  readonly tooMany: string;
  /** In the form, whose bar has no room for what the chat says of it. */
  readonly busy: string;
  /** In the chat, with the look: "{look}" is its name. */
  readonly result: string;
  /** In the chat, where no look was made: what happened, then what to do. */
  readonly failed: Readonly<Record<LookFault, readonly [string, string]>>;
  readonly another: string;
}

const NOTICE = "https://maneman.in/notices#try-on";

const UNUSABLE = {
  en: [
    "We can’t use this photo.",
    "Your face may be turned, your hairline covered, or the light too low. Face a window and shoot straight on.",
  ],
  hi: [
    "यह फ़ोटो काम नहीं आएगी।",
    "शायद चेहरा मुड़ा है, माथे की लाइन ढकी है या रोशनी कम है। खिड़की की ओर मुंह करके सामने से फ़ोटो लें।",
  ],
} as const;

export const LOOK_WORDS: Readonly<Record<ChatLanguage, LookWords>> = {
  en: {
    photo: {
      title: "Your photo",
      heading: "See yourself with a full head of hair.",
      pick: "Take or choose a photo",
      trust: "Free. Deleted after 14 days. Never used to train AI.",
      agree: `By using this photo, you agree to our [try-on notice](${NOTICE}).`,
    },
    looks: {
      title: "Choose a look",
      body: "You get one look, so pick the one you’d wear.",
      legend: "Your look",
      names: {
        "side-part": "Side part",
        "slick-back": "Slick back",
        "textured-crop": "Textured crop",
        "french-crop": "French crop",
        quiff: "Quiff",
        "crew-cut": "Crew cut",
      },
      send: "Send my look",
      unread: "We can’t use this photo. Go back and choose another.",
    },
    way: {
      title: "On its way",
      heading: "Your new look is on its way.",
      body: "It’ll reach you here within minutes.",
      done: "Done",
    },
    sent: "Your look has already been sent.",
    oncePer: { day: "One look a day.", days: "One look every {days} days." },
    tooMany: "This number is out of tries for today. Try again tomorrow.",
    busy: "The try-on is busy just now. Try again in a few minutes.",
    result: "Here’s your new look: {look}.\nAn illustration, not a photo of a result.",
    failed: {
      photo_unreadable: UNUSABLE.en,
      photo_invalid_file: UNUSABLE.en,
      no_face: ["We couldn’t see your face clearly.", "Try a well-lit photo, taken straight on."],
      no_shoulders: ["We need to see your shoulders.", "Use a photo that shows your head and shoulders."],
      face_angle: ["Face the camera straight on.", "Then take the photo again."],
      several_people: ["Only you in the photo, please.", "Use a photo with no one else in it."],
      not_styleable: ["We couldn’t style this photo.", "Please try another one."],
      refused: ["Please try another photo.", "We can’t use this one."],
      render_failed: [
        "The look didn’t work this time.",
        "We couldn’t make your look this time. Try again, or book a free consultation to see it in person.",
      ],
      busy: [
        "The try-on is busy just now.",
        "Try again in a few minutes, or book a consultation and see it in person.",
      ],
      unavailable: ["Try-on is temporarily unavailable.", "Book a free consultation and see the real thing."],
    },
    another: "Try another photo",
  },
  hi: {
    photo: {
      title: "आपकी फ़ोटो",
      heading: "खुद को घने बालों के साथ देखें।",
      pick: "फ़ोटो लें या चुनें",
      trust: "मुफ़्त। 14 दिन बाद डिलीट। AI को सिखाने में कभी इस्तेमाल नहीं।",
      agree: `यह फ़ोटो इस्तेमाल करके आप हमारे [ट्राई-ऑन नोटिस](${NOTICE}) से सहमत होते हैं।`,
    },
    looks: {
      title: "लुक चुनें",
      body: "लुक एक ही मिलेगा, वही चुनें जो आप रखना चाहें।",
      legend: "आपका लुक",
      names: {
        "side-part": "साइड पार्ट",
        "slick-back": "स्लिक बैक",
        "textured-crop": "टेक्सचर्ड क्रॉप",
        "french-crop": "फ़्रेंच क्रॉप",
        quiff: "क्विफ़",
        "crew-cut": "क्रू कट",
      },
      send: "मेरा लुक भेजें",
      unread: "यह फ़ोटो काम नहीं आएगी। पीछे जाकर दूसरी चुनें।",
    },
    way: {
      title: "आ रहा है",
      heading: "आपका नया लुक आ रहा है।",
      body: "कुछ ही मिनटों में यहीं मिलेगा।",
      done: "ठीक है",
    },
    sent: "आपका लुक भेजा जा चुका है।",
    oncePer: { day: "दिन में एक ही लुक मिलता है।", days: "{days} दिन में एक ही लुक मिलता है।" },
    tooMany: "इस नंबर से आज की कोशिशें पूरी हो चुकी हैं। कल फिर कोशिश करें।",
    busy: "ट्राई-ऑन अभी व्यस्त है। कुछ मिनट बाद फिर कोशिश करें।",
    result: "यह रहा आपका नया लुक: {look}।\nयह एक चित्रण है, नतीजे की फ़ोटो नहीं।",
    failed: {
      photo_unreadable: UNUSABLE.hi,
      photo_invalid_file: UNUSABLE.hi,
      no_face: ["आपका चेहरा साफ़ नहीं दिखा।", "अच्छी रोशनी में, सामने से फ़ोटो लें।"],
      no_shoulders: ["हमें आपके कंधे भी दिखने चाहिए।", "ऐसी फ़ोटो चुनें जिसमें सिर और कंधे दोनों दिखें।"],
      face_angle: ["कैमरे की ओर सीधा देखें।", "फिर दोबारा फ़ोटो लें।"],
      several_people: ["फ़ोटो में सिर्फ़ आप हों।", "ऐसी फ़ोटो चुनें जिसमें कोई और न हो।"],
      not_styleable: ["इस फ़ोटो पर लुक नहीं बन पाया।", "कोई दूसरी फ़ोटो चुनें।"],
      refused: ["कोई दूसरी फ़ोटो चुनें।", "यह फ़ोटो काम नहीं आएगी।"],
      render_failed: ["इस बार लुक नहीं बन पाया।", "फिर कोशिश करें, या मुफ़्त कंसल्टेशन बुक करके खुद देखें।"],
      busy: ["ट्राई-ऑन अभी व्यस्त है।", "कुछ मिनट बाद फिर कोशिश करें, या कंसल्टेशन बुक करके खुद देखें।"],
      unavailable: ["ट्राई-ऑन अभी बंद है।", "मुफ़्त कंसल्टेशन बुक करें और असली लुक देखें।"],
    },
    another: "दूसरी फ़ोटो चुनें",
  },
};
