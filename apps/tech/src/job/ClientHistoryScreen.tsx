// The client's history (docs/prompts/tech-redesign.md, "Client history"; docs/decisions/0242-client-record.md), as the
// prototype draws it: the client's name with their visits counted beneath, their alerts in the error's red under a
// head of their own, then every visit closed before this job, newest first, each its kind with its date at the end, who
// did it and how it closed, the note left for the next, its after photographs as labelled tiles, what was used and the
// piece fitted. The photographs are the API's to give, never kept on the phone.

import { SectionHead } from "@maneman/ui/SectionHead";
import { useAsync, valueOr } from "@maneman/ui/useAsync";
import { amountOf, isMeasure } from "@maneman/web-kit/figures";
import { useLoad } from "@maneman/ui/useLoad";
import { plainDate } from "@maneman/web-kit/plain-date";
import { useCallback } from "react";
import { api } from "../api.ts";
import type { components } from "../api-schema.ts";
import { clientRecord as copy, job as jobCopy } from "../content.ts";
import { CardFrame } from "../frame/CardFrame.tsx";
import { Failed, Loading } from "../frame/States.tsx";
import { sayKnown, sayNow, useLanguage } from "../lang/index.ts";
import { countOf, midSentence, namesItsUnit } from "../lib/amounts.ts";
import { kindName } from "../lib/kind.ts";
import { useRefused } from "../lib/useDay.ts";
import { leaveFor } from "../route.ts";
import { keptJob } from "../store/jobs.ts";
import { visitsOf } from "./ClientRecord.tsx";
import { PhotoTiles } from "./PhotoTiles.tsx";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./client-history.module.css";

type Visit = components["schemas"]["TechnicianHistoryVisit"];

/** How a visit closed, in a word. */
const resultOf = (result: string | null): string =>
  result === "done" || result === "partial" || result === "no_show" ? copy.results[result] : copy.results.other;

/**
 * What a visit used, as the prototype writes it: "5 tape strips", "10 ml solvent". In Hindi ops' name follows its
 * amount, in Hindi where a catalog holds it; a thing used before the stock had codes has its count after its name.
 */
function usedOf({ name, quantity, unit }: Visit["consumables"][number], english: boolean): string {
  if (unit === null) return `${sayKnown(name)} × ${String(quantity)}`;
  const measured = isMeasure(unit);
  if (english) return measured ? `${amountOf(quantity, unit)} ${midSentence(name)}` : countOf(quantity, unit, name);
  const amount = measured || !namesItsUnit(name, unit) ? sayNow(amountOf(quantity, unit)) : String(quantity);
  return `${amount} ${sayKnown(name)}`;
}

function VisitEntry({ visit }: { visit: Visit }) {
  const english = useLanguage() === "en";
  const used = visit.consumables.map((each) => usedOf(each, english)).join(" · ");
  return (
    <li className={styles.visit}>
      <div className={styles.visitTop}>
        <h3 className={typeLook("body", classes(strong, styles.kind))}>
          {kindName({ type: visit.type, one_visit: false })}
        </h3>
        <span className={typeLook("secondary", styles.date)}>{sayNow(plainDate(visit.date))}</span>
      </div>
      <p className={typeLook("secondary", styles.meta)}>
        {copy.byAndResult(visit.yours ? copy.you : visit.technician, resultOf(visit.result))}
      </p>
      {visit.note !== null && <p className={typeLook("secondary", styles.note)}>{visit.note}</p>}
      {visit.photos.length > 0 && <PhotoTiles photos={visit.photos} alt={copy.photo} />}
      {used !== "" && <p className={typeLook("secondary", styles.detail)}>{used}</p>}
      {visit.piece !== null && <p className={typeLook("secondary", styles.detail)}>{copy.piece(visit.piece)}</p>}
    </li>
  );
}

export function ClientHistoryScreen({ id }: { id: string }) {
  const read = useCallback(() => api.clientHistory(id), [id]);
  const [loaded, retry] = useLoad(read);
  const isGone = useRefused().has(id);
  const isDrawn = loaded.state === "loaded" && !isGone;
  // Whose history, and how many visits since when, from the job's card the phone keeps: said over the history alone.
  const readCard = useCallback(async () => (await keptJob(id)) ?? null, [id]);
  const kept = valueOr(useAsync(readCard)[0], null);
  const card = isDrawn ? kept : null;
  const sub = card === null ? null : visitsOf(card);
  return (
    <CardFrame title={card?.client?.name ?? copy.title} {...(sub === null ? {} : { sub })} back={`/jobs/${id}`}>
      <div className={styles.page}>
        {isGone && (
          <Failed
            message={jobCopy.gone}
            retry={jobCopy.backToToday}
            onRetry={() => {
              leaveFor("/");
            }}
          />
        )}
        {!isGone && loaded.state === "loading" && <Loading />}
        {!isGone && loaded.state === "failed" && (
          <Failed message={copy.failed} retry={copy.retry} onRetry={retry} requestId={loaded.requestId} />
        )}
        {isDrawn && (
          <>
            {loaded.value.alerts.length > 0 && (
              <section className={styles.section} aria-labelledby="history-alerts">
                <SectionHead id="history-alerts" title={copy.clientAlerts} />
                {loaded.value.alerts.map((alert) => (
                  <p key={alert.id} className={typeLook("secondary", styles.alert)}>
                    {alert.body}
                  </p>
                ))}
              </section>
            )}
            <section className={styles.section} aria-labelledby="history-visits">
              <SectionHead id="history-visits" title={copy.visits} />
              {loaded.value.visits.length === 0 ? (
                <p className={typeLook("secondary", styles.none)}>{copy.none}</p>
              ) : (
                <ul className={styles.visits}>
                  {loaded.value.visits.map((visit) => (
                    <VisitEntry key={visit.id} visit={visit} />
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </CardFrame>
  );
}
