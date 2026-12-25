import { Disclosure } from "@maneman/ui/Disclosure";
import { referral } from "../../content/referral.ts";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./Invite.module.css";

interface Step {
  readonly n: string;
  readonly title: string;
  readonly lead?: string;
  readonly body: string;
}

function Steps({ steps }: { steps: readonly Step[] }) {
  return (
    <ol class={styles.stepList}>
      {steps.map((step) => (
        <li key={step.n} class={styles.step}>
          <span class={typeLook("body", styles.stepNumber)}>{step.n}</span>
          <div>
            <h3 class={typeLook("body", classes(strong, styles.stepTitle))}>{step.title}</h3>
            {step.lead !== undefined && <p class={typeLook("body", styles.stepLead)}>{step.lead}</p>}
            <p class={typeLook("secondary", styles.stepBody)}>{step.body}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

/**
 * How it works: on a laptop, the steps in the column beside the form; on a phone, folded behind its name, as the
 * client app's look keeps a step to what it asks (ADR 0265). `on` says where this one shows: both, or one alone where
 * the page puts the other elsewhere. `of`: a service of their own patch has steps of its own.
 */
export function HowItWorks(props: { on: "both" | "laptop" | "phone"; of?: "service" | undefined }) {
  const { title, steps } = props.of === "service" ? referral.howServiceWorks : referral.howItWorks;
  return (
    <>
      {props.on !== "phone" && (
        <div class={styles.steps}>
          <h2 class={typeLook("secondary", classes(strong, styles.stepsTitle))}>{title}</h2>
          <Steps steps={steps} />
        </div>
      )}
      {props.on !== "laptop" && (
        <Disclosure
          look="ruled"
          summary={title}
          className={styles.howFold}
          summaryClassName={typeLook("secondary", classes(strong, styles.howSummary))}
        >
          <Steps steps={steps} />
        </Disclosure>
      )}
    </>
  );
}
