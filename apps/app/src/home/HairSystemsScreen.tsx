// The four hair systems compared (design/client-redesign, the compare screen; GET /api/packages): each on sale, in
// ops' order, with what it costs for this client, a first fit before they are fitted and a replacement after, in its
// parts, how long it lasts, and its service and how often, the one worn now marked; and the range's three points on it.
// Before the client's consultation no price is given, and the screen says it is quoted there; after, it says once that
// prices include GST, under the four (docs/decisions/0361-prices-after-the-consultation.md).

import { Badge } from "@maneman/ui/Badge";
import { Card } from "@maneman/ui/Card";
import { NumberedSteps } from "@maneman/ui/NumberedSteps";
import { Loading } from "@maneman/ui/States";
import { useLoad, whenLoaded } from "@maneman/ui/useLoad";
import { rangeFactsOf } from "@maneman/web-kit/range";
import { api, type Me } from "../api.ts";
import { hairSystems, pricesIncludeGst, titles } from "../content.ts";
import { PageFailed } from "../frame/PageFailed.tsx";
import { Shell } from "../frame/Shell.tsx";
import { useSession } from "../session.ts";
import { PackageFacts } from "./PackageFacts.tsx";
import { typeLook } from "@maneman/ui/type";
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
    <Card as="article" labelledBy={`package-${offered.code}`}>
      <div className={styles.package}>
        <div className={styles.head}>
          <h2 className={typeLook("card", styles.name)} id={`package-${offered.code}`}>
            {offered.name}
          </h2>
          {wearing && <Badge>{copy.wearing}</Badge>}
        </div>
        {offered.description !== null && (
          <p className={typeLook("secondary", styles.description)}>{offered.description}</p>
        )}
        {facts !== null && <NumberedSteps className={styles.points} mark="dot" steps={copy.points(facts)} />}
        <PackageFacts
          priceTerm={fitted ? copy.replacementPrice : copy.firstFit}
          price={price}
          parts={parts}
          months={offered.replace_after_months}
          service={offered.service}
          everyDays={offered.service_every_days}
        />
      </div>
    </Card>
  );
}

/** Whether the client is given prices: once consulted. */
const priced = (packages: readonly Offered[]): boolean => packages.some((offered) => offered.first_fit !== null);

/**
 * The screen's opening line: before the consultation, that the price is quoted there; after it, that the prices include
 * GST, read before any figure.
 */
function ledeOf(packages: readonly Offered[]): string {
  const copy = hairSystems;
  return `${copy.lede} ${priced(packages) ? pricesIncludeGst : copy.ledeUnpriced}`;
}

export function HairSystemsScreen() {
  const { me } = useSession();
  const [loaded, retry] = useLoad(api.packages);
  return (
    <Shell header={{ kind: "back", title: titles.hairSystems, to: "/hair-patch" }} tab={null} ground="page">
      <div className={styles.page}>
        {whenLoaded(loaded, {
          loading: <Loading />,
          failed: <PageFailed onRetry={retry} />,
          loaded: ({ packages }) => (
            <>
              <p className={typeLook("body", styles.lede)}>{ledeOf(packages)}</p>
              {packages.map((offered) => (
                <Package key={offered.code} offered={offered} me={me} />
              ))}
            </>
          ),
        })}
      </div>
    </Shell>
  );
}
