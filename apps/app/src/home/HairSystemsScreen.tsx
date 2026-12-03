// The four hair systems compared (design/client-redesign, the compare screen; GET /api/packages): each on sale, in
// ops' order, with what it costs for this client, a first fit before they are fitted and a replacement after, in its
// parts, how long it lasts, and its service and how often, the one worn now marked; and the range's three points on it.
// Before the client's consultation no price is given, and the screen says it is quoted there; after, it says once that
// prices include GST, under the four (docs/decisions/0361-prices-after-the-consultation.md).

import { Badge } from "@maneman/ui/Badge";
import { BulletList } from "@maneman/ui/BulletList";
import { Loading } from "@maneman/ui/States";
import { useLoad, whenLoaded } from "@maneman/ui/useLoad";
import { rangeFactsOf } from "@maneman/web-kit/range";
import { api, type Me } from "../api.ts";
import { hairSystems, pricesIncludeGst, profile, titles } from "../content.ts";
import { PageFailed } from "../frame/PageFailed.tsx";
import { Shell } from "../frame/Shell.tsx";
import { useSession } from "../session.ts";
import { PackageFacts } from "./PackageFacts.tsx";
import styles from "./hair-systems.module.css";

export type Offered =
  Awaited<ReturnType<typeof api.packages>> extends infer Answer
    ? Answer extends { ok: true; body: { packages: (infer Each)[] } }
      ? Each
      : never
    : never;

function Package({ offered, me }: { offered: Offered; me: Me }) {
  const copy = hairSystems;
  const fitted = me.state === "fitted";
  const price = fitted ? offered.replacement : offered.first_fit;
  const parts = fitted ? offered.replacement_parts : offered.first_fit_parts;
  const facts = rangeFactsOf(offered.code);
  const wearing = me.hair_system?.package === offered.code;
  return (
    <article className={styles.package} aria-labelledby={`package-${offered.code}`}>
      <div className={styles.head}>
        <h2 className={styles.name} id={`package-${offered.code}`}>
          {offered.name}
        </h2>
        {wearing && <Badge>{copy.wearing}</Badge>}
      </div>
      {offered.description !== null && <p className={styles.description}>{offered.description}</p>}
      {facts !== null && <BulletList points={copy.points(facts)} />}
      <PackageFacts
        priceTerm={fitted ? copy.replacementPrice : copy.firstFit}
        price={price}
        parts={parts}
        months={offered.replace_after_months}
        service={offered.service}
        everyDays={offered.service_every_days}
      />
    </article>
  );
}

/** Whether the client is given prices: once consulted. */
const priced = (packages: readonly Offered[]): boolean => packages.some((offered) => offered.first_fit !== null);

/** The screen's opening line: before the consultation, that the price is quoted there; after it, what comes next. */
function ledeOf(me: Me, packages: readonly Offered[]): string {
  const copy = hairSystems;
  if (!priced(packages)) return `${copy.lede} ${copy.ledeUnpriced}`;
  return `${copy.lede} ${me.state === "fitted" ? copy.ledeFitted : copy.ledeConsulted}`;
}

export function HairSystemsScreen() {
  const { me } = useSession();
  const [loaded, retry] = useLoad(api.packages);
  return (
    <Shell header={{ kind: "back", title: titles.hairSystems, to: "/hair-system", label: profile.back }} tab={null}>
      <div className={styles.page}>
        {whenLoaded(loaded, {
          loading: <Loading />,
          failed: <PageFailed onRetry={retry} />,
          loaded: ({ packages }) => (
            <>
              <p className={styles.lede}>{ledeOf(me, packages)}</p>
              {packages.map((offered) => (
                <Package key={offered.code} offered={offered} me={me} />
              ))}
              {priced(packages) && <p className={styles.gst}>{pricesIncludeGst}</p>}
            </>
          ),
        })}
      </div>
    </Shell>
  );
}
