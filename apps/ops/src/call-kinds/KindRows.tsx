// The rest of what a kind of call holds, a table each: what it finds out, how its calls are scored, what it is told of
// the person, and its set up, folded to a line. A row's name opens what changes it (./KindEdits.tsx).

import { workedWhen } from "@rules/policy/call-kinds.ts";
import { VERBS } from "@maneman/brand/action-icons";
import { typeLook } from "@maneman/ui/type";
import { Badge } from "@maneman/ui/Badge";
import { Button } from "@maneman/ui/Button";
import { Disclosure } from "@maneman/ui/Disclosure";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { Table, TableScroll } from "@maneman/ui/Table";
import { TextButton } from "@maneman/ui/TextLink";
import { callKinds as copy } from "../content/call-kinds.ts";
import { saysType } from "./changed-lines.ts";
import type { Editing } from "./KindEdits.tsx";
import { filesOf } from "./kind-files.ts";
import type { KindFile, Shape } from "./kinds-api.ts";
import styles from "./kind-screen.module.css";
import { STATE_TONES } from "../lib/state-tones.ts";

/** Opens what changes a part of the kind; null where the reader may not. */
type OnEdit = ((what: Editing) => void) | null;

interface Row {
  readonly key: string;
  readonly name: string;
  readonly value: string;
  readonly edit: Editing;
  /** Whether the draft added it. */
  readonly isNew?: boolean;
}
interface RowsProps {
  readonly id: string;
  readonly heads: readonly string[];
  readonly rows: readonly Row[];
  readonly onEdit: OnEdit;
}

function Rows({ id, heads, rows, onEdit }: RowsProps) {
  return (
    <TableScroll labelledBy={id}>
      <Table>
        <thead>
          <tr>
            {heads.map((head) => (
              <th key={head} scope="col">
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, name, value, edit, isNew = false }) => (
            <tr key={key}>
              <th scope="row">
                {onEdit === null ? (
                  name
                ) : (
                  <TextButton
                    compact
                    onClick={() => {
                      onEdit(edit);
                    }}
                  >
                    {name}
                  </TextButton>
                )}
                {isNew && (
                  <>
                    {" "}
                    <Badge tone={STATE_TONES.kind.new}>{copy.new}</Badge>
                  </>
                )}
              </th>
              <td>{value}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}

function Add({ label, edit, onEdit }: { label: string; edit: Editing; onEdit: OnEdit }) {
  if (onEdit === null) return null;
  return (
    <Button
      variant="secondary"
      size="small"
      icon={VERBS.add}
      onClick={() => {
        onEdit(edit);
      }}
    >
      {label}
    </Button>
  );
}

function setUpOf({ voice, model, books, worked, finds, team }: Shape): Row[] {
  const { setUpRows: names, notChosen } = copy;
  const edit = { what: "set_up" } as const;
  return [
    { key: "voice", name: names.voice, value: voice === null ? notChosen : copy.voices[voice], edit },
    { key: "model", name: names.model, value: model === null ? notChosen : copy.models[model], edit },
    { key: "books", name: names.books, value: copy.books[books], edit },
    { key: "worked", name: copy.parts.worked, value: workedWhen({ worked, finds }) ?? notChosen, edit },
    { key: "team", name: names.team, value: copy.teams[team], edit },
  ];
}

/** "Asha, Model 1, books a demo", or that no voice is chosen, which nothing goes ahead without. */
function saysSetUp({ voice, model, books }: Shape): string {
  if (voice === null) return copy.noVoice;
  const act = books === "none" ? null : copy.books[books].toLowerCase();
  return [copy.voices[voice], model === null ? null : copy.models[model], act]
    .filter((each) => each !== null)
    .join(", ");
}

interface PartProps {
  readonly shape: Shape;
  readonly onEdit: OnEdit;
}

/** What a call finds out, and how it is scored; `added` has the keys of those the draft shown has new. */
export function KindFinds({ shape, added, onEdit }: PartProps & { readonly added: ReadonlySet<string> }) {
  const { finds, scorecard, never, low_below: low } = shape;
  return (
    <>
      <Panel
        titleId="finds"
        title={copy.finds.title}
        actions={<Add label={copy.addAnswer} edit={{ what: "find", key: null }} onEdit={onEdit} />}
      >
        {finds.length === 0 ? (
          <EmptyState look="line" line={copy.finds.none} />
        ) : (
          <Rows
            id="finds"
            heads={copy.finds.columns}
            onEdit={onEdit}
            rows={finds.map((find) => ({
              key: find.key,
              name: find.name,
              value: saysType(find),
              edit: { what: "find", key: find.key },
              isNew: added.has(`finds ${find.key}`),
            }))}
          />
        )}
      </Panel>
      <Panel
        titleId="scorecard"
        title={copy.scorecard.title}
        actions={<Add label={copy.addLine} edit={{ what: "line", key: null }} onEdit={onEdit} />}
      >
        <Rows
          id="scorecard"
          heads={copy.scorecard.columns}
          onEdit={onEdit}
          rows={[
            ...scorecard.map((line): Row => ({
              key: `line-${line.key}`,
              name: line.question,
              value: line.yes_when,
              edit: { what: "line", key: line.key },
              isNew: added.has(`scorecard ${line.key}`),
            })),
            { key: "never", name: copy.scorecard.never, value: never.join(", "), edit: { what: "never" } },
            { key: "low", name: copy.scorecard.low, value: copy.lowBelow(low), edit: { what: "low_below" } },
          ]}
        />
      </Panel>
    </>
  );
}

/** What a call is told of the person and answers from, and its set up. */
export function KindKnows({ shape, files, onEdit }: PartProps & { readonly files: readonly KindFile[] }) {
  const told = shape.told.length === 0 ? copy.told.none : shape.told.map((detail) => copy.details[detail]).join(", ");
  const uses = filesOf(shape, files)
    .map(({ name, retired }) => (retired ? copy.library.retired(name) : name))
    .join(", ");
  return (
    <>
      <Panel titleId="told" title={copy.told.title}>
        <Rows
          id="told"
          heads={copy.told.columns}
          onEdit={onEdit}
          rows={[
            { key: "person", name: copy.told.person, value: told, edit: { what: "told" } },
            { key: "library", name: copy.library.title, value: uses, edit: { what: "library" } },
          ]}
        />
      </Panel>
      <Panel titleId="set-up" title={copy.setUp.title} titleHidden>
        <Disclosure
          className={styles.fold}
          summary={
            <>
              <strong>{copy.setUp.title}</strong> <span className={typeLook("secondary")}>{saysSetUp(shape)}</span>
            </>
          }
        >
          <Rows id="set-up" heads={copy.setUp.columns} onEdit={onEdit} rows={setUpOf(shape)} />
        </Disclosure>
      </Panel>
    </>
  );
}
