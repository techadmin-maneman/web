// A move to another day ops asked the client to confirm (docs/decisions/0115-a-move-to-another-day-waits-for-the-client.md):
// the visit stays where it is until they accept it here. Picking another time instead is the card's own Reschedule,
// which reads so while the proposal is open.

import { Button } from "@maneman/ui/Button";
import { Refusal } from "@maneman/ui/Refusal";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { plainDay } from "@maneman/web-kit/plain-date";
import { useState } from "react";
import { api, type VisitSummary } from "../api.ts";
import { home, windowHours } from "../content.ts";
import { useSession } from "../session.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./home.module.css";
import { firstNameOf } from "@rules/lib/names.ts";

type Proposal = NonNullable<VisitSummary["proposed_move"]>;

/** gone: the time was taken since, or the proposal ran out, so the client picks another. */
type Answered = "open" | "accepting" | "gone" | "failed";

export function ProposedMove({ visitId, proposal }: { visitId: string; proposal: Proposal }) {
  const { refresh, offline } = useSession();
  const [answered, setAnswered] = useState<Answered>("open");
  const copy = home.proposal;
  const when = `${plainDay(proposal.date)}, ${windowHours(proposal.hours)}`;
  const technician = proposal.technician === null ? null : firstNameOf(proposal.technician.name);

  async function accept() {
    setAnswered("accepting");
    const answer = await api.acceptProposedMove(visitId);
    if (answer.ok) {
      setAnswered("open");
      refresh();
      say({ words: SAID.saved });
      return;
    }
    setAnswered(answer.code === "move_gone" || answer.code === "not_found" ? "gone" : "failed");
  }

  return (
    <div className={typeLook("secondary", styles.proposal)}>
      <p>{copy.ask(when, technician)}</p>
      {(answered === "gone" || answered === "failed") && (
        <div className={styles.proposalNote} data-ground="card">
          <Refusal said={copy[answered]} />
        </div>
      )}
      {answered !== "gone" && (
        <Button
          variant="gold"
          size="control"
          className={styles.accept}
          busy={answered === "accepting"}
          disabled={offline}
          onClick={() => void accept()}
        >
          {copy.accept(plainDay(proposal.date))}
        </Button>
      )}
    </div>
  );
}
