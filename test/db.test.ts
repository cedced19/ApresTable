import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { Database } from "../server/db.ts";
import type { DayEvent } from "../shared/events.ts";
import { DEFAULT_HABITS, setUsuallySkipped } from "../shared/habits.ts";
import type { Slot } from "../shared/meals.ts";

function withUsers() {
  const db = new Database(":memory:");
  return { db, ana: db.logIn("ana@example.com", "fr"), bob: db.logIn("bob@example.com", "en") };
}

test("the account is created once and keeps its language", () => {
  const { db, ana } = withUsers();
  const again = db.logIn("ana@example.com", "en");
  assert.equal(again.id, ana.id);
  assert.equal(again.lang, "fr");
  db.setLang(ana.id, "en");
  assert.equal(db.findUser("ana@example.com")?.lang, "en");
  assert.equal(db.findUser("bob@example.com")?.lang, "en");
});

test("a meal starts from its default values and changes add up", () => {
  const { db, ana } = withUsers();
  assert.deepEqual(db.saveMeal(ana.id, "2026-12-28", "breakfast", { food: "café" }), {
    day: "2026-12-28", slot: "breakfast", food: "café", feeling: null, feeling_note: "",
    external_sickness: false, sleep_hours: 8, skipped: null, time: null, time_prefilled: false,
  });
  db.saveMeal(ana.id, "2026-12-28", "breakfast", { feeling: 4, sleep_hours: 6.5 });
  const [meal] = db.meals(ana.id, "2026-12-28", "2026-12-28");
  assert.equal(meal?.food, "café", "a change to one field must not erase the others");
  assert.equal(meal?.feeling, 4);
  assert.equal(meal?.sleep_hours, 6.5);
});

test("the time is only stored when the user sets it", () => {
  const { db, ana } = withUsers();
  const save = (patch: object) => db.saveMeal(ana.id, "2026-12-28", "lunch", patch);
  assert.equal(save({ food: "soupe" })?.time, null);
  assert.equal(save({ time: "12:00" })?.time, "12:00");
  assert.equal(save({ feeling: 3 })?.time, "12:00");
  assert.equal(save({ time: null })?.time, null);
});

test("a skipped meal is kept, and can be taken back", () => {
  const { db, ana } = withUsers();
  const save = (patch: object) => db.saveMeal(ana.id, "2026-12-28", "lunch", patch);
  assert.equal(save({ skipped: true })?.skipped, true);
  assert.equal(save({ feeling: 3 })?.skipped, true);
  assert.equal(save({ skipped: false, feeling: null })?.skipped, false);
  assert.equal(save({ skipped: null }), null);
});

test("each account has its own habits", () => {
  const { db, ana } = withUsers();
  assert.deepEqual(ana.habits, DEFAULT_HABITS);
  const habits = { ...DEFAULT_HABITS, lunch: { ...setUsuallySkipped(DEFAULT_HABITS.lunch, true, "2026-12-28"), time: "13:15" } };
  db.setHabits(ana.id, habits);
  assert.deepEqual(db.findUser("ana@example.com")?.habits, habits);
  assert.deepEqual(db.logIn("ana@example.com", "fr").habits, habits);
  assert.deepEqual(db.findUser("bob@example.com")?.habits, DEFAULT_HABITS);
});

test("a browser belongs to the last account that turned reminders on, with the key kept", () => {
  const { db, ana, bob } = withUsers();
  const phone = { endpoint: "https://fcm.googleapis.com/a", p256dh: "p", auth: "a", site: "", time_zone: "Europe/Paris", reminded_at: "2026-12-28 09:00" };
  db.saveDevice(ana.id, phone);
  db.saveDevice(ana.id, { ...phone, endpoint: "https://fcm.googleapis.com/b" });
  db.saveDevice(bob.id, { ...phone, time_zone: "America/New_York" });
  assert.deepEqual(db.devices().map(({ user, time_zone }) => [user.email, time_zone]).sort(), [["ana@example.com", "Europe/Paris"], ["bob@example.com", "America/New_York"]]);
  assert.deepEqual(db.devices()[0]!.user.habits, DEFAULT_HABITS);
  db.removeDevice(phone.endpoint);
  assert.equal(db.devices().length, 1);
  assert.equal(db.pushKey(), db.pushKey());
});

test("a time filled in by the app is remembered as such, and is not an answer", () => {
  const { db, ana } = withUsers();
  const save = (patch: object) => db.saveMeal(ana.id, "2026-12-28", "snack-a", patch);
  save({ food: "pomme", time: "16:12", time_prefilled: true });
  const [snack] = db.meals(ana.id);
  assert.deepEqual([snack?.time, snack?.time_prefilled], ["16:12", true]);
  assert.equal(save({ time: "16:00", time_prefilled: false })?.time_prefilled, false);
  assert.notEqual(save({ food: "" }), null, "a time chosen by the user is kept");
  save({ time: "16:12", time_prefilled: true });
  assert.deepEqual(db.meals(ana.id), []);
});

test("a database made by the first version keeps its meals", () => {
  const folder = mkdtempSync(join(tmpdir(), "aprestable-"));
  try {
    const path = join(folder, "old.db");
    const old = new DatabaseSync(path);
    old.exec(`
      CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, lang TEXT NOT NULL, created_at TEXT NOT NULL, last_login_at TEXT NOT NULL) STRICT;
      CREATE TABLE allowed_emails (email TEXT PRIMARY KEY, added_by INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL) STRICT;
      CREATE TABLE meals (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL, slot TEXT NOT NULL,
        food TEXT NOT NULL DEFAULT '', feeling INTEGER, feeling_note TEXT NOT NULL DEFAULT '',
        external_sickness INTEGER NOT NULL DEFAULT 0, sleep_hours REAL NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (user_id, day, slot)
      ) STRICT, WITHOUT ROWID;
      INSERT INTO users VALUES (1, 'ana@example.com', 'fr', 'x', 'x');
      INSERT INTO meals VALUES (1, '2026-12-28', 'breakfast', 'café', 4, 'bien', 0, 7.5, 'x', 'x');
      PRAGMA user_version = 1;`);
    old.close();
    for (let opening = 0; opening < 2; opening++) {
      const db = new Database(path);
      assert.deepEqual(db.meals(1), [{
        day: "2026-12-28", slot: "breakfast", food: "café", feeling: 4, feeling_note: "bien",
        external_sickness: false, sleep_hours: 7.5, skipped: null, time: null, time_prefilled: false,
      }]);
      assert.deepEqual(db.findUser("ana@example.com")?.habits, DEFAULT_HABITS);
      db.saveMeal(1, "2026-12-28", "snack-a", { food: "pomme" });
      db.saveMeal(1, "2026-12-28", "snack-a", { food: "" });
      db.close();
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

for (const version of [8, 10]) test(`version ${version}, before new kinds of events, keeps its own`, () => {
  const folder = mkdtempSync(join(tmpdir(), "aprestable-"));
  const path = join(folder, "old.db");
  try {
    const pill: DayEvent = { id: "p", kind: "medication", day: "2026-12-28", time: "15:00", time_prefilled: false, medication: "Smecta" };
    const events: DayEvent[] = [
      { id: "a", kind: "stool", day: "2026-12-27", time: "09:05", time_prefilled: true, stool_type: 7, stool_note: "remarque" },
      { id: "b", kind: "symptom", day: "2026-12-28", time: "14:10", time_prefilled: false, symptom: "nausea", intensity: 4 },
      ...(version === 10 ? [pill] : []),
    ];
    const first = new Database(path);
    const ana = first.logIn("ana@example.com", "fr");
    for (const event of events) first.saveEvent(ana.id, event);
    first.close();
    // Back to the table of that version.
    const [column, name] = version === 10 ? ["medication TEXT,", "medication,"] : ["", ""];
    const old = new DatabaseSync(path);
    old.exec(`
      CREATE TABLE old (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, id TEXT NOT NULL, day TEXT NOT NULL,
        time TEXT NOT NULL, symptom TEXT, intensity INTEGER, stool_type INTEGER, stool_note TEXT, ${column} created_at TEXT NOT NULL,
        time_prefilled INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (user_id, id)
      ) STRICT, WITHOUT ROWID;
      INSERT INTO old SELECT user_id, id, day, time, symptom, intensity, stool_type, stool_note, ${name} created_at, time_prefilled FROM events;
      DROP TABLE events; ALTER TABLE old RENAME TO events; CREATE INDEX events_by_day ON events (user_id, day);
      ${version === 10 ? "" : "ALTER TABLE users DROP COLUMN suggestions;"}
      PRAGMA user_version = ${version};`);
    old.close();
    const db = new Database(path);
    assert.deepEqual(db.events(ana.id), events);
    db.saveEvent(ana.id, { id: "c", kind: "medication", day: "2026-12-29", time: "08:00", time_prefilled: true, medication: "Smecta" });
    db.saveEvent(ana.id, { id: "d", kind: "activity", day: "2026-12-29", time: "09:00", time_prefilled: true, activity: "walking", duration_minutes: null });
    assert.equal(db.events(ana.id).length, events.length + 2);
    db.close();
  } finally {
    rmSync(folder, { recursive: true });
  }
});

test("a day can have several snacks, listed after the meals and by time", () => {
  const { db, ana } = withUsers();
  const save = (slot: Slot, patch: object) => db.saveMeal(ana.id, "2026-12-28", slot, patch);
  save("snack-a", { food: "sans heure" });
  save("snack-c", { food: "goûter", time: "16:00" });
  save("dinner", { food: "soupe" });
  save("snack-b", { food: "matin", time: "10:00" });
  assert.deepEqual(db.meals(ana.id).map((meal) => meal.food), ["soupe", "matin", "goûter", "sans heure"]);
  assert.equal(save("snack-b", { food: "", time: null }), null);
  assert.equal(db.meals(ana.id).length, 3);
  assert.throws(() => save("brunch" as Slot, { food: "x" }), /CHECK/);
});

test("every kind of event is recorded once, can be corrected, and is private", () => {
  const { db, ana, bob } = withUsers();
  const symptom: DayEvent = { id: "b", kind: "symptom", day: "2026-12-28", time: "14:10", time_prefilled: true, symptom: "Vertiges", intensity: 4 };
  const stool: DayEvent = { id: "a", kind: "stool", day: "2026-12-28", time: "09:05", time_prefilled: true, stool_type: 7, stool_note: "" };
  db.saveEvent(ana.id, symptom);
  db.saveEvent(ana.id, stool);
  db.saveEvent(bob.id, { ...symptom, intensity: 1 });
  assert.deepEqual(db.events(ana.id, "2026-12-28", "2026-12-28"), [stool, symptom]);
  // Everything can be corrected but the day and the kind, and only one's own.
  const better: DayEvent = { ...symptom, time: "08:30", time_prefilled: false, symptom: "nausea", intensity: 9 };
  const softer: DayEvent = { ...stool, stool_type: 1, stool_note: "sec" };
  db.saveEvent(ana.id, { ...better, day: "2026-12-30" });
  db.saveEvent(ana.id, softer);
  db.saveEvent(ana.id, { ...symptom, id: "a" });
  db.saveEvent(ana.id, { ...stool, id: "b" });
  assert.deepEqual(db.events(ana.id), [better, softer]);
  assert.deepEqual(db.events(bob.id), [{ ...symptom, intensity: 1 }]);
  assert.deepEqual(db.events(ana.id, "2026-12-29", "2026-12-30"), []);
  db.removeEvent(bob.id, "a");
  db.removeEvent(ana.id, "b");
  assert.deepEqual([db.events(ana.id), db.events(bob.id).length], [[softer], 1]);
  assert.throws(() => db.saveEvent(ana.id, { ...stool, id: "c", stool_type: 8 as 7 }), /CHECK/);

  const pill: DayEvent = { id: "m", kind: "medication", day: "2026-12-28", time: "10:00", time_prefilled: true, medication: "Smecta" };
  db.saveEvent(ana.id, pill);
  db.saveEvent(ana.id, { ...pill, id: "a" });
  db.saveEvent(ana.id, { ...stool, id: "m" });
  db.saveEvent(ana.id, { ...symptom, id: "m" });
  assert.deepEqual(db.events(ana.id), [softer, pill], "its kind cannot change");
  db.saveEvent(ana.id, { ...pill, time: "11:00", time_prefilled: false, medication: "Paracétamol 1 g" });
  assert.deepEqual(db.events(ana.id)[1], { ...pill, time: "11:00", time_prefilled: false, medication: "Paracétamol 1 g" });

  const walk: DayEvent = { id: "w", kind: "activity", day: "2026-12-29", time: "18:00", time_prefilled: true, activity: "walking", duration_minutes: 30 };
  db.saveEvent(ana.id, walk);
  for (const other of [pill, symptom, stool]) db.saveEvent(ana.id, { ...other, id: "w" });
  db.saveEvent(ana.id, { ...walk, id: "m" });
  assert.deepEqual([db.events(ana.id).at(-1), db.events(ana.id)[1]!.kind], [walk, "medication"], "its kind cannot change");
  db.saveEvent(ana.id, { ...walk, activity: "Jardinage", duration_minutes: null });
  assert.deepEqual(db.events(ana.id, "2026-12-29"), [{ ...walk, activity: "Jardinage", duration_minutes: null }]);
  assert.throws(() => db.saveEvent(ana.id, { ...walk, id: "z", duration_minutes: 1000 }), /CHECK/);
});

test("clearing a meal removes it", () => {
  const { db, ana } = withUsers();
  db.saveMeal(ana.id, "2026-12-28", "lunch", { food: "soupe", feeling: 2 });
  assert.notEqual(db.saveMeal(ana.id, "2026-12-28", "lunch", { food: "" }), null);
  assert.equal(db.saveMeal(ana.id, "2026-12-28", "lunch", { feeling: null }), null);
  assert.deepEqual(db.meals(ana.id), []);
});

test("meals come out in the order they are eaten", () => {
  const { db, ana } = withUsers();
  for (const slot of ["dinner", "lunch", "breakfast"] as const) db.saveMeal(ana.id, "2026-12-28", slot, { food: slot });
  db.saveMeal(ana.id, "2026-12-27", "dinner", { food: "veille" });
  assert.deepEqual(db.meals(ana.id).map((meal) => meal.food), ["veille", "breakfast", "lunch", "dinner"]);
});

test("a user can never read or change the meals of another", () => {
  const { db, ana, bob } = withUsers();
  db.saveMeal(ana.id, "2026-12-28", "dinner", { food: "secret" });
  assert.deepEqual(db.meals(bob.id), []);
  db.saveMeal(bob.id, "2026-12-28", "dinner", { food: "autre" });
  db.saveMeal(bob.id, "2026-12-28", "dinner", { food: "" });
  assert.deepEqual(db.meals(ana.id).map((meal) => meal.food), ["secret"]);
});

test("allowed addresses can be added twice and removed", () => {
  const { db, ana } = withUsers();
  db.allow("new@example.com", ana.id);
  db.allow("new@example.com", ana.id);
  assert.deepEqual(db.allowedEmails(), ["new@example.com"]);
  assert.ok(db.isAllowed("new@example.com"));
  db.disallow("new@example.com");
  assert.ok(!db.isAllowed("new@example.com"));
});

test("data is still there after reopening the file", () => {
  const folder = mkdtempSync(join(tmpdir(), "aprestable-"));
  try {
    const path = join(folder, "sub", "test.db");
    const first = new Database(path);
    first.saveMeal(first.logIn("ana@example.com", "fr").id, "2026-12-28", "lunch", { food: "crêpes" });
    first.close();
    const second = new Database(path);
    assert.equal(second.meals(second.findUser("ana@example.com")!.id)[0]?.food, "crêpes");
    second.close();
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
