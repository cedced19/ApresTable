import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join } from "node:path";
import {
  exportName, isEmail, isExportFormat, isLang, normalizeEmail, parseSuggestions,
  type AllowedEmails, type ErrorCode, type User,
} from "../shared/api.ts";
import { addDays, isDay, isTime } from "../shared/days.ts";
import { isEventId, parseEvent } from "../shared/events.ts";
import { parseHabits } from "../shared/habits.ts";
import { isSlot, parsePatch } from "../shared/meals.ts";
import { AuthError, type Auth } from "./auth.ts";
import type { Database, UserRow } from "./db.ts";
import { EXPORT_TYPES, exportDiary } from "./export.ts";
import { FOOD_LISTS } from "./foods.ts";
import { isSubscription, type Push } from "./push.ts";
import { clockIn, confirm, isTimeZone } from "./reminders.ts";

const MAX_BODY = 64 * 1024;
const MAX_RANGE_DAYS = 400;

const STATUS: Record<ErrorCode, number> = {
  bad_request: 400,
  invalid_email: 400,
  invalid_code: 400,
  code_expired: 400,
  too_many_attempts: 400,
  is_admin: 400,
  push_failed: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  too_large: 413,
  too_many_requests: 429,
  server_error: 500,
};

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
};

const SECURITY_HEADERS = {
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; " +
    "manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

export interface AppOptions {
  db: Database;
  auth: Auth;
  push: Push;
  admins: string[];
  otpTtlMinutes: number;
  /** Folder of the built frontend. */
  dist: string;
}

class HttpError extends Error {
  code: ErrorCode;
  constructor(code: ErrorCode) {
    super(code);
    this.code = code;
  }
}

export function createApp(options: AppOptions) {
  const { db, auth, push, admins } = options;
  const files = loadFiles(options.dist);
  const isAdmin = (email: string) => admins.includes(email);
  const describe = ({ email, lang, habits, suggestions }: UserRow): User => ({ email, lang, habits, suggestions, admin: isAdmin(email) });

  /**
   * The logged-in user. The address is checked against the list every time, so
   * removing someone takes effect at once even though tokens last a year.
   */
  function authorize(req: IncomingMessage): UserRow {
    const header = req.headers.authorization ?? "";
    const email = header.startsWith("Bearer ") ? auth.parse(header.slice(7)) : null;
    const user = email !== null && (isAdmin(email) || db.isAllowed(email)) ? db.findUser(email) : undefined;
    if (!user) throw new HttpError("unauthorized");
    return user;
  }

  function authorizeAdmin(req: IncomingMessage): UserRow {
    const user = authorize(req);
    if (!isAdmin(user.email)) throw new HttpError("forbidden");
    return user;
  }

  async function api(req: IncomingMessage, res: ServerResponse, url: URL) {
    const path = url.pathname.slice("/api/".length).split("/").map(decode);
    const route = `${req.method} ${path[0]}${path.length > 1 ? "/" + (path[0] === "auth" ? path[1] : "*".repeat(path.length - 1)) : ""}`;

    switch (route) {
      case "POST auth/request": {
        const body = await readJson(req);
        const email = normalizeEmail(body.email);
        if (!isEmail(email)) throw new HttpError("invalid_email");
        // A known user gets the email in their saved language.
        auth.request(email, db.findUser(email)?.lang ?? (isLang(body.lang) ? body.lang : "en"));
        return send(res, { ttl_minutes: options.otpTtlMinutes });
      }
      case "POST auth/verify": {
        const body = await readJson(req);
        const email = normalizeEmail(body.email);
        const token = auth.verify(email, typeof body.code === "string" ? body.code.replace(/\s/g, "") : "");
        return send(res, { token, user: describe(db.logIn(email, isLang(body.lang) ? body.lang : "en")) });
      }
      case "GET auth/me":
        return send(res, { user: describe(authorize(req)) });

      case "PATCH me": {
        const user = authorize(req);
        const body = await readJson(req);
        const lang = body.lang === undefined ? user.lang : body.lang;
        const habits = body.habits === undefined ? user.habits : parseHabits(body.habits);
        const suggestions = body.suggestions === undefined ? user.suggestions : parseSuggestions(body.suggestions);
        const isEmpty = [body.lang, body.habits, body.suggestions].every((value) => value === undefined);
        if (isEmpty || !isLang(lang) || !habits || !suggestions) throw new HttpError("bad_request");
        if (body.lang !== undefined) db.setLang(user.id, lang);
        if (body.habits !== undefined) db.setHabits(user.id, habits);
        if (body.suggestions !== undefined) db.setSuggestions(user.id, suggestions);
        return send(res, { user: describe({ ...user, lang, habits, suggestions }) });
      }

      case "GET foods/*": {
        authorize(req);
        const [, lang] = path;
        if (!isLang(lang)) throw new HttpError("not_found");
        const list = FOOD_LISTS[lang];
        // Nothing to send if the app already has this version.
        return send(res, { list: url.searchParams.get("known") === list.version ? null : list });
      }

      case "GET meals": {
        const user = authorize(req);
        const from = url.searchParams.get("from");
        const to = url.searchParams.get("to");
        if (!isDay(from) || !isDay(to) || to > addDays(from, MAX_RANGE_DAYS)) throw new HttpError("bad_request");
        return send(res, { meals: db.meals(user.id, from, to), events: db.events(user.id, from, to) });
      }
      case "PATCH meals/**": {
        const user = authorize(req);
        const [, day, slot] = path;
        const patch = parsePatch(await readJson(req));
        if (!isDay(day) || !isSlot(slot) || !patch) throw new HttpError("bad_request");
        return send(res, { meal: db.saveMeal(user.id, day, slot, patch) });
      }

      case "PUT events/*": {
        const user = authorize(req);
        const event = parseEvent(path[1], await readJson(req));
        if (!event) throw new HttpError("bad_request");
        db.saveEvent(user.id, event);
        return send(res, {});
      }
      case "DELETE events/*": {
        const user = authorize(req);
        if (!isEventId(path[1])) throw new HttpError("bad_request");
        db.removeEvent(user.id, path[1]);
        return send(res, {});
      }

      case "GET export": {
        const user = authorize(req);
        const format = url.searchParams.get("format");
        // The user's own date and time.
        const today = url.searchParams.get("today");
        const time = url.searchParams.get("time") ?? "00:00";
        const period = { from: url.searchParams.get("from"), to: url.searchParams.get("to") };
        const { from, to } = period;
        if (!isExportFormat(format) || !isDay(today) || !isTime(time)) throw new HttpError("bad_request");
        if ((from !== null && !isDay(from)) || (to !== null && !isDay(to)) || (from && to && from > to)) throw new HttpError("bad_request");
        const days = [from ?? undefined, to ?? undefined] as const;
        const diary = { meals: db.meals(user.id, ...days), events: db.events(user.id, ...days), habits: user.habits };
        const body = exportDiary(format, diary, user.lang, today, time, period);
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          "Content-Type": EXPORT_TYPES[format],
          "Content-Disposition": `attachment; filename="${exportName(format, period, today)}"`,
          "Cache-Control": "no-store",
        });
        return res.end(body);
      }

      case "GET reminders":
        authorize(req);
        return send(res, { key: push.publicKey });
      case "PUT reminders": {
        const user = authorize(req);
        const { endpoint, p256dh, auth: secret, time_zone, confirm: first } = await readJson(req);
        const keys = { endpoint, p256dh, auth: secret };
        if (!isTimeZone(time_zone)) throw new HttpError("bad_request");
        if (!isSubscription(keys)) throw new HttpError("push_failed");
        const device = { ...keys, site: req.headers.origin ?? "" };
        if (first === true && !(await confirm(push, device, user.lang))) throw new HttpError("push_failed");
        const { day, time } = clockIn(time_zone, new Date());
        db.saveDevice(user.id, { ...device, time_zone, reminded_at: `${day} ${time}` });
        return send(res, {});
      }
      case "DELETE reminders": {
        authorize(req);
        const { endpoint } = await readJson(req);
        if (typeof endpoint !== "string") throw new HttpError("bad_request");
        db.removeDevice(endpoint);
        return send(res, {});
      }

      case "GET allowed-emails":
        authorizeAdmin(req);
        return send(res, allowedEmails());
      case "POST allowed-emails": {
        const user = authorizeAdmin(req);
        const email = normalizeEmail((await readJson(req)).email);
        if (!isEmail(email)) throw new HttpError("invalid_email");
        if (!isAdmin(email)) db.allow(email, user.id);
        return send(res, allowedEmails());
      }
      case "DELETE allowed-emails/*": {
        authorizeAdmin(req);
        const email = normalizeEmail(path[1]);
        if (isAdmin(email)) throw new HttpError("is_admin");
        db.disallow(email);
        return send(res, allowedEmails());
      }
    }
    throw new HttpError("not_found");
  }

  const allowedEmails = (): AllowedEmails => ({
    admins,
    emails: db.allowedEmails().filter((email) => !isAdmin(email)),
  });

  return async function handle(req: IncomingMessage, res: ServerResponse) {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (url.pathname.startsWith("/api/")) await api(req, res, url);
      else serveFile(req, res, files.get(url.pathname));
    } catch (error) {
      if (res.headersSent) return void res.destroy();
      if (error instanceof AuthError) return sendError(res, error.code, error.retryAfter);
      if (error instanceof HttpError) return sendError(res, error.code);
      console.error(error);
      sendError(res, "server_error");
    }
  };
}

// --- helpers ---

function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    throw new HttpError("bad_request");
  }
}

function sendJson(res: ServerResponse, status: number, payload: object) {
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(payload));
}

function send(res: ServerResponse, payload: object) {
  sendJson(res, 200, { ok: true, ...payload });
}

function sendError(res: ServerResponse, code: ErrorCode, retryAfter?: number) {
  if (retryAfter !== undefined) res.setHeader("Retry-After", retryAfter);
  // The rest of an oversized upload is not worth reading.
  if (code === "too_large") res.setHeader("Connection", "close");
  sendJson(res, STATUS[code], { ok: false, error: code, retry_after: retryAfter });
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  // Requiring this type stops other websites from posting forms here.
  if (!/^application\/json\b/i.test(req.headers["content-type"] ?? "")) throw new HttpError("bad_request");
  const chunks: Buffer[] = [];
  let size = 0;
  // Keeps the connection open after a refusal, so that the client gets the answer.
  for await (const chunk of req.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError("too_large");
    chunks.push(chunk);
  }
  let value: unknown;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError("bad_request");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new HttpError("bad_request");
  return value as Record<string, unknown>;
}

interface StaticFile {
  body: Buffer;
  type: string;
  etag: string;
}

/** Read once at startup: only these exact paths can ever be served. */
function loadFiles(dist: string): Map<string, StaticFile> {
  const files = new Map<string, StaticFile>();
  for (const name of readdirSync(dist)) {
    const body = readFileSync(join(dist, name));
    const etag = `"${createHash("sha256").update(body).digest("hex").slice(0, 16)}"`;
    files.set("/" + name, { body, type: TYPES[extname(name)] ?? "application/octet-stream", etag });
  }
  const index = files.get("/index.html");
  if (!index) throw new Error(`No frontend in ${dist}: run "npm run build" first.`);
  files.set("/", index);
  return files;
}

function serveFile(req: IncomingMessage, res: ServerResponse, file: StaticFile | undefined) {
  if (!file || (req.method !== "GET" && req.method !== "HEAD")) {
    res.writeHead(404, { ...SECURITY_HEADERS, "Content-Type": "text/plain; charset=utf-8" });
    return res.end("Not found\n");
  }
  // "no-cache" makes browsers check for a new version every time, otherwise the
  // service worker could be filled with old files.
  const headers = { ...SECURITY_HEADERS, "Cache-Control": "no-cache", ETag: file.etag };
  if (req.headers["if-none-match"] === file.etag) {
    res.writeHead(304, headers);
    return res.end();
  }
  res.writeHead(200, { ...headers, "Content-Type": file.type, "Content-Length": file.body.length });
  res.end(req.method === "HEAD" ? undefined : file.body);
}
