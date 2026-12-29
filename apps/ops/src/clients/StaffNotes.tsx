// Staff's notes on the client, at the right of their page: what to bear in mind, each with who wrote it and when,
// changed or taken off where it stands. Add, in the card's head, opens a drawer to write one. A change made over
// someone else's reads the page again (src/routes/ops/staff-notes.ts).

import { VERBS } from "@maneman/brand/action-icons";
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
import { Toast } from "@maneman/ui/Toast";
import { sayKept } from "@maneman/ui/one-undo";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { isRefused, useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { todayInIndia } from "@maneman/web-kit/dates";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Refused, RefusedPress } from "@maneman/ui/Refusal";
import { staffNotes } from "../content/client-notes.ts";
import { useAccess } from "../lib/access.ts";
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

/** The box a note is written or changed in, with Save and Cancel. */
function NoteForm({
  initial,
  onSave,
  onCancel,
}: {
  initial: string;
  onSave: (body: string) => Promise<Failure | null>;
  onCancel: () => void;
}) {
  const [body, setBody] = useState(initial);
  const [refused, setRefused] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const save = () =>
    once(async () => {
      setRefused(await onSave(body.trim()));
    });
  return (
    <div className={styles.noteForm}>
      <Field label={copy.label}>
        {(control) => (
          <TextArea
            {...control}
            autoFocus
            value={body}
            maxLength={STAFF_NOTE_MAX_CHARS}
            onChange={(event) => {
              setBody(event.currentTarget.value);
            }}
          />
        )}
      </Field>
      <Refused className={styles.noteRefused} errors={copy.errors} failed={refused} />
      <div className={styles.noteActions}>
        <CancelButton disabled={busy} onClick={onCancel} />
        <Button variant="primary" busy={busy} busyLabel={copy.saving} onClick={() => void save()}>
          {copy.save}
        </Button>
      </div>
    </div>
  );
}

/** The drawer's form a note is written in, with Add note and Cancel; an empty one is refused on its box. */
function AddNoteForm(props: { clientId: string; onAdded: (notes: readonly Note[]) => void; onCancel: () => void }) {
  const [body, setBody] = useState("");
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
              autoFocus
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

/** The note being changed, as its box opened on it, and how far down the list it stood. */
interface Changing {
  readonly note: Note;
  readonly at: number;
}

/** The notes with the one being changed among them where a colleague's change has taken it off: its box keeps its words. */
function withChanging(notes: readonly Note[], changing: Changing | null): readonly Note[] {
  if (changing === null || notes.some((note) => note.id === changing.note.id)) return notes;
  return notes.toSpliced(changing.at, 0, changing.note);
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

/** Saves a note changed, and closes its box, but no other's. */
function useWrite(props: Pick<Parameters<typeof NoteList>[0], "clientId" | "onNotes" | "changing" | "setChanging">) {
  const { clientId, onNotes, changing, setChanging } = props;
  const latest = useRef(changing);
  useLayoutEffect(() => {
    latest.current = changing;
  });
  /** What was typed in each refused with its box gone: there again as it is taken up. */
  const typed = useRef(new Map<string, string>());
  const write = async (body: string, note: Note) => {
    const replaces = note.id;
    const answer = await clientsApi.writeStaffNote(clientId, body, replaces);
    // Another note may have been taken up meanwhile: its box stays, and what became of this one is said at the foot.
    const isStill = latest.current?.note.id === replaces;
    if (!answer.ok) {
      if (!isStill) {
        typed.current.set(replaces, body);
        say({ words: `${firstWords(note.body)}: ${errorText(copy.errors, answer)}`, tone: "failed" });
      }
      return { code: answer.code, fields: answer.fields };
    }
    typed.current.delete(replaces);
    onNotes(answer.body.notes);
    if (isStill) setChanging(null);
    say({ words: SAID.saved });
    return null;
  };
  const wordsOf = (note: Note) => typed.current.get(note.id) ?? note.body;
  return { write, wordsOf, forget: (note: Note) => typed.current.delete(note.id) };
}

/** The notes, the one being changed if any, and the box to add one. */
function NoteList(props: {
  clientId: string;
  notes: readonly Note[];
  /** The notes as a change left them. */
  onNotes: (notes: readonly Note[]) => void;
  mayWrite: boolean;
  adding: boolean;
  onAdded: () => void;
  onCancel: () => void;
  changing: Changing | null;
  setChanging: (changing: Changing | null) => void;
}) {
  const { clientId, notes, onNotes, mayWrite, changing, setChanging } = props;
  const { write, wordsOf, forget } = useWrite(props);
  const { refusal, takeOff } = useTakeOff(clientId, onNotes);
  const close = () => {
    if (changing !== null) forget(changing.note);
    setChanging(null);
  };
  const listed = withChanging(notes, changing);
  return (
    <>
      {listed.length === 0 && <EmptyState look="line" line={copy.none} />}
      <ul className={styles.notes}>
        {listed.map((note, at) =>
          changing?.note.id === note.id ? (
            <li key={note.id}>
              <NoteForm initial={wordsOf(note)} onSave={(body) => write(body, note)} onCancel={close} />
            </li>
          ) : (
            <li key={note.id} className={styles.noteItem}>
              <p className={typeLook("body", styles.noteBody)}>{note.body}</p>
              <span className={typeLook("secondary")}>
                {copy.by(staffName(note.written_by), plainDate(todayInIndia(Date.parse(note.written_at))))}
              </span>
              {mayWrite && (
                <span className={styles.noteActions}>
                  <RowButton
                    icon={VERBS.change}
                    onClick={() => {
                      setChanging({ note, at });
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
          ),
        )}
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
      {/* A box being typed in stays through a read that gets no answer. */}
      {(loaded.state === "loaded" || changing !== null) && (
        <NoteList
          clientId={clientId}
          notes={valueOfLoad(loaded)?.notes ?? []}
          onNotes={(notes) => {
            answered({ notes: [...notes] });
          }}
          mayWrite={mayWrite}
          adding={adding}
          onAdded={() => {
            setAdded(true);
            stop();
          }}
          onCancel={stop}
          changing={changing}
          setChanging={setChanging}
        />
      )}
      {added && <Toast>{copy.added}</Toast>}
    </Panel>
  );
}

export function StaffNotes({ clientId }: { clientId: string }) {
  const mayRead = useAccess().mayCall("GET /api/clients/{id}/notes");
  return mayRead ? <Strip clientId={clientId} /> : null;
}
