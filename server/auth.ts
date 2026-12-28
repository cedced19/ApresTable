// Login by email and one-time code, as in domotic-center:
//
//  1. The user gives an address. If it is allowed, a 6-digit code is emailed.
//  2. The code is exchanged for a signed token (HS256 JWT), valid for a year by
//     default, that the browser keeps.
//
// Codes only live in memory: after a restart, a new one must be requested.

import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import type { ErrorCode, Lang } from "../shared/api.ts";

const MAX_ATTEMPTS = 5;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const MAX_REQUESTS_PER_HOUR = 5;
const MAX_TRACKED_ADDRESSES = 10_000;

export type Mailer = (to: string, code: string, lang: Lang) => Promise<void>;

export interface AuthOptions {
  jwtSecret: string;
  otpTtlMinutes: number;
  tokenValidityHours: number;
  isAllowed: (email: string) => boolean;
  mailer: Mailer;
  /** Replaced in tests. */
  now?: () => number;
}

export class AuthError extends Error {
  code: ErrorCode;
  /** Seconds to wait before asking for another code. */
  retryAfter: number | undefined;

  constructor(code: ErrorCode, retryAfter?: number) {
    super(code);
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

export class Auth {
  #options: AuthOptions;
  #now: () => number;
  #codes = new Map<string, { code: string; expires: number; attempts: number }>();
  #requests = new Map<string, number[]>();

  constructor(options: AuthOptions) {
    this.#options = options;
    this.#now = options.now ?? Date.now;
  }

  /**
   * Emails a code if the address is allowed. Nothing in the answer tells
   * whether it is: the limits apply to every address, and the email is sent in
   * the background so that the response time says nothing either.
   */
  request(email: string, lang: Lang) {
    this.#limit(email);
    if (!this.#options.isAllowed(email)) return;
    const code = String(randomInt(1_000_000)).padStart(6, "0");
    this.#codes.set(email, { code, expires: this.#now() + this.#options.otpTtlMinutes * MINUTE, attempts: 0 });
    this.#options.mailer(email, code, lang).catch((error: Error) => {
      console.error(`Login email not sent: ${error.message}`);
    });
  }

  /** Without this, asking for new codes would give unlimited guesses. */
  #limit(email: string) {
    const now = this.#now();
    const recent = (this.#requests.get(email) ?? []).filter((time) => time > now - HOUR);
    const wait = Math.max(
      recent.length ? recent.at(-1)! + MINUTE - now : 0,
      recent.length >= MAX_REQUESTS_PER_HOUR ? recent[0]! + HOUR - now : 0,
    );
    if (wait > 0) throw new AuthError("too_many_requests", Math.ceil(wait / 1000));

    this.#requests.delete(email); // re-inserted last, so the map stays sorted by age
    this.#requests.set(email, [...recent, now]);
    for (const [address, times] of this.#requests) {
      if (times.at(-1)! > now - HOUR && this.#requests.size <= MAX_TRACKED_ADDRESSES) break;
      this.#requests.delete(address);
    }
  }

  /** Exchanges a code for a token. A code works once. */
  verify(email: string, code: string): string {
    const entry = this.#codes.get(email);
    if (!entry || !this.#options.isAllowed(email)) throw new AuthError("invalid_code");
    if (this.#now() > entry.expires) {
      this.#codes.delete(email);
      throw new AuthError("code_expired");
    }
    if (!sameText(entry.code, code)) {
      entry.attempts++;
      if (entry.attempts < MAX_ATTEMPTS) throw new AuthError("invalid_code");
      this.#codes.delete(email);
      throw new AuthError("too_many_attempts");
    }
    this.#codes.delete(email);
    return this.#sign(email);
  }

  /** The address a token was issued for, or null if the token is not valid. */
  parse(token: string): string | null {
    const [header, payload, signature, ...rest] = token.split(".");
    if (!header || !payload || !signature || rest.length > 0) return null;
    if (!sameText(this.#signature(`${header}.${payload}`), signature)) return null;
    try {
      const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { sub: string; exp: number };
      return this.#now() / 1000 < claims.exp ? claims.sub : null;
    } catch {
      return null;
    }
  }

  #sign(email: string): string {
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const iat = Math.floor(this.#now() / 1000);
    const body = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({
      sub: email,
      iat,
      exp: iat + this.#options.tokenValidityHours * 3600,
    })}`;
    return `${body}.${this.#signature(body)}`;
  }

  #signature(body: string): string {
    return createHmac("sha256", this.#options.jwtSecret).update(body).digest("base64url");
  }
}

function sameText(expected: string, given: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}
