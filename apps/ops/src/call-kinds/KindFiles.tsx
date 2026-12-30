// The library files a kind of call uses: which they are, the drawer that picks them, and what keeps a kind back for one.

import { classes } from "@maneman/ui/classes";
import { Checkbox, ChoiceGroup } from "@maneman/ui/Field";
import form from "@maneman/ui/forms.module.css";
import { LIBRARY_ROLES } from "@rules/policy/library.ts";
import { useState } from "react";
import { callKinds as copy } from "../content/call-kinds.ts";
import { library } from "../content/library.ts";
import { LinkedNames } from "../lib/LinkedNames.tsx";
import { libraryItemPath } from "../lib/library-item.ts";
import { newestShape } from "./came-first.ts";
import { EditDrawer, type EditProps } from "./EditKind.tsx";
import { isAlwaysUsed } from "./kind-files.ts";

const wide = classes(form.field, form.wide);

export function FileLinks({ files }: { files: readonly { readonly id: string; readonly name: string }[] }) {
  return <LinkedNames items={files} to={libraryItemPath} />;
}

export function EditLibrary(props: EditProps) {
  const { files } = props.kind;
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(newestShape(props.kind).library));
  // One retired since a version used it is here only to be taken out.
  const [first] = useState(chosen);
  const offered = files
    .filter(({ id, retired }) => !retired || first.has(id))
    .sort((one, other) => Number(other.own) - Number(one.own));
  return (
    <EditDrawer
      {...props}
      title={copy.library.title}
      parts={["library"]}
      boxes={[]}
      change={{ given: () => ({ library: [...chosen].sort() }) }}
    >
      <div className={form.fields}>
        {LIBRARY_ROLES.map((role) => {
          const listed = offered.filter((file) => file.role === role);
          if (listed.length === 0) return null;
          return (
            <ChoiceGroup key={role} legend={library.roles[role]} className={wide}>
              {listed.map((file) => {
                const { id, name, retired } = file;
                // One picked before it was for every kind can be let go, as it can't be retired until then.
                const isFixed = isAlwaysUsed(file) && !first.has(id);
                return (
                  <Checkbox
                    key={id}
                    label={retired ? copy.library.retired(name) : name}
                    checked={isFixed || chosen.has(id)}
                    disabled={isFixed}
                    onChange={({ target }) => {
                      setChosen(new Set(target.checked ? [...chosen, id] : [...chosen].filter((each) => each !== id)));
                    }}
                  />
                );
              })}
            </ChoiceGroup>
          );
        })}
      </div>
    </EditDrawer>
  );
}
