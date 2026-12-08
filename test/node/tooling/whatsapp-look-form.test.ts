// The try-on form inside WhatsApp, as WhatsApp is given it (scripts/lib/look-form.ts), and its words
// (src/config/look-form.ts), which in English are /try's.

import { readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { lookForm } from "../../../scripts/lib/look-form.ts";
import { tryOn, looks } from "../../../site/src/content/site/tryon.ts";
import { LOOK_SCREENS, LOOK_WORDS, PHOTO_FAULTS, type LookFault } from "../../../src/config/look-form.ts";
import { NOTICES } from "../../../src/config/notices.ts";
import { PRESET_IDS, type PresetId } from "../../../src/config/presets.ts";
import { FAILURE_CODES, FAILURE_REASONS } from "../../../src/config/tryon.ts";
import { Asked } from "../../../src/domain/whatsapp/look-form.ts";
import { failedWords, onceEveryWords } from "../../../src/policy/look-words.ts";
import { formOf, isOneWhatsAppTakes, LONGEST_REFUSAL, sendsWhatIsRead, sentBy, shapeOf } from "./form-file.ts";

const LANGUAGES = ["en", "hi"] as const;
const fileOf = (look: PresetId): string => `site/src/assets/look-${look}.jpg`;
const pictureOf = (look: PresetId): string => readFileSync(fileOf(look)).toString("base64");

describe.each(LANGUAGES)("the try-on form WhatsApp is given (%s)", (language) => {
  const file = lookForm(language, pictureOf);
  const form = formOf(file);
  isOneWhatsAppTakes(form, LOOK_SCREENS);

  it("sends only presses our endpoint reads, each with all it needs", () => {
    const lock = { encrypted_hash: "x", iv: "x", encryption_key: "x", hmac_key: "x", plaintext_hash: "x" };
    const photo = [{ cdn_url: "https://mmg.whatsapp.net/x", encryption_metadata: lock }];
    sendsWhatIsRead(form, Asked, { steps: ["photo", "look"], filled: { look: "quiff", photo } });
  });

  it("says why it refuses a press in as much as WhatsApp shows", () => {
    const { way, looks: choose, tooMany, busy, failed } = LOOK_WORDS[language];
    const refusals = [
      ...[way.heading, choose.unread, tooMany, busy, failed.unavailable.join(" ")],
      ...[1, 30].map((days) => onceEveryWords(days, language, " ")),
    ];
    for (const words of refusals)
      expect({ words, long: words.length > LONGEST_REFUSAL }).toEqual({ words, long: false });
  });

  it("sends the photograph with Send my look alone", () => {
    const sendsPhoto = sentBy(form).filter(({ payload }) => JSON.stringify(payload).includes("PHOTO.form.photo"));
    expect(sendsPhoto.map(({ payload }) => payload)).toEqual([expect.objectContaining({ step: "look" })]);
    expect(JSON.stringify(sentBy(form))).not.toContain("${form.photo}");
  });

  it("ends by saying which form is done", () => {
    expect(sentBy(form).at(-1)).toEqual({ name: "complete", payload: { mm_form: "look" } });
  });

  it("offers each look once, by a name and a picture WhatsApp has room for", () => {
    const picker = form.screens.flatMap(({ layout }) => layout.children).find(({ name }) => name === "look");
    const choices = picker?.["data-source"] as { id: string; title: string; image: string }[];
    expect(choices.map(({ id }) => id)).toEqual(PRESET_IDS);
    for (const { title, image } of choices) {
      expect(title.length).toBeLessThanOrEqual(30);
      expect(image.startsWith("/9j/")).toBe(true);
    }
    for (const look of PRESET_IDS) expect(statSync(fileOf(look)).size).toBeLessThan(100 * 1024);
  });

  it("says why no look was made, whatever the fault, with buttons WhatsApp has room for", () => {
    for (const fault of [...FAILURE_CODES, ...FAILURE_REASONS] satisfies LookFault[]) {
      for (const outOfTries of [false, true]) {
        const { text, replies } = failedWords(fault, language, outOfTries);
        expect(text.split("\n")).toHaveLength(2);
        for (const { title } of replies) expect(title.length).toBeLessThanOrEqual(20);
        const another = replies.some(({ id }) => id === "menu_look");
        expect(another, fault).toBe(!outOfTries && fault !== "unavailable");
        if (!another) expect(replies.map(({ id }) => id)).toContain("menu_book");
      }
    }
  });

  it("asks to agree in the words its notices record", () => {
    const line = LOOK_WORDS[language].photo.agree.replace(/\[(.+)\]\(.+\)/, "$1");
    const versions =
      language === "en" ? ["photo-v8", "whatsapp-look-v1"] : ["whatsapp-photo-hi-v1", "whatsapp-look-hi-v1"];
    const said = NOTICES.filter(({ version }) => versions.includes(version)).map(({ text }) => text[0]);
    expect(said).toEqual([line, line]);
  });
});

it("is the same form in both languages, but for its words", () => {
  expect(shapeOf(lookForm("hi", pictureOf))).toEqual(shapeOf(lookForm("en", pictureOf)));
});

describe("its English", () => {
  const { photo, looks: choose, way, sent, oncePer, tooMany, result, failed } = LOOK_WORDS.en;
  const plain = (words: string): string => words.replaceAll("\u00a0", " ");

  it("is the try-on page's", () => {
    const { upload, gate } = tryOn;
    expect(photo.heading).toBe(upload.title);
    expect(photo.trust).toBe(plain(upload.trust));
    expect(photo.title).toBe(upload.capture.title);
    expect(`${choose.title}.`).toBe(tryOn.looks.title);
    expect(choose.body).toBe(tryOn.looks.body);
    expect(choose.send).toBe(gate.submit);
    expect(choose.names).toEqual(Object.fromEntries(looks.map(({ id, name }) => [id, name])));
    expect(way.heading).toBe(tryOn.sent.title);
    expect(sent).toBe(tryOn.sent.returning.title);
    expect(plain(tryOn.sent.returning.body)).toContain(oncePer.days.replace("{days}", "30"));
    expect(tooMany).toBe(gate.errors.rateLimited);
    expect(tryOn.sent.disclaimer).toContain(result.split("\n")[1]);
  });

  it("gives each fault the page's words", () => {
    const { kinds } = tryOn.error;
    const pages: Record<LookFault, { readonly title: string; readonly body: string }> = {
      photo_unreadable: kinds.photo,
      photo_invalid_file: kinds.photo,
      no_face: kinds.noFace,
      no_shoulders: kinds.shoulders,
      face_angle: kinds.facing,
      several_people: kinds.onePerson,
      not_styleable: kinds.notStyleable,
      refused: kinds.refused,
      render_failed: kinds.renderFailed,
      busy: kinds.busy,
      unavailable: kinds.paused,
    };
    for (const [fault, { title, body }] of Object.entries(pages)) {
      expect(failed[fault as LookFault]).toEqual([title, body]);
    }
    expect(Object.keys(failed).sort()).toEqual(Object.keys(pages).sort());
    expect(PHOTO_FAULTS.every((fault) => fault in pages)).toBe(true);
  });
});
