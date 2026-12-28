// What the server and the app say to each other.

import type { Habits } from "./habits.ts";
import type { MealSlot } from "./meals.ts";

export const LANGS = ["fr", "en"] as const;
export type Lang = (typeof LANGS)[number];

export function isLang(value: unknown): value is Lang {
  return LANGS.includes(value as Lang);
}

export const EXPORT_FORMATS = ["md", "csv", "json"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export function isExportFormat(value: unknown): value is ExportFormat {
  return EXPORT_FORMATS.includes(value as ExportFormat);
}

/** Every error the server can answer. The app has a translation for each. */
export type ErrorCode =
  | "bad_request"
  | "invalid_email"
  | "invalid_code"
  | "code_expired"
  | "too_many_attempts"
  | "too_many_requests"
  | "unauthorized"
  | "forbidden"
  | "is_admin"
  | "not_found"
  | "push_failed"
  | "too_large"
  | "server_error";

export interface User {
  email: string;
  lang: Lang;
  habits: Habits;
  admin: boolean;
}

/** A browser that wants reminders. The keys are in base64url. */
export interface PushDevice {
  endpoint: string;
  p256dh: string;
  auth: string;
  /** Such as "Europe/Paris". */
  time_zone: string;
  /** Sends a first notification, and fails if it cannot be delivered. */
  confirm: boolean;
}

/** What the service worker shows. `day` and `slot` are the meal to open. */
export interface Notice {
  title: string;
  body: string;
  /** A notification replaces the previous one with the same tag. */
  tag: string;
  day?: string;
  slot?: MealSlot;
}

export interface AllowedEmails {
  admins: string[];
  emails: string[];
}

export function normalizeEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

/** Loose on purpose: only the code sent by email proves that an address works. */
export function isEmail(value: string): boolean {
  return value.length <= 254 && /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\.]+$/.test(value);
}
