// The supply plan's lines already decided, folded beneath those that wait: what became of each, the order one drafted
// or why it was rejected. A row opens its line, with what it rested on.

import { skusOf } from "@maneman/web-kit/figures";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { Panel } from "@maneman/ui/Panel";
import { classes } from "@maneman/ui/classes";
import { ViewRows } from "@maneman/ui/ListRow";
import { columnWidth, FIGURE, RowHead, RowOpener, Table } from "@maneman/ui/Table";
import { WholeWords } from "@maneman/ui/WholeWords";
import { supplyPlan } from "../content/supply-plan.ts";
import { useIsPhone } from "../lib/media.ts";
import { whereOf, type Line } from "./plan-line.ts";

const copy = supplyPlan.decided;

/** What became of a line: approved, with the order it drafted, or rejected, with why. */
export function outcomeOf(line: Line): string {
  if (line.state === "rejected") return dotted(supplyPlan.states.rejected, line.reject_reason);
  return line.po_number === null ? supplyPlan.states.approved : supplyPlan.draftedAs(supplyPlan.order(line.po_number));
}

export const decidedCount = (line: Line) => skusOf(line.quantity ?? line.proposed, line);

export function Decided({ lines, onOpen }: { readonly lines: readonly Line[]; readonly onOpen: (line: Line) => void }) {
  const phone = useIsPhone();
  if (lines.length === 0) return null;
  return (
    <Panel folded titleId="plan-decided" title={copy.title} count={lines.length}>
      {phone ? (
        <ViewRows
          rows={lines}
          label={copy.title}
          row={(line) => ({
            key: line.id,
            title: keptWhole(line.name),
            meta: <WholeWords text={keptWhole(dotted(whereOf(line), outcomeOf(line)))} />,
            end: decidedCount(line),
            endTone: "plain",
            label: copy.open(line.name),
            onClick: () => {
              onOpen(line);
            },
          })}
        />
      ) : (
        <Table>
          <thead>
            <tr>
              <th scope="col">{copy.item}</th>
              <th scope="col" className={columnWidth("amount")}>
                {copy.where}
              </th>
              <th scope="col" className={classes(FIGURE, columnWidth("count"))}>
                {copy.quantity}
              </th>
              <th scope="col">{copy.status}</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.id}>
                <RowHead>
                  <RowOpener
                    aria-label={copy.open(line.name)}
                    onOpen={() => {
                      onOpen(line);
                    }}
                  >
                    {keptWhole(line.name)}
                  </RowOpener>
                </RowHead>
                <td>{whereOf(line)}</td>
                <td className={FIGURE}>{decidedCount(line)}</td>
                <td>
                  <WholeWords text={outcomeOf(line)} />
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Panel>
  );
}
