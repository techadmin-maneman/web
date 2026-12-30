// Me's two figures sections (docs/prompts/tech-redesign.md, "Me"): the technician's quality over the last 30 days, the
// hairline redo rate and visits on time, and their clients' rating once enough have rated them
// (src/routes/tech/quality.ts); and this month's incentives, a line a kind of
// visit, its count and the rate a visit, with the total (src/routes/tech/month.ts). Incentives a visit, not pay. Each
// says when it is loading, and when it would not load, with Try again.

import { Card } from "@maneman/ui/Card";
import { ErrorRef } from "@maneman/ui/ErrorRef";
import { SectionHead } from "@maneman/ui/SectionHead";
import { Button } from "@maneman/ui/Button";
import { type Loaded, useLoad } from "@maneman/ui/useLoad";
import { fullMonth } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import { plainDate } from "@maneman/web-kit/plain-date";
import type { ReactNode } from "react";
import { api } from "../api.ts";
import { me, month as monthCopy, reference } from "../content.ts";
import { todayInIndia } from "../lib/when.ts";
import { typeLook } from "@maneman/ui/type";
import frame from "../frame/frame.module.css";
import styles from "./me.module.css";

function Line({ term, value }: { readonly term: ReactNode; readonly value: string }) {
  return (
    <div className={typeLook("secondary", styles.line)}>
      <dt>{term}</dt>
      <dd>{value}</dd>
    </div>
  );
}

/** A section's loading line, or its failure with Try again and the reference to quote to ops; nothing once loaded. */
function Waiting(props: { readonly loaded: Loaded<unknown>; readonly failed: string; readonly onRetry: () => void }) {
  if (props.loaded.state === "loading") return <p className={typeLook("secondary", frame.quiet)}>{me.loading}</p>;
  if (props.loaded.state !== "failed") return null;
  return (
    <div className={typeLook("secondary", styles.failed)} role="alert">
      <span>{props.failed}</span>
      {props.loaded.requestId !== null && <ErrorRef requestId={props.loaded.requestId} words={reference} />}
      <Button variant="secondary" size="small" onClick={props.onRetry}>
        {me.retry}
      </Button>
    </div>
  );
}

export function Quality() {
  const [loaded, retry] = useLoad(api.quality);
  const copy = me.quality;
  return (
    <Card as="section" labelledBy="me-quality">
      <SectionHead stands="plain" id="me-quality" title={copy.title} end={copy.days} />
      <Waiting loaded={loaded} failed={copy.failed} onRetry={retry} />
      {loaded.state === "loaded" && (
        <dl className={styles.lines}>
          {/* The clients' rating first, as the prototype orders them. */}
          <Line
            term={copy.rating(loaded.value.rating_days)}
            value={loaded.value.rating === null ? copy.none : copy.rated(loaded.value.rating)}
          />
          <Line
            term={copy.redo}
            value={loaded.value.fits === 0 ? copy.none : copy.redone(loaded.value.redone, loaded.value.fits)}
          />
          <Line
            term={copy.onTime}
            value={loaded.value.visits === 0 ? copy.none : copy.onTimeShare(loaded.value.on_time, loaded.value.visits)}
          />
        </dl>
      )}
    </Card>
  );
}

export function Incentives() {
  const [loaded, retry] = useLoad(api.month);
  const copy = me.incentives;
  const today = todayInIndia();
  const month = fullMonth(today.slice(0, 7)).split(" ")[0] ?? "";
  const lines = loaded.state === "loaded" ? loaded.value.lines : [];
  const total = lines.reduce((sum, line) => sum + (line.amount ?? 0), 0);
  return (
    <Card as="section" labelledBy="me-incentives">
      <SectionHead stands="plain" id="me-incentives" title={copy.title(month)} end={copy.upTo(plainDate(today))} />
      <Waiting loaded={loaded} failed={copy.failed} onRetry={retry} />
      {loaded.state === "loaded" && lines.length === 0 && (
        <p className={typeLook("secondary", frame.quiet)}>{copy.none}</p>
      )}
      {lines.length > 0 && (
        <>
          <p className={typeLook("figure", styles.total)}>{rupees(total)}</p>
          <dl className={styles.lines}>
            {lines.map((line) => (
              <Line
                key={`${line.kind}/${line.city ?? ""}/${String(line.rate)}`}
                term={
                  <>
                    {copy.line(monthCopy.kinds[line.kind], line.visits, null)}
                    {line.rate !== null && (
                      <>
                        {" · "}
                        <span className={styles.figure}>{rupees(line.rate)}</span>
                      </>
                    )}
                  </>
                }
                value={line.amount === null ? copy.noRate : rupees(line.amount)}
              />
            ))}
          </dl>
        </>
      )}
    </Card>
  );
}
