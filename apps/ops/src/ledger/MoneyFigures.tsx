// Money's four figures above the ledger (./LedgerScreen.tsx), for the header's city: what was collected today, the
// payment links not yet paid and the UPI payments to record, from the Tasks board the navigation reads, and the
// refunds still on their way back.

import { StatTile, StatTiles } from "@maneman/ui/StatTile";
import { useLoad } from "@maneman/ui/useLoad";
import { roundRupees } from "@maneman/web-kit/money";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { useCallback } from "react";
import type { TaskGroup, Tasks } from "../api.ts";
import { tasks } from "../content.ts";
import { noShows } from "../content/no-shows.ts";
import { today } from "../content/today.ts";
import { useAccess } from "../lib/access.ts";
import { useCity } from "../lib/city.ts";
import { useTaskBoard } from "../lib/waiting.ts";
import { kindPath } from "../lib/task-links.ts";
import { ledgerApi } from "./ledger-api.ts";
import styles from "./ledger.module.css";

const words = noShows.money.figures;

/** How many of a group wait on the board; none while it is unread. */
const countOf = (board: Tasks | null, group: TaskGroup["group"]): number | null =>
  board === null ? null : (board.groups.find((each) => each.group === group)?.count ?? 0);

export function MoneyFigures() {
  const { city } = useCity();
  const read = useCallback(() => ledgerApi.day(todayInIndia(apiNow()), city), [city]);
  const [loaded] = useLoad(read);
  const board = useTaskBoard(useAccess().mayCall("GET /api/tasks"));
  const owed = countOf(board, "payment_owed");
  const upi = countOf(board, "upi_due");
  if (loaded.state !== "loaded") return null;
  return (
    <StatTiles className={styles.figures}>
      {/* Each with a line beneath, if an empty one, so the figures stand level with the UPI's. */}
      <StatTile
        label={words.collected(true)}
        value={roundRupees(loaded.value.collected)}
        note=""
        className={styles.amount}
      />
      {owed !== null && (
        <StatTile
          label={tasks.groups.payment_owed}
          value={owed}
          tone={owed > 0 ? "attention" : "plain"}
          note=""
          to={kindPath("payment_owed")}
        />
      )}
      {/* Recorded from its task, which the figure opens on. */}
      {upi !== null && (
        <StatTile
          label={today.tiles.upi}
          value={upi}
          tone={upi > 0 ? "attention" : "plain"}
          note={words.upiNote}
          to={kindPath("upi_due")}
        />
      )}
      <StatTile
        label={words.processing}
        value={roundRupees(loaded.value.refunds_processing)}
        note=""
        className={styles.amount}
      />
    </StatTiles>
  );
}
