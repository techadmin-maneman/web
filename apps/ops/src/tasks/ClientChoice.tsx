// The client a task written by hand is about (./NewTask.tsx), or a visit is booked for: found as a name or a number is
// typed (../lib/clients-found.ts), and chosen; Change puts the search back. The keyboard follows each step, so it is
// never left on a row gone.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { focusIfLost } from "@maneman/ui/arrival";
import { Badge } from "@maneman/ui/Badge";
import { Button } from "@maneman/ui/Button";
import { Field, TextInput } from "@maneman/ui/Field";
import { Initials } from "@maneman/ui/Initials";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { Note } from "@maneman/ui/Note";
import { PanelFailed } from "@maneman/ui/States";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { LIST_TOOLS } from "@maneman/ui/words";
import { dotted } from "@maneman/web-kit/kept-whole";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { hasName } from "@rules/lib/person-name.ts";
import { useEffect, useRef, useState } from "react";
import type { ClientsFound } from "../api.ts";
import { clients, tasks } from "../content.ts";
import { calledOf, markOf } from "../lib/called.ts";
import { STAGE_TONES } from "../lib/client-states.ts";
import { searchable, useClientsFound } from "../lib/clients-found.ts";
import { phoneWords } from "../lib/phone.ts";
import styles from "./task-actions.module.css";
import form from "@maneman/ui/forms.module.css";

const copy = tasks.write;
const CHANGE_ID = "new-task-change";
const BOX_ID = "new-task-client";

export type Found = ClientsFound["clients"][number];

/** "Arjun Mehta · +91 98100 00001", or their number alone where they have given no name. */
const chosenWords = ({ name, mobile }: Found): string =>
  hasName(name) ? copy.chosen(name, phoneWords(mobile)) : phoneWords(mobile);

/** The client chosen, and Change, which puts the search back. */
function Chosen(props: { client: Found; busy: boolean; failure: Failure | null; onChange: () => void }) {
  return (
    <Field label={copy.client} error={boxError(copy.errors, props.failure, "client")}>
      {(control) => (
        <p className={styles.chosen}>
          {chosenWords(props.client)}
          <Button
            icon={ACTION_ICONS.pencil}
            id={CHANGE_ID}
            aria-describedby={control["aria-describedby"]}
            aria-invalid={control["aria-invalid"]}
            variant="secondary"
            size="small"
            disabled={props.busy}
            onClick={props.onChange}
          >
            {copy.change}
          </Button>
        </p>
      )}
    </Field>
  );
}

/** What the search came to where it lists nobody; null while too little is typed to ask, and where it failed. */
function saidOf(text: string, { state, clients: found }: ReturnType<typeof useClientsFound>): string | null {
  if (!searchable(text) || found.length > 0 || state === "failed") return null;
  return state === "finding" ? clients.find.finding : clients.find.none(text.trim());
}

const stageOf = (client: Found): string => (client.not_a_client ? clients.notAClient : clients.stages[client.stage]);

/**
 * The clients the typed words find, a row each: pressed, it is chosen. In a column beside a page, too narrow for
 * initials and a badge beside the name, where they stand follows their number.
 */
function Results(props: { text: string; busy: boolean; narrow: boolean; onChoose: (client: Found) => void }) {
  const results = useClientsFound(props.text, true);
  const { clients: found, state, more, retry, requestId } = results;
  const said = saidOf(props.text, results);
  return (
    <>
      {found.length > 0 && (
        <ListRows label={clients.find.found} inPanel className={styles.found}>
          {found.map((client) => {
            const called = calledOf(client.name, client.mobile);
            const number = hasName(client.name) ? phoneWords(client.second_number ?? client.mobile) : undefined;
            const tone = client.not_a_client ? undefined : STAGE_TONES[client.stage];
            const wide = {
              mark: <Initials name={markOf(called)} small />,
              meta: number,
              end: <Badge {...(tone === undefined ? {} : { tone })}>{stageOf(client)}</Badge>,
            };
            return (
              <ListRow
                key={client.id}
                title={called}
                {...(props.narrow ? { meta: dotted(number, stageOf(client)) } : wide)}
                wrap
                disabled={props.busy}
                onClick={() => {
                  props.onChoose(client);
                }}
              />
            );
          })}
        </ListRows>
      )}
      <div role="status">
        {said !== null && <Note>{said}</Note>}
        {found.length > 0 && state === "settled" && (
          <VisuallyHidden>{LIST_TOOLS.matching(found.length)}</VisuallyHidden>
        )}
        {more && <Note>{clients.find.more}</Note>}
      </div>
      {state === "failed" && <PanelFailed onRetry={retry} requestId={requestId} />}
    </>
  );
}

export function ClientChoice(props: {
  chosen: Found | null;
  busy: boolean;
  failure: Failure | null;
  onChoose: (client: Found | null) => void;
  /**
   * In a column beside a page, not in a form just opened: the keyboard is left where it is until one is chosen, and who
   * is found is listed to its width.
   */
  inPlace?: boolean;
}) {
  const [text, setText] = useState("");
  const stays = useRef(props.inPlace === true);
  // The row pressed goes as the client is chosen, as Change does as they are let go: the keyboard goes to what takes
  // its place.
  useEffect(() => {
    if (stays.current) {
      stays.current = false;
      return;
    }
    focusIfLost(
      props.chosen === null
        ? document.querySelector<HTMLElement>(`#${BOX_ID} input`)
        : document.getElementById(CHANGE_ID),
    );
  }, [props.chosen]);
  if (props.chosen !== null)
    return (
      <Chosen
        client={props.chosen}
        busy={props.busy}
        failure={props.failure}
        onChange={() => {
          props.onChoose(null);
        }}
      />
    );
  return (
    <div id={BOX_ID} className={form.wide}>
      <Field label={copy.client} error={boxError(copy.errors, props.failure, "client")}>
        {(control) => (
          <TextInput
            {...control}
            type="search"
            maxLength={60}
            placeholder={clients.find.label}
            value={text}
            disabled={props.busy}
            onChange={(event) => {
              setText(event.target.value);
            }}
            onKeyDown={(event) => {
              // Enter adds no task while its client is still being looked for.
              if (event.key === "Enter") event.preventDefault();
            }}
          />
        )}
      </Field>
      <Results text={text} busy={props.busy} narrow={props.inPlace === true} onChoose={props.onChoose} />
    </div>
  );
}
