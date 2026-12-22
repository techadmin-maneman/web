// The kit's row that opens in place to the rows it sums up (@maneman/ui/ExpandRows): one folded and one open, in a table
// at a desk and in a list on a phone, as a screen draws it.

import { ExpandedRow, ExpandListRow, ExpandRows, useOpened } from "@maneman/ui/ExpandRows";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { Panel } from "@maneman/ui/Panel";
import { FIGURE, Table } from "@maneman/ui/Table";
import { TextButton } from "@maneman/ui/TextLink";
import { sumOf } from "@maneman/web-kit/figures";
import { kit as words } from "../content/kit.ts";
import { useIsPhone } from "../lib/media.ts";
import styles from "./kit.module.css";

const inAll = (rows: readonly { readonly figure: number }[]): number => sumOf(rows, (row) => row.figure);

export function OpeningKit() {
  const { title, groups } = words.opening;
  const opened = useOpened([groups[1].name]);
  const phone = useIsPhone();
  return (
    <Panel titleId="kit-opening" title={title}>
      {phone ? (
        <ListRows label={title} inPanel>
          {groups.map(({ name, rows }) => (
            <ExpandListRow
              key={name}
              {...opened(name)}
              title={name}
              meta={words.opening.summed(rows.length, inAll(rows))}
              label={name}
            >
              {rows.map((row) => (
                <ListRow
                  key={row.name}
                  title={row.name}
                  meta={words.opening.detail}
                  end={row.figure}
                  onClick={() => undefined}
                />
              ))}
            </ExpandListRow>
          ))}
        </ListRows>
      ) : (
        <Table fixed>
          <thead>
            <tr>
              <th scope="col" className={styles.openingName}>
                {words.column}
              </th>
              <th scope="col" className={styles.openingDetail}>
                {words.opening.detail}
              </th>
              <th scope="col" className={FIGURE}>
                {words.figure}
              </th>
            </tr>
          </thead>
          {groups.map(({ name, rows }) => (
            <ExpandRows
              key={name}
              {...opened(name)}
              name={name}
              cells={
                <>
                  <td>{words.opening.rows(rows.length)}</td>
                  <td className={FIGURE}>{inAll(rows)}</td>
                </>
              }
            >
              {rows.map((row) => (
                <ExpandedRow
                  key={row.name}
                  head={
                    <TextButton compact onClick={() => undefined}>
                      {row.name}
                    </TextButton>
                  }
                  cells={
                    <>
                      <td>{words.opening.detail}</td>
                      <td className={FIGURE}>{row.figure}</td>
                    </>
                  }
                />
              ))}
            </ExpandRows>
          ))}
        </Table>
      )}
    </Panel>
  );
}
