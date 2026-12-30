// Saved answers (docs/decisions/0141-quick-replies.md): picked in a chat and filled in with the client's first name and
// next visit, and kept on the Messages page by a Customer Care manager, who adds, changes and retires them.

import { VERBS } from "@maneman/brand/action-icons";
import { ChosenActions, ChooseBox, useChoosing, type ChosenAction } from "@maneman/ui/ChosenActions";
import { classes } from "@maneman/ui/classes";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Button } from "@maneman/ui/Button";
import { Field, TextArea, TextInput } from "@maneman/ui/Field";
import { useLiveLoad, useLoad } from "@maneman/ui/useLoad";
import { indiaClock, shortDate } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import { useCallback, useContext, useRef, useState } from "react";
import { api, isErased } from "../api.ts";
import { AddForm } from "@maneman/ui/AddForm";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import { care } from "../content/care.ts";
import { useAccess } from "../lib/access.ts";
import { useIsPhone } from "../lib/media.ts";
import { careApi } from "./care-api.ts";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { PageActions } from "../frame/PageHead.tsx";
import form from "@maneman/ui/forms.module.css";
import { DrawerChanged } from "@maneman/ui/hold-open";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import styles from "./care.module.css";
import { PanelWaits, WaitingAction } from "../lib/PanelWaits.tsx";

const copy = care.quick;

/** The client's next visit as an answer says it, "Thu 24 Sep, 12 pm"; empty with none booked. */
async function nextVisitOf(personId: string | null): Promise<string> {
  if (personId === null) return "";
  const answer = await api.client(personId);
  if (!answer.ok || isErased(answer.body)) return "";
  const [next] = answer.body.visits.upcoming;
  return next === undefined ? "" : `${shortDate(next.date)}, ${indiaClock(next.starts_at)}`;
}

/** The answer with the client's first name and next visit in it. */
async function filled(text: string, client: { name: string | null; personId: string | null }): Promise<string> {
  const first = client.name?.split(" ")[0] ?? "";
  const withName = text.replaceAll("{name}", first);
  return withName.includes("{next_visit}")
    ? withName.replaceAll("{next_visit}", await nextVisitOf(client.personId))
    : withName;
}

/** The answers to pick from in a chat, a chip each over the reply box; picking one puts it, filled in, in the box. */
export function QuickReplyPick(props: {
  readonly name: string | null;
  readonly personId: string | null;
  readonly onPick: (text: string) => void;
}) {
  const load = useCallback(() => careApi.quickReplies(), []);
  const [loaded] = useLoad(load);
  if (loaded.state !== "loaded" || loaded.value.replies.length === 0) return null;
  return (
    <div className={styles.quickChips} role="group" aria-label={copy.pick}>
      {loaded.value.replies.map((reply) => (
        <Button
          key={reply.id}
          variant="secondary"
          words
          size="small"
          onClick={() => {
            void filled(reply.text, props).then(props.onPick);
          }}
        >
          {reply.title}
        </Button>
      ))}
    </div>
  );
}

/** What a reply may hold that is filled in as it is sent, each put in at the cursor by a button, never typed. */
const HOLES = [
  ["{name}", copy.insertName],
  ["{next_visit}", copy.insertNextVisit],
] as const;

interface Reply {
  readonly id: string;
  readonly title: string;
  readonly text: string;
}

/** Within the form, which is told that something was put in: left then, it asks first. */
function Holes({ onInsert }: { readonly onInsert: (hole: string) => void }) {
  const changed = useContext(DrawerChanged);
  return (
    <div className={form.recordFoot}>
      {HOLES.map(([hole, label]) => (
        <Button
          key={hole}
          variant="secondary"
          words
          size="small"
          onClick={() => {
            changed();
            onInsert(hole);
          }}
        >
          {label}
        </Button>
      ))}
    </div>
  );
}

/** A quick reply's form: a new one's, or, given one, its own to change. */
function ReplyForm({ reply, onAdded, onCancel }: { reply?: Reply; onAdded: () => void; onCancel: () => void }) {
  const [title, setTitle] = useState(reply?.title ?? "");
  const [text, setText] = useState(reply?.text ?? "");
  const box = useRef<HTMLTextAreaElement>(null);
  const insert = (hole: string) => {
    const at = box.current?.selectionStart ?? text.length;
    const end = box.current?.selectionEnd ?? at;
    setText(text.slice(0, at) + hole + text.slice(end));
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(at + hole.length, at + hole.length);
    });
  };
  return (
    <AddForm
      title={reply === undefined ? copy.addOne : copy.changeOne}
      words={reply === undefined ? copy : { add: copy.save }}
      errors={copy.errors}
      boxes={["title", "text"]}
      asks={reply === undefined ? "adding" : "changing"}
      send={() =>
        reply === undefined
          ? careApi.addQuickReply(title.trim(), text.trim())
          : careApi.changeQuickReply(reply.id, title.trim(), text.trim())
      }
      onAdded={onAdded}
      onCancel={onCancel}
    >
      <div className={form.fields}>
        <Field label={copy.title} className={form.field} box="title">
          {(control) => (
            <TextInput
              {...control}
              maxLength={60}
              value={title}
              onChange={(event) => {
                setTitle(event.target.value);
              }}
            />
          )}
        </Field>
        <Field label={copy.text} className={form.field} box="text">
          {(control) => (
            <TextArea
              {...control}
              ref={box}
              maxLength={1000}
              value={text}
              onChange={(event) => {
                setText(event.target.value);
              }}
            />
          )}
        </Field>
      </div>
      <Holes onInsert={insert} />
    </AddForm>
  );
}

/** The quick replies chosen are retired one by one, each the same change as its own button's. */
const RETIRING: ChosenAction<Reply> = {
  icon: VERBS.retire,
  tone: "danger",
  ...copy.retiringSeveral,
  ask: (replies) => copy.retiringSeveral.ask(replies.map((reply) => reply.title)),
  reaches: () => true,
  send: (reply) => careApi.retireQuickReply(reply.id),
  refusal: (code) => errorText(copy.errors, { code }),
};

/** The replies, a line each; one who keeps them changes and retires them, several together at a desk. */
function Replies({
  replies,
  mayKeep,
  onChanged,
}: {
  replies: readonly Reply[];
  mayKeep: boolean;
  onChanged: () => Promise<void>;
}) {
  const phone = useIsPhone();
  const choosing = useChoosing(replies, (reply) => reply.id, mayKeep && !phone ? [RETIRING] : []);
  // With none, the line sits where every panel's does; the list itself is set in.
  return (
    <>
      <ChosenActions choosing={choosing} />
      {replies.length === 0 ? (
        <EmptyState look="panel" line={copy.none} />
      ) : (
        <ul className={classes(styles.quick, styles.leave)}>
          {replies.map((reply) => (
            <li key={reply.id}>
              <ChooseBox choosing={choosing} row={reply} name={reply.title} />
              <span className={styles.replyWords}>
                <span className={styles.who}>{reply.title}</span> · {reply.text}
              </span>
              {mayKeep && (
                <span className={styles.replyActions}>
                  <DrawerButton size="small" icon={VERBS.change} label={copy.change(reply.title)}>
                    {(close) => (
                      <ReplyForm
                        reply={reply}
                        onAdded={() => {
                          void onChanged();
                          close();
                          say({ words: SAID.saved });
                        }}
                        onCancel={close}
                      />
                    )}
                  </DrawerButton>
                  <DeleteAction
                    act="quick-reply.retire"
                    beside
                    icon={VERBS.retire}
                    name={reply.title}
                    tone="danger"
                    words={copy.retiring}
                    send={() => careApi.retireQuickReply(reply.id)}
                    refusal={(code) => errorText(copy.errors, { code })}
                    onDeleted={() => {
                      say({ words: SAID.removed });
                      return onChanged();
                    }}
                  />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** The list is read again this often, and after each change behind what it shows, so a run over it is never lost. */
const EVERY_MS = 10 * 60_000;

/** The list, for a Customer Care manager to add to and retire from. */
export function QuickRepliesPanel() {
  const load = useCallback(() => careApi.quickReplies(), []);
  const { loaded, reread, retry } = useLiveLoad(load, EVERY_MS);
  const mayKeep = useAccess().mayCall("POST /api/quick-replies");
  if (loaded.state !== "loaded") {
    return (
      <>
        <WaitingAction loaded={loaded} label={copy.addOne} may={mayKeep} />
        <PanelWaits loaded={loaded} onRetry={retry} />
      </>
    );
  }
  return (
    <>
      <Replies replies={loaded.value.replies} mayKeep={mayKeep} onChanged={reread} />
      {mayKeep && (
        <PageActions>
          <DrawerButton variant="primary" label={copy.addOne}>
            {(close) => (
              <ReplyForm
                onAdded={() => {
                  void reread();
                  close();
                  say({ words: SAID.added });
                }}
                onCancel={close}
              />
            )}
          </DrawerButton>
        </PageActions>
      )}
    </>
  );
}
