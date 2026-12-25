// A file added to the call library, in the right drawer: chosen, its text read here and shown, then named and given its
// role (docs/decisions/0454-the-call-library.md). It asks before any of that is lost.

import { typeLook } from "@maneman/ui/type";
import { AddForm } from "@maneman/ui/AddForm";
import { Field, Select, TextInput } from "@maneman/ui/Field";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { PanelLoading } from "@maneman/ui/States";
import form from "@maneman/ui/forms.module.css";
import type { Failure } from "@maneman/web-kit/refusal";
import { LIBRARY_ROLES, NAME_AT_MOST } from "@rules/policy/library.ts";
import { useState } from "react";
import { library as copy } from "../content/library.ts";
import { heardOfAdd } from "../lib/may-be-in.ts";
import { useTyped, useUnsaved } from "../lib/Unsaved.tsx";
import { nameFrom, useChosenFile, type ChosenFile } from "./chosen-file.ts";
import { fileError, FileField, type Others } from "./FileField.tsx";
import { FileText } from "./FileText.tsx";
import { libraryApi, type LibraryList, type Role } from "./library-api.ts";
import styles from "./library.module.css";

/** The roles a person may give a file: Prices only where they may see one. */
export const rolesFor = (seesPrices: boolean): readonly Role[] =>
  LIBRARY_ROLES.filter((role) => role !== "prices" || seesPrices);

/** Which box a refusal is of: the name's, the file's for words the library has already, else the form's as a whole. */
function refusedBox({ code, fields = [] }: Failure): Failure {
  if (code !== "invalid_request" || fields.some((field) => field.startsWith("name."))) return { code, fields };
  return fields.includes("text.twice") ? { code, fields: ["file"] } : { code: "unknown", fields };
}

interface Given {
  /** Null until they type one: the file's own name is offered. */
  readonly typed: string | null;
  readonly role: Role;
}

const nameOf = ({ typed }: Given, { chosen }: ChosenFile): string =>
  typed ?? (chosen.state === "read" ? nameFrom(chosen.name) : "");

function Boxes(props: {
  readonly file: ChosenFile;
  readonly others: Others;
  readonly seesPrices: boolean;
  readonly given: Given;
  readonly give: (given: Given) => void;
}) {
  const { file, given, give } = props;
  const { typed, role } = given;
  const isRead = file.chosen.state === "read";
  useTyped("name", typed ?? "");
  useTyped("choices", JSON.stringify([isRead, role]));
  return (
    <div className={form.fields}>
      <FileField file={file} others={props.others} />
      {isRead && (
        <>
          <Field label={copy.name} className={form.field} box="name">
            {(control) => (
              <TextInput
                {...control}
                maxLength={NAME_AT_MOST}
                value={nameOf(given, file)}
                onChange={(event) => {
                  give({ ...given, typed: event.target.value });
                }}
              />
            )}
          </Field>
          <Field label={copy.role} className={form.field}>
            {(control) => (
              <Select
                {...control}
                value={role}
                onChange={(event) => {
                  give({ ...given, role: LIBRARY_ROLES.find((each) => each === event.target.value) ?? role });
                }}
              >
                {rolesFor(props.seesPrices).map((each) => (
                  <option key={each} value={each}>
                    {copy.roles[each]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </>
      )}
    </div>
  );
}

export function AddFile(props: {
  readonly list: LibraryList;
  readonly onAdded: () => void;
  readonly onClose: () => void;
  readonly onOpen: (id: string) => void;
}) {
  const { list, onOpen } = props;
  const file = useChosenFile();
  const { chosen } = file;
  const [given, give] = useState<Given>({ typed: null, role: "knowledge" });
  const { leave, close, within, question } = useUnsaved(props.onClose);
  const others = {
    items: list.items,
    onOpen: (id: string) => {
      leave(() => {
        onOpen(id);
      });
    },
  };
  const read = chosen.state === "read" ? chosen : null;
  const name = nameOf(given, file).trim();
  const unnamed = name === "" ? "name" : null;
  return (
    <FormDrawer title={copy.add} onClose={close}>
      <AddForm
        title={copy.add}
        words={{ add: copy.add }}
        errors={{ ...copy.addErrors, file: fileError(chosen) }}
        boxes={["file", "name"]}
        missing={read === null ? "file" : unnamed}
        send={async () => {
          // Nothing is sent until its text is read: `missing` holds the form.
          if (read === null) return { ok: false, code: "invalid_request", fields: ["file"] };
          const answer = heardOfAdd(
            await file.send(read, (filed) => libraryApi.add({ ...filed, name, role: given.role })),
          );
          return answer.ok ? answer : { ...answer, ...refusedBox(answer) };
        }}
        onAdded={props.onAdded}
        onCancel={close}
      >
        {within(<Boxes file={file} others={others} seesPrices={list.sees_prices} given={given} give={give} />)}
        {chosen.state === "reading" && <PanelLoading />}
        {read !== null && (
          <section className={form.group}>
            <h3 className={typeLook("card", form.ruleTitle)}>{copy.text}</h3>
            <div className={styles.version}>
              <FileText key={read.key} text={read.text} />
            </div>
          </section>
        )}
      </AddForm>
      {question}
    </FormDrawer>
  );
}
