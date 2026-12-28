import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_HABITS, isSkipped, isUsuallySkipped, nearestSlot, parseHabits, setUsuallySkipped, shiftTime, usualSkips, type Habits } from "../shared/habits.ts";
import { emptyMeal, type Meal, type Slot } from "../shared/meals.ts";

const meal = (day: string, slot: Slot, changes: Partial<Meal> = {}): Meal => ({ day, slot, ...emptyMeal(slot), ...changes });
const withSkips = (slot: "breakfast" | "lunch" | "dinner", ...skipped: [string, string | null][]): Habits =>
  ({ ...DEFAULT_HABITS, [slot]: { ...DEFAULT_HABITS[slot], skipped } });

test("the nearest meal follows the usual hours", () => {
  const habits: Habits = { ...DEFAULT_HABITS, breakfast: { time: "10:00", skipped: [] }, lunch: { time: "14:00", skipped: [] } };
  const at = (hours: number, minutes: number) => nearestSlot(new Date(2026, 11, 28, hours, minutes), habits);
  assert.deepEqual([at(11, 59), at(12, 0), at(16, 29), at(16, 30)], ["breakfast", "lunch", "lunch", "dinner"]);
});

test("a habit applies from the day it is set, and past days do not change", () => {
  const start = DEFAULT_HABITS.breakfast;
  const on = setUsuallySkipped(start, true, "2026-12-10");
  assert.deepEqual(["2026-12-09", "2026-12-10", "2027-05-01"].map((day) => isUsuallySkipped(on, day)), [false, true, true]);
  const off = setUsuallySkipped(on, false, "2026-12-20");
  assert.deepEqual(["2026-12-19", "2026-12-20"].map((day) => isUsuallySkipped(off, day)), [true, false]);
  const again = setUsuallySkipped(off, true, "2026-12-25");
  assert.deepEqual(again.skipped, [["2026-12-10", "2026-12-20"], ["2026-12-25", null]]);

  assert.deepEqual(setUsuallySkipped(on, false, "2026-12-10"), start, "a switch touched by mistake leaves nothing");
  assert.deepEqual(setUsuallySkipped(off, true, "2026-12-20"), on);
  assert.equal(setUsuallySkipped(on, true, "2026-12-15"), on);
  assert.equal(setUsuallySkipped(start, false, "2026-12-15"), start);
});

test("what the user says wins over what is usual", () => {
  const habits = withSkips("lunch", ["2026-12-01", null]);
  assert.ok(isSkipped(habits, meal("2026-12-28", "lunch")));
  assert.ok(isSkipped(habits, meal("2026-12-28", "lunch", { feeling: 2 })));
  assert.ok(!isSkipped(habits, meal("2026-12-28", "lunch", { skipped: false })));
  assert.ok(!isSkipped(habits, meal("2026-12-28", "lunch", { food: "riz" })));
  assert.ok(!isSkipped(habits, meal("2026-11-30", "lunch")));
  assert.ok(isSkipped(habits, meal("2026-11-30", "lunch", { skipped: true })));
  assert.ok(!isSkipped(habits, meal("2026-12-28", "snack-a")));
});

test("usual skips are only assumed on days when something was noted, once their time has come", () => {
  const habits = withSkips("dinner", ["2026-12-20", null]);
  const entries = [meal("2026-12-19", "lunch"), meal("2026-12-26", "lunch"), meal("2026-12-27", "dinner", { food: "soupe" }), meal("2026-12-28", "snack-a")];
  const days = (time: string) => usualSkips(habits, entries, "2026-12-28", time).map(({ day, slot }) => `${day} ${slot}`);
  assert.deepEqual(days("18:59"), ["2026-12-26 dinner"]);
  assert.deepEqual(days("19:00"), ["2026-12-26 dinner", "2026-12-28 dinner"]);
});

test("times are moved around the clock", () => {
  assert.deepEqual([shiftTime("08:00", -60), shiftTime("00:15", -30), shiftTime("23:30", 90)], ["07:00", "23:45", "01:00"]);
});

test("habits sent by a client are checked", () => {
  const good = withSkips("lunch", ["2026-12-01", "2026-12-10"], ["2026-12-20", null]);
  assert.deepEqual(parseHabits(good), good);
  const quiet = { ...good, dinner: { ...good.dinner, remind: false } };
  assert.deepEqual(parseHabits(quiet), quiet);
  const { lunch: _, ...missing } = good;
  for (const wrong of [
    null, [], "x", missing, { ...good, brunch: good.lunch }, { ...good, lunch: null }, { ...good, lunch: { time: "25:00", skipped: [] } },
    { ...good, lunch: { time: "12:00" } }, { ...good, lunch: { ...good.lunch, remind: 1 } }, { ...good, lunch: { time: "12:00", skipped: [], more: 1 } }, { ...good, lunch: { time: "12:00", skipped: [["2026-02-30", null]] } },
    { ...good, lunch: { time: "12:00", skipped: [["2026-12-01"]] } }, { ...good, lunch: { time: "12:00", skipped: Array(201).fill(["2026-12-01", null]) } },
  ]) assert.equal(parseHabits(wrong), null, JSON.stringify(wrong)?.slice(0, 80));
});
