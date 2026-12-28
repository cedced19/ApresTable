import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { Auth } from "../server/auth.ts";
import { Database } from "../server/db.ts";
import { Push } from "../server/push.ts";
import { createApp } from "../server/routes.ts";
import { DEFAULT_SUGGESTIONS, LANGS } from "../shared/api.ts";
import { DEFAULT_HABITS } from "../shared/habits.ts";

const ADMIN = "admin@example.com";
const folder = mkdtempSync(join(tmpdir(), "aprestable-"));
const db = new Database(":memory:");
const codes = new Map<string, { code: string; lang: string }>();
const clock = { now: Date.now() };
const pushed: string[] = [];
let pushStatus = 201;
const push = new Push(db.pushKey(), async (url) => {
  pushed.push(String(url));
  return new Response("", { status: pushStatus });
});
let base = "";

writeFileSync(join(folder, "index.html"), "<!doctype html><title>ApresTable</title>");
writeFileSync(join(folder, "app.js"), "1;");
const auth = new Auth({
  jwtSecret: "a-secret-used-only-by-these-tests-0123456789",
  otpTtlMinutes: 5,
  tokenValidityHours: 24,
  isAllowed: (email) => email === ADMIN || db.isAllowed(email),
  mailer: async (to, code, lang) => void codes.set(to, { code, lang }),
  now: () => clock.now,
});
const server = createServer(createApp({ db, auth, push, admins: [ADMIN], otpTtlMinutes: 5, dist: folder }));

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => {
  server.close();
  server.closeAllConnections();
  db.close();
  rmSync(folder, { recursive: true, force: true });
});

async function call(method: string, path: string, token?: string, body?: unknown) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(body !== undefined && { "Content-Type": "application/json" }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  return { status: response.status, data: (await response.json()) as any };
}

async function logIn(email: string, lang = "fr"): Promise<string> {
  clock.now += 13 * 60_000; // stays under one code per minute and five per hour
  assert.equal((await call("POST", "/api/auth/request", undefined, { email, lang })).status, 200);
  const { code } = codes.get(email.trim().toLowerCase())!;
  const { status, data } = await call("POST", "/api/auth/verify", undefined, { email, code, lang });
  assert.equal(status, 200);
  return data.token;
}

test("the whole login, with the first language remembered", async () => {
  const token = await logIn("  Admin@Example.com ", "fr");
  assert.deepEqual((await call("GET", "/api/auth/me", token)).data, {
    ok: true, user: { email: ADMIN, lang: "fr", habits: DEFAULT_HABITS, suggestions: DEFAULT_SUGGESTIONS, admin: true },
  });
  await logIn(ADMIN, "en");
  assert.equal(codes.get(ADMIN)!.lang, "fr", "the email uses the saved language");
  assert.equal((await call("GET", "/api/auth/me", token)).data.user.lang, "fr");
  assert.equal((await call("PATCH", "/api/me", token, { lang: "en" })).data.user.lang, "en");
  assert.equal((await call("GET", "/api/auth/me", token)).data.user.lang, "en");
  assert.equal((await call("PATCH", "/api/me", token, { lang: "de" })).status, 400);
  const habits = { ...DEFAULT_HABITS, dinner: { time: "20:30", skipped: [["2026-12-01", null]] } };
  const { user } = (await call("PATCH", "/api/me", token, { habits })).data;
  assert.deepEqual([user.lang, user.habits], ["en", habits], "the habits change without the language");
  assert.deepEqual((await call("PATCH", "/api/me", token, { lang: "fr" })).data.user.habits, habits);
  for (const wrong of [{}, { habits: null }, { lang: null }, { habits: { ...habits, brunch: habits.dinner } }, { lang: "en", habits: {} }]) {
    assert.equal((await call("PATCH", "/api/me", token, wrong)).status, 400, JSON.stringify(wrong));
  }
  const { data } = await call("GET", "/api/auth/me", token);
  assert.deepEqual([data.user.lang, data.user.habits], ["fr", habits]);
});

test("the suggestions can be chosen, and a list of common foods is only sent when it is new", async () => {
  const token = await logIn(ADMIN);
  const { user } = (await call("PATCH", "/api/me", token, { suggestions: { on: true, common: false } })).data;
  assert.deepEqual(user.suggestions, { on: true, common: false });
  assert.deepEqual((await call("GET", "/api/auth/me", token)).data.user.suggestions, { on: true, common: false });
  for (const wrong of [null, {}, { on: true }, { on: 1, common: true }, { on: true, common: true, all: true }, true]) {
    assert.equal((await call("PATCH", "/api/me", token, { suggestions: wrong })).status, 400, JSON.stringify(wrong));
  }
  for (const lang of LANGS) {
    const { list } = (await call("GET", `/api/foods/${lang}`, token)).data;
    assert.match(list.foods, /# breakfast\n/);
    assert.equal((await call("GET", `/api/foods/${lang}?known=${list.version}`, token)).data.list, null);
    assert.equal((await call("GET", `/api/foods/${lang}?known=old`, token)).data.list.version, list.version);
  }
  assert.equal((await call("GET", "/api/foods/de", token)).status, 404);
  assert.equal((await call("GET", "/api/foods/fr")).status, 401);
});

test("asking for a code says nothing about who is allowed", async () => {
  const stranger = await call("POST", "/api/auth/request", undefined, { email: "stranger@example.com" });
  assert.deepEqual(stranger, { status: 200, data: { ok: true, ttl_minutes: 5 } });
  assert.ok(!codes.has("stranger@example.com"));
  const again = await call("POST", "/api/auth/request", undefined, { email: "stranger@example.com" });
  assert.equal(again.status, 429);
  assert.ok(again.data.retry_after > 0 && again.data.retry_after <= 60);
  assert.equal((await call("POST", "/api/auth/request", undefined, { email: "nope" })).data.error, "invalid_email");
});

test("every private route needs a valid token, sent in the header", async () => {
  const routes = [
    ["GET", "/api/auth/me"], ["PATCH", "/api/me"], ["GET", "/api/meals?from=2026-12-01&to=2026-12-31"],
    ["GET", "/api/reminders"], ["PUT", "/api/reminders"], ["DELETE", "/api/reminders"],
    ["PATCH", "/api/meals/2026-12-28/lunch"], ["GET", "/api/export?format=json&today=2026-12-28"],
    ["GET", "/api/allowed-emails"], ["POST", "/api/allowed-emails"], ["DELETE", "/api/allowed-emails/a@example.com"],
  ] as const;
  const token = await logIn(ADMIN);
  for (const [method, path] of routes) {
    assert.equal((await call(method, path)).status, 401, path);
    assert.equal((await call(method, path, "a.b.c")).status, 401, path);
    const inUrl = `${path}${path.includes("?") ? "&" : "?"}token=${token}`;
    assert.equal((await call(method, inUrl)).status, 401, `${path} with the token in the URL`);
  }
});

test("only administrators manage the list, and removing someone blocks them at once", async () => {
  const admin = await logIn(ADMIN);
  assert.deepEqual((await call("POST", "/api/allowed-emails", admin, { email: " Guest@Example.com" })).data, {
    ok: true, admins: [ADMIN], emails: ["guest@example.com"],
  });
  const guest = await logIn("guest@example.com", "en");
  assert.equal((await call("GET", "/api/auth/me", guest)).data.user.admin, false);
  assert.equal((await call("GET", "/api/allowed-emails", guest)).status, 403);
  assert.equal((await call("POST", "/api/allowed-emails", guest, { email: "x@example.com" })).status, 403);
  assert.equal((await call("DELETE", `/api/allowed-emails/${ADMIN}`, guest)).status, 403);
  assert.equal((await call("DELETE", `/api/allowed-emails/${ADMIN}`, admin)).data.error, "is_admin");
  assert.equal((await call("POST", "/api/allowed-emails", admin, { email: "not an email" })).data.error, "invalid_email");

  await call("PATCH", "/api/meals/2026-12-28/lunch", guest, { food: "gardé" });
  assert.deepEqual((await call("DELETE", "/api/allowed-emails/guest%40example.com", admin)).data.emails, []);
  assert.equal((await call("GET", "/api/auth/me", guest)).status, 401);

  await call("POST", "/api/allowed-emails", admin, { email: "guest@example.com" });
  const meals = await call("GET", "/api/meals?from=2026-12-28&to=2026-12-28", guest);
  assert.equal(meals.data.meals[0].food, "gardé", "meals come back with the address");
});

test("meals are saved, read, merged, cleared, and private", async () => {
  const admin = await logIn(ADMIN);
  await call("POST", "/api/allowed-emails", admin, { email: "other@example.com" });
  const other = await logIn("other@example.com");
  const path = "/api/meals/2026-11-02/dinner";
  const range = "/api/meals?from=2026-11-01&to=2026-11-30";

  assert.equal((await call("PATCH", path, admin, { food: "<b>gratin</b>" })).data.meal.food, "<b>gratin</b>");
  assert.equal((await call("PATCH", path, admin, { feeling: 5 })).data.meal.food, "<b>gratin</b>");
  assert.equal((await call("GET", range, admin)).data.meals.length, 1);
  assert.deepEqual((await call("GET", range, other)).data.meals, []);
  assert.doesNotMatch(await exported("json", other), /gratin/);
  assert.match(await exported("json", admin), /gratin/);
  assert.equal((await call("PATCH", path, admin, { food: "", feeling: null })).data.meal, null);
  assert.deepEqual((await call("GET", range, admin)).data.meals, []);

  async function exported(format: string, token: string) {
    const response = await fetch(`${base}/api/export?format=${format}&today=2026-12-28`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(response.headers.get("content-disposition"), `attachment; filename="aprestable-2026-12-28.${format}"`);
    return response.text();
  }
});

test("symptoms and stools are added, read, deleted, and private", async () => {
  const admin = await logIn(ADMIN);
  await call("POST", "/api/allowed-emails", admin, { email: "third@example.com" });
  const other = await logIn("third@example.com");
  const range = "/api/meals?from=2026-10-05&to=2026-10-05";
  const symptom = { kind: "symptom", day: "2026-10-05", time: "14:10", time_prefilled: true, symptom: "nausea", intensity: 7 };
  assert.equal((await call("PUT", "/api/events/x-1", admin, symptom)).status, 200);
  assert.equal((await call("PUT", "/api/events/x-1", admin, symptom)).status, 200, "sent twice");
  assert.deepEqual((await call("GET", range, admin)).data.events, [{ id: "x-1", ...symptom }]);
  assert.equal((await call("PUT", "/api/events/x-1", admin, { ...symptom, intensity: 2 })).status, 200);
  assert.equal((await call("PUT", "/api/events/x-1", other, { ...symptom, intensity: 9 })).status, 200, "their own, with the same id");
  assert.deepEqual((await call("GET", range, admin)).data.events, [{ id: "x-1", ...symptom, intensity: 2 }]);
  assert.equal((await call("DELETE", "/api/events/x-1", other)).status, 200);
  assert.deepEqual((await call("GET", range, other)).data.events, []);
  assert.equal((await call("DELETE", "/api/events/x-1", other)).status, 200);
  assert.equal((await call("GET", range, admin)).data.events.length, 1, "someone else cannot delete it");
  assert.equal((await call("DELETE", "/api/events/x-1", admin)).status, 200);
  assert.deepEqual((await call("GET", range, admin)).data.events, []);

  assert.equal((await call("PUT", "/api/events/x-2", admin, { ...symptom, intensity: 11 })).status, 400);
  assert.equal((await call("PUT", "/api/events/X", admin, symptom)).status, 400);
  assert.equal((await call("DELETE", "/api/events/X", admin)).status, 400);
  assert.equal((await call("PUT", "/api/events/x-2", "wrong", symptom)).status, 401);
  assert.equal((await call("DELETE", "/api/events/x-2", "wrong")).status, 401);
});

test("an export can be limited to a period", async () => {
  const token = await logIn(ADMIN);
  const days = ["2026-08-01", "2026-08-15", "2026-08-31"];
  for (const day of days) {
    await call("PATCH", `/api/meals/${day}/lunch`, token, { food: "riz" });
    await call("PUT", `/api/events/run-${day}`, token, { kind: "activity", day, time: "18:00", time_prefilled: true, activity: "running", duration_minutes: 30 });
  }
  const exported = async (query: string) => {
    const response = await fetch(`${base}/api/export?format=json&today=2026-12-28${query}`, { headers: { Authorization: `Bearer ${token}` } });
    const { meals, activities } = JSON.parse(await response.text());
    assert.deepEqual(meals.map((meal: { day: string }) => meal.day), activities.map((activity: { day: string }) => activity.day));
    return [response.headers.get("content-disposition")!.match(/"(.+)"/)![1], ...meals.map((meal: { day: string }) => meal.day)];
  };
  assert.deepEqual(await exported(""), ["aprestable-2026-12-28.json", ...days]);
  assert.deepEqual(await exported("&from=2026-08-15&to=2026-08-31"), ["aprestable-2026-08-15_2026-08-31.json", days[1], days[2]], "both ends are included");
  assert.deepEqual(await exported("&from=2026-08-02"), ["aprestable-2026-08-02_2026-12-28.json", days[1], days[2]]);
  assert.deepEqual(await exported("&to=2026-08-15"), ["aprestable-2026-08-15.json", days[0], days[1]]);
  assert.deepEqual(await exported("&from=2026-09-01&to=2026-09-01"), ["aprestable-2026-09-01_2026-09-01.json"]);
  for (const query of ["&from=2026-08-31&to=2026-08-01", "&from=2026-02-30", "&to=", "&to=x"]) {
    assert.equal((await call("GET", "/api/export?format=json&today=2026-12-28" + query, token)).status, 400, query);
  }
  for (const day of days) {
    await call("PATCH", `/api/meals/${day}/lunch`, token, { food: "" });
    await call("DELETE", `/api/events/run-${day}`, token);
  }
});

test("invalid data is refused", async () => {
  const token = await logIn(ADMIN);
  for (const [path, body] of [
    ["/api/meals/2026-02-30/lunch", { food: "x" }], ["/api/meals/2026-12-28/snack", { food: "x" }],
    ["/api/meals/2026-12-28/lunch", { feeling: 9 }], ["/api/meals/2026-12-28/lunch", { sleep_hours: 25 }],
    ["/api/meals/2026-12-28/lunch", { time: "25:00" }],
    ["/api/meals/2026-12-28/lunch", { food: "x".repeat(4001) }], ["/api/meals/2026-12-28/lunch", {}],
    ["/api/meals/2026-12-28/lunch", { user_id: 1 }], ["/api/meals/%E0%A4%A/lunch", { food: "x" }],
  ] as const) assert.equal((await call("PATCH", path, token, body)).status, 400, path);

  for (const query of ["", "?from=2026-12-01", "?from=a&to=b", "?from=2020-01-01&to=2026-12-31"]) {
    assert.equal((await call("GET", "/api/meals" + query, token)).status, 400, query);
  }
  assert.equal((await call("GET", "/api/export?format=xml&today=2026-12-28", token)).status, 400);
  assert.equal((await call("GET", "/api/export?format=csv&today=2026-12-28&time=25:00", token)).status, 400);
  assert.equal((await call("PATCH", "/api/me", token, { padding: "x".repeat(70_000) })).status, 413);
  assert.equal((await call("GET", "/api/nothing", token)).status, 404);

  const form = await fetch(base + "/api/auth/request", { method: "POST", body: JSON.stringify({ email: ADMIN }) });
  assert.equal(form.status, 400, "only JSON requests are accepted");
});

test("files are served with safety headers and nothing else is reachable", async () => {
  const page = await fetch(base + "/");
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-security-policy")!, /script-src 'self'/);
  assert.equal(page.headers.get("cache-control"), "no-cache");
  const etag = page.headers.get("etag")!;
  assert.equal((await fetch(base + "/", { headers: { "If-None-Match": etag } })).status, 304);
  for (const path of ["/config.json", "/../config.json", "/..%2fconfig.json", "/data/aprestable.db", "/server/main.ts"]) {
    assert.equal((await fetch(base + path)).status, 404, path);
  }
});

test("a device can be registered for reminders, and removed", async (context) => {
  context.mock.method(console, "error", () => {});
  const token = await logIn(ADMIN, "fr");
  const { key } = (await call("GET", "/api/reminders", token)).data;
  assert.equal(key, push.publicKey);
  const device = {
    endpoint: "https://fcm.googleapis.com/fcm/send/abc", auth: "BTBZMqHH6r4Tts7J_aSIgg", time_zone: "Europe/Paris",
    p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  };
  const save = (changes: object) => call("PUT", "/api/reminders", token, { ...device, ...changes });
  assert.equal((await save({ confirm: true })).status, 200);
  assert.deepEqual(pushed, [device.endpoint], "a first notification proves that it works");
  assert.equal((await save({ confirm: false })).status, 200);
  assert.equal(pushed.length, 1);
  assert.deepEqual(db.devices().map(({ endpoint, user }) => [endpoint, user.email]), [[device.endpoint, ADMIN]]);

  pushStatus = 403;
  const other = "https://fcm.googleapis.com/fcm/send/other";
  assert.equal((await save({ endpoint: other, confirm: true })).data.error, "push_failed");
  assert.equal((await save({ endpoint: "https://localhost/x", confirm: true })).data.error, "push_failed");
  assert.equal((await save({ time_zone: "Nowhere" })).status, 400);
  assert.equal(db.devices().length, 1);
  assert.equal(pushed.length, 2, "nothing is ever sent to an unknown service");

  assert.equal((await call("DELETE", "/api/reminders", token, { endpoint: device.endpoint })).status, 200);
  assert.deepEqual(db.devices(), []);
});
