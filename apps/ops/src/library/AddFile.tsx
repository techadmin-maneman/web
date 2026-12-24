// A file added to the call library, in the right drawer: chosen, its text read here and shown, then named and given its
// role (docs/decisions/0454-the-call-library.md).

import { AddForm } from "@maneman/ui/AddForm";
import { Field, Select, TextInput } from "@maneman/ui/Field";
import { PanelLoading } from "@maneman/ui/States";
import form from "@maneman/ui/forms.module.css";
import type { Failure } from "@maneman/web-kit/refusal";
import { LIBRARY_ROLES, NAME_AT_MOST } from "@rules/policy/library.ts";
import { useState } from "react";
import { library as copy } from "../content/library.ts";
import { nameFrom, useChosenFile, type Chosen } from "./chosen-file.ts";
import { FileField, refusalWords } from "./FileField.tsx";
import { FileText } from "./FileText.tsx";
import { libraryApi, type LibraryList, type Role } from "./library-api.ts";
import styles from "./library.module.css";

/** The roles a person may give a file: Prices only where they may see one. */
export const rolesFor = (seesPrices: boolean): readonly Role[] =>
  LIBRARY_ROLES.filter((role) => role !== "prices" || seesPrices);

/** What the file's box waits for, before it can be added. */
function fileError(chosen: Chosen): string {
  if (chosen.state === "refused") return refusalWords(chosen.refusal);
  return chosen.state === "reading" ? copy.reading : copy.choose;
}

/** Which box a refusal is of: the name's, the file's for words the library has already, else the form's as a whole. */
function refusedBox({ code, fields = [] }: Failure): Failure {
  if (code !== "invalid_request" || fields.some((field) => field.startsWith("name."))) return { code, fields };
  return fields.includes("text.twice") ? { code, fields: ["file"] } : { code: "unknown", fields };
}

export function AddFile(props: {
  readonly list: LibraryList;
  readonly onAdded: () => void;
  readonly onCancel: () => void;
  readonly onOpen: (id: string) => void;
}) {
  const { list, onOpen } = props;
  const file = useChosenFile();
  const { chosen } = file;
  /** Null until they type one: the file's own name is offered. */
  const [typed, setTyped] = useState<string | null>(null);
  const [role, setRole] = useState<Role>("knowledge");
  const read = chosen.state === "read" ? chosen : null;
  const name = typed ?? (read === null ? "" : nameFrom(read.name));
  const unnamed = name.trim() === "" ? "name" : null;
  return (
    <AddForm
      title={copy.add}
      words={{ add: copy.add }}
      errors={{ ...copy.addErrors, file: fileError(chosen) }}
      boxes={["file", "name"]}
      missing={read === null ? "file" : unnamed}
      send={async () => {
        // Nothing is sent until its text is read: `missing` holds the form.
        if (read === null) return { ok: false, code: "invalid_request", fields: ["file"] };
        const answer = await file.send(read, (filed) => libraryApi.add({ ...filed, name: name.trim(), role }));
        return answer.ok ? answer : { ...answer, ...refusedBox(answer) };
      }}
      onAdded={props.onAdded}
      onCancel={props.onCancel}
    >
      <div className={form.fields}>
        <FileField file={file} others={{ items: list.items, onOpen }} />
        {read !== null && (
          <>
            <Field label={copy.name} className={form.field} box="name">
              {(control) => (
                <TextInput
                  {...control}
                  maxLength={NAME_AT_MOST}
                  value={name}
                  onChange={(event) => {
                    setTyped(event.target.value);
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
                    setRole(LIBRARY_ROLES.find((each) => each === event.target.value) ?? role);
                  }}
                >
                  {rolesFor(list.sees_prices).map((each) => (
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
      {chosen.state === "reading" && <PanelLoading />}
      {read !== null && (
        <section className={form.group}>
          <h3 className={form.ruleTitle}>{copy.text}</h3>
          <div className={styles.version}>
            <FileText key={read.key} text={read.text} />
          </div>
        </section>
      )}
    </AddForm>
  );
}
