// The try-on form inside WhatsApp as WhatsApp takes one, Meta's "Flow JSON", made from our words in a language
// (src/config/look-form.ts; docs/decisions/0379-the-try-on-inside-whatsapp.md). The photograph goes with the look, when Send
// my look is pressed, and never before.

import { LOOK_WORDS, MAX_FORM_PHOTO_BYTES, type LookScreen } from "../../src/config/look-form.ts";
import { PRESET_IDS, type PresetId } from "../../src/config/presets.ts";
import { FORM_MARK, FORM_WORDS } from "../../src/config/whatsapp-forms.ts";
import type { ChatLanguage } from "../../src/config/whatsapp-menu.ts";
import {
  ASK_NAME,
  button,
  FORM_VERSION,
  NAME,
  nameWhereAsked,
  screenOf,
  sends,
  type Part,
  type ScreenOf,
} from "./form-parts.ts";

const screen: ScreenOf<LookScreen> = screenOf;

/** A look's picture, as /try's picker shows it, in base64. */
type PictureOf = (look: PresetId) => string;

function photoScreen(language: ChatLanguage): Part {
  const { photo } = LOOK_WORDS[language];
  const { next, address } = FORM_WORDS[language];
  return screen("PHOTO", photo.title, { data: { name: NAME, ask_name: ASK_NAME } }, [
    { type: "TextHeading", text: photo.heading },
    {
      type: "PhotoPicker",
      name: "photo",
      label: photo.pick,
      "photo-source": "camera_gallery",
      "min-uploaded-photos": 1,
      "max-uploaded-photos": 1,
      "max-file-size-kb": MAX_FORM_PHOTO_BYTES / 1024,
    },
    nameWhereAsked(address.name),
    { type: "TextCaption", text: photo.trust },
    { type: "TextCaption", markdown: true, text: photo.agree },
    button(next, sends("photo", { name: "${data.name}", typed: "${form.typed}" })),
  ]);
}

function looksScreen(language: ChatLanguage, pictureOf: PictureOf): Part {
  const { looks } = LOOK_WORDS[language];
  const choices = PRESET_IDS.map((id) => ({
    id,
    title: looks.names[id],
    image: pictureOf(id),
    "alt-text": looks.names[id],
  }));
  const sent = { name: "${data.name}", look: "${form.look}", photo: "${screen.PHOTO.form.photo}" };
  return screen("LOOKS", looks.title, { data: { name: NAME } }, [
    { type: "TextBody", text: looks.body },
    {
      type: "RadioButtonsGroup",
      name: "look",
      label: looks.legend,
      "media-size": "large",
      "data-source": choices,
      required: true,
    },
    button(looks.send, sends("look", sent)),
  ]);
}

function wayScreen(language: ChatLanguage): Part {
  const { way } = LOOK_WORDS[language];
  return screen("WAY", way.title, { terminal: true, success: true, data: {} }, [
    { type: "TextHeading", text: way.heading },
    { type: "TextBody", text: way.body },
    button(way.done, { name: "complete", payload: { [FORM_MARK]: "look" } }),
  ]);
}

/** The form in a language. */
export const lookForm = (language: ChatLanguage, pictureOf: PictureOf): Part => ({
  ...FORM_VERSION,
  routing_model: { PHOTO: ["LOOKS"], LOOKS: ["WAY"], WAY: [] },
  screens: [photoScreen(language), looksScreen(language, pictureOf), wayScreen(language)],
});
