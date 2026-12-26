// What Care write in a chat (docs/decisions/0130-replies-from-the-care-inbox.md): a reply sent from our number, with a
// photograph where one is picked (docs/decisions/0410-photos-in-the-chat.md), a note only staff see, or the chat closed
// with what it was about. Each answers with the chat as it then stands.

import { VERBS } from "@maneman/brand/action-icons";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { Button } from "@maneman/ui/Button";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { PhotoPick } from "@maneman/ui/PhotoPick";
import { Segmented } from "@maneman/ui/Segmented";
import { Field, Select, TextArea } from "@maneman/ui/Field";
import { quantity } from "@maneman/web-kit/figures";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { CAPTION_MAX_CHARS } from "@rules/policy/chat-photos.ts";
import { hasNumber } from "@rules/lib/has-number.ts";
import { fitsInstagram } from "@rules/policy/instagram.ts";
import { useRef, useState, type Ref } from "react";
import { PickedPhoto, smallPhoto } from "./ChatPhoto.tsx";
import { careApi, type ChatThread, type CloseReason } from "./care-api.ts";
import { care as copy } from "../content/care.ts";
import { Refused } from "@maneman/ui/Refusal";
import { QuickReplyPick } from "./QuickReplies.tsx";
import form from "@maneman/ui/forms.module.css";
import styles from "./care.module.css";
import { FormActions } from "@maneman/ui/FormActions";
import { AtFault } from "../clients/index.ts";

const { compose } = copy;

const REASONS: readonly CloseReason[] = [
  "booking",
  "move_or_cancel",
  "fit_problem",
  "aftercare",
  "billing",
  "sign_in",
  "try_on",
  "data_request",
  "other",
];

const isReason = (value: string): value is CloseReason => REASONS.some((reason) => reason === value);

/** What became of the chat's last reply. */
function lastReply(thread: ChatThread) {
  const last = thread.items.findLast((item) => item.kind === "out");
  return last?.kind === "out" ? last.delivery : null;
}

/** The reply's box, which a note uses too. */
function ReplyBox(props: {
  text: string;
  onText: (text: string) => void;
  error: string | null;
  ref: Ref<HTMLTextAreaElement>;
}) {
  const { text, onText } = props;
  return (
    <Field
      label={compose.label}
      labelHidden
      className={styles.reply}
      error={props.error}
      look={{ error: styles.replyError }}
    >
      {(control) => (
        <TextArea
          {...control}
          ref={props.ref}
          className={styles.box}
          rows={3}
          maxLength={4096}
          value={text}
          onChange={(event) => {
            onText(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

/** What the chat was about, as it closes. */
function ReasonChoice(props: { reason: CloseReason; onReason: (reason: CloseReason) => void; error: string | null }) {
  const { reason, onReason } = props;
  return (
    <Field label={compose.reason} error={props.error}>
      {(control) => (
        <Select
          {...control}
          width="choice"
          value={reason}
          onChange={(event) => {
            if (isReason(event.target.value)) onReason(event.target.value);
          }}
        >
          {REASONS.map((each) => (
            <option key={each} value={each}>
              {copy.reasons[each]}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

/** Whether what is typed goes to the client, or stays in the chat as a note for the team. */
type Mode = "reply" | "note";

const MODES: readonly (readonly [Mode, string])[] = [
  ["reply", compose.label],
  ["note", compose.noteMode],
];

/** What Send says, by what is being written. */
const sendWords: Readonly<Record<Mode, string>> = { reply: compose.send, note: compose.note };
const sendIcons: Readonly<Record<Mode, string>> = { reply: VERBS.send, note: VERBS.addNote };

/**
 * What is said once it went: a note added; a reply sent, or that it did not reach the client, with no call asked for to
 * one who asked us not to contact them, or where the chat has no number, as on Instagram.
 */
function saidOf(mode: Mode, thread: ChatThread): string {
  if (mode === "note") return compose.noted;
  const became = lastReply(thread);
  const { no_contact: never, mobile, instagram } = thread.conversation;
  if (became === "unconfirmed") return instagram === null ? compose.unconfirmed : compose.unconfirmedThere;
  if (became !== "failed") return compose.sent;
  return never || !hasNumber(mobile) ? compose.failedNoCall : compose.failed;
}

/** Why a reply was refused: in Instagram's own words there, and with no call asked for to one who asked for none. */
function errorsOf({ onInstagram, noContact }: { readonly onInstagram: boolean; readonly noContact: boolean }) {
  if (onInstagram) return { ...copy.errors, ...copy.instagram.reply };
  return noContact ? { ...copy.errors, window_closed: copy.windowClosedNoCall } : copy.errors;
}

/** The photograph picked for the reply, and the ID it was uploaded by once it was: sent again, it is not given twice. */
interface Picked {
  readonly photo: Blob;
  readonly id?: string;
}

/**
 * The photograph picked for a reply: made small as it is, in its place from the moment it is picked, with Send held
 * until it is ready; and what is said where it cannot be read. Another picked meanwhile takes its place, so the picker
 * stays as it is, and keeps the keyboard the file chooser gives it back.
 */
function usePicked() {
  const [picked, setPicked] = useState<Picked | null>(null);
  const [coming, setComing] = useState(false);
  const [unread, setUnread] = useState(false);
  const latest = useRef<File | null>(null);
  const pick = async (file: File | undefined) => {
    if (file === undefined) return;
    latest.current = file;
    setUnread(false);
    setPicked(null);
    setComing(true);
    // A file the browser cannot draw is null, as a HEIC some browsers do not read.
    const photo = await smallPhoto(file).catch(() => null);
    if (latest.current !== file) return;
    setPicked(photo === null ? null : { photo });
    setUnread(photo === null);
    setComing(false);
  };
  const clear = () => {
    setPicked(null);
    setUnread(false);
  };
  return { picked, setPicked, coming, unread, setUnread, pick, clear };
}

/** Sends what is written: a note; or a reply, its photograph uploaded first and kept by its ID in `onUploaded`. */
async function sent(
  conversationId: string,
  written: { readonly mode: Mode; readonly text: string; readonly picked: Picked | null },
  onUploaded: (picked: Picked) => void,
) {
  const { mode, text, picked } = written;
  if (mode === "note") return careApi.noteChat(conversationId, text);
  if (picked === null) return careApi.replyChat(conversationId, text);
  if (picked.id !== undefined) return careApi.replyChat(conversationId, text, picked.id);
  const uploaded = await careApi.addChatPhoto(conversationId, picked.photo);
  if (!uploaded.ok) return uploaded;
  onUploaded({ ...picked, id: uploaded.body.id });
  return careApi.replyChat(conversationId, text, uploaded.body.id);
}

/** Why the words are too many to send as they are; null where they are not. A note stays here, and may run on. */
function tooLongWords(written: { text: string; isReply: boolean; onInstagram: boolean; hasPhoto: boolean }) {
  const { text } = written;
  if (written.hasPhoto && text.length > CAPTION_MAX_CHARS) return compose.captionLong(quantity(CAPTION_MAX_CHARS));
  return written.isReply && written.onInstagram && !fitsInstagram(text) ? copy.instagram.tooLong : null;
}

/** What is being written: its words, reply or note, its photograph, how Send stands, and why it was refused. */
export function useWriting(
  conversationId: string,
  onInstagram: boolean,
  onThread: (thread: ChatThread, said: string) => void,
) {
  const [text, setText] = useState("");
  const [mode, setMode] = useState<Mode>("reply");
  const photo = usePicked();
  const [busy, once] = useOneAtATime();
  const [failure, setFailure] = useState<Failure | null>(null);
  const isReply = mode === "reply";
  const picked = isReply ? photo.picked : null;
  const coming = isReply && photo.coming;
  const typed = text.trim();
  const tooLong = tooLongWords({ text: typed, isReply, onInstagram, hasPhoto: picked !== null });
  /**
   * What was said to be wrong goes as anything about the reply changes; a photograph that could not be read while a note
   * was being written has been said to nobody yet, and is as the reply is turned back to.
   */
  const forgive = () => {
    setFailure(null);
    if (isReply) photo.setUnread(false);
  };
  const send = () =>
    once(async () => {
      forgive();
      const answer = await sent(conversationId, { mode, text: typed, picked }, photo.setPicked);
      if (!answer.ok) {
        setFailure({ code: answer.code, fields: answer.fields });
        // Gone with a reply whose answer never came, or deleted since: its words stay, and it is picked again.
        if (answer.fields.includes("photo_id")) photo.clear();
        return;
      }
      // What was typed since is not what was sent.
      setText((now) => (now === text ? "" : now));
      if (picked !== null) photo.clear();
      onThread(answer.body, saidOf(mode, answer.body));
    });
  return {
    ...{ text, setText, mode, picked, coming, busy, failure, tooLong, send },
    unread: photo.unread,
    held: busy || coming || tooLong !== null || (typed === "" && picked === null),
    switchTo: (next: Mode) => {
      forgive();
      setMode(next);
    },
    pick: (file: File | undefined) => {
      forgive();
      void photo.pick(file);
    },
    takeOut: () => {
      forgive();
      photo.clear();
    },
  };
}

/** The foot of a chat: quick replies over one box, what is written in it over reply or note, a photo, and Send. */
export function Composer(props: {
  readonly conversationId: string;
  /** Whose chat it is, for a quick reply's {name} and {next_visit}. */
  readonly client: { readonly name: string | null; readonly personId: string | null };
  /** Whether it is an Instagram chat, which takes words alone, and fewer. */
  readonly onInstagram: boolean;
  /** They asked us not to contact them: nothing said here asks for a call. */
  readonly noContact: boolean;
  readonly onThread: (thread: ChatThread, said: string) => void;
}) {
  const writing = useWriting(props.conversationId, props.onInstagram, props.onThread);
  const { mode, picked, coming, busy, failure, tooLong } = writing;
  const box = useRef<HTMLTextAreaElement>(null);
  return (
    <div className={styles.compose}>
      <QuickReplyPick name={props.client.name} personId={props.client.personId} onPick={writing.setText} />
      <div className={styles.composeBox} data-note={mode === "note" || undefined}>
        {(picked !== null || coming) && (
          <PickedPhoto
            photo={picked?.photo ?? null}
            disabled={busy}
            onRemove={() => {
              writing.takeOut();
              box.current?.focus();
            }}
          />
        )}
        <ReplyBox
          ref={box}
          text={writing.text}
          onText={writing.setText}
          error={tooLong ?? boxError(copy.errors, failure, "text")}
        />
        <div className={styles.composeFoot}>
          <Segmented label={compose.label} options={MODES} value={mode} onChange={writing.switchTo} disabled={busy} />
          <div className={styles.composeEnd}>
            {mode === "reply" && !props.onInstagram && (
              <PhotoPick
                look="button"
                icon={VERBS.addPhoto}
                label={compose.addPhoto}
                disabled={busy}
                onPick={(files) => {
                  writing.pick(files[0]);
                }}
              >
                {compose.addPhoto}
              </PhotoPick>
            )}
            <Button
              variant="primary"
              words={false}
              icon={sendIcons[mode]}
              busy={busy}
              busyLabel={compose.sending}
              disabled={writing.held && !busy}
              onClick={() => void writing.send()}
            >
              {sendWords[mode]}
            </Button>
          </div>
        </div>
      </div>
      {writing.unread && mode === "reply" && <InlineMessage tone="error">{compose.photoUnread}</InlineMessage>}
      <Refused failed={failure} errors={errorsOf(props)} boxes={["text"]} />
    </div>
  );
}

/**
 * Close chat, in the chat's head: what it was about, opening on the latest open report's, then Close, in a drawer.
 * Where that report is about the hair system the client wears, whether it was at fault (ADR 0273).
 */
export function CloseChat(props: {
  readonly conversationId: string;
  /** What the chat's latest report still open was about (docs/decisions/0259-the-issue-log.md); null for none. */
  readonly suggested: CloseReason | null;
  /** The client whose hair system that report is about; null where it is about none. */
  readonly pieceOf: string | null;
  readonly onThread: (thread: ChatThread, said: string) => void;
}) {
  return (
    <DrawerButton size="small" icon={VERBS.done} label={compose.closeChat}>
      {(close) => <CloseForm {...props} onClosed={close} />}
    </DrawerButton>
  );
}

function CloseForm(props: {
  readonly conversationId: string;
  readonly suggested: CloseReason | null;
  readonly pieceOf: string | null;
  readonly onThread: (thread: ChatThread, said: string) => void;
  readonly onClosed: () => void;
}) {
  const [reason, setReason] = useState<CloseReason>(props.suggested ?? "other");
  const [fault, setFault] = useState("");
  const [busy, once] = useOneAtATime();
  const [failure, setFailure] = useState<Failure | null>(null);
  const shut = () =>
    once(async () => {
      setFailure(null);
      const answer = await careApi.closeChat(props.conversationId, reason, fault === "" ? null : fault);
      if (!answer.ok) {
        setFailure({ code: answer.code, fields: answer.fields });
        return;
      }
      props.onClosed();
      props.onThread(answer.body, compose.closed);
    });
  return (
    <div className={form.fields}>
      <ReasonChoice reason={reason} onReason={setReason} error={boxError(copy.errors, failure, "reason")} />
      {props.pieceOf !== null && (
        <AtFault
          clientId={props.pieceOf}
          value={fault}
          disabled={busy}
          error={boxError(copy.errors, failure, "failure_reason")}
          onChange={setFault}
        />
      )}
      <Refused failed={failure} errors={copy.errors} boxes={["reason", "failure_reason"]} />
      <FormActions>
        <Button variant="primary" busy={busy} onClick={() => void shut()}>
          {compose.closeChat}
        </Button>
      </FormActions>
    </div>
  );
}
