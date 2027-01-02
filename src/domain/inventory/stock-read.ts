// What is worked out from the stock and written down, as the supply plan's lines are (docs/decisions/0180-supply-plan.md),
// written only on the stock it was worked out from. Stock that leaves a place or reaches one adds a movement, so the
// newest one's row tells whether any has. A transfer received with none of it come adds none: what is worked out beside
// it still counts it as on its way, so proposes too little, until it is next worked out.

/** The newest movement's row, in SQL: read it in the batch that reads the stock, and test it in the one that writes. */
export const NEWEST_MOVEMENT = "(SELECT COALESCE(MAX(rowid), 0) FROM stock_movements)";

const TRIES = 5;

/**
 * Writes what `workOut` makes of the stock, each write holding only while NEWEST_MOVEMENT is the one it read. Where
 * stock has moved since, nothing is written and it is worked out again; stock that never stands still is an error.
 */
export async function writeOnStockRead<Made>(
  db: D1Database,
  workOut: () => Promise<{ readonly newest: number; readonly writes: D1PreparedStatement[]; readonly made: Made }>,
): Promise<Made> {
  for (let tries = 0; tries < TRIES; tries += 1) {
    const { newest, writes, made } = await workOut();
    const answers = await db.batch<{ newest: number }>([...writes, db.prepare(`SELECT ${NEWEST_MOVEMENT} AS newest`)]);
    if (answers.at(-1)?.results[0]?.newest === newest) return made;
  }
  throw new Error("stock kept moving while it was read, so nothing was written");
}
