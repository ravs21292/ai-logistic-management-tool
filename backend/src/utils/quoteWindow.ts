import { env } from "../config/env.js";

export function quoteEditWindowEndsAt(from: Date): Date {
  return new Date(from.getTime() + env.CUSTOMER_QUOTE_EDIT_WINDOW_HOURS * 3_600_000);
}

export function getQuoteEditWindowEnd(quote: {
  receivedAt: Date;
  customerEditWindowEndsAt?: Date | null;
}): Date {
  if (quote.customerEditWindowEndsAt) {
    return quote.customerEditWindowEndsAt;
  }
  return quoteEditWindowEndsAt(quote.receivedAt);
}
