// A tool's status on its record, changed in place between in repair, with what is wrong, and back.

import { EditableRow, HANDED_ON } from "@maneman/ui/EditableRow";
import { Field, Select, TextInput } from "@maneman/ui/Field";
import { EDITING } from "@maneman/ui/words";
import { tools as copy } from "../content/tools.ts";
import { statusWords } from "./ToolStatus.tsx";
import type { Tool } from "./tools-api.ts";
import styles from "./tools.module.css";

/** A status as chosen, and what is wrong with a tool put in repair. */
interface Chosen {
  readonly status: Tool["status"];
  readonly wrong: string;
}

export function StatusRow(props: {
  readonly tool: Tool;
  readonly mayChange: boolean;
  readonly save: (change: { in_repair: boolean; note?: string }) => Promise<string | null>;
}) {
  const { tool, save } = props;
  const working = tool.place?.kind === "kit" ? "in_use" : "spare";
  const keep = ({ status, wrong }: Chosen) => {
    if (status === tool.status) return Promise.resolve(HANDED_ON);
    if (status !== "in_repair") return save({ in_repair: false });
    const note = wrong.trim();
    return note === "" ? Promise.resolve(copy.errors.wrong) : save({ in_repair: true, note });
  };
  return (
    <EditableRow<Chosen>
      label={copy.columns.status}
      words={EDITING}
      mayChange={props.mayChange}
      value={statusWords(tool.status)}
      start={() => ({ status: tool.status, wrong: "" })}
      save={keep}
      // Each change starts or ends a repair, and stays in its history.
      undo={false}
    >
      {({ id, ...refused }, chosen, choose) => {
        const asksWrong = chosen.status === "in_repair" && tool.status !== "in_repair";
        return (
          <span className={styles.status}>
            <Select
              id={id}
              {...(asksWrong ? {} : refused)}
              width="choice"
              value={chosen.status}
              onChange={(event) => {
                choose({ ...chosen, status: event.target.value === "in_repair" ? "in_repair" : working });
              }}
            >
              {([working, "in_repair"] as const).map((status) => (
                <option key={status} value={status}>
                  {statusWords(status)}
                </option>
              ))}
            </Select>
            {asksWrong && (
              <Field label={copy.repair}>
                {(box) => (
                  <TextInput
                    {...box}
                    {...refused}
                    maxLength={200}
                    value={chosen.wrong}
                    onChange={(event) => {
                      choose({ ...chosen, wrong: event.target.value });
                    }}
                  />
                )}
              </Field>
            )}
          </span>
        );
      }}
    </EditableRow>
  );
}
