// Home's rows (design/client-redesign, Home), each opening its page. Once fitted: the issues still open, the free
// service visits held, reporting an issue, the invite once Refer is open, and the last visit. Before the first fit: the
// four hair systems compared, the site's try-on until the consultation, and questions on WhatsApp. Once a visit is booked, the row asking for this phone's
// notifications, until they are on.

import { BRAND_MARKS, CLIENT_ICONS } from "@maneman/brand/icons";
import { Card } from "@maneman/ui/Card";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { TextLink } from "@maneman/ui/TextLink";
import { useLoad } from "@maneman/ui/useLoad";
import { whatsappChat } from "@maneman/web-kit/whatsapp";
import { plainDate } from "@maneman/web-kit/plain-date";
import { firstNameOf } from "@rules/lib/names.ts";
import { NotificationsRow } from "../alerts/index.ts";
import { api, type Me } from "../api.ts";
import { hairSystems, home, profile, promiseOf, TRY_ON_URL, whatsapp } from "../content.ts";
import { careHoursOf, openIssues } from "../lib/counts.ts";
import { visitTitle } from "../lib/visit.ts";
import { rewardOf } from "../refer/index.ts";
import { HoldsPlace } from "./HoldsPlace.tsx";
import { expiryLine } from "./HomeNotes.tsx";
import { typeLook } from "@maneman/ui/type";
import styles from "./home-rows.module.css";

function Credits({ credits }: { credits: NonNullable<Me["credits"]> }) {
  return (
    <ListRow
      icon={CLIENT_ICONS.gift}
      title={home.credits.count(credits.visits)}
      meta={credits.earliest_expiry === null ? undefined : expiryLine(credits, credits.earliest_expiry)}
      to="/rewards"
    />
  );
}

function FittedRows({ me }: { me: Me }) {
  const copy = home.rows;
  const open = openIssues(me);
  return (
    <ListRows>
      {open > 0 && <ListRow icon={CLIENT_ICONS.flag} title={copy.openIssues(open)} to="/visits/issues" />}
      {me.credits !== null && <Credits credits={me.credits} />}
      <ListRow icon={CLIENT_ICONS.flag} title={copy.report} to="/visits/issues/new" />
      {me.refers && (
        <ListRow icon={CLIENT_ICONS.gift} title={copy.invite} meta={promiseOf(rewardOf(me))} to="/rewards" />
      )}
      <NotificationsRow />
    </ListRows>
  );
}

function LeadRows({ me }: { me: Me }) {
  const copy = home.rows;
  const support = profile.support;
  const hours = careHoursOf(me);
  return (
    <ListRows>
      {me.credits !== null && <Credits credits={me.credits} />}
      <ListRow icon={CLIENT_ICONS.layers} title={hairSystems.compare} to="/hair-patches" />
      {me.consulted === null && (
        <ListRow icon={CLIENT_ICONS.camera} title={copy.tryOn} href={TRY_ON_URL[import.meta.env.MM_ENV]} />
      )}
      <ListRow
        icon={BRAND_MARKS.whatsapp}
        title={me.consulted === null ? copy.questions : copy.questionsFit}
        meta={
          hours === null
            ? undefined
            : support.hint(support.within(hours.first_reply), support.hours(hours.opens_minute, hours.closes_minute))
        }
        href={whatsappChat(whatsapp.number)}
      />
      {me.refers && (
        <ListRow icon={CLIENT_ICONS.gift} title={copy.invite} meta={promiseOf(rewardOf(me))} to="/rewards" />
      )}
      {hasBooked(me) && <NotificationsRow />}
    </ListRows>
  );
}

/** The last visit done, and the way to all of them. */
function LastVisit() {
  const [loaded] = useLoad(api.visits);
  const last = loaded.state === "loaded" ? loaded.value.past.find((visit) => visit.status === "completed") : undefined;
  const head = (
    <div className={styles.head}>
      <h2 className={typeLook("card", styles.title)} id="last-visit">
        {home.lastVisit.title}
      </h2>
      <TextLink className={styles.all} to="/visits">
        {home.lastVisit.all}
      </TextLink>
    </div>
  );
  if (last === undefined) return <HoldsPlace card title={head} empty={loaded.state !== "loading"} />;
  return (
    <Card as="section" labelledBy="last-visit">
      {head}
      <ListRows inPanel className={styles.last}>
        <ListRow
          icon={CLIENT_ICONS.calendar}
          title={`${plainDate(last.date)} · ${visitTitle(last)}`}
          meta={last.technician === null ? undefined : firstNameOf(last.technician.name)}
          to={`/visits/${last.id}`}
        />
      </ListRows>
    </Card>
  );
}

/** A visit is on the books, so a client not yet fitted knows what the notifications will be about. */
const hasBooked = (me: Me): boolean => me.next_visit !== null || me.consultation !== null || me.being_booked !== null;

export function HomeRows({ me }: { me: Me }) {
  if (me.state !== "fitted") return <LeadRows me={me} />;
  return (
    <>
      <FittedRows me={me} />
      <LastVisit />
    </>
  );
}
