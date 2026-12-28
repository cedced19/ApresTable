import { exportName, type AllowedEmails, type ErrorCode, type ExportFormat, type FoodList, type Lang, type Period, type PushDevice, type User } from "../shared/api.ts";
import type { DayEvent } from "../shared/events.ts";
import type { Meal, MealPatch, Slot } from "../shared/meals.ts";

const TOKEN_KEY = "aprestable.token";
const TIMEOUT = 15_000;

/** The server refused the request. */
export class ApiError extends Error {
  code: ErrorCode;
  retryAfter: number;
  constructor(code: ErrorCode, retryAfter = 0) {
    super(code);
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

/** The server did not answer, or not properly: try again later. */
export class Unreachable extends Error {}

let onUnauthorized = () => {};
export function whenUnauthorized(callback: () => void) {
  onUnauthorized = callback;
}

export function hasToken(): boolean {
  return localStorage.getItem(TOKEN_KEY) !== null;
}

export function setToken(token: string | null) {
  if (token === null) localStorage.removeItem(TOKEN_KEY);
  else localStorage.setItem(TOKEN_KEY, token);
}

async function send(method: string, path: string, body?: object): Promise<Response> {
  const token = localStorage.getItem(TOKEN_KEY);
  let response: Response;
  try {
    response = await fetch("/api/" + path, {
      method,
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT),
      headers: {
        ...(token !== null && { Authorization: `Bearer ${token}` }),
        ...(body && { "Content-Type": "application/json" }),
      },
      ...(body && { body: JSON.stringify(body) }),
    });
  } catch {
    throw new Unreachable();
  }
  // Also what a proxy answers while the server restarts.
  if (response.status >= 500) throw new Unreachable();
  if (response.ok) return response;

  const error = await readJson<{ error: ErrorCode; retry_after?: number }>(response);
  // Only this answer logs the user out, never a network problem.
  if (error.error === "unauthorized" && token === localStorage.getItem(TOKEN_KEY)) onUnauthorized();
  throw new ApiError(error.error, error.retry_after);
}

async function readJson<T>(response: Response): Promise<T> {
  try {
    return await response.json();
  } catch {
    throw new Unreachable(); // for example the login page of a public Wi-Fi
  }
}

async function call<T>(method: string, path: string, body?: object): Promise<T> {
  return readJson<T>(await send(method, path, body));
}

export const requestCode = (email: string, lang: Lang) =>
  call<{ ttl_minutes: number }>("POST", "auth/request", { email, lang });
export const verifyCode = (email: string, code: string, lang: Lang) =>
  call<{ token: string; user: User }>("POST", "auth/verify", { email, code, lang });
export const getUser = async () => (await call<{ user: User }>("GET", "auth/me")).user;
export const saveProfile = (changes: Partial<Pick<User, "lang" | "habits" | "suggestions">>) => call("PATCH", "me", changes);

/** The common foods, or null if the version already known is the latest. */
export const getFoods = async (lang: Lang, known = "") =>
  (await call<{ list: FoodList | null }>("GET", `foods/${lang}?known=${known}`)).list;

/** Everything noted between two days. */
export const getNoted = (from: string, to: string) =>
  call<{ meals: Meal[]; events: DayEvent[] }>("GET", `meals?from=${from}&to=${to}`);
export const patchMeal = async (day: string, slot: Slot, patch: MealPatch) =>
  (await call<{ meal: Meal | null }>("PATCH", `meals/${day}/${slot}`, patch)).meal;
export const saveEvent = ({ id, ...event }: DayEvent) => call("PUT", `events/${id}`, event);
export const removeEvent = (id: string) => call("DELETE", `events/${id}`);

export const getPushKey = async () => (await call<{ key: string }>("GET", "reminders")).key;
export const saveDevice = (device: PushDevice) => call("PUT", "reminders", device);
export const removeDevice = (endpoint: string) => call<void>("DELETE", "reminders", { endpoint });

export const getAllowed = () => call<AllowedEmails>("GET", "allowed-emails");
export const allow = (email: string) => call<AllowedEmails>("POST", "allowed-emails", { email });
export const disallow = (email: string) =>
  call<AllowedEmails>("DELETE", `allowed-emails/${encodeURIComponent(email)}`);

export async function getExport(format: ExportFormat, period: Period, today: string, time: string): Promise<File> {
  const days = Object.entries(period).filter(([, day]) => day !== null).map(([end, day]) => `&${end}=${day}`).join("");
  const response = await send("GET", `export?format=${format}&today=${today}&time=${time}${days}`);
  if (!response.headers.has("content-disposition")) throw new Unreachable(); // not from our server
  let blob: Blob;
  try {
    blob = await response.blob();
  } catch {
    throw new Unreachable();
  }
  return new File([blob], exportName(format, period, today), { type: blob.type });
}
