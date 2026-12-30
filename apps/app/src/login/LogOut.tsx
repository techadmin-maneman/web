// Logging out, at the foot of the profile, drawn as the list's rows above it are. One press signs the person out on this
// phone, whatever the API says (docs/decisions/0043-client-app.md). The button waits for a connection where the app
// knows it has none.

import { CLIENT_ICONS } from "@maneman/brand/icons";
import { Button } from "@maneman/ui/Button";
import { classes } from "@maneman/ui/classes";
import { profile } from "../content.ts";
import { useSession } from "../session.ts";
import styles from "./logout.module.css";

export function LogOut({ className }: { className?: string }) {
  const { offline, logOut } = useSession();
  return (
    <Button
      variant="secondary"
      size="control"
      className={classes(styles.row, className)}
      disabled={offline}
      icon={CLIENT_ICONS.logout}
      iconSize="lg"
      onClick={logOut}
    >
      {profile.logout}
    </Button>
  );
}
