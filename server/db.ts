// Every SQL query of the project is in this file.

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { DayEvent, StoolType } from "../shared/events.ts";
import { DEFAULT_SUGGESTIONS, type Lang, type SuggestionSettings } from "../shared/api.ts";
import { DEFAULT_HABITS, type Habits } from "../shared/habits.ts";
import { newPushKey, type Subscription } from "./push.ts";
import { emptyMeal, isEmpty, type Feeling, type Meal, type MealPatch, type Slot } from "../shared/meals.ts";

export interface UserRow {
  id: number;
  email: string;
  lang: Lang;
  habits: Habits;
  suggestions: SuggestionSettings;
}

/** A browser that wants reminders. */
export interface DeviceRow extends Subscription {
  time_zone: string;
  /** "YYYY-MM-DD HH:MM" on the clock of the device: nothing earlier is left to remind. */
  reminded_at: string;
  user: UserRow;
}

/** One entry per schema version. Never edit an entry already deployed: add one. */
const MIGRATIONS = [
  `
  CREATE TABLE users (
    id            INTEGER PRIMARY KEY,
    email         TEXT NOT NULL UNIQUE,
    lang          TEXT NOT NULL CHECK (lang IN ('fr','en')),
    created_at    TEXT NOT NULL,
    last_login_at TEXT NOT NULL
  ) STRICT;

  CREATE TABLE allowed_emails (
    email      TEXT PRIMARY KEY,
    added_by   INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL
  ) STRICT;

  CREATE TABLE meals (
    user_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day               TEXT NOT NULL,
    slot              TEXT NOT NULL CHECK (slot IN ('breakfast','lunch','dinner')),
    food              TEXT NOT NULL DEFAULT '',
    feeling           INTEGER CHECK (feeling BETWEEN 1 AND 5),
    feeling_note      TEXT NOT NULL DEFAULT '',
    external_sickness INTEGER NOT NULL DEFAULT 0 CHECK (external_sickness IN (0,1)),
    sleep_hours       REAL NOT NULL DEFAULT 0 CHECK (sleep_hours BETWEEN 0 AND 24),
    created_at        TEXT NOT NULL,
    updated_at        TEXT NOT NULL,
    PRIMARY KEY (user_id, day, slot)
  ) STRICT, WITHOUT ROWID;
  `,
  // Time of the meal, NULL as long as the user has not set it.
  `ALTER TABLE meals ADD COLUMN time TEXT CHECK (time GLOB '[0-2][0-9]:[0-5][0-9]');`,
  // Snacks, as many as wanted per day: 'snack-…'. SQLite cannot change a CHECK,
  // so the table is copied into a new one.
  `
  CREATE TABLE meals_new (
    user_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day               TEXT NOT NULL,
    slot              TEXT NOT NULL CHECK (slot IN ('breakfast','lunch','dinner') OR slot GLOB 'snack-?*'),
    food              TEXT NOT NULL DEFAULT '',
    feeling           INTEGER CHECK (feeling BETWEEN 1 AND 5),
    feeling_note      TEXT NOT NULL DEFAULT '',
    external_sickness INTEGER NOT NULL DEFAULT 0 CHECK (external_sickness IN (0,1)),
    sleep_hours       REAL NOT NULL DEFAULT 0 CHECK (sleep_hours BETWEEN 0 AND 24),
    time              TEXT CHECK (time GLOB '[0-2][0-9]:[0-5][0-9]'),
    created_at        TEXT NOT NULL,
    updated_at        TEXT NOT NULL,
    PRIMARY KEY (user_id, day, slot)
  ) STRICT, WITHOUT ROWID;
  INSERT INTO meals_new (user_id, day, slot, food, feeling, feeling_note, external_sickness, sleep_hours, time, created_at, updated_at)
    SELECT user_id, day, slot, food, feeling, feeling_note, external_sickness, sleep_hours, time, created_at, updated_at FROM meals;
  DROP TABLE meals;
  ALTER TABLE meals_new RENAME TO meals;
  `,
  // The time of a new snack is filled in by the app: 1 until the user changes it.
  `ALTER TABLE meals ADD COLUMN time_prefilled INTEGER NOT NULL DEFAULT 0 CHECK (time_prefilled IN (0,1));`,
  // Symptoms and stools: a row is either one or the other.
  `
  CREATE TABLE events (
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id         TEXT NOT NULL,
    day        TEXT NOT NULL,
    time       TEXT NOT NULL CHECK (time GLOB '[0-2][0-9]:[0-5][0-9]'),
    symptom    TEXT,
    intensity  INTEGER CHECK (intensity BETWEEN 1 AND 10),
    stool_type INTEGER CHECK (stool_type BETWEEN 1 AND 7),
    stool_note TEXT,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, id),
    CHECK (
      (symptom IS NOT NULL AND intensity IS NOT NULL AND stool_type IS NULL AND stool_note IS NULL) OR
      (symptom IS NULL AND intensity IS NULL AND stool_type IS NOT NULL AND stool_note IS NOT NULL)
    )
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX events_by_day ON events (user_id, day);
  `,
  // Until then, their time was always the one at which they were noted.
  `ALTER TABLE events ADD COLUMN time_prefilled INTEGER NOT NULL DEFAULT 1 CHECK (time_prefilled IN (0,1));`,
  // Skipped meals, NULL as long as the user has not said. Habits are JSON, NULL until they are set.
  `
  ALTER TABLE meals ADD COLUMN skipped INTEGER CHECK (skipped IN (0,1));
  ALTER TABLE users ADD COLUMN habits TEXT;
  `,
  // Browsers that want reminders, and the key that signs what is sent to them.
  `
  CREATE TABLE devices (
    endpoint    TEXT PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    p256dh      TEXT NOT NULL,
    auth        TEXT NOT NULL,
    site        TEXT NOT NULL,
    time_zone   TEXT NOT NULL,
    reminded_at TEXT NOT NULL,
    created_at  TEXT NOT NULL
  ) STRICT;
  CREATE TABLE secrets (
    name  TEXT PRIMARY KEY,
    value TEXT NOT NULL
  ) STRICT;
  `,
  // Medication, a third kind of event. As for snacks, the CHECK needs a new table.
  `
  CREATE TABLE events_new (
    user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id             TEXT NOT NULL,
    day            TEXT NOT NULL,
    time           TEXT NOT NULL CHECK (time GLOB '[0-2][0-9]:[0-5][0-9]'),
    time_prefilled INTEGER NOT NULL DEFAULT 1 CHECK (time_prefilled IN (0,1)),
    symptom        TEXT,
    intensity      INTEGER CHECK (intensity BETWEEN 1 AND 10),
    stool_type     INTEGER CHECK (stool_type BETWEEN 1 AND 7),
    stool_note     TEXT,
    medication     TEXT,
    created_at     TEXT NOT NULL,
    PRIMARY KEY (user_id, id),
    CHECK ((symptom IS NOT NULL) + (stool_type IS NOT NULL) + (medication IS NOT NULL) = 1),
    CHECK ((symptom IS NULL) = (intensity IS NULL) AND (stool_type IS NULL) = (stool_note IS NULL))
  ) STRICT, WITHOUT ROWID;
  INSERT INTO events_new (user_id, id, day, time, time_prefilled, symptom, intensity, stool_type, stool_note, created_at)
    SELECT user_id, id, day, time, time_prefilled, symptom, intensity, stool_type, stool_note, created_at FROM events;
  DROP TABLE events;
  ALTER TABLE events_new RENAME TO events;
  CREATE INDEX events_by_day ON events (user_id, day);
  `,
  // Which foods are suggested, as JSON. NULL until it is set, like habits.
  `ALTER TABLE users ADD COLUMN suggestions TEXT;`,
  // Physical activity, a fourth kind of event.
  `
  CREATE TABLE events_new (
    user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id               TEXT NOT NULL,
    day              TEXT NOT NULL,
    time             TEXT NOT NULL CHECK (time GLOB '[0-2][0-9]:[0-5][0-9]'),
    time_prefilled   INTEGER NOT NULL DEFAULT 1 CHECK (time_prefilled IN (0,1)),
    symptom          TEXT,
    intensity        INTEGER CHECK (intensity BETWEEN 1 AND 10),
    stool_type       INTEGER CHECK (stool_type BETWEEN 1 AND 7),
    stool_note       TEXT,
    medication       TEXT,
    activity         TEXT,
    duration_minutes INTEGER CHECK (duration_minutes BETWEEN 1 AND 999),
    created_at       TEXT NOT NULL,
    PRIMARY KEY (user_id, id),
    CHECK ((symptom IS NOT NULL) + (stool_type IS NOT NULL) + (medication IS NOT NULL) + (activity IS NOT NULL) = 1),
    CHECK ((symptom IS NULL) = (intensity IS NULL) AND (stool_type IS NULL) = (stool_note IS NULL)),
    CHECK (activity IS NOT NULL OR duration_minutes IS NULL)
  ) STRICT, WITHOUT ROWID;
  INSERT INTO events_new (user_id, id, day, time, time_prefilled, symptom, intensity, stool_type, stool_note, medication, created_at)
    SELECT user_id, id, day, time, time_prefilled, symptom, intensity, stool_type, stool_note, medication, created_at FROM events;
  DROP TABLE events;
  ALTER TABLE events_new RENAME TO events;
  CREATE INDEX events_by_day ON events (user_id, day);
  `,
];

const [FIRST_DAY, LAST_DAY] = ["0000-00-00", "9999-99-99"];
const MEAL_COLUMNS = "day, slot, food, feeling, feeling_note, external_sickness, sleep_hours, skipped, time, time_prefilled";
// The three meals in the order they are eaten, then snacks by time.
const MEAL_ORDER =
  "day, CASE slot WHEN 'breakfast' THEN 1 WHEN 'lunch' THEN 2 WHEN 'dinner' THEN 3 ELSE 4 END, time IS NULL, time, slot";

export class Database {
  #db: DatabaseSync;

  /** `path` may be ":memory:", for tests. */
  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.#db = new DatabaseSync(path);
    this.#db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;");
    this.#migrate();
  }

  #migrate() {
    const { user_version: version } = this.#db.prepare("PRAGMA user_version").get() as { user_version: number };
    if (version > MIGRATIONS.length) throw new Error("The database was created by a newer version of ApresTable.");
    for (let next = version; next < MIGRATIONS.length; next++) {
      this.#db.exec(`BEGIN; ${MIGRATIONS[next]} PRAGMA user_version = ${next + 1}; COMMIT;`);
    }
  }

  close() {
    this.#db.close();
  }

  // --- users ---

  findUser(email: string): UserRow | undefined {
    const row = this.#db.prepare("SELECT id, email, lang, habits, suggestions FROM users WHERE email = ?").get(email);
    return row && toUser(row);
  }

  /** Creates the account at the first login. Later logins keep the saved language. */
  logIn(email: string, lang: Lang): UserRow {
    const now = new Date().toISOString();
    this.#db
      .prepare(
        `INSERT INTO users (email, lang, created_at, last_login_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (email) DO UPDATE SET last_login_at = excluded.last_login_at`,
      )
      .run(email, lang, now, now);
    return this.findUser(email)!;
  }

  setLang(userId: number, lang: Lang) {
    this.#db.prepare("UPDATE users SET lang = ? WHERE id = ?").run(lang, userId);
  }

  setSuggestions(userId: number, suggestions: SuggestionSettings) {
    this.#db.prepare("UPDATE users SET suggestions = ? WHERE id = ?").run(JSON.stringify(suggestions), userId);
  }

  setHabits(userId: number, habits: Habits) {
    this.#db.prepare("UPDATE users SET habits = ? WHERE id = ?").run(JSON.stringify(habits), userId);
  }

  // --- reminders ---

  /** Made at the first start. It has to stay the same: see newPushKey(). */
  pushKey(): string {
    this.#db.prepare("INSERT INTO secrets (name, value) VALUES ('push', ?) ON CONFLICT DO NOTHING").run(newPushKey());
    return this.#db.prepare("SELECT value FROM secrets WHERE name = 'push'").get()!.value as string;
  }

  /** A browser belongs to the last account that used it. */
  saveDevice(userId: number, { endpoint, p256dh, auth, site, time_zone, reminded_at }: Omit<DeviceRow, "user">) {
    this.#db
      .prepare(
        `INSERT INTO devices (endpoint, user_id, p256dh, auth, site, time_zone, reminded_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
           site = excluded.site, time_zone = excluded.time_zone, reminded_at = excluded.reminded_at`,
      )
      .run(endpoint, userId, p256dh, auth, site, time_zone, reminded_at, new Date().toISOString());
  }

  removeDevice(endpoint: string) {
    this.#db.prepare("DELETE FROM devices WHERE endpoint = ?").run(endpoint);
  }

  setReminded(endpoint: string, at: string) {
    this.#db.prepare("UPDATE devices SET reminded_at = ? WHERE endpoint = ?").run(at, endpoint);
  }

  devices(): DeviceRow[] {
    const rows = this.#db
      .prepare(
        `SELECT endpoint, p256dh, auth, site, time_zone, reminded_at, users.id, email, lang, habits, suggestions
         FROM devices JOIN users ON users.id = user_id`,
      )
      .all();
    return rows.map(({ id, email, lang, habits, suggestions, ...device }) =>
      ({ ...device, user: toUser({ id, email, lang, habits, suggestions }) }) as DeviceRow);
  }

  hasMeal(userId: number, day: string, slot: Slot): boolean {
    return this.#db.prepare("SELECT 1 FROM meals WHERE user_id = ? AND day = ? AND slot = ?").get(userId, day, slot) !== undefined;
  }

  // --- allowed addresses ---

  isAllowed(email: string): boolean {
    return this.#db.prepare("SELECT 1 FROM allowed_emails WHERE email = ?").get(email) !== undefined;
  }

  allowedEmails(): string[] {
    const rows = this.#db.prepare("SELECT email FROM allowed_emails ORDER BY email").all() as { email: string }[];
    return rows.map((row) => row.email);
  }

  allow(email: string, addedBy: number) {
    this.#db
      .prepare("INSERT INTO allowed_emails (email, added_by, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING")
      .run(email, addedBy, new Date().toISOString());
  }

  disallow(email: string) {
    this.#db.prepare("DELETE FROM allowed_emails WHERE email = ?").run(email);
  }

  // --- meals: always limited to one user ---

  /** From the first to the last one unless days are given. */
  meals(userId: number, from = FIRST_DAY, to = LAST_DAY): Meal[] {
    return this.#db
      .prepare(`SELECT ${MEAL_COLUMNS} FROM meals WHERE user_id = ? AND day BETWEEN ? AND ? ORDER BY ${MEAL_ORDER}`)
      .all(userId, from, to)
      .map(toMeal);
  }

  /**
   * Applies the changed fields on top of what is already saved. Returns the
   * meal, or null if nothing is left in it: the row is then removed.
   */
  saveMeal(userId: number, day: string, slot: Slot, patch: MealPatch): Meal | null {
    const row = this.#db
      .prepare(`SELECT ${MEAL_COLUMNS} FROM meals WHERE user_id = ? AND day = ? AND slot = ?`)
      .get(userId, day, slot);
    const meal: Meal = { day, slot, ...emptyMeal(slot), ...(row && toMeal(row)), ...patch };

    if (isEmpty(slot, meal)) {
      this.#db.prepare("DELETE FROM meals WHERE user_id = ? AND day = ? AND slot = ?").run(userId, day, slot);
      return null;
    }
    const now = new Date().toISOString();
    this.#db
      .prepare(
        `INSERT INTO meals (user_id, ${MEAL_COLUMNS}, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, day, slot) DO UPDATE SET
           food = excluded.food, feeling = excluded.feeling, feeling_note = excluded.feeling_note,
           external_sickness = excluded.external_sickness, sleep_hours = excluded.sleep_hours,
           skipped = excluded.skipped, time = excluded.time, time_prefilled = excluded.time_prefilled,
           updated_at = excluded.updated_at`,
      )
      .run(
        userId, day, slot, meal.food, meal.feeling, meal.feeling_note,
        meal.external_sickness ? 1 : 0, meal.sleep_hours, meal.skipped === null ? null : Number(meal.skipped), meal.time, meal.time_prefilled ? 1 : 0, now, now,
      );
    return meal;
  }

  // --- symptoms, stools, medication and physical activity: always limited to one user ---

  events(userId: number, from = FIRST_DAY, to = LAST_DAY): DayEvent[] {
    return this.#db
      .prepare(
        `SELECT id, day, time, time_prefilled, symptom, intensity, stool_type, stool_note, medication, activity, duration_minutes FROM events
         WHERE user_id = ? AND day BETWEEN ? AND ? ORDER BY day, time, id`,
      )
      .all(userId, from, to)
      .map(toEvent);
  }

  /** Records an event, or corrects it. Its day and its kind never change. */
  saveEvent(userId: number, event: DayEvent) {
    this.#db
      .prepare(
        `INSERT INTO events (user_id, id, day, time, time_prefilled, symptom, intensity, stool_type, stool_note, medication, activity, duration_minutes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, id) DO UPDATE SET
           time = excluded.time, time_prefilled = excluded.time_prefilled,
           symptom = excluded.symptom, intensity = excluded.intensity,
           stool_type = excluded.stool_type, stool_note = excluded.stool_note, medication = excluded.medication,
           activity = excluded.activity, duration_minutes = excluded.duration_minutes
         WHERE (symptom IS NULL) = (excluded.symptom IS NULL) AND (medication IS NULL) = (excluded.medication IS NULL)
           AND (activity IS NULL) = (excluded.activity IS NULL)`,
      )
      .run(
        userId, event.id, event.day, event.time, event.time_prefilled ? 1 : 0,
        event.kind === "symptom" ? event.symptom : null, event.kind === "symptom" ? event.intensity : null,
        event.kind === "stool" ? event.stool_type : null, event.kind === "stool" ? event.stool_note : null,
        event.kind === "medication" ? event.medication : null,
        event.kind === "activity" ? event.activity : null, event.kind === "activity" ? event.duration_minutes : null,
        new Date().toISOString(),
      );
  }

  removeEvent(userId: number, id: string) {
    this.#db.prepare("DELETE FROM events WHERE user_id = ? AND id = ?").run(userId, id);
  }
}

function toEvent(row: Record<string, unknown>): DayEvent {
  const { id, day, time, symptom, intensity, stool_type, stool_note, medication, activity } = row as Record<string, string & number>;
  const recorded = { id: id!, day: day!, time: time!, time_prefilled: row.time_prefilled === 1 };
  if (medication !== null) return { ...recorded, kind: "medication", medication: medication! };
  if (activity !== null) return { ...recorded, kind: "activity", activity: activity!, duration_minutes: row.duration_minutes as number | null };
  return symptom !== null
    ? { ...recorded, kind: "symptom", symptom: symptom!, intensity: intensity! }
    : { ...recorded, kind: "stool", stool_type: stool_type! as StoolType, stool_note: stool_note! };
}

function toUser(row: Record<string, unknown>): UserRow {
  const read = <Value>(text: unknown, initial: Value): Value => (text === null ? initial : JSON.parse(text as string));
  return { ...row, habits: read(row.habits, DEFAULT_HABITS), suggestions: read(row.suggestions, DEFAULT_SUGGESTIONS) } as UserRow;
}

function toMeal(row: Record<string, unknown>): Meal {
  return {
    day: row.day as string,
    slot: row.slot as Slot,
    food: row.food as string,
    feeling: row.feeling as Feeling | null,
    feeling_note: row.feeling_note as string,
    external_sickness: row.external_sickness === 1,
    sleep_hours: row.sleep_hours as number,
    skipped: row.skipped === null ? null : row.skipped === 1,
    time: row.time as string | null,
    time_prefilled: row.time_prefilled === 1,
  };
}
