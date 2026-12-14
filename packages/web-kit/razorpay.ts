/** Razorpay's own hosts: the only places we send anyone on to to pay. */
const RAZORPAY = /^https:\/\/(?:rzp\.io|(?:[a-z0-9-]+\.)?razorpay\.com)\//;

export const onRazorpay = (url: string): boolean => RAZORPAY.test(url);
