// The try-on form inside WhatsApp (docs/decisions/0379-the-try-on-inside-whatsapp.md): what each press in it is answered
// with. A photograph, then one of the six looks, then that it is on its way to the same chat. The photograph leaves the
// phone only when they press Send my look.

import { z } from "zod";
import { isPersonName } from "@maneman/web-kit/names";
import { LOOK_WORDS, type LookScreen } from "../../config/look-form.ts";
import { PRESET_IDS, type PresetId } from "../../config/presets.ts";
import { FORM_WORDS } from "../../config/whatsapp-forms.ts";
import type { PhotoLock } from "../../lib/form-photo.ts";
import { onceEveryWords } from "../../policy/look-words.ts";
import type { LookStopped } from "../try-on/whatsapp-look.ts";
import { FormText, withError, type FormAnswer, type OncePerPress } from "./form-answer.ts";
import type { FormHolder } from "./form-token.ts";

type LookAnswer = FormAnswer<LookScreen>;

/** What sending a look came to: it is being made, or the screen that says why not. */
type LookOutcome = { readonly ok: true; readonly body: object } | { readonly ok: false; readonly answer: LookAnswer };

export interface LookFormContext {
  readonly holder: FormHolder;
  readonly once: OncePerPress<LookOutcome>;
  /** Days between one look and the next. */
  readonly lookDays: number;
  /** Why the number gets no look now; null where it does. */
  readonly whyNoLook: () => Promise<LookStopped | null>;
  /** Makes the look; why not, where it cannot. */
  readonly makeLook: (look: {
    readonly name: string;
    readonly preset: PresetId;
    readonly photo: { readonly url: string; readonly lock: PhotoLock };
  }) => Promise<LookStopped | null>;
}

const Base64 = z.string().min(1).max(200);
const Photo = z.looseObject({
  cdn_url: z.string().max(4000),
  encryption_metadata: z.looseObject({
    encrypted_hash: Base64,
    iv: Base64,
    encryption_key: Base64,
    hmac_key: Base64,
    plaintext_hash: Base64,
  }),
});

/** A press, as the form sends it (scripts/lib/look-form.ts). */
export const Asked = z.discriminatedUnion("step", [
  z.object({ step: z.literal("photo"), name: FormText, typed: FormText }),
  z.object({ step: z.literal("look"), name: FormText, look: z.enum(PRESET_IDS), photo: z.array(Photo).length(1) }),
]);
type Of<Step extends z.infer<typeof Asked>["step"]> = Extract<z.infer<typeof Asked>, { step: Step }>;

/** The form as it opens: their name asked for only where WhatsApp's is none. */
export const lookFormOpens = (name: string): LookAnswer => ({
  screen: "PHOTO",
  data: { name, ask_name: !isPersonName(name) },
});

const ON_ITS_WAY: LookAnswer = { screen: "WAY", data: {} };

/** Why there is no look, as the form says it. */
function stoppedWords({ holder: { language }, lookDays }: LookFormContext, why: LookStopped): string {
  const words = LOOK_WORDS[language];
  switch (why) {
    case "sent":
      return onceEveryWords(lookDays, language, " ");
    case "on_its_way":
      return words.way.heading;
    case "too_many":
      return words.tooMany;
    case "photo":
      return words.looks.unread;
    case "failed":
      return FORM_WORDS[language].failed;
    case "busy":
      return words.busy;
    case "unavailable":
      return words.failed.unavailable.join(" ");
  }
}

/** The photograph chosen: on to the looks, where the number may have one. */
async function takePhoto(context: LookFormContext, asked: Of<"photo">): Promise<LookAnswer> {
  const { noName, lettersOnly } = FORM_WORDS[context.holder.language].address;
  const opens = lookFormOpens(asked.name);
  const name = isPersonName(asked.name) ? asked.name : asked.typed;
  if (!isPersonName(name)) return withError(opens, name === "" ? noName : lettersOnly);
  const why = await context.whyNoLook();
  return why === null ? { screen: "LOOKS", data: { name } } : withError(opens, stoppedWords(context, why));
}

/** Send my look, pressed. */
async function takeLook(context: LookFormContext, asked: Of<"look">): Promise<LookAnswer> {
  const stays = (error: string): LookAnswer => withError({ screen: "LOOKS", data: { name: asked.name } }, error);
  const [photo] = asked.photo;
  if (photo === undefined || !isPersonName(asked.name)) return stays(FORM_WORDS[context.holder.language].failed);
  const make = async (): Promise<LookOutcome> => {
    const why = await context.makeLook({
      name: asked.name,
      preset: asked.look,
      photo: { url: photo.cdn_url, lock: photo.encryption_metadata },
    });
    if (why === null) return { ok: true, body: {} };
    return { ok: false, answer: stays(stoppedWords(context, why)) };
  };
  const run = await context.once(asked, make);
  if (run === null) return stays(FORM_WORDS[context.holder.language].failed);
  // Pressed again: the look may have failed since, or been sent.
  const outcome = run.again ? await make() : run.outcome;
  return outcome.ok ? ON_ITS_WAY : outcome.answer;
}

/** Answers a press in the form; null for one that cannot be read. */
export async function answerLookForm(context: LookFormContext, pressed: unknown): Promise<LookAnswer | null> {
  const { data: asked } = Asked.safeParse(pressed);
  if (asked === undefined) return null;
  return asked.step === "photo" ? takePhoto(context, asked) : takeLook(context, asked);
}
