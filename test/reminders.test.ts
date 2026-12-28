import assert from "node:assert/strict";
import { test } from "node:test";
import { Database } from "../server/db.ts";
import type { Delivery, Push } from "../server/push.ts";
import { clockIn, confirm, isTimeZone, Reminders } from "../server/reminders.ts";
import type { Notice } from "../shared/api.ts";
import { DEFAULT_HABITS, type Habits } from "../shared/habits.ts";

/** One user with a phone in Paris. Times are UTC, so an hour less in winter. */
function setUp(habits: Habits = DEFAULT_HABITS) {
  const db = new Database(":memory:");
  const ana = db.logIn("ana@example.com", "fr");
  db.setHabits(ana.id, habits);
  const device = { endpoint: "phone", p256dh: "", auth: "", site: "", time_zone: "Europe/Paris", reminded_at: "2026-12-28 07:00" };
  db.saveDevice(ana.id, device);

  const sent: string[] = [];
  const state: { answer: Delivery; allowed: boolean } = { answer: "sent", allowed: true };
  const push = {
    send: async (to: { endpoint: string }, { day, slot }: Notice) => {
      sent.push(`${to.endpoint} ${day} ${slot}`);
      return state.answer;
    },
  } as unknown as Push;
  const reminders = new Reminders(db, push, () => state.allowed);
  /** What is sent at a given time. */
  const at = async (time: string) => {
    sent.length = 0;
    await reminders.tick(new Date(`${time}:00Z`));
    return [...sent];
  };
  return { db, ana, device, state, at };
}

test("one reminder at each usual hour, on the clock of the device", async () => {
  const { at } = setUp();
  assert.deepEqual(await at("2026-12-28T06:59"), []);
  assert.deepEqual(await at("2026-12-28T07:00"), ["phone 2026-12-28 breakfast"]);
  assert.deepEqual(await at("2026-12-28T07:01"), [], "only once");
  assert.deepEqual(await at("2026-12-28T11:00"), ["phone 2026-12-28 lunch"]);
  assert.deepEqual(await at("2026-12-28T18:00"), ["phone 2026-12-28 dinner"]);
  assert.deepEqual(await at("2026-12-29T07:00"), ["phone 2026-12-29 breakfast"]);
  assert.deepEqual(await at("2027-07-01T06:00"), ["phone 2027-07-01 breakfast"], "summer time");
});

test("the hours, the meals and the skipped ones of the user are followed", async () => {
  const { at } = setUp({
    breakfast: { time: "07:15", skipped: [] }, lunch: { time: "12:00", skipped: [["2026-12-01", null]] }, dinner: { time: "20:30", skipped: [], remind: false },
  });
  assert.deepEqual(await at("2026-12-28T06:15"), ["phone 2026-12-28 breakfast"]);
  assert.deepEqual(await at("2026-12-28T11:00"), [], "usually skipped");
  assert.deepEqual(await at("2026-12-28T19:30"), [], "not wanted");

  const { db, ana, at: later } = setUp({ ...DEFAULT_HABITS, breakfast: { time: "08:00", skipped: [["2026-12-01", null]], remind: true } });
  assert.deepEqual(await later("2026-12-28T07:00"), ["phone 2026-12-28 breakfast"], "usually skipped, but wanted");
  db.saveMeal(ana.id, "2026-12-29", "breakfast", { skipped: true });
  assert.deepEqual(await later("2026-12-29T07:00"), [], "already said to be skipped");
});

test("nothing for a meal already noted", async () => {
  const { db, ana, at } = setUp();
  db.saveMeal(ana.id, "2026-12-28", "lunch", { food: "riz" });
  db.saveMeal(ana.id, "2026-12-28", "dinner", { skipped: true });
  assert.deepEqual(await at("2026-12-28T11:00"), []);
  assert.deepEqual(await at("2026-12-28T18:00"), []);
  assert.deepEqual(await at("2026-12-29T11:00"), ["phone 2026-12-29 lunch"]);
});

test("each device follows its own time zone", async () => {
  const { db, ana, device, at } = setUp();
  db.saveDevice(ana.id, { ...device, endpoint: "laptop", time_zone: "America/New_York", reminded_at: "2026-12-28 01:00" });
  assert.deepEqual(await at("2026-12-28T07:00"), ["phone 2026-12-28 breakfast"]);
  assert.deepEqual(await at("2026-12-28T13:00"), ["laptop 2026-12-28 breakfast"]);
  assert.deepEqual(await at("2026-12-29T00:00"), ["laptop 2026-12-28 dinner"]);
});

test("after a failure it is tried again, but not once the meal is over", async () => {
  const { state, at } = setUp();
  state.answer = "later";
  assert.equal((await at("2026-12-28T07:00")).length, 1);
  assert.equal((await at("2026-12-28T07:10")).length, 1);
  assert.equal((await at("2026-12-28T07:11")).length, 0);
  state.answer = "refused";
  assert.equal((await at("2026-12-28T11:03")).length, 1, "the server was restarting");
  assert.equal((await at("2026-12-28T11:04")).length, 0);
});

test("a device that wants no more notifications is forgotten", async () => {
  const { db, state, at } = setUp();
  state.answer = "gone";
  assert.equal((await at("2026-12-28T07:00")).length, 1);
  assert.deepEqual(db.devices(), []);
});

test("someone who is no longer allowed gets nothing", async () => {
  const { state, at } = setUp();
  state.allowed = false;
  assert.deepEqual(await at("2026-12-28T07:00"), []);
});

test("a new hour counts the same day, a device turned on late does not catch up", async () => {
  const { db, ana, device, at } = setUp();
  assert.equal((await at("2026-12-28T11:00")).length, 1);
  db.setHabits(ana.id, { ...DEFAULT_HABITS, lunch: { time: "12:20", skipped: [] } });
  assert.deepEqual(await at("2026-12-28T11:20"), ["phone 2026-12-28 lunch"]);
  db.saveDevice(ana.id, { ...device, reminded_at: "2026-12-28 19:04" });
  assert.deepEqual(await at("2026-12-28T18:05"), []);
});

test("a dinner after midnight is the one of the evening before", async () => {
  const { db, ana, at } = setUp({ ...DEFAULT_HABITS, dinner: { time: "00:30", skipped: [] } });
  assert.deepEqual(await at("2026-12-28T23:30"), ["phone 2026-12-28 dinner"]);
  db.saveMeal(ana.id, "2026-12-29", "dinner", { food: "soupe" });
  assert.deepEqual(await at("2026-12-29T23:30"), []);
});

test("the first notification is tried again while the push service does not know the browser yet", async () => {
  const outcome = async (...answers: Delivery[]) => {
    let tries = 0;
    const push = { send: async () => answers[tries++] ?? "gone" } as unknown as Push;
    return [await confirm(push, { endpoint: "", p256dh: "", auth: "", site: "" }, "fr", [1, 1, 1]), tries];
  };
  assert.deepEqual(await outcome("sent"), [true, 1]);
  assert.deepEqual(await outcome("gone", "gone", "sent"), [true, 3]);
  assert.deepEqual(await outcome(), [false, 4]);
  assert.deepEqual(await outcome("refused", "sent"), [false, 1]);
});

test("clocks and time zones", () => {
  const date = new Date("2026-12-28T23:05:00Z");
  assert.deepEqual(clockIn("Europe/Paris", date), { day: "2026-12-29", time: "00:05" });
  assert.deepEqual(clockIn("America/New_York", date), { day: "2026-12-28", time: "18:05" });
  assert.ok(isTimeZone("Asia/Kolkata"));
  for (const wrong of ["Europe/Nowhere", "", null, 3, "x".repeat(100)]) assert.ok(!isTimeZone(wrong), String(wrong));
});
