/** An error whose message is safe to show to the customer. */
export class BillingError extends Error {}

/**
 * Billing can't be reached right now (the Portal is down or not configured). Callers answer 503, never 502/504:
 * the proxy in front of the apps replaces those with its own page, so the browser would never see the message.
 */
export class BillingUnavailableError extends BillingError {
  constructor(message = "Billing is temporarily unavailable. Please try again shortly.") {
    super(message);
  }
}

/** A refusal with the HTTP status (and extra JSON) the hub answers the MYHitch app with. */
export class InAppBillingError extends BillingError {
  constructor(
    public status: number,
    message: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}
