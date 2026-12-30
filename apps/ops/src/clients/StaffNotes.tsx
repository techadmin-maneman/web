// Staff's notes on the client, at the right of their page: what to bear in mind, each with who wrote it and when,
// taken off where it stands. Change opens a drawer on its words, and Add, in the card's head, one to write another. A
// change made over someone else's reads the page again (src/routes/ops/staff-notes.ts).

import { VERBS } from "@maneman/brand/action-icons";
import { ActionBar } from "@maneman/ui/ActionBar";
import { AddForm } from "@maneman/ui/AddForm";
import { Panel } from "@maneman/ui/Panel";
import { STAFF_NOTE_MAX_CHARS } from "@rules/policy/staff-notes.ts";
import { plainDate } from "@maneman/web-kit/plain-date";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Button, RowButton } from "@maneman/ui/Button";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Field, TextArea } from "@maneman/ui/Field";
import { Drawer } from "@maneman/ui/Drawer";
import { IconButton } from "@maneman/ui/IconButton";
import { useAsksFirst } from "@maneman/ui/leave-first";
import { Toast } from "@maneman/ui/Toast";
import { sayKept } from "@maneman/ui/one-undo";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { isRefused, useLoad } from "@maneman/ui/useLoad";
import { useFocusOnMount } from "@maneman/ui/useFocusOnMount";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { todayInIndia } from "@maneman/web-kit/dates";
import { boxError, errorText, type Failure } from "@maneman/web-kit/refusal";
import { isFocusFree } from "@maneman/ui/arrival";
import { useCallback, useEffect, useRef, useState } from "react";
import { Refused, RefusedPress } from "@maneman/ui/Refusal";
import { staffNotes } from "../content/client-notes.ts";
import { useAccess } from "../lib/access.ts";
import { heardOfAdd, mayBeIn } from "../lib/may-be-in.ts";
import { undoOf } from "../lib/put-back.ts";
import { staffName } from "../lib/who.ts";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import styles from "./clients.module.css";
import { clientsApi } from "./clients-api.ts";
import { firstWords } from "./first-words.ts";

const copy = staffNotes;

interface Note {
  readonly id: string;
  readonly body: string;
  readonly written_by: string;
  readonly written_at: string;
}

/** The drawer's form a note is written in, with Add note and Cancel; an empty one is refused on its box. */
function AddNoteForm(props: { clientId: string; onAdded: (notes: readonly Note[]) => void; onCancel: () => void }) {
  const [body, setBody] = useState("");
  const box = useFocusOnMount<HTMLTextAreaElement>();
  return (
    <AddForm
      title={copy.formTitle}
      words={{ add: copy.addNote }}
      errors={copy.errors}
      boxes={["body"]}
      send={() => clientsApi.writeStaffNote(props.clientId, body.trim(), null)}
      onAdded={(read) => {
        props.onAdded(read.notes);
      }}
      onCancel={props.onCancel}
    >
      <div className={form.fields}>
        <Field label={copy.label} className={form.field} box="body">
          {(control) => (
            <TextArea
              {...control}
              ref={box}
              value={body}
              maxLength={STAFF_NOTE_MAX_CHARS}
              onChange={(event) => {
                setBody(event.currentTarget.value);
              }}
            />
          )}
        </Field>
      </div>
    </AddForm>
  );
}

/** The note being changed, as its drawer opened on it, and the button that opened it. */
interface Changing {
  readonly note: Note;
  readonly from: HTMLElement;
}

/**
 * The drawer's form a note is changed in, its words in the box. A colleague's change meanwhile leaves what is typed. A
 * change writes a note in the name of whoever makes it, so Undo, which would sign a colleague's words again, is not
 * offered. Once one may have been made, its box is held: only the same goes again, and why that is refused may be the
 * first's doing, so it is not said.
 */
function ChangeNoteForm(props: {
  clientId: string;
  note: Note;
  onNotes: (notes: readonly Note[]) => void;
  onClose: () => void;
}) {
  const { note, onClose } = props;
  const [body, setBody] = useState(note.body);
  const box = useFocusOnMount<HTMLTextAreaElement>();
  const [refused, setRefused] = useState<Failure | null>(null);
  const [unsure, setUnsure] = useState(false);
  const [busy, once] = useOneAtATime();
  const first = useAsksFirst("changing", busy, unsure);
  const save = () =>
    once(async () => {
      const typed = body.trim();
      if (refused === null && typed === note.body) {
        first.untouch();
        onClose();
        return;
      }
      setRefused(null);
      const answer = heardOfAdd(await clientsApi.writeStaffNote(props.clientId, typed, note.id));
      if (!answer.ok) {
        const isUnsure = mayBeIn(answer.code) || (unsure && boxError(copy.errors, answer, "body") === null);
        setUnsure(isUnsure);
        setRefused(isUnsure ? { ...answer, code: "unconfirmed" } : answer);
        return;
      }
      first.untouch();
      props.onNotes(answer.body.notes);
      say({ words: SAID.saved });
      onClose();
    });
  return (
    <form
      noValidate
      {...first.listens}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Field label={copy.label} className={form.field} error={boxError(copy.errors, refused, "body")}>
        {(control) => (
          <TextArea
            {...control}
            ref={box}
            value={body}
            maxLength={STAFF_NOTE_MAX_CHARS}
            disabled={unsure}
            // What is typed while it is sent would not be what was saved.
            readOnly={busy}
            onChange={(event) => {
              setBody(event.currentTarget.value);
            }}
          />
        )}
      </Field>
      <Refused errors={copy.errors} failed={refused} boxes={["body"]} />
      <ActionBar
        cancel={
          <CancelButton
            disabled={busy}
            onClick={() => {
              first.ask(onClose);
            }}
          />
        }
      >
        <Button type="submit" variant="primary" busy={busy} busyLabel={copy.saving}>
          {copy.save}
        </Button>
      </ActionBar>
      {first.question}
    </form>
  );
}

/** Taking a note off, and why the last one asked for stays. */
function useTakeOff(clientId: string, onNotes: (notes: readonly Note[]) => void) {
  const [refused, setRefused] = useState<{ readonly note: Note; readonly said: string } | null>(null);
  const takeOff = async (note: Note) => {
    setRefused(null);
    const gone = sayKept(firstWords(note.body), SAID.removed);
    const answer = await clientsApi.takeOffStaffNote(clientId, note.id);
    if (!answer.ok) {
      setRefused({ note, said: errorText(copy.errors, answer) });
      return;
    }
    onNotes(answer.body.notes);
    gone(
      undoOf(
        () => clientsApi.restoreStaffNote(clientId, note.id),
        () => clientsApi.staffNotes(clientId),
        ({ notes }) => notes.some(({ id }) => id === note.id),
      ),
    );
  };
  return {
    takeOff,
    refusal: refused !== null && (
      <RefusedPress row={firstWords(refused.note.body)} said={refused.said} again={() => void takeOff(refused.note)} />
    ),
  };
}

/** The notes, each with Change and Take off for whoever may, and the drawer to add one. */
function NoteList(props: {
  clientId: string;
  notes: readonly Note[];
  /** The notes as a change left them. */
  onNotes: (notes: readonly Note[]) => void;
  mayWrite: boolean;
  adding: boolean;
  onAdded: () => void;
  onCancel: () => void;
  onChange: (changing: Changing) => void;
}) {
  const { clientId, notes, onNotes, mayWrite } = props;
  const { refusal, takeOff } = useTakeOff(clientId, onNotes);
  return (
    <>
      {notes.length === 0 && <EmptyState look="line" line={copy.none} />}
      <ul className={styles.notes}>
        {notes.map((note) => (
          <li key={note.id} className={styles.noteItem}>
            <p className={typeLook("body", styles.noteBody)}>{note.body}</p>
            <span className={typeLook("secondary")}>
              {copy.by(staffName(note.written_by), plainDate(todayInIndia(Date.parse(note.written_at))))}
            </span>
            {mayWrite && (
              <span className={styles.noteActions}>
                <RowButton
                  icon={VERBS.change}
                  aria-haspopup="dialog"
                  onClick={(event) => {
                    props.onChange({ note, from: event.currentTarget });
                  }}
                >
                  {copy.change}
                </RowButton>
                <RowButton icon={VERBS.delete} onClick={() => void takeOff(note)}>
                  {copy.takeOff}
                </RowButton>
              </span>
            )}
          </li>
        ))}
      </ul>
      {refusal}
      {props.adding && (
        <Drawer title={copy.formTitle} onClose={props.onCancel}>
          <AddNoteForm
            clientId={clientId}
            onAdded={(read) => {
              onNotes(read);
              props.onAdded();
            }}
            onCancel={props.onCancel}
          />
        </Drawer>
      )}
    </>
  );
}

function Strip({ clientId }: { clientId: string }) {
  const [changing, setChanging] = useState<Changing | null>(null);
  const load = useCallback(async () => {
    const answer = await clientsApi.staffNotes(clientId);
    // Refused to them since, by the API and not by what stands before it: no note stays, one being changed neither.
    if (!answer.ok && isRefused(answer.status) && answer.requestId !== null) setChanging(null);
    return answer;
  }, [clientId]);
  const [loaded, retry, answered] = useLoad(load);
  const mayWrite = useAccess().mayCall("POST /api/clients/{id}/notes");
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  // The drawer closed, the keyboard goes back to Add.
  const stop = () => {
    setAdding(false);
    requestAnimationFrame(() => opener.current?.focus());
  };
  const onNotes = (notes: readonly Note[]) => {
    answered({ notes: [...notes] });
  };
  // The keyboard goes back to the note's Change, or to Add where that note has gone.
  const wasOn = useRef<HTMLElement | null>(null);
  const stopChanging = () => {
    setChanging(null);
    wasOn.current = changing?.from ?? null;
    requestAnimationFrame(() => {
      (changing?.from.isConnected === true ? changing.from : opener.current)?.focus();
    });
  };
  // A change that landed unheard draws its note anew once the notes are read again, and that Change goes with the keyboard.
  useEffect(() => {
    if (wasOn.current?.isConnected !== false) return;
    wasOn.current = null;
    if (isFocusFree()) opener.current?.focus();
  }, [loaded]);
  return (
    <Panel
      titleId="staff-notes"
      title={copy.title}
      actions={
        mayWrite &&
        loaded.state === "loaded" && (
          <IconButton
            size="small"
            d={VERBS.add}
            label={copy.add}
            ref={opener}
            onClick={() => {
              setAdded(false);
              setAdding(true);
            }}
          />
        )
      }
    >
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && (
        <NoteList
          clientId={clientId}
          notes={loaded.value.notes}
          onNotes={onNotes}
          mayWrite={mayWrite}
          adding={adding}
          onAdded={() => {
            setAdded(true);
            stop();
          }}
          onCancel={stop}
          onChange={setChanging}
        />
      )}
      {/* Outside the list, so what is typed stays through a read that gets no answer. */}
      {changing !== null && (
        <Drawer title={copy.label} onClose={stopChanging}>
          <ChangeNoteForm clientId={clientId} note={changing.note} onNotes={onNotes} onClose={stopChanging} />
        </Drawer>
      )}
      {added && <Toast>{copy.added}</Toast>}
    </Panel>
  );
}

export function StaffNotes({ clientId }: { clientId: string }) {
  const mayRead = useAccess().mayCall("GET /api/clients/{id}/notes");
  return mayRead ? <Strip clientId={clientId} /> : null;
}
