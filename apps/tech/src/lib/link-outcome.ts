/** Whether the API answered that a payment link did not go: not texted, refused, or an outcome this build does not know. */
export const linkNotSent = (outcome: string): boolean => !["sent", "resent", "paid", "closed"].includes(outcome);
