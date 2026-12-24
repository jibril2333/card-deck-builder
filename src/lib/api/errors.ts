/**
 * The native API's error vocabulary.
 *
 * One code per situation the client has to handle DIFFERENTLY, which is why
 * there are twelve of them rather than the five HTTP statuses they map onto:
 * an expired session and a wrong password are both 401, but one sends the
 * reader back to the login form and the other keeps them there with their
 * email intact. The client switches on `code`, never on the status.
 *
 * What a person can run into is worded in the site's dictionary (`api` in
 * `i18n/sections`) and answered in the language of the request. A malformed
 * request is the client author's to fix, and says so in Chinese. Anything
 * that would help an attacker (whether an account exists, which internal call
 * failed, a path) stays out of the body and goes to the server log with the
 * same `request_id` the caller was handed.
 */

import type { Locale } from "@/lib/i18n/locale";
import { MESSAGES, type Messages } from "@/lib/i18n/messages";

export type ApiErrorCode =
  /** Malformed or out-of-range request. The client keeps the input. */
  | "INVALID_INPUT"
  /** Email/password rejected. Deliberately silent on which half. */
  | "INVALID_CREDENTIALS"
  /** No usable Bearer token: absent, unknown, or expired. */
  | "UNAUTHENTICATED"
  /** Authenticated, but this deck is not the caller's to write. */
  | "FORBIDDEN"
  | "NOT_FOUND"
  /** `client_request_id` already belongs to another account's deck. */
  | "ID_CONFLICT"
  /** `expected_revision` no longer describes the deck. */
  | "REVISION_CONFLICT"
  /** The write carried no `expected_revision` — a client protocol error. */
  | "REVISION_REQUIRED"
  | "DECK_LOCKED"
  | "RATE_LIMITED"
  /** The card refresh is running already. */
  | "REFRESH_IN_PROGRESS"
  | "SERVER_ERROR";

const STATUS: Record<ApiErrorCode, number> = {
  INVALID_INPUT: 400,
  INVALID_CREDENTIALS: 401,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  ID_CONFLICT: 409,
  REVISION_CONFLICT: 409,
  REVISION_REQUIRED: 428,
  DECK_LOCKED: 423,
  RATE_LIMITED: 429,
  REFRESH_IN_PROGRESS: 409,
  SERVER_ERROR: 500,
};

export function statusFor(code: ApiErrorCode): number {
  return STATUS[code];
}

/** A message, or where the dictionary has it. */
export type Words = string | ((m: Messages) => string);

/**
 * Thrown anywhere below a route handler; `api()` turns it into the response.
 *
 * `headers` carries the few cases where the status alone is not enough —
 * `Retry-After` on a throttled login is the only one so far.
 */
export class ApiError extends Error {
  constructor(
    public readonly code: ApiErrorCode,
    private readonly words: Words,
    public readonly headers: Record<string, string> = {},
  ) {
    super(typeof words === "string" ? words : words(MESSAGES.zh));
    this.name = "ApiError";
  }

  say(lang: Locale): string {
    const { words } = this;
    return typeof words === "string" ? words : words(MESSAGES[lang]);
  }
}

export const notFound = (words: Words = (m) => m.api.notFound) =>
  new ApiError("NOT_FOUND", words);
export const unauthenticated = (
  words: Words = (m) => m.api.sessionExpired,
) => new ApiError("UNAUTHENTICATED", words);
export const forbidden = (words: Words = (m) => m.api.ownDecksOnly) =>
  new ApiError("FORBIDDEN", words);
