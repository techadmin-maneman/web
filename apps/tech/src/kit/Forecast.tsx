// The kit's next seven days (docs/prompts/tech-redesign.md, "Kit"): each consumable the visits booked from today on
// are expected to use, against what the kit holds, and how many more of it they take, in red until it is asked for or
// on its way; and the way to ask ops for items (./RequestForm.tsx).

import { buttonLook } from "@maneman/ui/Button";
import { Card } from "@maneman/ui/Card";
import { Link } from "@maneman/ui/router";
import { SectionHead } from "@maneman/ui/SectionHead";
import { FIGURE, Table } from "@maneman/ui/Table";
import { WholeWords } from "@maneman/ui/WholeWords";
import { amountOf, isMeasure, quantity, skusFor, skusOf } from "@maneman/web-kit/figures";
import { formLine, keptWhole } from "@maneman/web-kit/kept-whole";
import type { Kit } from "../api.ts";
import { kit as kitCopy } from "../content.ts";
import { isEnough, shortOf } from "./short.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./kit.module.css";
import { sayKnown, theirs } from "../lang/index.ts";

const copy = kitCopy.forecast;

type Need = Kit["forecast"][number];

/** A hair system by its tier, as the prototype names its pieces: "Essential", where the product is "Mane Man Essential". */
const tierOf = (product: string): string => product.replace(/^Mane Man\s+/, "");

/** An item's name in the forecast: a measure after it, as "Solvent, ml"; a thing counted by its name alone. */
const named = (item: Need): string =>
  isMeasure(item.unit) ? `${sayKnown(item.name)},\u00a0${item.unit}` : sayKnown(item.name);

/** How an item stands; and how many more of it the week takes, where none is coming and it is not asked for. */
function standingOf(item: Need, kit: Kit): { readonly words: string; readonly short: boolean } {
  if (isEnough(item)) return { words: copy.enough, short: false };
  const short = shortOf(item);
  if (short === 0) return { words: copy.onItsWay, short: false };
  if (kit.asked?.items.some((each) => each.code === item.code) === true) return { words: copy.requested, short: false };
  return { words: copy.short(skusOf(skusFor(short, item), item)), short: true };
}

/** How a hair system's pieces stand: they come for their own fits, so none is asked for. */
const piecesStand = (short: number) =>
  short > 0 ? { words: copy.short(amountOf(short, "piece")), short: true } : { words: copy.enough, short: false };

/** One line of the forecast: the item, what the week needs, what the kit has, and whether that is enough. */
function Line(props: {
  readonly name: string;
  readonly need: number;
  readonly have: number;
  readonly standing: ReturnType<typeof standingOf>;
}) {
  return (
    <tr>
      <th scope="row">
        <WholeWords text={keptWhole(props.name)} />
      </th>
      <td className={FIGURE}>{quantity(props.need)}</td>
      <td className={FIGURE}>{quantity(props.have)}</td>
      <td className={props.standing.short ? styles.short : styles.enough}>{props.standing.words}</td>
    </tr>
  );
}

export function Forecast({ kit }: { readonly kit: Kit }) {
  const { forecast, pieces } = kit;
  const short = forecast.some((item) => standingOf(item, kit).short);
  return (
    <Card as="section" labelledBy="kit-forecast">
      <SectionHead stands="plain" id="kit-forecast" title={copy.title} end={copy.bookings(kit.visits)} />
      {forecast.length === 0 && pieces.length === 0 ? (
        <p className={typeLook("secondary", styles.note)}>{copy.none}</p>
      ) : (
        <div className={styles.fits}>
          <Table cards={false} className={styles.forecast}>
            <thead>
              <tr>
                <th scope="col">{copy.item}</th>
                <th scope="col" className={styles.figureHead}>
                  {copy.need}
                </th>
                <th scope="col" className={styles.figureHead}>
                  {copy.have}
                </th>
                <th scope="col" className={styles.statusHead}>
                  {copy.status}
                </th>
              </tr>
            </thead>
            <tbody>
              {forecast.map((item) => (
                <Line
                  key={item.code}
                  name={named(item)}
                  need={item.need}
                  have={item.have}
                  standing={standingOf(item, kit)}
                />
              ))}
              {pieces.map((item) => (
                <Line
                  key={`piece:${item.product}`}
                  name={formLine(copy.pieces(theirs(sayKnown(tierOf(item.name)))))}
                  need={item.need}
                  have={item.have}
                  standing={piecesStand(item.need - Math.max(item.have, 0))}
                />
              ))}
            </tbody>
          </Table>
        </div>
      )}
      <div className={styles.buttons}>
        <Link
          to="/kit/request"
          className={buttonLook({ variant: short ? "primary" : "secondary", size: "action", className: styles.pair })}
        >
          {kitCopy.request.title}
        </Link>
      </div>
    </Card>
  );
}
