// How often one client may be sent a cohort template (docs/decisions/0367-messaging-a-cohort.md); ops change it in
// Settings › Growth › Cohorts (`cohort_message_days`, ./ops-settings-clients.ts).

/** Days before a client may be sent the same cohort template again, whichever cohort it goes to. */
export const COHORT_MESSAGE_DAYS = 30;

/** The most people a list that asks for a message may name: as many as the Leads list ever reads. */
export const COHORT_SEND_AMONG_MAX = 5000;
