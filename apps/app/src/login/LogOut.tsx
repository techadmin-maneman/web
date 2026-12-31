// Logging out, at the foot of the profile, a white block by itself beneath the rows' card. One press signs the person out on this
// phone, whatever the API says (docs/decisions/0043-client-app.md). The button waits for a connection where the app
// knows it has none.

import { Button } from "@maneman/ui/Button";
import { profile } from "../content.ts";
import { useSession } from "../session.ts";
import styles from "./logout.module.css";

export function LogOut() {
  const { offline, logOut } = useSession();
  return (
    <Button variant="secondary" size="control" className={styles.block} disabled={offline} onClick={logOut}>
      {profile.logout}
    </Button>
  );
}
