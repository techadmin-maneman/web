// A consultation's Options (src/routes/tech/options.ts, docs/decisions/0247-the-steps-left.md): each product on sale
// that day with what it costs the client, incl. GST, and their try-on looks beneath. On the consultation's outcome each
// product is a choice, and the one the client picks goes with the close of a client going ahead; the job's own Options
// shows them alone. The products are the card's, so a pick is made with no signal; their prices and the looks need it.
// A look is never kept on the phone.

import { Button } from "@maneman/ui/Button";
import { Radio } from "@maneman/ui/Field";
import { SectionHead } from "@maneman/ui/SectionHead";
import { useLoad } from "@maneman/ui/useLoad";
import { rupees } from "@maneman/web-kit/money";
import { plainDate } from "@maneman/web-kit/plain-date";
import { useCallback } from "react";
import { api, type Job, type Options } from "../api.ts";
import { options as copy } from "../content.ts";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import shared from "./steps.module.css";
import styles from "./options-list.module.css";

type Package = Options["packages"][number];

const priceOf = (price: Package["service"]) => (price === null ? copy.noPrice : rupees(price.amount));

/** A package's prices: its first fit, always priced where it is on sale, then its service visit and replacement. */
function Prices({ option }: { option: Package }) {
  const rows = [
    [copy.firstFit, priceOf(option.first_fit)],
    [copy.service(option.service_every_days), priceOf(option.service)],
    [copy.replacement(option.replace_after_months), priceOf(option.replacement)],
  ];
  return (
    <dl className={styles.prices}>
      {rows.map(([term, value]) => (
        <div key={term} className={typeLook("secondary", styles.price)}>
          <dt>{term}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * One product, as the prototype draws it: a radio row where the client picks one, its name over its line, its prices
 * beneath once they have loaded. A tap on the one picked undoes it, so a pick is never forced.
 */
function Product(props: {
  product: Job["products"][number];
  option: Package | undefined;
  picked: boolean;
  onPick: ((tier: string | null) => void) | undefined;
}) {
  const { product, option, picked, onPick } = props;
  const description = option?.description ?? undefined;
  return (
    <li className={styles.product}>
      {onPick === undefined ? (
        <>
          <h3 className={typeLook("card", styles.name)}>{product.name}</h3>
          {description !== undefined && <p className={typeLook("secondary", styles.line)}>{description}</p>}
        </>
      ) : (
        <Radio
          name="pick"
          className={styles.pick}
          label={<span className={typeLook("card", styles.name)}>{product.name}</span>}
          detail={description}
          checked={picked}
          onChange={() => {
            onPick(product.tier);
          }}
          onClick={() => {
            if (picked) onPick(null);
          }}
        />
      )}
      {option !== undefined && <Prices option={option} />}
    </li>
  );
}

function Looks({ looks }: { looks: Options["looks"] }) {
  return (
    <section aria-labelledby="looks-title">
      <h2 className={typeLook("secondary", classes(strong, styles.head))} id="looks-title">
        {copy.looksTitle}
      </h2>
      <div className={styles.looks}>
        {looks.map((look) => (
          <img key={look.id} className={styles.look} src={look.url} alt={copy.look(plainDate(look.made_on))} />
        ))}
      </div>
    </section>
  );
}

/** The products and their prices, and the looks; with `onPick`, each product is a choice, a second tap undoing it. */
export function OptionsList({
  job,
  picked = null,
  onPick,
}: {
  job: Job;
  picked?: string | null;
  onPick?: (tier: string | null) => void;
}) {
  const read = useCallback(() => api.options(job.id), [job.id]);
  const [loaded, retry] = useLoad(read);
  const priced = new Map(loaded.state === "loaded" ? loaded.value.packages.map((one) => [one.code, one]) : []);
  const choosing = onPick !== undefined && job.products.length > 0;
  const stands = onPick === undefined ? "first" : "plain";
  return (
    <div className={shared.stack}>
      <section aria-labelledby="prices-title">
        <SectionHead id="prices-title" size="section" stands={stands} title={copy.prices} end={copy.inclGst} />
        {job.products.length === 0 && <p className={typeLook("secondary", styles.quiet)}>{copy.none}</p>}
        {/* A list of products, which is one choice where the client picks. */}
        <div role={choosing ? "radiogroup" : undefined} aria-labelledby={choosing ? "prices-title" : undefined}>
          <ul className={styles.list}>
            {job.products.map((product) => (
              <Product
                key={product.tier}
                product={product}
                option={priced.get(product.tier)}
                picked={picked === product.tier}
                onPick={onPick}
              />
            ))}
          </ul>
        </div>
        {loaded.state === "failed" && (
          <div className={styles.failed}>
            <p className={typeLook("secondary", styles.quiet)}>{copy.pricesFailed}</p>
            <Button variant="secondary" size="control" onClick={retry}>
              {copy.retry}
            </Button>
          </div>
        )}
      </section>
      {loaded.state === "loaded" && loaded.value.looks.length > 0 && <Looks looks={loaded.value.looks} />}
    </div>
  );
}
