// Who has been fitted: completed fits only, each a friend's first name and the month, with
// what the client has earned and what is left. Each friend earned what a referral earned when they were fitted,
// as ops had set it (docs/decisions/0107-referral-rewards-in-the-console.md), so the API gives each one's visits.
// Whether an invite was opened is the friend's business, so it is never shown here. Empty, it offers the invite;
// the taking down of the client's own card sits at the foot.

import { focusIfLost } from "@maneman/ui/arrival";
import { Button } from "@maneman/ui/Button";
import { Card } from "@maneman/ui/Card";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { say } from "@maneman/ui/say";
import { StatTile, StatTiles } from "@maneman/ui/StatTile";
import { useLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { listMonth, yearInIndia } from "@maneman/web-kit/dates";
import { apiNow } from "@maneman/web-kit/clock";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Refer } from "../api.ts";
import { booking, empty, refer } from "../content.ts";
import { became } from "../lib/became.ts";
import { Shell } from "../frame/Shell.tsx";
import { EmptyState } from "@maneman/ui/EmptyState";
import { useSession } from "../session.ts";
import { Loading } from "@maneman/ui/States";
import { PageFailed } from "../frame/PageFailed.tsx";
import { pendingInviteOf, rewardOf, visitsFor } from "./reward.ts";
import { ShareSheet } from "./ShareSheet.tsx";
import { Refusal } from "@maneman/ui/Refusal";
import styles from "./refer.module.css";

/**
 * Their own card taken down, at once. One whose answer was lost is asked for again, and is down once the invite, read
 * again, says so: the card is of their photographs, so it is never said to be gone, or to stand, unread.
 */
function RevokeCard({ onRevoked }: { onRevoked: () => void }) {
  const [refused, setRefused] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const copy = refer.revoke;
  const isDone = useRef(false);
  // The button goes with the card: its page's heading has the keyboard after it.
  useEffect(
    () => () => {
      if (isDone.current) focusIfLost(document.querySelector("h1"));
    },
    [],
  );
  const revoke = () =>
    once(async () => {
      setRefused(null);
      const isDown = async () => {
        const now = await api.refer();
        return now.ok ? now.body.card.state !== "personal" : null;
      };
      const came = await became(api.revokeCard, isDown, true);
      if (came === "left") return;
      if (came !== "done") {
        setRefused(came === "unknown" ? booking.notChecked : copy.failed);
        return;
      }
      isDone.current = true;
      say({ words: copy.done });
      onRevoked();
    });
  return (
    <div>
      {refused !== null && <Refusal said={refused} className={styles.notOff} />}
      <Button variant="secondary" size="control" className={styles.primary} busy={busy} onClick={() => void revoke()}>
        {copy.open}
      </Button>
    </div>
  );
}

/** The tracker: what the fits have earned, what is left, and each friend fitted. */
function Friends({ state }: { state: Refer }) {
  const copy = refer.fitted;
  const earned = state.fitted.reduce((sum, friend) => sum + visitsFor(friend), 0);
  return (
    <>
      <StatTiles layout="pairs">
        <StatTile label={copy.earned} value={earned} />
        <StatTile label={copy.remaining} value={state.credits.visits} />
      </StatTiles>
      <Card>
        <ListRows inPanel className={styles.friends}>
          {state.fitted.map((friend, index) => {
            const visits = visitsFor(friend);
            return (
              <ListRow
                key={`${friend.first_name ?? ""}-${friend.month}-${String(index)}`}
                title={friend.first_name ?? copy.unnamed}
                meta={copy.when(listMonth(friend.month, yearInIndia(apiNow())))}
                end={visits > 0 ? copy.each(visits) : undefined}
              />
            );
          })}
        </ListRows>
      </Card>
    </>
  );
}

/** Nobody fitted yet, and the invite that would change that. */
function Nobody({ onChanged }: { onChanged: () => void }) {
  const { me } = useSession();
  const [sharing, setSharing] = useState(false);
  return (
    <>
      <EmptyState
        look="page"
        lines={[refer.fitted.none, refer.promise(rewardOf(me))]}
        action={
          <Button
            variant="primary"
            size="control"
            className={styles.shareSmall}
            onClick={() => {
              setSharing(true);
            }}
          >
            {refer.share}
          </Button>
        }
      />
      {sharing && (
        <ShareSheet
          onClose={(asked) => {
            setSharing(false);
            if (asked) onChanged();
          }}
        />
      )}
    </>
  );
}

function Tracker() {
  const [loaded, retry, , reread] = useLoad(useCallback(() => api.refer(), []));
  if (loaded.state === "loading") return <Loading />;
  if (loaded.state === "failed") return <PageFailed onRetry={retry} />;
  const state = loaded.value;
  return (
    <div className={styles.tracker}>
      {state.fitted.length === 0 ? <Nobody onChanged={() => void reread()} /> : <Friends state={state} />}
      {state.card.state === "personal" && <RevokeCard onRevoked={retry} />}
    </div>
  );
}

export function TrackerScreen() {
  const { me } = useSession();
  return (
    <Shell header={{ kind: "back", title: refer.fitted.title, to: "/rewards" }} tab={null} ground="page">
      {me.refers ? (
        <Tracker />
      ) : (
        <EmptyState look="page" lines={empty.refer.lines(rewardOf(me), pendingInviteOf(me))} />
      )}
    </Shell>
  );
}
