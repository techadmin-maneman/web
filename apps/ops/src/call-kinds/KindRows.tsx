// The rest of what a kind of call holds, a table each: what it finds out, how its calls are scored, what it is told of
// the person, and its set up, folded to a line.

import { Disclosure } from "@maneman/ui/Disclosure";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Panel } from "@maneman/ui/Panel";
import { Table, TableScroll } from "@maneman/ui/Table";
import { callKinds as copy } from "../content/call-kinds.ts";
import type { Kind } from "./kinds-api.ts";
import styles from "./kind-screen.module.css";

type Shape = NonNullable<Kind["live"]>["shape"];
type Row = readonly [key: string, name: string, value: string];

function Rows({ id, heads, rows }: { id: string; heads: readonly string[]; rows: readonly Row[] }) {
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
          {rows.map(([key, name, value]) => (
            <tr key={key}>
              <th scope="row">{name}</th>
              <td>{value}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}

function setUpOf({ voice, model, books, team }: Shape): Row[] {
  const { setUpRows: names, notChosen } = copy;
  return [
    ["voice", names.voice, voice === null ? notChosen : copy.voices[voice]],
    ["model", names.model, model === null ? notChosen : copy.models[model]],
    ["books", names.books, copy.books[books]],
    ["team", names.team, copy.teams[team]],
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

/** What a call finds out, and how it is scored. */
export function KindFinds({ shape }: { shape: Shape }) {
  const { finds, scorecard, never, low_below: low } = shape;
  return (
    <>
      <Panel titleId="finds" title={copy.finds.title}>
        {finds.length === 0 ? (
          <EmptyState look="panel" line={copy.finds.none} />
        ) : (
          <Rows
            id="finds"
            heads={copy.finds.columns}
            rows={finds.map((find) => [
              find.key,
              find.name,
              find.type === "one_of" ? find.options.join(", ") : copy.types[find.type],
            ])}
          />
        )}
      </Panel>
      <Panel titleId="scorecard" title={copy.scorecard.title}>
        <Rows
          id="scorecard"
          heads={copy.scorecard.columns}
          rows={[
            ...scorecard.map((line): Row => [`line-${line.key}`, line.question, line.yes_when]),
            ["never", copy.scorecard.never, never.join(", ")],
            ["low", copy.scorecard.low, copy.lowBelow(low)],
          ]}
        />
      </Panel>
    </>
  );
}

/** What a call is told of the person, and its set up. */
export function KindKnows({ shape }: { shape: Shape }) {
  return (
    <>
      <Panel titleId="told" title={copy.told.title}>
        <Rows
          id="told"
          heads={copy.told.columns}
          rows={[["person", copy.told.person, shape.told.map((detail) => copy.details[detail]).join(", ")]]}
        />
      </Panel>
      <Panel titleId="set-up" title={copy.setUp.title} titleHidden>
        <Disclosure
          className={styles.fold}
          summary={
            <>
              <strong>{copy.setUp.title}</strong> {saysSetUp(shape)}
            </>
          }
        >
          <Rows id="set-up" heads={copy.setUp.columns} rows={setUpOf(shape)} />
        </Disclosure>
      </Panel>
    </>
  );
}
