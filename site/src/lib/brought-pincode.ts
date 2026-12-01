// The pincode a society's link brings to /book (src/policy/campaign-links.ts), kept on the page before the analytics
// tags tidy the address of everything but campaign tags (./analytics.ts), and taken once by /book's pincode step.

const PINCODE = /^[1-8]\d{5}$/;

/** Keeps the address's pincode on the page, where the tags cannot read it. */
export function keepBroughtPincode(): void {
  const pincode = new URLSearchParams(location.search).get("pincode");
  if (pincode !== null && PINCODE.test(pincode)) document.body.dataset.broughtPincode = pincode;
}

/** The pincode the link brought, once: null where it brought none, or it was taken already. */
export function takeBroughtPincode(): string | null {
  const pincode = document.body.dataset.broughtPincode ?? null;
  delete document.body.dataset.broughtPincode;
  return pincode;
}
