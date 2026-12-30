// A job's screen in the new look (docs/decisions/0243-job-and-the-door.md): a head with the way back, whose screen it
// is and the line beneath, a body that scrolls, and the bar at the foot holding the screen's actions, with the line
// that says what one still waits on.

import { ICONS } from "@maneman/brand/icons";
import { ActionBar } from "@maneman/ui/ActionBar";
import { IconButton } from "@maneman/ui/IconButton";
import { plainDay } from "@maneman/web-kit/plain-date";
import type { ReactNode } from "react";
import type { Job } from "../api.ts";
import { badgesLower, job as copy } from "../content.ts";
import { sayNow } from "../lang/index.ts";
import { kindName, kindNameLower } from "../lib/kind.ts";
import { useScreen } from "../lib/useScreen.ts";
import { arrival, dayAfter, todayInIndia } from "../lib/when.ts";
import { leaveTo } from "../lib/opened-from.ts";
import { Safety } from "./Safety.tsx";
import { typeLook } from "@maneman/ui/type";
import styles from "./card-frame.module.css";

/** The day, written only when it is not today: "Tomorrow", or "Fri 27 Sep". */
function dayOf(date: string): string | null {
  const today = todayInIndia();
  if (date === today) return null;
  if (date === dayAfter(today)) return copy.tomorrow;
  return sayNow(plainDay(date));
}

/** "Arrive 9:30 am to 10:00 am · service visit · prepaid", the line beneath the name, the day first when not today. */
export function whenOf(job: Job): string {
  const parts = [dayOf(job.date), copy.arrive(arrival(job)), kindNameLower(job), badgesLower[job.badge]];
  return copy.when(parts.filter((part): part is string => part !== null));
}

/** The client's name, or the visit's kind where the API withholds the client until the day before. */
export const nameOf = (job: Job): string => job.client?.name ?? kindName(job);

export function CardFrame({
  title,
  sub,
  back = "/",
  foot = null,
  helper,
  safety,
  children,
}: {
  readonly title: string;
  /** The line under the title; none where the title says enough. */
  readonly sub?: string;
  /** The page the arrow goes to where nothing is beneath this one, or what it does: Today, unless the screen says. */
  readonly back?: string | (() => void);
  /** The bar's actions, none on a screen with nothing to do. */
  readonly foot?: ReactNode;
  /** What an action still waits on, above it. */
  readonly helper?: string | false | null | undefined;
  /** On a visit's screen, the visit: the shield in the header opens Safety (./Safety.tsx). */
  readonly safety?: string;
  readonly children: ReactNode;
}) {
  const heading = useScreen(title);
  return (
    <main className={styles.screen} data-look="light">
      <header className={styles.head}>
        <IconButton
          className={styles.back}
          data-leaves=""
          d={ICONS.back}
          label={copy.back}
          onClick={() => {
            if (typeof back === "string") leaveTo(back);
            else back();
          }}
        />
        <div className={styles.who}>
          <h1 className={typeLook("section", styles.name)} ref={heading} tabIndex={-1}>
            {title}
          </h1>
          {sub !== undefined && <p className={typeLook("secondary", styles.when)}>{sub}</p>}
        </div>
        {safety !== undefined && <Safety jobId={safety} className={styles.safety} />}
      </header>
      <div className={styles.body} data-page-end="">
        {children}
      </div>
      {foot !== null && <ActionBar helper={helper}>{foot}</ActionBar>}
    </main>
  );
}
