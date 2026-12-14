// "Service my own patch" on Home with no visit booked (docs/decisions/0406-service-your-own-patch.md): the other way to
// book for a client we have not fitted, beneath the consultation or the first fit. Not where Home's prompt offers their
// next service, which is then the one way to book it.

import { BookButton } from "../booking/index.ts";
import { home, messages } from "../content.ts";
import { useSession } from "../session.ts";
import styles from "./home.module.css";

export function ServiceOwnPatch() {
  const { me } = useSession();
  const prompted = me.prompt?.kind === "next_visit" && me.prompt.type === "service";
  const offered = me.state !== "fitted" && me.booking.services.some((service) => service.type === "service");
  if (prompted || !offered) return null;
  return (
    <BookButton
      second
      type="service"
      className={styles.book}
      label={home.nothing.ownPatch}
      message={messages.bookOwnPatch}
    />
  );
}
